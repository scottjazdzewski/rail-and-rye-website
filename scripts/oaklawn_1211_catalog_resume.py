"""Resume verified Oaklawn storage release; never rewrite scored objects or frozen DFS salaries."""
import os,json,hashlib,time,urllib.request
from datetime import datetime
from zoneinfo import ZoneInfo
from daily_release import Storage
from pick_private_score_bridge import REPO,BUCKET
D='2026-12-11';T='oaklawn-park';N='Oaklawn Park'
assert os.environ['GITHUB_REPOSITORY']==REPO and os.environ['GITHUB_REF']=='refs/heads/main'
assert datetime.now(ZoneInfo('America/New_York')).date().isoformat()==D
s=Storage(False).client
root='production/supplements/'+D+'/'+T+'/'
def get(k):
 o=s.get_object(Bucket=BUCKET,Key=k)
 return o['Body'].read(),o['Metadata']
raw,md=get(root+'catalog-intake.json');r=json.loads(raw)
assert md.get('customer_publish_approved')=='true' and md.get('sha256')==hashlib.sha256(raw).hexdigest()
assert r['status']=='VERIFIED_SUPPLEMENT_STORAGE' and r['race_date']==D and r['track']==N and r['sequences']==15
for k,h in r['objects'].items():
 b,m=get(k);assert m.get('customer_publish_approved')=='true' and hashlib.sha256(b).hexdigest()==h,k
print('OAKLAWN_EXACT_STORAGE_READBACK_PASS',len(r['objects']),flush=True)
# Oaklawn was absent from the immutable original fantasy slate; no fictitious
# salaries or scratch overlays for nonexistent frozen runner IDs.
slate=json.load(open('public/fantasy/slate-'+D+'.json'))
assert not any('oaklawn' in x['track'].lower() for x in slate['races'])
print('OAKLAWN_DFS_NOT_IN_FROZEN_SLATE_NO_MUTATION',flush=True)
for i in range(15):
 try:
  req=urllib.request.Request('https://railandryeracing.com/api/products?qa=oaklawn1211-release',headers={'Cache-Control':'no-cache','User-Agent':'RailRyeCatalogQA/1'})
  with urllib.request.urlopen(req,timeout=12) as res: data=json.load(res)
  items=data.get('products',[]);live=items+[v for x in items for v in x.get('included_products',[])]
  matches=[v for v in live if v.get('race_date')==D and v.get('track')==N and v.get('category') in ('Race Cards','Pick Tickets')]
  if {v['category'] for v in matches}=={'Race Cards','Pick Tickets'}:
   b,m=get(root+'catalog-receipt.json');receipt=json.loads(b)
   assert receipt['status']=='VERIFIED_CATALOG_REGISTERED' and receipt['intake_sha256']==hashlib.sha256(raw).hexdigest()
   print('OAKLAWN_LIVE_CATALOG_PASS',json.dumps([{k:v.get(k) for k in ('id','category','track','race_date')} for v in matches]),flush=True);break
 except Exception as e:print('CATALOG_READBACK_RETRY',type(e).__name__,str(e)[:160],flush=True)
 time.sleep(5)
else:raise RuntimeError('Oaklawn approved storage is intact; deployed catalog registration not verified')
