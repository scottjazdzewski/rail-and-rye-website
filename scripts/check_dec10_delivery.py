"""Read-only exact current delivery check. Never constructs or publishes a product."""
import hashlib,json,os,urllib.request,subprocess
from pathlib import Path
from datetime import datetime
from zoneinfo import ZoneInfo
from daily_release import Storage
from pick_private_score_bridge import BUCKET,REPO
from scratch_queue import select,intake_gaps,receipt_state
from botocore.exceptions import ClientError
D='2026-12-10'
def need(v,m):
 if not v:raise RuntimeError(m)
def sha(b):return hashlib.sha256(b).hexdigest()
need(os.environ['GITHUB_REPOSITORY']==REPO,'Repository authority')
need(datetime.now(ZoneInfo('America/New_York')).date().isoformat()==D,'Date scope')
s=Storage(False).client
def get(k):
 o=s.get_object(Bucket=BUCKET,Key=k);return o['Body'].read(),o['Metadata']
def maybe(k):
 try:return get(k)
 except ClientError as e:
  if e.response['Error']['Code'] in ('404','NoSuchKey','NotFound'):return None
  raise
root=Path('private-ingest/scratch-release')
rec=[(p,json.loads(p.read_text())) for p in (root/'queue'/D).glob('*.json')]
jobs=[json.loads(p.read_text()) for p in select(rec,D)]
ledger=json.loads((root/'expected'/f'{D}.json').read_text())
gaps=intake_gaps(D,jobs,ledger)
dfs,md=get('fantasy/scratches/'+D+'.json')
dv=json.loads(dfs)
need(md['sha256']==sha(dfs) and md['official_scratch_only']=='true','DFS checksum')
norm=lambda x:''.join(c for c in x.casefold() if c.isalnum())
for m in jobs:
 T=m['slug'];h=m['raw_sha256'];state=receipt_state(m,maybe,ledger['tracks'][T]['minimum_scratches'])
 need(state=='DELIVERED','Missing customer receipt '+T)
 base='production/scratch-release/'+D+'/'+T+'/'
 raw,meta=get(base+'latest.json');r=json.loads(raw)
 need(meta['content_sha256']==sha(raw) and r['packet_sha256']==h,'Latest release differs '+T)
 raw2,meta2=get(base+'delivery-receipts/'+h+'.json')
 need(json.loads(raw2)['release_receipt_sha256']==sha(raw),'Delivery receipt source differs '+T)
 objects={}
 for k,digest in r['objects'].items():
  b,md=get(k);need(sha(b)==digest and md.get('customer_publish_approved')=='true','Current product mismatch '+k)
  objects[k]=(b,md)
 ck='projections/dashboard/'+D+'/'+T+'.json';fk='projections/f4-ordered/'+D+'/'+T+'.json';qk='projections/qa/'+D+'/final-fields/'+T+'.json';pk='racing-intelligence/product-tabs/pick-tickets/'+D+'/'+T+'.json'
 b,md=objects[ck];card=json.loads(b);proof=json.loads(objects[qk][0]);picks=json.loads(objects[pk][0])
 need(sum(len(x['entries']) for x in card['races'])==r['runners'] and len(picks['sequences'])==r['results']['pick_sequences'],'Roster/Pick count')
 v=subprocess.run(['node','scripts/verify_pci_reader.mjs'],input=json.dumps({'raw':b.decode(),'meta':md,'ordered':objects[fk][0].decode(),'track':r['track'],'date':D}).encode(),capture_output=True)
 need(v.returncode==0 and json.loads(v.stdout)['rated']==r['runners'],'PCI customer reader '+T)
 expected={(x['race_number'],v['program'],norm(v['horse'])) for x in proof['races'] for v in x['official'] if v['status']=='SCRATCHED'}
 aliases={norm(r['track'])}
 if T=='mahoning-valley':aliases|={'mahoningvalley','mahoningvalleyracecourse'}
 found={(x['race'],x['program'],norm(x['horse'])) for x in dv['notices'] if norm(x['track']) in aliases}
 need(found==expected and dv['revision']>=r['dfs_revision'],'DFS official withdrawal parity '+T)
 print('CURRENT_DELIVERY_PASS',T,r['runners'],r['scratches'],len(picks['sequences']),json.loads(v.stdout)['rated'],flush=True)
# Existing morning-only research: exact current bytes, no changes.
for slug,field,count in [('target-list','targets',21),('longshot-radar','candidates',17)]:
 b,md=get('racing-intelligence/product-tabs/'+slug+'/'+D+'.json');ed=json.loads(b)
 need(md['content_sha256']==sha(b) and md['customer_publish_approved']=='true' and ed['race_date']==D and len(ed[field])==count,'Editorial edition mismatch '+slug)
 print('CURRENT_EDITORIAL_PASS',slug,count,ed['revision'],flush=True)
def api(path):
 with urllib.request.urlopen(urllib.request.Request('https://railandryeracing.com'+path,headers={'Cache-Control':'no-cache','User-Agent':'RailRyeReleaseQA/1'}),timeout=20) as resp:return json.load(resp)
f=api('/api/fantasy-preview');need(f.get('date')==D and f.get('complete') and f.get('scratchRevision',0)>=dv['revision'],'DFS preview')
p=api('/api/race-day-pulse');need(p.get('date')==D and p.get('status')=='ok','Pulse feed')
cat=api('/api/products')['products'];live=cat+[v for x in cat for v in x.get('included_products',[])]
for category in ['Target List','Longshot Radar']:
 need(any(x.get('race_date')==D and x.get('category')==category for x in live),'Missing catalog '+category)
print('CURRENT_PUBLIC_CATALOG_DFS_PULSE_PASS',dv['revision'],len(dv['notices']),flush=True)
print('EXPECTED_INTAKE_STATUS',json.dumps({'verified':len(jobs),'expected':len(ledger['tracks']),'unresolved':gaps}),flush=True)
