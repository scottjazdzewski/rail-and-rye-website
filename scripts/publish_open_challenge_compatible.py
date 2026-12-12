"""Owner-authorized same-day full-menu construction correction. No model or other product writes."""
import os,sys,json,hashlib,subprocess,time,urllib.request,re,copy
from datetime import datetime,timezone,timedelta
from zoneinfo import ZoneInfo
from concurrent.futures import ThreadPoolExecutor
from daily_release import Storage
from pick_private_score_bridge import BUCKET,REPO
from scratch_release_inventory import publish_verified_updates,same_object
from rr_pick_construction_challenge import inspect_sequence
from botocore.exceptions import ClientError
D=sys.argv[1];assert D==datetime.now(ZoneInfo('America/New_York')).date().isoformat()
assert os.environ['GITHUB_REPOSITORY']==REPO and os.environ['GITHUB_REF']=='refs/heads/main'
sha=lambda b:hashlib.sha256(b).hexdigest()
C=lambda x:json.dumps(x,separators=(',',':'),ensure_ascii=False,allow_nan=False).encode()
def need(v,m):
 if not v:raise RuntimeError(m)
s=Storage(False).client
def get(k):
 try:
  o=s.get_object(Bucket=BUCKET,Key=k);return {'raw':o['Body'].read().decode(),'meta':o['Metadata'],'etag':o['ETag']}
 except ClientError as e:
  if e.response['Error']['Code'] in ('404','NoSuchKey','NotFound'):return None
  raise
def verify(k,v,revision=None):
 a=get(k);need(a and a['raw']==v['raw'] and all(a['meta'].get(x)==y for x,y in v['meta'].items()) and (revision is None or a['etag']==revision),'Readback '+k)
 return a
def write(k,v,prior):
 return s.put_object(Bucket=BUCKET,Key=k,Body=v['raw'].encode(),Metadata=v['meta'],ContentType='application/json',CacheControl='private,no-store',**({'IfMatch':prior['etag']} if prior else {'IfNoneMatch':'*'}))['ETag']
def rollback(k,prior,revision):
 if prior:verify(k,prior,write(k,prior,{'etag':revision}))
 else:s.delete_object(Bucket=BUCKET,Key=k,IfMatch=revision)
def immutable(k,v):
 old=get(k)
 if old:verify(k,v)
 else:verify(k,v,write(k,v,None))
def listkeys(prefix):
 for page in s.get_paginator('list_objects_v2').paginate(Bucket=BUCKET,Prefix=prefix):
  for o in page.get('Contents',[]):
   if o['Key'].endswith('.json'):yield o['Key']
def inspect(q):
 rr=q.get('leg_races') or list(range(q['start_race'],q['end_race']+1))
 if rr==list(range(q['start_race'],q['end_race']+1)):return inspect_sequence(q)
 v=copy.deepcopy(q);v['start_race']=1;v['end_race']=len(rr);v['review_probabilities']={str(i):q['review_probabilities'][str(r)] for i,r in enumerate(rr,1)}
 for i,f in enumerate(v['race_fields'],1):f['race_number']=i
 for i,l in enumerate(v['tickets'][0]['legs'],1):l['race_number']=i
 return inspect_sequence(v)
def verify_independent(old,review):
 need(len(old['sequences'])==len(review),'review inventory')
 for q,r in zip(old['sequences'],review):
  a=inspect(q);need(a['rectangles_checked']==r['fixedChecked'],'independent fixed-mask enumeration differs')
  for x,y in [(a['current'],r['before']),(a['dominating_candidate'],r['fixedBest']),(a['balanced_candidate'],r['fixedBalanced'])]:
   need((x is None)==(y is None),'independent candidate existence')
   if x is not None:need(abs(x['hit']-y['hit'])<1e-8 and x['combinations']==y['combinations'],'independent candidate arithmetic')
