"""One delivery check for the retained release; no racing-data searches."""
import os,json,hashlib,urllib.request,argparse,time
from scratch_release_inventory import live_catalog_has_track,prior_excluded_dfs_withdrawals
from pathlib import Path
import boto3
from pick_private_score_bridge import BUCKET
def need(v,m):
 if not v:raise RuntimeError(m)
def sha(b):return hashlib.sha256(b).hexdigest()
ap=argparse.ArgumentParser();ap.add_argument('--manifest',type=Path,default=Path('private-ingest/scratch-release/current.json'));ap.add_argument('--core-only',action='store_true');args=ap.parse_args()
a=json.loads(args.manifest.read_text());d,t=a['date'],a['slug'];core=args.core_only or a.get('release_lane')=='SCRATCH_CORE_ONLY_V1'
s=boto3.client('s3',region_name='auto',endpoint_url='https://'+os.environ['TRI_CLOUDFLARE_ACCOUNT_ID'].strip()+'.r2.cloudflarestorage.com',aws_access_key_id=os.environ['TRI_R2_ACCESS_KEY_ID'].strip(),aws_secret_access_key=os.environ['TRI_R2_SECRET_ACCESS_KEY'].strip())
def get(k):
 o=s.get_object(Bucket=BUCKET,Key=k);return o['Body'].read(),o
raw,o=get('production/scratch-release/'+d+'/'+t+('/core-receipts/' if core else '/receipts/')+a['raw_sha256']+'.json');r=json.loads(raw)
need(o['Metadata'].get('content_sha256')==sha(raw) and r['status']==('VERIFIED_SCRATCH_CORE_RELEASE' if core else 'VERIFIED_SCRATCH_RELEASE') and r['packet_sha256']==a['raw_sha256'],'Release receipt integrity')
keys={'projections/dashboard/'+d+'/'+t+'.json','projections/f4-ordered/'+d+'/'+t+'.json','projections/qa/'+d+'/final-fields/'+t+'.json','race-day-pulse/same-state/'+d+'/'+t+'.json'}
if not core:keys.update({'racing-intelligence/product-tabs/pick-tickets/'+d+'/'+t+'.json','production/supplements/'+d+'/'+t+'/pick-menu.json'})
need(set(r['objects'])==keys,'Exact release object scope')
for k in sorted(keys):
 b,m=get(k);need(sha(b)==r['objects'][k] and m['Metadata'].get('customer_publish_approved')=='true','Current revision changed '+k)
proof=json.loads(get('projections/qa/'+d+'/final-fields/'+t+'.json')[0])
expected={(x['race_number'],v['program'],v['horse'].casefold()) for x in proof['races'] for v in x['official'] if v['status']=='SCRATCHED'}
conditional=json.loads(get('projections/qa/'+d+'/conditional-roster/'+t+'.json')[0]) if d>='2026-12-09' else {}
expected-=prior_excluded_dfs_withdrawals(r['track'],conditional,json.loads(Path('public/fantasy/slate-'+d+'.json').read_text()))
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
f=verified_api('/api/fantasy-preview',lambda f:f.get('date')==d and f.get('complete') and f.get('scratchRevision',0)>=r['dfs_revision'])
print('LIVE_DFS_PREVIEW_PASS',flush=True)
p=verified_api('/api/race-day-pulse',lambda p:p.get('date')==d and p.get('status')=='ok')
def catalog_ok(v):
 items=v.get('products',[])
 if not core:return live_catalog_has_track(items,d,r['track'])
 products=items+[z for x in items for z in x.get('included_products',[])]
 return any(x.get('race_date')==d and x.get('category')=='Race Cards' and x.get('track')==r['track'] for x in products)
verified_api('/api/products',catalog_ok)
print('LIVE_RACE_CARD_CATALOG_PASS_PICK_PENDING' if core else 'LIVE_RACE_CARD_AND_PICK_CATALOG_PASS',t,flush=True)
print('LIVE_PULSE_TRACK_INSIGHTS',sum(x.get('track')==r['track'] for x in p.get('items',[])),flush=True)
print('CORE_STORAGE_AND_PUBLIC_DELIVERY_VERIFIED_PICK_PENDING' if core else 'CURRENT_TRACK_STORAGE_AND_PUBLIC_DELIVERY_VERIFIED',flush=True)

# Durable delivery checkpoint: completed work must not be repeated by later queues.
from botocore.exceptions import ClientError
from datetime import datetime,timezone
key='production/scratch-release/'+d+'/'+t+('/core-delivery-receipts/' if core else '/delivery-receipts/')+a['raw_sha256']+'.json'
status='VERIFIED_CORE_CUSTOMER_DELIVERY' if core else 'VERIFIED_CUSTOMER_DELIVERY'
delivery={'schema_version':1,'status':status,'date':d,'slug':t,'packet_sha256':a['raw_sha256'],'release_receipt_sha256':sha(raw),'dfs_revision':f['scratchRevision'],'pulse_insights':sum(x.get('track')==r['track'] for x in p.get('items',[])),'verified_at':datetime.now(timezone.utc).isoformat()}
body=json.dumps(delivery,separators=(',',':')).encode()
try:s.put_object(Bucket=BUCKET,Key=key,Body=body,ContentType='application/json',CacheControl='private,no-store',Metadata={'sha256':sha(body),'customer_publish_approved':'true'},IfNoneMatch='*')
except ClientError as e:
 if e.response['Error']['Code'] not in ('PreconditionFailed','412'):raise
 got,meta=get(key);prior=json.loads(got);need(meta['Metadata'].get('sha256')==sha(got) and prior['packet_sha256']==a['raw_sha256'] and prior['status']==status,'Existing delivery checkpoint differs')
got,meta=get(key);need(meta['Metadata'].get('sha256')==sha(got),'Delivery checkpoint readback')
print('DELIVERY_CHECKPOINT_SAVED',t,flush=True)

# Retry Oaklawn's verified ninth-scratch packet after correcting new-inventory assertions.
