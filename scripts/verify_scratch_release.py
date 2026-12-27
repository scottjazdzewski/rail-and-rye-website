"""One delivery check for the retained release; no racing-data searches."""
import os,json,hashlib,urllib.request,argparse,time
from scratch_release_inventory import live_catalog_has_track,prior_excluded_dfs_withdrawals,native_intake,release_object_keys
from pathlib import Path
import boto3
from pick_private_score_bridge import BUCKET
def need(v,m):
 if not v:raise RuntimeError(m)
def sha(b):return hashlib.sha256(b).hexdigest()
ap=argparse.ArgumentParser();ap.add_argument('--manifest',type=Path,default=Path('private-ingest/scratch-release/current.json'));args=ap.parse_args()
a=json.loads(args.manifest.read_text());d,t=a['date'],a['slug']
s=boto3.client('s3',region_name='auto',endpoint_url='https://'+os.environ['TRI_CLOUDFLARE_ACCOUNT_ID'].strip()+'.r2.cloudflarestorage.com',aws_access_key_id=os.environ['TRI_R2_ACCESS_KEY_ID'].strip(),aws_secret_access_key=os.environ['TRI_R2_SECRET_ACCESS_KEY'].strip())
def get(k):
 o=s.get_object(Bucket=BUCKET,Key=k);return o['Body'].read(),o
raw,o=get('production/scratch-release/'+d+'/'+t+'/receipts/'+a['raw_sha256']+'.json');r=json.loads(raw)
need(o['Metadata'].get('content_sha256')==sha(raw) and r['status']=='VERIFIED_SCRATCH_RELEASE' and r['packet_sha256']==a['raw_sha256'],'Release receipt integrity')
native=native_intake(a)
need(o['Metadata'].get('customer_publish_approved')=='true' and (r['date'],r['slug'])==(d,t),'Exact approved release receipt')
if native:
 need(r.get('results',{}).get('native_pick_revision') is True and r.get('notice_sha256')==a['notice_sha256'] and r['scratches']==a['minimum_scratches'],'Native registered release authority')
 latest,lm=get('production/scratch-release/'+d+'/'+t+'/latest.json')
 need(latest==raw and lm['Metadata'].get('customer_publish_approved')=='true' and lm['Metadata'].get('content_sha256')==sha(latest),'Native latest receipt binding')
keys=release_object_keys(d,t,native)
need(set(r['objects'])==keys,'Exact release object scope')
for k in sorted(keys):
 b,m=get(k);need(sha(b)==r['objects'][k] and m['Metadata'].get('customer_publish_approved')=='true','Current revision changed '+k)
 if native and k.startswith('pick-tickets/native-scratch-stage/'):
  stage=json.loads(b)
  need(stage['policy']=='OWNER_TIMEFORM_NATIVE_SCRATCH_PICK_V1' and stage['date']==d and stage['track']['slug']==t and stage['track']['source_card_sha256']==r['objects']['projections/dashboard/'+d+'/'+t+'.json'] and m['Metadata'].get('content_sha256')==sha(b),'Native Pick current reader binding')
proof=json.loads(get('projections/qa/'+d+'/final-fields/'+t+'.json')[0])
expected={(x['race_number'],v['program'],v['horse'].casefold()) for x in proof['races'] for v in x['official'] if v['status']=='SCRATCHED'}
conditional=json.loads(get('projections/qa/'+d+'/conditional-roster/'+t+'.json')[0]) if d>='2026-12-09' else {}
from scratch_release_inventory import dfs_supplement_excluded,frozen_dfs_slate,partition_dfs_notices
from native_supplement_scope import keys as supplement_keys
slate=frozen_dfs_slate(d,native)
dfs_missing=r.get('dfs_status')=='HELD_NO_FROZEN_SLATE'
if dfs_missing:need(native and r['dfs_revision'] is None and slate is None,'Invalid missing DFS disposition')
dfs_excluded=r.get('dfs_status')=='NOT_IN_FROZEN_SLATE'
dfs_partial=r.get('dfs_status')=='PARTIAL_FROZEN_ROSTER_EXCEPTIONS'
if dfs_partial:need(native and slate is not None,'Invalid DFS partial disposition')
if dfs_missing:
 print('DFS_NOT_PUBLISHED_MISSING_FROZEN_SLATE',t,flush=True)
elif dfs_excluded:
 stage,sm=get(supplement_keys(d,t)[0]);stage=json.loads(stage)
 need(native and r['dfs_revision'] is None and sm['Metadata'].get('customer_publish_approved')=='true' and stage['race_date']==d and [x['slug'] for x in stage['tracks']]==[t] and dfs_supplement_excluded(r['track'],slate,True),'Invalid DFS supplemental exclusion')
