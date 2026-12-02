"""Owner-approved Dec 2 same-day CSF upgrade; no model, salary, or other product writes."""
import os,json,hashlib,subprocess,urllib.request,sys,time
from datetime import datetime,timezone
from zoneinfo import ZoneInfo
from concurrent.futures import ThreadPoolExecutor
import boto3
from botocore.exceptions import ClientError
D='2026-12-02';B='rail-and-rye-private-cards'
sha=lambda b:hashlib.sha256(b).hexdigest()
def need(v,m):
 if not v:raise RuntimeError(m)
def now():return datetime.now(timezone.utc)
def api(path):
 with urllib.request.urlopen(urllib.request.Request('https://railandryeracing.com'+path,headers={'Cache-Control':'no-cache','User-Agent':'RailRyeCSFRelease/1'}),timeout=15) as r:return json.load(r)
def main():
 need(now().astimezone(ZoneInfo('America/New_York')).date().isoformat()==D,'Same-day release expired')
 s=boto3.client('s3',endpoint_url='https://'+os.environ['TRI_CLOUDFLARE_ACCOUNT_ID'].strip()+'.r2.cloudflarestorage.com',region_name='auto',aws_access_key_id=os.environ['TRI_R2_ACCESS_KEY_ID'].strip(),aws_secret_access_key=os.environ['TRI_R2_SECRET_ACCESS_KEY'].strip())
 def get(k):
  try:
   o=s.get_object(Bucket=B,Key=k);return {'raw':o['Body'].read().decode(),'meta':o['Metadata'],'etag':o['ETag']}
  except ClientError as e:
   if e.response['Error']['Code'] in ('404','NoSuchKey','NotFound'):return None
   raise
 def put(k,v,prior=None):
  s.put_object(Bucket=B,Key=k,Body=v['raw'].encode(),Metadata=v['meta'],ContentType='application/json',CacheControl='private,no-store',**({'IfMatch':prior['etag']} if prior else {'IfNoneMatch':'*'}))
  a=get(k);need(a and a['raw']==v['raw'] and all(a['meta'].get(x)==y for x,y in v['meta'].items()),'Storage readback differs '+k)
 def immutable(k,v):
  a=get(k)
  if a:need(a['raw']==v['raw'] and all(a['meta'].get(x)==y for x,y in v['meta'].items()),'Immutable archive differs '+k)
  else:put(k,v)
 def keys(p):return [o['Key'] for page in s.get_paginator('list_objects_v2').paginate(Bucket=B,Prefix=p) for o in page.get('Contents',[]) if o['Key'].endswith('.json')]
 prefixes=['racing-intelligence/product-tabs/pick-tickets/','projections/dashboard/','projections/f4-ordered/','projections/qa/','pick-tickets/staging/','pick-tickets/construction-revisions/','pick-tickets/customer-revisions/','pick-tickets/certified-fields/']
 with ThreadPoolExecutor(max_workers=4) as pool:
  allkeys=sorted(set(k for batch in pool.map(keys,[p+D+'/' for p in prefixes]) for k in batch))
  objects={k:v for k,v in zip(allkeys,pool.map(get,allkeys)) if v}
 packet={'date':D,'now':now().isoformat().replace('+00:00','Z'),'objects':objects}
 run=subprocess.run(['node','scripts/build_pick_csf_same_day.mjs'],input=json.dumps(packet).encode(),capture_output=True)
 need(run.returncode==0,'CSF build rejected: '+run.stderr.decode(errors='replace')[-1200:])
 result=json.loads(run.stdout)
 for a in result['results']:print('CSF_PREFLIGHT',a['track'],a['state'],'eligible',a.get('eligible',0),'started',a.get('started',a.get('sequences',0)),'changed',a.get('changed',0),'flex',a.get('flex',0),flush=True)
 for a in result['holds']:print('CSF_HOLD',a['track'],a['reason'],flush=True)
 ready=[a for a in result['results'] if a['state']=='READY']
 print('CSF_PREFLIGHT_TOTAL',len(ready),'tracks',sum(a['eligible'] for a in ready),'eligible sequences',flush=True)
 if '--preview' in sys.argv:
  for a in ready:
   if a['track']!='Turfway Park':continue
   old=json.loads(objects[a['key']]['raw']);new=json.loads(a['proposed']['raw']);approval=json.loads(a['approval']['raw'])
   for i in approval['updated_indices']:
    b,c=old['sequences'][i],new['sequences'][i]
    if b['tickets'][0]['legs']!=c['tickets'][0]['legs']:
     print('CSF_CHECK_EXAMPLE',json.dumps({'name':c['name'],'start':c['start_race'],'end':c['end_race'],'old_cents':b['tickets'][0]['total_cents'],'new_cents':c['tickets'][0]['total_cents'],'old_hit':b['hit_rate_display'],'new_hit':c['hit_rate_display']}),flush=True)
     break
  return
 # Never write a revision that the actual deployed Worker cannot read.
 # During deployment, cached or mixed-edge health responses may briefly disagree.
 # Do not publish until consecutive fresh health checks confirm the new reader.
 matches=0
 for attempt in range(12):
  health=api('/api/health?csf_release_qa='+str(time.time_ns()))
  matches=matches+1 if health.get('pick_construction_revision')=='CSF-1.2-owner-2026-12-02' else 0
  if matches>=2:break
  if attempt<11:time.sleep(3)
 need(matches>=2,'Live CSF customer reader deployment not verified; no customer overwrite')
 print('CSF12_LIVE_READER_CONFIRMED',flush=True)
 catalog=api('/api/products')['products'];live=catalog+[v for x in catalog for v in x.get('included_products',[])]
 done=[];held=list(result['holds'])
 for a in ready:
  try:
   need(any(v.get('category')=='Pick Tickets' and v.get('race_date')==D and v.get('track')==a['track'] for v in live),'Track missing from live catalog')
   old=objects[a['key']];need(sha(old['raw'].encode())==a['priorHash'],'Parent hash')
   def verify_current():
    p=get(a['key']);c=get(a['sourceKey'])
    need(p and p['etag']==old['etag'] and p['raw']==old['raw'] and c and sha(c['raw'].encode())==a['sourceHash'],'Concurrent edition/source change')
    need(now().timestamp()*1000<a['cutoff_ms'],'Sequence cutoff elapsed')
   verify_current();immutable(a['parentKey'],old);immutable(a['approvalKey'],a['approval']);verify_current()
   put(a['key'],a['proposed'],old)
   done.append(a);print('CSF_PUBLISHED_READBACK',a['track'],a['eligible'],a['changed'],a['flex'],flush=True)
  except Exception as e:held.append({'track':a['track'],'reason':str(e)[:180]});print('CSF_RELEASE_HOLD',a['track'],str(e)[:180],flush=True)
 print('CSF_RELEASE_TOTAL',len(done),'tracks',sum(a['eligible'] for a in done),'eligible',sum(a['changed'] for a in done),'changed',sum(a['flex'] for a in done),'flex',len(held),'held tracks',flush=True)
 need(not held,'Some track releases held')
if __name__=='__main__':main()
