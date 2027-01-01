"""Reconcile every approved Timeform menu independently; never mutate issued stages."""
import base64, datetime as dt, hashlib, io, json, os, re, subprocess, sys, tempfile, zipfile, zlib
from decimal import Decimal
from pathlib import Path
from zoneinfo import ZoneInfo

POLICY = 'VERIFIED_NATIVE_MENU_COMPLETION_V1'
EDITION = 'OWNER_TIMEFORM_COMPETITIVE_PICK_V2'
BUCKET = 'rail-and-rye-private-cards'
sha = lambda x: hashlib.sha256(x).hexdigest()
compact = lambda x: json.dumps(x, separators=(',', ':'), ensure_ascii=False, allow_nan=False).encode()
def need(v, msg):
    if not v: raise ValueError(msg)

CODES = {'Oaklawn Park':'OP','Parx Racing':'PRX','Gulfstream Park':'GP','Santa Anita Park':'SA','Laurel Park':'LRL','Churchill Downs':'CD','Woodbine':'WO','Fairmount Park':'FP','Century Downs':'CTD','Charles Town':'CT','Prairie Meadows':'PRM','Remington Park':'RP','Horseshoe Indianapolis':'IND','Louisiana Downs':'LAD','Belterra Park':'BTP'}
def identity(row):
    return (row['name'].casefold(), tuple(row['races']), row['unit_cents'])
def fields(card, original):
    """Only canonical, matching program/trainer/ML pairs establish coupled interests."""
    old = {r['race_number']:r['entries'] for r in original['races']}
    output = {}
    for race in card['races']:
        r = race['race_number']; entries = race['entries']
        f = {e['program_number']: Decimal(str(e['win_probability_exact'])) for e in entries}
        need(len(f)==len(entries) and abs(sum(f.values())-100)<Decimal('0.00000001'),'Canonical field normalization')
        old_by = {e['program_number']:e for e in old.get(r, [])}
        for e in entries:
            pn = e['program_number']; m = re.fullmatch(r'([0-9]+)[A-Z]',pn)
            if not m: continue
            root = m[1]; b = old_by.get(root); a = old_by.get(pn)
            if not (a and b and a.get('trainer') and a.get('trainer')==b.get('trainer') and a.get('morning_line') and a.get('morning_line')==b.get('morning_line') and a['horse_name']==e['horse_name']): continue
            current_base = next((x for x in entries if x['program_number']==root),None)
            if current_base and current_base['horse_name']!=b['horse_name']: continue
            f[root]=f.get(root,Decimal(0))+f.pop(pn)
        output[str(r)]={p:format(x,'f') for p,x in f.items()}
    return output

def complete(card, original, rows):
    import rr_owner_menu, tbs_30_5_wager_registry as registry
    from rr_pick_competitive.production import construct
    assert card['race_date']==original['race_date'] and card['track_name']==original['track_name']
    menu=rr_owner_menu.parse({r['race_number']:r['timeform_wagers'] for r in original['races']},CODES.get(card['track_name'],'OTHER'),registry)
    existing={identity(r) for r in rows}
    pools=menu['sequences']
    # The accepted original stage is authoritative for already issued denomination evidence.
    for p in pools:
        matching=[r for r in rows if r['name'].casefold()==p['name'].casefold() and r['races']==p['races']]
        if p['unit_cents'] is None and len(matching)==1:
            m=matching[0]
            if m['unit_basis']!='OWNER_DEFAULT_BASE_50_CENTS':
                p['unit_cents']=m['unit_cents'];p['unit_basis']=m['unit_basis'];p.pop('hold',None)
    keys={(p['name'].casefold(),tuple(p['races']),p['unit_cents'] or 50) for p in pools}
    missing=keys-existing
    extra=[]; holds=list(menu['parse_holds'])
    if missing:
        raw=fields(card,original); code=CODES.get(card['track_name'],'OTHER')
        ordinary=[p for p in pools if p.get('hold')!='NONCONSECUTIVE_POOL_REQUIRES_SUPPORTED_CONSTRUCTOR']
        generated, failures=construct(raw,ordinary,code)
        # The same frozen win-sequence constructor works on ordered explicit legs.
        # Map temporary consecutive positions back to the exact printed races.
        for pool in pools:
            if pool.get('hold')!='NONCONSECUTIVE_POOL_REQUIRES_SUPPORTED_CONSTRUCTOR':continue
            rs=pool['races']
            if (pool['name'].lower(),tuple(rs),pool['unit_cents'] or 50) not in missing:continue
            if not (len(rs) in (3,4,5,6) and rs==sorted(set(rs)) and all(str(r) in raw for r in rs) and pool.get('unit_cents') and pool.get('unit_basis')=='PRINTED_EXPLICIT'):
                failures.append({'name':pool['name'],'races':rs,'reason':'Nonconsecutive printed identity unavailable'});continue
            virtual={str(i+1):raw[str(r)] for i,r in enumerate(rs)}
            q={**pool,'races':list(range(1,len(rs)+1))};q.pop('hold',None)
            extra_rows,extra_holds=construct(virtual,[q],code)
            for v in extra_rows:
                v['races']=rs
                for leg,r in zip(v['ticket']['legs'],rs):leg['race']=r
                v['explicit_nonconsecutive']=True
                generated.append(v)
            for h in extra_holds:failures.append({**h,'races':rs})
        for row in generated:
            k=identity(row)
            if k not in missing:continue
            pool=next(p for p in pools if (p['name'].casefold(),tuple(p['races']),p['unit_cents'] or 50)==k)
            row['printed_span']=pool['evidence'][0]['span']
            extra.append(row)
        for h in failures:
            if any(k[0]==h['name'].casefold() and k[1]==tuple(h.get('races') or []) for k in missing):
                holds.append(h)
    missing_final=missing-{identity(r) for r in extra}
    return extra, holds, {'printed_sequences':len(keys),'issued_sequences':len(existing),'recovered_sequences':len(extra),'missing_sequences':len(missing_final),'unparsed_notices':len(menu['parse_holds'])}

