"""Current-day owner-authorized Pick-only publication using existing R2 binding.
No scoring, no changes to Race Cards, source evidence, DFS, Pulse, or other products.
"""
import os,json,hashlib,re,subprocess,sys,time,urllib.request
from pathlib import Path
from datetime import datetime,timezone,timedelta
from zoneinfo import ZoneInfo
from botocore.exceptions import ClientError
from daily_release import Storage,open_sealed
from pick_private_score_bridge import REPO,BUCKET
from scratch_release_inventory import load_track_inventory,publish_verified_updates

def need(v,m):
    if not v:raise RuntimeError(m)
def sha(b):return hashlib.sha256(b).hexdigest()
def compact(x):return json.dumps(x,separators=(',',':'),ensure_ascii=False,allow_nan=False).encode()
need(os.environ.get('GITHUB_REPOSITORY')==REPO and os.environ.get('GITHUB_REF')=='refs/heads/main','Authority')
a=json.loads(Path('private-ingest/pick-family/revision-request.json').read_text());D=a['date'];tz=ZoneInfo('America/New_York')
need(datetime.now(tz).date().isoformat()==D and re.fullmatch(r'private-ingest/pick-family/[a-f0-9]{12}\.enc',a['path']),'Current date and path')
p=open_sealed(Path(a['path']).read_bytes().strip(),a['cipher_sha256'],a['raw_sha256'],2000000)
COMPETITIVE='RR-PICK-COMPETITIVE-OWNER-REVIEW-V1'
competitive=p.get('policy')==COMPETITIVE
need(p['schema_version']==1 and p['date']==D and p['policy'] in ('RR-PICK-FAMILY-REVIEW-V1',COMPETITIVE) and p['scope']=='OWNER_AUTHORIZED_UNSTARTED_PICK_ONLY' and [x['slug'] for x in p['tracks']]==a['tracks'] and len(set(a['tracks']))==len(a['tracks']) and sum(len(x['updated_indices']) for x in p['tracks'])==a['changes'],'Private packet authority')
morning=p.get('stage_sha256') is not None
if morning:
    need(re.fullmatch(r'[a-f0-9]{64}',p['stage_sha256']) and p['stage_sha256']==a.get('stage_sha256'),'Exact morning stage authority')
else:need('stage_sha256' not in a,'Unexpected morning authority')
if competitive:
    need(morning and a.get('policy')==COMPETITIVE and isinstance(a.get('competitive_pins'),dict) and set(a['competitive_pins'])==set(a['tracks']),'Explicit independent competitive release control')
    for t in p['tracks']:
        pins=a['competitive_pins'][t['slug']];need(isinstance(pins,dict) and pins.get('parent_sha256')==t.get('parent_sha256') and pins.get('source_card_sha256')==t.get('canonical_sha256') and all(re.fullmatch(r'[a-f0-9]{64}',pins.get(k,'')) for k in ('candidate_sha256','source_expectation_sha256','private_audit_sha256','audit_file_sha256','policy_sha256','parent_sha256','source_card_sha256')),'Competitive independent pins')
        need(t.get('review',{}).get('kind')==COMPETITIVE and isinstance(t.get('audit_raw'),str),'Competitive sealed review required')
else:need('competitive_pins' not in a and all(t.get('review',{}).get('kind')!=COMPETITIVE for t in p['tracks']),'Unexpected competitive review')
balance=any(t.get('review',{}).get('balance_review') for t in p['tracks'])
# Wait only for the actual deployed reader to recognize this version. No writes before confirmation.
for attempt in range(18):
    try:
        req=urllib.request.Request('https://railandryeracing.com/api/health?qa=family-'+str(attempt),headers={'Cache-Control':'no-cache','User-Agent':'RailRyeFamilyQA/1'})
        with urllib.request.urlopen(req,timeout=8) as res:health=json.load(res)
        if health.get('pick_family_review')=='RR-PICK-FAMILY-REVIEW-V1' and (not balance or health.get('pick_long_balance')=='RR-PICK-LONG-BALANCE-V1') and (not competitive or health.get('pick_competitive_review')==COMPETITIVE):break
    except Exception:pass
    time.sleep(5)
else:raise RuntimeError('Deployed family receiver not confirmed; no product writes')
print('FAMILY_DEPLOYED_READER_PASS',flush=True)
s=Storage(False).client

def get(k):
    try:o=s.get_object(Bucket=BUCKET,Key=k);return {'raw':o['Body'].read().decode(),'meta':o['Metadata'],'etag':o['ETag']}
    except ClientError as e:
        if e.response['Error']['Code'] in ('404','NoSuchKey','NotFound'):return None
        raise

def verify(k,v,revision=None):
    x=get(k);need(x and x['raw']==v['raw'] and all(x['meta'].get(a)==b for a,b in v['meta'].items()) and (revision is None or x['etag']==revision),'Readback '+k);return x

def write(k,v,prior):
    response=s.put_object(Bucket=BUCKET,Key=k,Body=v['raw'].encode(),Metadata=v['meta'],ContentType='application/json',CacheControl='private,no-store',**({'IfMatch':prior['etag']} if prior else {'IfNoneMatch':'*'}));return response['ETag']

def rollback(k,prior,revision):
    if prior:verify(k,prior,write(k,prior,{'etag':revision}))
    else:s.delete_object(Bucket=BUCKET,Key=k,IfMatch=revision)

