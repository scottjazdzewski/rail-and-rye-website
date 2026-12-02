#!/usr/bin/env python3
"""Compare prepared scoring PDF native text/geometry against the original.
The exclusion list is declared input; independent official authorization is
still mandatory. This gate does not establish features or score accuracy.
"""
from __future__ import annotations
from collections import Counter
from pathlib import Path
import argparse, hashlib, json, re
import fitz

PROGRAM = re.compile(r"\d{1,2}[A-Za-z]?")
FOOTER = re.compile(r"^\s*\d{8}TFUS[A-Z]{2,3}_?099\s+ID\s+\d+\s+\d{1,2}/\d{1,2}/\d{4}\s+\d{1,2}:\d{2}:\d{2}\s+[AP]M\s*$")
def sha(p):
    return hashlib.sha256(Path(p).read_bytes()).hexdigest()
def spans(page):
    return [s for b in page.get_text('dict')['blocks'] for l in b.get('lines',[]) for s in l['spans'] if s['text'].strip()]
def signature(s):
    return (s['text'], tuple(round(x,3) for x in s['bbox']), tuple(round(x,3) for x in s['origin']), round(s['size'],3), s['font'])
def layout(doc):
    race=None; seen=set(); pages=[]
    for pi,p in enumerate(doc):
        ss=spans(p)
        heads=[s for s in ss if s['bbox'][0]<25 and abs(s['size']-11.2)<.2 and re.fullmatch(r'\d{1,2}',s['text'].strip())]
        if len(heads)>1:raise ValueError(f'ambiguous race header p{pi+1}')
        if heads:race=int(heads[0]['text'])
        labels=sorted([s for s in ss if 10<s['bbox'][0]<26 and 11.6<s['size']<12 and PROGRAM.fullmatch(s['text'].strip())],key=lambda s:s['bbox'][1])
        rating=[s for s in ss if 467<=s['bbox'][0]<=500 and s['text'].strip().startswith('Ratings')]
        if len(labels)!=len(rating):raise ValueError(f'profile/header inventory mismatch p{pi+1}')
        profiles=[]
        for s in labels:
            y=s['bbox'][1]
            names=[n for n in ss if 24<n['bbox'][0]<45 and abs(n['bbox'][1]-(y+2.2))<1]
            rh=[n for n in rating if abs(n['bbox'][1]-(y-3.7))<1]
            if race is None or len(names)!=1 or len(rh)!=1:raise ValueError(f'ambiguous profile geometry p{pi+1}')
            k=(race,s['text'].strip().upper(),names[0]['text'].strip())
            if (race,k[1]) in seen:raise ValueError('duplicate race/program')
            seen.add((race,k[1]));profiles.append((k,rh[0]['bbox'][1]-.2))
        pages.append((ss,profiles))
    if not seen:raise ValueError('empty printed profile inventory')
    return pages
def bands(doc,pages,excluded):
    out=[];found=set()
    for p,(ss,profiles) in zip(doc,pages):
        rr=[]
        for i,(key,top) in enumerate(profiles):
            if key not in excluded:continue
            found.add(key);bottom=profiles[i+1][1] if i+1<len(profiles) else p.rect.height
            if not 0<=top<bottom<=p.rect.height:raise ValueError('invalid profile region')
            rr.append(fitz.Rect(0,top,p.rect.width,bottom))
        out.append(rr)
    if found!=excluded:raise ValueError('exclusion identity missing from original PDF')
    return out
def check(original,prepared,excluded):
    excluded=set(excluded)
    with fitz.open(original) as src,fitz.open(prepared) as dst:
        orig=layout(src);derived=layout(dst);regions=bands(src,orig,excluded)
        if len(src)!=len(dst):raise ValueError('prepared page count differs')
        before={key for _,ps in orig for key,_ in ps};after={key for _,ps in derived for key,_ in ps}
        if before-excluded!=after:raise ValueError('prepared exact survivor roster differs')
        checks=0
        for i,((ss,_),(actual,_),rects) in enumerate(zip(orig,derived,regions)):
            if src[i].rect!=dst[i].rect:raise ValueError(f'page geometry differs p{i+1}')
            required=Counter(signature(s) for s in ss if not FOOTER.fullmatch(s['text']) and not any(fitz.Rect(s['bbox']).intersects(r) for r in rects))
            got=Counter(signature(s) for s in actual if not FOOTER.fullmatch(s['text']))
            if required!=got:
                raise ValueError(f'prepared source span mismatch p{i+1}: missing={sum((required-got).values())} unexpected={sum((got-required).values())}')
            checks+=sum(required.values())
        return dict(status='PASS_PREPARED_PDF_SPAN_FIDELITY',original_sha256=sha(original),prepared_sha256=sha(prepared),printed=len(before),surviving=len(after),excluded=len(excluded),retained_spans=checks,scope='Native text/geometry and declared exclusion identity only; does not certify official exclusion status, features or score accuracy')
def prepare_candidate(original,output,excluded):
    """Diagnostic only: never authorize official exclusions or release scores."""
    output=Path(output)
    if output.exists():raise FileExistsError(output)
    with fitz.open(original) as doc:
        original_layout=layout(doc);regions=bands(doc,original_layout,set(excluded))
        for p,rects in zip(doc,regions):
            for r in rects:p.add_redact_annot(r,fill=False,cross_out=False)
            if rects:p.apply_redactions(images=0,graphics=0,text=0)
        doc.save(output,garbage=4,deflate=True,no_new_id=True)
    return check(original,output,excluded)
def main():
    p=argparse.ArgumentParser()
    p.add_argument('--original',type=Path,required=True)
    p.add_argument('--prepared',type=Path,required=True)
    p.add_argument('--exclusions',type=Path,required=True,help='Stored track conditional roster with original PDF SHA; not independent authorization')
    p.add_argument('--receipt',type=Path,required=True)
    a=p.parse_args()
    x=json.loads(a.exclusions.read_text())
    if x.get('original_pdf_sha256')!=sha(a.original):raise ValueError('original source checksum differs')
    rows=x.get('conditional_roster')
    if not isinstance(rows,list) or any(r.get('status') not in ('NOT_DRAWN','SCRATCHED') for r in rows):raise ValueError('invalid exclusion declaration')
    keys=[(int(r['race']),str(r['program']).upper(),r['horse']) for r in rows]
    if len(keys)!=len(set(keys)):raise ValueError('duplicate exclusion')
    q=check(a.original,a.prepared,keys)
    q['exclusion_manifest_sha256']=sha(a.exclusions)
    a.receipt.parent.mkdir(parents=True,exist_ok=True)
    with a.receipt.open('x',encoding='utf-8') as f:json.dump(q,f,indent=2)
    print(q['status'],q['printed'],q['surviving'],q['retained_spans'])
if __name__=='__main__':main()