class Store:
    def __init__(self):
        import boto3
        self.s3=boto3.client('s3',region_name='auto',endpoint_url='https://'+os.environ['TRI_CLOUDFLARE_ACCOUNT_ID'].strip()+'.r2.cloudflarestorage.com',aws_access_key_id=os.environ['TRI_R2_ACCESS_KEY_ID'].strip(),aws_secret_access_key=os.environ['TRI_R2_SECRET_ACCESS_KEY'].strip())
    def get(self,key):
        from botocore.exceptions import ClientError
        try:
            o=self.s3.get_object(Bucket=BUCKET,Key=key);return o['Body'].read(),o['Metadata']
        except ClientError as e:
            if e.response['Error']['Code'] in ('NoSuchKey','404','NotFound'):return None,{}
            raise
    def keys(self,prefix):
        for p in self.s3.get_paginator('list_objects_v2').paginate(Bucket=BUCKET,Prefix=prefix):
            for o in p.get('Contents',[]):yield o['Key']
    def put(self,key,raw):
        self.s3.put_object(Bucket=BUCKET,Key=key,Body=raw,ContentType='application/json',CacheControl='private,no-store',Metadata={'customer_publish_approved':'true','content_sha256':sha(raw),'publication_scope':POLICY},IfNoneMatch='*')
        rb,md=self.get(key);need(rb==raw and md.get('content_sha256')==sha(raw),'Completion readback')

def verify_manifest(raw, md, day):
    m=json.loads(raw)
    need(md.get('customer_publish_approved')=='true' and m['scope']=='OWNER_TIMEFORM_NATIVE_CORE_V1' and m['status']=='VERIFIED_STAGED' and m['race_date']==day and md.get('release_at')==m['release_at'],'Morning manifest authority')
    return m