def immutable(k,v):
    old=get(k)
    if old:verify(k,v)
    else:verify(k,v,write(k,v,None))

def node(t,objects,stamp):
    r=subprocess.run(['node','scripts/publish_pick_family_revision.mjs'],input=compact({'date':D,'track':t,'objects':objects,'stamp':stamp,'packetHash':a['raw_sha256']}),capture_output=True)
    need(r.returncode==0,'Customer family gate '+r.stderr.decode(errors='replace')[-900:]);return json.loads(r.stdout)

fail=[];changed=0;closed=0
for t in p['tracks']:
    T=t['slug'];need(re.fullmatch(r'[a-z0-9-]+',T),'Track identity');suffix=D+'/'+T+'.json';pk='racing-intelligence/product-tabs/pick-tickets/'+suffix;mk='production/supplements/'+D+'/'+T+'/pick-menu.json';ck='projections/dashboard/'+suffix;fk='projections/f4-ordered/'+suffix;qk='projections/qa/'+D+'/final-fields/'+T+'.json'
    try:
        objects={k:v for k,v in load_track_inventory(get,D,T).items() if v};objects[mk]=get(mk);old=objects[pk];oldpick=json.loads(old['raw'])
        if old['meta'].get('private_output_sha256')==a['raw_sha256'] and old['meta'].get('csf_revision_authority')==(COMPETITIVE if competitive else 'RR-PICK-FAMILY-OWNER-REVIEW-V1'):
            print('FAMILY_ALREADY_RELEASED',T,flush=True);continue
        if morning:
            sk='pick-tickets/staging/'+D+'/revision-0001.json'
            st=objects.get(sk)
            need(st and st['meta'].get('stage_only')=='true' and st['meta'].get('sha256')==p['stage_sha256']==sha(st['raw'].encode()),'Approved immutable morning stage differs')
            need(oldpick['status']=='initial_current' and oldpick['revision']==1 and old['meta'].get('initial_stage_sha256')==p['stage_sha256'] and qk not in objects,'Morning parent changed; use current scratch-family review instead')
            if competitive:
                need(t['parent_sha256']==sha(old['raw'].encode()),'Actual competitive parent changed; do not overwrite pin')
                t={**t,'stage_sha256':p['stage_sha256'],'approved_competitive_pins':a['competitive_pins'][T]}
            else:t={**t,'stage_sha256':p['stage_sha256'],'parent_sha256':sha(old['raw'].encode())}
        need(sha(old['raw'].encode())==t['parent_sha256'],'Issued Pick changed')
        def open_window():
            now=datetime.now(tz)+timedelta(minutes=2)
            return all(datetime.strptime(D+' '+oldpick['post_times_by_race'][str(oldpick['sequences'][i]['start_race'])],'%Y-%m-%d %I:%M %p ET').replace(tzinfo=tz)>now for i in t['updated_indices'])
        if not open_window():print('FAMILY_STARTED_OR_IMMINENT_PRESERVED',T,flush=True);closed+=1;continue
        stamp=datetime.now(timezone.utc).isoformat().replace('+00:00','Z');r=node(t,objects,stamp);u=r['updates']
        mutable={pk,mk} if not morning or objects.get(mk) else {pk}
        need(set(k for k in u if k in (pk,mk))==mutable and len(u)==len(mutable)+2 and r['changed']==len(t['updated_indices']),'Exact Pick-only write scope')
        def etag(v):return v['etag'] if v else None
        protected=(ck,fk,qk,pk,mk)+((sk,'projections/qa/'+D+'/staged-release.json') if morning else ())
        for k in protected:need(etag(get(k))==etag(objects.get(k)),'Concurrent source or ticket change')
        print('FAMILY_EXACT_PARENT_AND_LABEL_PREFLIGHT_PASS',T,r['changed'],flush=True)
        if not open_window():print('FAMILY_STARTED_OR_IMMINENT_PRESERVED',T,flush=True);closed+=1;continue
        for k,v in u.items():
            if k not in mutable:immutable(k,v)
        if not open_window():print('FAMILY_STARTED_OR_IMMINENT_PRESERVED',T,flush=True);closed+=1;continue
        # Both mutable objects are conditional writes with verified rollback on failure.
        owned={}
        def tracked_write(k,v,prior):
            revision=write(k,v,prior);owned[k]=revision;return revision
        publish_verified_updates({k:u[k] for k in (pk,mk) if k in mutable},objects,tracked_write,verify,rollback)
        try:
            for k in protected:
                if k not in mutable:need(etag(get(k))==etag(objects.get(k)),'Canonical source changed during publication')
            for k,v in u.items():verify(k,v)
        except Exception:
            for k in (mk,pk):
                if k in owned:rollback(k,objects[k],owned[k])
            raise
        changed+=r['changed'];print('FAMILY_PICK_CUSTOMER_READBACK_PASS',T,r['revision'],r['sequences'],r['changed'],r['customer_sha256'],flush=True)
    except Exception as e:
        fail.append(T);print('FAMILY_PICK_HELD',T,type(e).__name__,str(e)[:500],flush=True)
print('FAMILY_PICK_PUBLICATION_SUMMARY',changed,'changed',closed,'closed tracks preserved',len(fail),'held',flush=True)
if fail:raise SystemExit('Held tracks: '+','.join(fail))
