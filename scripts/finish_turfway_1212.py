import os,json,hashlib,urllib.request,time,re
from datetime import datetime,timezone
import boto3
from botocore.exceptions import ClientError
D='2026-12-12'
assert os.environ['GITHUB_REPOSITORY']=='scottjazdzewski/rail-and-rye-website' and os.environ['GITHUB_REF']=='refs/heads/main'
s=boto3.client('s3',region_name='auto',endpoint_url='https://'+os.environ['TRI_CLOUDFLARE_ACCOUNT_ID'].strip()+'.r2.cloudflarestorage.com',aws_access_key_id=os.environ['TRI_R2_ACCESS_KEY_ID'].strip(),aws_secret_access_key=os.environ['TRI_R2_SECRET_ACCESS_KEY'].strip())
B='rail-and-rye-private-cards'
sha=lambda b:hashlib.sha256(b).hexdigest()
def need(v,m):
 if not v:raise RuntimeError(m)
def get(k,optional=False):
 try:
  o=s.get_object(Bucket=B,Key=k);return {'raw':o['Body'].read(),'meta':o['Metadata'],'etag':o['ETag']}
 except ClientError as e:
  if optional and e.response['Error']['Code'] in ('404','NoSuchKey','NotFound'):return None
  raise
def write(k,v,old):
 s.put_object(Bucket=B,Key=k,Body=v['raw'],Metadata=v['meta'],ContentType='application/json',CacheControl='private,no-store',IfMatch=old['etag'])
 a=get(k);need(a['raw']==v['raw'] and a['meta']==v['meta'],'Readback '+k)
 return a
def slug(v):return re.sub('[^a-z0-9]+','-',v.lower()).strip('-')
def catalog():
 for n in range(4):
  try:
   req=urllib.request.Request('https://railandryeracing.com/api/products?qa='+str(time.time_ns()),headers={'User-Agent':'RailRyeReleaseQA/1','Cache-Control':'no-cache'})
   with urllib.request.urlopen(req,timeout=20) as f:v=json.load(f)
   items=v.get('products',[]);items=items+[y for x in items for y in x.get('included_products',[])]
   r={slug(x.get('track','')) for x in items if x.get('race_date')==D and x.get('category')=='Race Cards'}
   p={slug(x.get('track','')) for x in items if x.get('race_date')==D and x.get('category')=='Pick Tickets'}
   need(expected<=r,'Race card catalog incomplete; no rollback based on invalid response')
   return p
  except Exception as e:print('CATALOG_RETRY',type(e).__name__,str(e)[:160],flush=True);time.sleep(2)
 raise RuntimeError('No trustworthy catalog response')
prefix='racing-intelligence/product-tabs/pick-tickets/'+D+'/'
expected={'belmont-park','charles-town','delta-downs','fair-grounds','gulfstream-park','laurel-park','los-alamitos-race-course','oaklawn-park','remington-park','tampa-bay-downs','turf-paradise','turfway-park','woodbine'}
# Reapply exactly the prior privately replayed and archived editions, never regenerate them.
import subprocess
for n in range(30):
 try:
  req=urllib.request.Request('https://railandryeracing.com/api/health?qa='+str(time.time_ns()),headers={'User-Agent':'RailRyeReleaseQA/1','Cache-Control':'no-cache'})
  with urllib.request.urlopen(req,timeout=10) as f:health=json.load(f)
  if health.get('pick_display_delivery')=='RR-PICK-DISPLAY-DELIVERY-V1' and health.get('pick_parity_reader')=='VERSION_BOUND_V1':break
 except Exception as e:print('READER_RETRY',type(e).__name__,flush=True)
 time.sleep(5)