def reconcile(s,day,m,mt,supplement):
    slug=mt['slug'];track=mt['name'];need(re.fullmatch('[a-z0-9-]+',slug),'Track slug')
    if s.get(f'racing-intelligence/product-tabs/pick-tickets/{day}/{slug}.json')[0]:return True
    ck=f'projections/dashboard/{day}/{slug}.json'
    cr,cm=s.get(ck);need(cr and cm.get('customer_publish_approved')=='true','Approved dashboard')
    card=json.loads(cr);ch=sha(cr);need(card['race_date']==day and card['track_name']==track,'Card identity')
    original_sha=mt['dashboard_sha256']
    if ch==original_sha:
        need(cm.get('release_at')==m['release_at'],'Morning publication seal');original=cr;receipt_sha=None
    else:
        need(cm.get('stage')=='SCRATCH_FINAL','Current scratch approval')
        root=f'production/scratch-release/{day}/{slug}/'
        rr,rm=s.get(root+'latest.json');need(rr and rm.get('customer_publish_approved')=='true' and rm.get('content_sha256')==sha(rr),'Latest receipt approval')
        rec=json.loads(rr);need(rec['status']=='VERIFIED_SCRATCH_RELEASE' and rec['date']==day and rec['slug']==slug and rec['track']==track and rec['objects'].get(ck)==ch,'Latest receipt identity')
        imm,im=s.get(root+'receipts/'+rec['packet_sha256']+'.json');need(imm==rr and im.get('customer_publish_approved')=='true' and im.get('content_sha256')==sha(rr),'Immutable receipt')
        original,om=s.get(f'race-day-pulse/prescratch/{day}/{slug}.json');need(original and sha(original)==original_sha,'Original field evidence')
        receipt_sha=sha(rr)
    sk=f'pick-tickets/native-reference-stage/{day}'+('/'+slug if supplement else '')+'.json'
    sr,sm=s.get(sk); rows=[];stage_sha=None
    if sr:
        p=json.loads(sr);need(sm.get('sha256')==sha(sr) and p['date']==day and p['source_sha256']==m['source_sha256'] and p['release_at']==m['release_at'] and p.get('edition')==EDITION,'Native source stage seal')
        tr=next((t for t in p['tracks'] if t['slug']==slug),None)
        if tr:
            need(tr['track']==track and tr['source_card_sha256']==original_sha,'Original stage lineage')
            if receipt_sha:
                sk=f'pick-tickets/native-scratch-stage/{day}/{slug}.json'
                sr,sm=s.get(sk);need(sr and sm.get('customer_publish_approved')=='true' and sm.get('content_sha256')==sha(sr) and rec['objects'].get(sk)==sha(sr),'Current scratch stage approval')
                v=json.loads(sr);need(v['track']['source_card_sha256']==ch and v['track']['slug']==slug and v['track']['track']==track,'Current stage lineage');tr=v['track']
            rows=tr['rows'];stage_sha=sha(sr)
    # Content-addressed by the current card, issued stage AND scratch receipt; retries cannot overwrite.
    key=f'pick-tickets/native-menu-completion/{day}/{slug}/{ch}-{stage_sha or "none"}-{receipt_sha or "none"}-v2.json'
    old,md=s.get(key)
    if old:
        need(md.get('customer_publish_approved')=='true' and md.get('content_sha256')==sha(old),'Existing completion seal')
        prior=json.loads(old);counts=prior['counts'];print('PICK_MENU_EXISTING',day,slug,counts,flush=True);return not (counts['missing_sequences'] or counts['unparsed_notices'] or prior['holds'])
    extra,holds,counts=complete(card,json.loads(original),rows)
    payload={'status':POLICY,'date':day,'slug':slug,'track':track,'card_sha256':ch,'original_card_sha256':original_sha,'stage_sha256':stage_sha,'stage_key':sk if stage_sha else None,'scratch_receipt_sha256':receipt_sha,'release_at':m['release_at'],'supplement':supplement,'rows':extra,'holds':holds,'counts':counts,'published_at':dt.datetime.now(dt.timezone.utc).isoformat()}
    # Verify every added sequence through the actual customer renderer before storage.
    if extra:
        check=subprocess.run(['node','--input-type=module','-e',"""import {validateMenuCompletion} from './src/native-menu-completion.js';import {customerReference} from './src/native-minimum-pick.js';const a=[];for await(const v of process.stdin)a.push(v);const q=JSON.parse(Buffer.concat(a));const c=validateMenuCompletion(q.payload,q.card,q.original,q.existing,customerReference);if(c.sequences.length!==q.payload.rows.length)throw Error('Incomplete customer render');"""],input=compact({'payload':payload,'card':card,'original':json.loads(original),'existing':rows}),check=True)
    s.put(key,compact(payload))
    print('PICK_MENU_VERIFIED',day,slug,counts,flush=True)
    if counts['missing_sequences'] or counts['unparsed_notices'] or holds: print('PICK_MENU_REVIEW_REQUIRED',day,slug,[{k:h.get(k) for k in ('name','race','races','reason','tokens')} for h in holds],flush=True)
    return not (counts['missing_sequences'] or counts['unparsed_notices'] or holds)

def main():
    from nacl.public import SealedBox
    from pick_private_score_bridge import private_key
    enc=Path('private-ingest/pick-menu/constructor.enc').read_bytes()
    raw=zlib.decompress(SealedBox(private_key()).decrypt(base64.b64decode(enc,validate=True)))
    need(sha(raw)=='ccdef0d03d9024370f25e2219fd1b5cbac9d6386e575f1d5398eb46997e9617a','Frozen private constructor archive pin')
    with tempfile.TemporaryDirectory() as tmp:
        with zipfile.ZipFile(io.BytesIO(raw)) as z:z.extractall(tmp)
        sys.path.insert(0,tmp);s=Store();today=dt.datetime.now(ZoneInfo('America/New_York')).date();fail=0
        for day in [str(today+dt.timedelta(days=i)) for i in range(8)]:
            root=f'projections/qa/{day}/'; mf=root+'staged-release.json'; primary,md=s.get(mf)
            manifests=[(primary,md,False)] if primary else []
            for k in s.keys(root+'supplements/'):
                if re.fullmatch(re.escape(root)+r'supplements/[a-z0-9-]+/staged-release\.json',k):
                    r,d=s.get(k);manifests.append((r,d,True))
            for r,d,supplement in manifests:
                try:
                    if json.loads(r).get('scope')!='OWNER_TIMEFORM_NATIVE_CORE_V1':continue
                    m=verify_manifest(r,d,day)
                    for mt in m['tracks']:
                        try:
                            if not reconcile(s,day,m,mt,supplement):fail+=1
                        except Exception as e:fail+=1;print('PICK_MENU_TRACK_HELD',day,mt['slug'],type(e).__name__,str(e)[:160],flush=True)
                except Exception as e:fail+=1;print('PICK_MENU_MANIFEST_HELD',day,str(e)[:160],flush=True)
        if fail:raise SystemExit(1)
if __name__=='__main__':main()