# Do not write a new customer format until the website reports the exact deployed reader.
for i in range(20):
 try:
  req=urllib.request.Request('https://railandryeracing.com/api/health?qa=challenge-'+str(time.time_ns()),headers={'Cache-Control':'no-cache','User-Agent':'RailRyeFamilyQA/1'})
  with urllib.request.urlopen(req,timeout=8) as res:h=json.load(res)
  if i==0:print('CHALLENGE_LIVE_READER_MARKERS',{k:h.get(k) for k in ('status','pick_family_review','pick_open_construction_challenge','storage','database')},flush=True)
  if h.get('pick_family_review')=='RR-PICK-FAMILY-REVIEW-V1' and h.get('storage')=='connected' and h.get('database')=='bound':break
 except Exception as e:print('CHALLENGE_HEALTH_RETRY',i,type(e).__name__,str(e)[:140],flush=True)
 time.sleep(5)
else:raise RuntimeError('Existing compatible customer reader unavailable; no ticket writes')
print('CHALLENGE_DEPLOYED_READER_PASS',flush=True)
pk='racing-intelligence/product-tabs/pick-tickets/'+D+'/';sk='pick-tickets/staging/'+D+'/revision-0001.json';man='projections/qa/'+D+'/staged-release.json'
stage=get(sk);manifest=get(man);need(stage and manifest,'Approved original stage')
expected={re.sub('[^a-z0-9]+','-',r['card']['track'].lower()).strip('-') for r in json.loads(stage['raw'])['tracks']}
extras={k.split('/')[-1][:-5]:k for k in listkeys('pick-tickets/staging/'+D+'/supplements/')}
live={k[len(pk):-5]:k for k in listkeys(pk)}
need(expected|set(extras)<=set(live),'Missing staged customer track')
if D=='2026-12-11':need('oaklawn-park' in live and len(live)==13,'Friday full-slate inventory')
def run(item):
 T,key=item;suffix=D+'/'+T+'.json';ck='projections/dashboard/'+suffix;fk='projections/f4-ordered/'+suffix;qk='projections/qa/'+D+'/final-fields/'+T+'.json';mk='production/supplements/'+D+'/'+T+'/pick-menu.json'
 keys=[key,ck,fk,qk,mk]
 if T in extras:keys.append(extras[T])
 with ThreadPoolExecutor(max_workers=5) as pool:objects=dict(zip(keys,pool.map(get,keys)))
 objects[sk]=stage;objects[man]=manifest
 old=objects[key];need(old,'Issued parent');oldcard=json.loads(old['raw'])
 if old['meta'].get('csf_version')=='RR-PICK-CONSTRUCTION-CHALLENGE-V2-OPEN':
  print('CHALLENGE_ALREADY_RELEASED',T,len(oldcard['sequences']),flush=True);return {'track':T,'sequences':len(oldcard['sequences']),'changed':0,'already':True}
 stamp=datetime.now(timezone.utc).isoformat(timespec='milliseconds').replace('+00:00','Z')
 p=subprocess.run(['node','scripts/publish_open_challenge_compatible.mjs'],input=C({'date':D,'slug':T,'objects':{k:v for k,v in objects.items() if v},'stamp':stamp}),capture_output=True)
 need(p.returncode==0,p.stderr.decode(errors='replace')[-1600:]);r=json.loads(p.stdout);verify_independent(oldcard,r['review'])
 u=r['updates'];mutable={key,mk}&set(u)
 need((not r['changed'] and not u) or (key in mutable and len(u)==len(mutable)+2),'Pick-only write scope')
 receipt={'date':D,'track':T,'published_at':stamp,'parent_sha256':sha(old['raw'].encode()),'result':{k:v for k,v in r.items() if k!='updates'}}
 auditkey='pick-tickets/construction-audits/'+D+'/challenge-'+os.environ['GITHUB_RUN_ID']+'/'+T+'.json'
 ar=C(receipt);immutable(auditkey,{'raw':ar.decode(),'meta':{'sha256':sha(ar),'audit_only':'true'}})
 if r['changed']:
  def open_window():
   tz=ZoneInfo('America/New_York');now=datetime.now(tz)+timedelta(minutes=2)
   return all(datetime.strptime(D+' '+oldcard['post_times_by_race'][str(oldcard['sequences'][i]['start_race'])],'%Y-%m-%d %I:%M %p ET').replace(tzinfo=tz)>now for i in r['updated_indices'])
  need(open_window(),'A revised sequence started or became imminent; rebuild from unchanged parent')
  def etag(o):return o['etag'] if o else None
  for k in [*keys,sk,man]:need(etag(get(k))==etag(objects.get(k)),'Concurrent source/issued revision '+k)
  for k,v in u.items():
   if k not in mutable:immutable(k,v)
  need(open_window(),'A revised sequence started or became imminent before write')
  owned={}
  def tracked(k,v,prior):
   e=write(k,v,prior);owned[k]=e;return e
  publish_verified_updates({k:u[k] for k in (key,mk) if k in mutable},objects,tracked,verify,rollback)
  try:
   for k in [*keys,sk,man]:
    if k not in mutable:need(etag(get(k))==etag(objects.get(k)),'Source changed during publish '+k)
   for k,v in u.items():verify(k,v)
  except Exception:
   for k in (mk,key):
    if k in owned:rollback(k,objects.get(k),owned[k])
   raise
 changes=[v for v in r['metrics'] if v['before']!=v['after'] or v['status_before']!=v['status_after']]
 floor_holds=[v for v in r['metrics'] if v['open'] and v['coverage_floor_review']['disposition']=='HOLD_NO_DEFENSIBLE_COMPLIANT_REFERENCE']
 if floor_holds:print('OPEN_LONG_COVERAGE_HOLDS',T,len(floor_holds),flush=True)
 print('CHALLENGE_CUSTOMER_READBACK_PASS',T,r['sequences'],r['changed'],'revision',r['revision'],flush=True)
 for m in changes:print('CHALLENGE_CHANGE',T,json.dumps(m,separators=(',',':')),flush=True)
 return {'track':T,'sequences':r['sequences'],'changed':r['changed'],'retained':r['sequences']-r['changed'],'label_changes':sum(m['status_before']!=m['status_after'] for m in changes),'retrospective_changed':sum(m['retrospective'] for m in changes),'audit_sha256':sha(ar),'floor_holds':len(floor_holds),'started_preserved':sum(not v['open'] for v in r['metrics'])}