else:raise RuntimeError('New bounded delivery reader not live; no writes')
need(expected<=catalog(),'Preflight full catalog')
targets=['turfway-park']
failed=[]
for t in targets:
 pk=prefix+t+'.json';mk='production/supplements/'+D+'/'+t+'/pick-menu.json'
 old=get(pk);c=json.loads(old['raw']);rev=c['revision']+1
 key='pick-tickets/construction-revisions/'+D+'/'+t+'/rrpick-challenge-v1-r'+str(rev).zfill(5)+'.json'
 approval=get(key);v=json.loads(approval['raw'])
 need(v['policy']=='RR-PICK-CONSTRUCTION-CHALLENGE-V3-DISPLAY' and v['parent_sha256']==sha(old['raw']) and v['date']==D,'Approved parent mismatch '+t)
 archive='pick-tickets/customer-revisions/'+D+'/'+t+'/availability-recovery-r'+str(rev).zfill(5)+'-'+v['customer_sha256']+'.json'
 new=get(archive);nc=json.loads(new['raw']);md=new['meta']
 need(sha(new['raw'])==v['customer_sha256'] and md['csf_approval_sha256']==sha(approval['raw']) and md['customer_publish_approved']=='true' and nc['source_input_sha256']==c['source_input_sha256'],'Archive binding '+t)
 canonical=get('projections/dashboard/'+D+'/'+t+'.json')
 need(sha(canonical['raw'])==c['source_input_sha256'],'Canonical source changed '+t)
 # Full independent constructor replay and bounded delivery check BEFORE any write.
 p=subprocess.run(['node','--input-type=module','-e',"import fs from 'node:fs';import {verifyChallengeRevision,verifyDisplayDelivery} from './src/pick-construction-challenge.js';import {verifyCsfRevisionShape} from './src/pick-csf-revision.js';const {p,c,a}=JSON.parse(fs.readFileSync(0,'utf8'));verifyCsfRevisionShape(p,c,a);verifyChallengeRevision(p,c,a);verifyDisplayDelivery(p,c,a);"],input=json.dumps({'p':c,'c':nc,'a':v}).encode(),capture_output=True)
 need(p.returncode==0,'Private replay '+t+' '+p.stderr.decode()[-400:])
 menu=get(mk,True)
 if menu:
  m=json.loads(menu['raw']);need(m['customer_sha256']==sha(old['raw']) and m['dashboard_sha256']==c['source_input_sha256'],'Menu parent '+t)
  m['customer_sha256']=sha(new['raw']);mr=json.dumps(m,separators=(',',':'),ensure_ascii=False).encode();newmenu={'raw':mr,'meta':menu['meta']|{'sha256':sha(mr)}}
 for attempt in range(3):
  written=None;wm=None
  try:
   need(expected<=catalog(),'Preflight all tracks '+t)
   written=write(pk,new,old)
   if menu:wm=write(mk,newmenu,menu)
   need(expected<=catalog(),'Live catalog missing track after '+t)
   need(expected<=catalog(),'Second live catalog failed after '+t)
   print('REAPPLIED_AND_LIVE_VERIFIED',t,nc['revision'],len(v['updated_indices']),flush=True);break
  except Exception as e:
   if wm:write(mk,menu,wm)
   if written:write(pk,old,written)
   old=get(pk);menu=get(mk,True)
   print('RETRY_ROLLBACK',t,attempt+1,str(e)[:200],flush=True)
   if attempt==2:failed.append(t)
final=catalog();need(expected<=final,'Final missing catalog')
# Confirm all 164 issued sequences and all nonsingle long legs satisfy exact floor.
count=0;below=[]
for t in sorted(expected):
 a=get(prefix+t+'.json');c=json.loads(a['raw']);need(a['meta'].get('customer_publish_approved')=='true','Approval '+t)
 for q in c['sequences']:
  count+=1
  legs=q['tickets'][0]['legs']
  if len(legs)>=5 and any(len(l['programs'])>1 and sum(q['review_probabilities'][str(l['race_number'])][p] for p in l['programs'])<50-1e-7 for l in legs):below.append((t,q['name'],q['start_race']))
 print('FINAL_APPROVED_TRACK',t,c['revision'],len(c['sequences']),flush=True)
print('FINAL_LIVE_TRACKS',len(final&expected),'SEQUENCES',count,'BELOW_FLOOR',below,'FAILED',failed,flush=True)
need(count==164 and not below and not failed,'Full slate not completed')
print('ALL_13_CORRECTED_TICKET_EDITIONS_LIVE',flush=True)
