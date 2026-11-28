"""Read-only Timeform supplemental-history intake queue. No model changes."""
import argparse, hashlib, json, re
from pathlib import Path
import fitz
FOREIGN=re.compile(r'\([A-Z]{2,3}\)\s*$')
HORSE=re.compile(r'^(\d{1,2}[A-Z]?)\s{2,}(.+)$')
def scan(pdf):
    doc=fitz.open(str(pdf)); track=re.search(r'TFUS([A-Z]+)',pdf.name,re.I).group(1).upper()
    race=None; profiles=[]; current=None
    for i,page in enumerate(doc):
        lines=page.get_text().splitlines()
        if len(lines)>2 and lines[1].strip()=='RACE':
            m=re.match(r'^(\d+)\b',lines[2]); race=int(m.group(1)) if m else None
        for j,line in enumerate(lines):
            m=HORSE.match(line.strip())
            if m and j+1<len(lines) and lines[j+1].strip().startswith('ML:'):
                if current:profiles.append(current)
                current={'track':track,'race':race,'program':m.group(1),'horse':m.group(2).strip(),'page':i+1,'lines':[]}
            if current:current['lines'].append(line.strip())
    if current:profiles.append(current)
    issues=[]
    for p in profiles:
        if not FOREIGN.search(p['horse']):continue
        lines=p['lines']; starts=top=None
        if 'Career' in lines:
            k=lines.index('Career')
            if len(lines)>k+6 and lines[k+1].isdigit() and lines[k+6].isdigit():starts=int(lines[k+1]);top=int(lines[k+6])
        if starts is None or (starts>0 and top==0):
            issues.append({k:v for k,v in p.items() if k!='lines'}|{'career_starts':starts,'top_figure':top,'reason':'FOREIGN_HISTORY_MISSING' if starts is None else 'FOREIGN_SPEED_FIGURES_MISSING','source_sha256':hashlib.sha256(pdf.read_bytes()).hexdigest()})
    return len(profiles),sum(bool(FOREIGN.search(p['horse'])) for p in profiles),issues

def main():
    a=argparse.ArgumentParser();a.add_argument('input_dir',type=Path);a.add_argument('--output',type=Path);x=a.parse_args()
    results=[];total=foreign=0
    for pdf in sorted(x.input_dir.glob('*.pdf')):
        n,f,issues=scan(pdf);total+=n;foreign+=f;results+=issues
    report={'profiles':total,'foreign_profiles':foreign,'requests':results,'note':'Source-only candidates. Reconcile official scratches before requesting manual work; a blank career is not proof of a debut.'}
    print(json.dumps(report,indent=2))
    if x.output:x.output.write_text(json.dumps(report,indent=2)+'\n')
if __name__=='__main__':main()
