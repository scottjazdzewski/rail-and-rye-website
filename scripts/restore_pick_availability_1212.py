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
before=catalog(); print('LIVE_BEFORE',sorted(before&expected),'MISSING',sorted(expected-before),flush=True)
if expected<=before:
 print('ALL_13_PRESENT_NO_RESTORE',flush=True);exit(0)
# Confirm missing tracks with fresh request before restoring any bytes.
again=catalog();missing=expected-before-again
need(missing==expected-again,'Inconsistent live inventory; no destructive action')
for t in sorted(missing):
 pk=prefix+t+'.json';mk='production/supplements/'+D+'/'+t+'/pick-menu.json'
 old=get(pk);c=json.loads(old['raw']);md=old['meta'];rev=c['revision'];auth=md.get('csf_revision_authority')
 # Only reverse today’s known, owner-authorized construction changes, never a scratch release.
 for depth in range(2):
  if t in catalog():break
  need(auth in ('RR-PICK-CHALLENGE-FULL-SLATE-V1','CSF-1.4-owner-2026-12-03'),'Missing track not an identified construction revision '+t)
  typ='rrpick-challenge-v1' if auth=='RR-PICK-CHALLENGE-FULL-SLATE-V1' else 'csf14'
  a=get('pick-tickets/construction-revisions/'+D+'/'+t+'/'+typ+'-r'+str(rev).zfill(5)+'.json')
  v=json.loads(a['raw']);need(sha(a['raw'])==md['csf_approval_sha256'] and v['customer_sha256']==sha(old['raw']) and v['date']==D and v['revision']==rev,'Approval mismatch')
  ph=v['parent_sha256'];parent=get('pick-tickets/customer-revisions/'+D+'/'+t+'/csf-parent-r'+str(rev-1).zfill(5)+'-'+ph+'.json')
  pc=json.loads(parent['raw']);need(sha(parent['raw'])==ph and parent['meta'].get('customer_publish_approved')=='true' and pc['track']==c['track'] and pc['date']==D and pc['source_input_sha256']==c['source_input_sha256'] and pc['revision']==rev-1,'Archived parent not valid')
  canonical=get('projections/dashboard/'+D+'/'+t+'.json');need(sha(canonical['raw'])==pc['source_input_sha256'],'Canonical source changed')
  # Preserve rejected revision in a separate immutable recovery archive.
  archive='pick-tickets/customer-revisions/'+D+'/'+t+'/availability-recovery-r'+str(rev).zfill(5)+'-'+sha(old['raw'])+'.json'
  try:s.put_object(Bucket=B,Key=archive,Body=old['raw'],Metadata=md,ContentType='application/json',CacheControl='private,no-store',IfNoneMatch='*')
  except ClientError as e:
   if e.response['Error']['Code'] not in ('PreconditionFailed','412'):raise
  need(get(archive)['raw']==old['raw'],'Archive readback')
  menu=get(mk,True)
  if menu:
   m=json.loads(menu['raw']);need(m['customer_sha256']==sha(old['raw']) and m['dashboard_sha256']==pc['source_input_sha256'],'Current menu mismatch')
   m['customer_sha256']=ph;mr=json.dumps(m,separators=(',',':'),ensure_ascii=False).encode()
   newmenu={'raw':mr,'meta':menu['meta']|{'sha256':sha(mr)}}
  written=write(pk,parent,old)
  try:
   if menu:write(mk,newmenu,menu)
  except Exception:
   write(pk,old,written);raise
  print('RESTORED_EXACT_APPROVED_PARENT',t,rev,'to',pc['revision'],flush=True)
  old=get(pk);c=pc;md=old['meta'];rev=c['revision'];auth=md.get('csf_revision_authority')
  time.sleep(2)
final=catalog();print('LIVE_FINAL',sorted(final&expected),'MISSING',sorted(expected-final),flush=True)
need(expected<=final,'Missing track editions '+','.join(sorted(expected-final)))
print('ALL_13_PICK_TRACKS_LIVE',flush=True)