results=[];holds=[]
# Bounded parallelism, per-track CAS and isolated rollback; no slate-wide rewrite.
with ThreadPoolExecutor(max_workers=3) as pool:
 from concurrent.futures import as_completed
 futures={pool.submit(run,it):it[0] for it in sorted(live.items()) if os.environ.get('RR_CLOSE_COVERAGE_HOLDS')!='1' or it[0] in ('remington-park','turfway-park')}
 for future in as_completed(futures):
  T=futures[future]
  try:results.append(future.result())
  except Exception as e:holds.append(T);print('CHALLENGE_TRACK_HOLD',T,str(e)[:600],flush=True)
print('CHALLENGE_PUBLICATION_SUMMARY',json.dumps({'tracks':len(results),'reviewed':sum(r['sequences'] for r in results),'corrected':sum(r['changed'] for r in results),'retained':sum(r.get('retained',0) for r in results),'classification_changes':sum(r.get('label_changes',0) for r in results),'retrospective_changed':sum(r.get('retrospective_changed',0) for r in results),'holds':holds,'floor_holds':sum(r.get('floor_holds',0) for r in results),'started_preserved':sum(r.get('started_preserved',0) for r in results)}),flush=True)
# Verify public customer product catalog after the actual stored revisions.
for i in range(8):
 try:
  with urllib.request.urlopen(urllib.request.Request('https://railandryeracing.com/api/products',headers={'User-Agent':'RailRyeFamilyQA/1','Cache-Control':'no-cache'}),timeout=15) as res:data=json.load(res)
  items=data.get('products',[]);items=items+[v for x in items for v in x.get('included_products',[])]
  tracks={re.sub('[^a-z0-9]+','-',v.get('track','').lower()).strip('-') for v in items if v.get('category')=='Pick Tickets' and v.get('race_date')==D}
  if set(live)<=tracks:print('CHALLENGE_LIVE_CATALOG_PASS',len(live),flush=True);break
 except Exception as e:print('CATALOG_RETRY',type(e).__name__,flush=True)
 time.sleep(4)
else:holds.append('PUBLIC_CATALOG')
if holds:raise RuntimeError('Unresolved '+','.join(holds))