else:
 expected-=prior_excluded_dfs_withdrawals(r['track'],conditional,slate)
 if dfs_partial:
  eligible,held=partition_dfs_notices(slate,[{'track':r['track'],'race':rn,'program':pg,'horse':h} for rn,pg,h in sorted(expected)])
  order=lambda x:(x['race'],x['program'],x['reason'])
  need(held and sorted(held,key=order)==sorted(r['dfs_holds'],key=order),'DFS exceptions do not reconcile to certified roster')
  expected={(x['race'],x['program'],x['horse']) for x in eligible}
  need(r['dfs_revision'] is not None or not expected,'Missing DFS revision for eligible notices')
 if dfs_partial and r['dfs_revision'] is None:
  print('DFS_NO_ELIGIBLE_NOTICES_CORE_INDEPENDENT',t,flush=True)
 else:
  k='fantasy/scratches/'+d+'.json';b,m=get(k);v=json.loads(b);md=m['Metadata']
  def norm(x):return ''.join(c for c in x.casefold() if c.isalnum())
  # DFS uses the official source-slate track label. Preserve exact horse/program matching.
  track=norm(r['track'])
  aliases={track,track.removesuffix('downs')}
  if track=='mahoningvalley':aliases.add('mahoningvalleyracecourse')
  if track=='mahoningvalleyracecourse':aliases.add('mahoningvalley')
  if track in {'mountaineer','mountaineerpark','mountaineercasinoracetrackresort'}:aliases.update({'mountaineer','mountaineerpark','mountaineercasinoracetrackresort'})
  found={(x['race'],x['program'],x['horse'].casefold()) for x in v['notices'] if norm(x['track']) in aliases}
  need(expected==found and v['revision']>=r['dfs_revision'],'DFS roster/revision differs')
  # The first unified writer used content_sha256; repair metadata only when
  # the bytes match its known checksum and the canonical official scratch roster.
  if md.get('official_scratch_only')!='true' or md.get('sha256')!=sha(b):
   need(v['revision']==r['dfs_revision'] and md.get('content_sha256')==sha(b) and md.get('customer_publish_approved')=='true','Unverified DFS metadata; no repair')
   s.put_object(Bucket=BUCKET,Key=k,Body=b,ContentType='application/json',CacheControl='private,no-store',Metadata=md|{'official_scratch_only':'true','sha256':sha(b)},IfMatch=m['ETag'])
   bb,mm=get(k);need(bb==b and mm['Metadata']['sha256']==sha(b),'Metadata repair readback')
   print('DFS_METADATA_REPAIRED_WITHOUT_CHANGING_BYTES',flush=True)
def api(path):
 with urllib.request.urlopen(urllib.request.Request('https://railandryeracing.com'+path,headers={'User-Agent':'RailRyeReleaseQA/1','Cache-Control':'no-cache'}),timeout=20) as x:return json.load(x)
def verified_api(path,check):
 for i in range(3):
  try:
   result=api(path)
   if check(result):return result
   raise RuntimeError("Customer response not current")
  except Exception as e:
   print("DELIVERY_RETRY",path,i+1,type(e).__name__,flush=True)
   if i==2:raise
   time.sleep(3*(i+1))
if dfs_missing:
 f={'scratchRevision':None}
 print('DFS_HELD_CORE_DELIVERY_ONLY',t,flush=True)
elif dfs_partial and r['dfs_revision'] is None:
 f={'scratchRevision':None}
elif dfs_excluded:
 f={'scratchRevision':None}
 print('DFS_NOT_APPLICABLE_TO_FROZEN_SLATE',t,flush=True)
else:
 f=verified_api('/api/fantasy-preview',lambda f:f.get('date')==d and f.get('complete') and f.get('scratchRevision',0)>=r['dfs_revision'])
 print('LIVE_DFS_PREVIEW_PASS',flush=True)
p=verified_api('/api/race-day-pulse',lambda p:p.get('date')==d and p.get('status')=='ok')
verified_api('/api/products',lambda v:live_catalog_has_track(v.get('products',[]),d,r['track']))
print('LIVE_RACE_CARD_AND_PICK_CATALOG_PASS',t,flush=True)
print('LIVE_PULSE_TRACK_INSIGHTS',sum(x.get('track')==r['track'] for x in p.get('items',[])),flush=True)
print('CURRENT_TRACK_STORAGE_AND_PUBLIC_DELIVERY_VERIFIED',flush=True)

# Durable delivery checkpoint: completed work must not be repeated by later queues.
from botocore.exceptions import ClientError
from datetime import datetime,timezone
key='production/scratch-release/'+d+'/'+t+'/delivery-receipts/'+a['raw_sha256']+'.json'
delivery={'schema_version':1,'status':'VERIFIED_CUSTOMER_DELIVERY','date':d,'slug':t,'packet_sha256':a['raw_sha256'],'release_receipt_sha256':sha(raw),'dfs_revision':f['scratchRevision'],'pulse_insights':sum(x.get('track')==r['track'] for x in p.get('items',[])),'verified_at':datetime.now(timezone.utc).isoformat()}
if dfs_excluded:delivery['dfs_status']='NOT_IN_FROZEN_SLATE'
if dfs_missing:delivery['dfs_status']='HELD_NO_FROZEN_SLATE'
if dfs_partial:delivery['dfs_status']='PARTIAL_FROZEN_ROSTER_EXCEPTIONS';delivery['dfs_holds']=r['dfs_holds']
body=json.dumps(delivery,separators=(',',':')).encode()
try:s.put_object(Bucket=BUCKET,Key=key,Body=body,ContentType='application/json',CacheControl='private,no-store',Metadata={'sha256':sha(body),'customer_publish_approved':'true'},IfNoneMatch='*')
except ClientError as e:
 if e.response['Error']['Code'] not in ('PreconditionFailed','412'):raise
 got,meta=get(key);prior=json.loads(got);need(meta['Metadata'].get('sha256')==sha(got) and prior['packet_sha256']==a['raw_sha256'] and prior['status']=='VERIFIED_CUSTOMER_DELIVERY','Existing delivery checkpoint differs')
got,meta=get(key);need(meta['Metadata'].get('sha256')==sha(got),'Delivery checkpoint readback')
print('DELIVERY_CHECKPOINT_SAVED',t,flush=True)

# Retry Oaklawn's verified ninth-scratch packet after correcting new-inventory assertions.


