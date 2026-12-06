#!/usr/bin/env python3
"""Exact four-sequence owner-authorized Pick review.
Private finished selections are decrypted in memory; no private scores or picks are logged."""
import os,sys,json,hashlib,base64,zlib,subprocess
from datetime import datetime,timezone
from zoneinfo import ZoneInfo
from pathlib import Path
import boto3
from botocore.exceptions import ClientError
from nacl.public import SealedBox
from pick_private_score_bridge import private_key,BUCKET,REPO
D='2026-12-06'
P='racing-intelligence/product-tabs/pick-tickets/'+D+'/'
M='pick-tickets/construction-policy/'+D+'/rr-pick-owner-review.json'
PIN='1cbd6e55ebe0cf6df646acd5210f999c1990ddde0327e061004ca055071f33e3'
CIPHER='d59cc088ade6442dd0abf67c871bf736c0fdda5d5043b039aaebd6f4297e0f47'
def sha(b):return hashlib.sha256(b).hexdigest()
def need(ok,msg):
 if not ok:raise RuntimeError(msg)
def compact(v):return json.dumps(v,separators=(',',':'),ensure_ascii=False).encode()
need(os.environ.get('GITHUB_REPOSITORY')==REPO,'Repository authority')
need(datetime.now(ZoneInfo('America/New_York')).date().isoformat()==D,'Date boundary')
publish='--publish' in sys.argv
need(not publish or os.environ.get('GITHUB_REF')=='refs/heads/main','Main publication only')
sealed=Path('private-ingest/20261206/rr-pick-owner-review.enc').read_bytes().strip()
need(sha(sealed)==CIPHER,'Cipher digest')
dz=zlib.decompressobj();raw=dz.decompress(SealedBox(private_key()).decrypt(base64.b64decode(sealed,validate=True)),100001)
need(dz.eof and not dz.unused_data and len(raw)<100001 and sha(raw)==PIN,'Private packet digest')
packet=json.loads(raw)
s=boto3.client('s3',region_name='auto',endpoint_url='https://'+os.environ['TRI_CLOUDFLARE_ACCOUNT_ID'].strip()+'.r2.cloudflarestorage.com',aws_access_key_id=os.environ['TRI_R2_ACCESS_KEY_ID'].strip(),aws_secret_access_key=os.environ['TRI_R2_SECRET_ACCESS_KEY'].strip())
def get(k):
 try:
  o=s.get_object(Bucket=BUCKET,Key=k);return {'raw':o['Body'].read().decode(),'md':o['Metadata'],'etag':o['ETag']}
 except ClientError as e:
  if e.response['Error']['Code'] in ('404','NoSuchKey','NotFound'):return None
  raise
def same(a,b):return a and b and a['raw']==b['raw'] and a['md']==b['md']
def put(k,v,prior=None):
 s.put_object(Bucket=BUCKET,Key=k,Body=v['raw'].encode(),ContentType='application/json',CacheControl='private,no-store',Metadata=v['md'],**({'IfMatch':prior['etag']} if prior else {'IfNoneMatch':'*'}))
 x=get(k);need(same(x,v),'Storage readback failed: '+k);return x
def prefix(p):
 for page in s.get_paginator('list_objects_v2').paginate(Bucket=BUCKET,Prefix=p):
  for o in page.get('Contents',[]):
   if o['Key'].endswith('.json'):
    x=get(o['Key'])
    if x:objects[o['Key']]=x
def run(verify=False):
 result=subprocess.run(['node','scripts/rr_pick_owner_review_1206.mjs'],input=compact({'packet':packet,'objects':objects,'packetHash':PIN,'stamp':stamp,'verifyOnly':verify}),capture_output=True)
 if result.returncode:
  # Errors contain gate/track identifiers only; never emit stdout/private objects.
  raise RuntimeError('Customer receiver gate: '+result.stderr.decode(errors='replace')[-1000:])
 return json.loads(result.stdout)
objects={}
def load():
 objects.clear()
 for p in [P,'pick-tickets/staging/'+D+'/','pick-tickets/customer-revisions/'+D+'/','pick-tickets/construction-revisions/'+D+'/','pick-tickets/certified-fields/'+D+'/','projections/dashboard/'+D+'/','projections/f4-ordered/'+D+'/','projections/qa/'+D+'/']:
  prefix(p)
 legacy='pick-tickets/construction-policy/'+D+'/rr-pick-1-0.json'
 prior_marker=get(legacy)
 if prior_marker:objects[legacy]=prior_marker
 base=get('pick-tickets/construction-policy/'+D+'/rr-pick-core-pass.json')
 if base:objects['pick-tickets/construction-policy/'+D+'/rr-pick-core-pass.json']=base
 marker=get(M)
 if marker:objects[M]=marker
stamp=datetime.now(timezone.utc).isoformat().replace('+00:00','Z')
load()
if M in objects:
 need(objects[M]['md'].get('customer_publish_approved')=='true' and json.loads(objects[M]['raw']).get('packet_sha256')==PIN,'Different migration already active')
 r=run(True);print('RR_PICK_OWNER_REVIEW_READBACK_PASS',r['tracks'],r['sequences'],flush=True);sys.exit(0)
r=run()
need(r['tracks']==9 and r['sequences']==98,'Full slate receiver count')
print('RR_PICK_OWNER_REVIEW_PREFLIGHT_PASS',9,98,r['count'],flush=True)
if not publish:sys.exit(0)
# Verify deployed Worker shell and asset before customer writes.
import urllib.request,time
for attempt in range(18):
 try:
  req=urllib.request.Request('https://railandryeracing.com/intelligence/pick-tickets/?date='+D,headers={'Cache-Control':'no-cache','User-Agent':'RailRyeCorePassQA/1'})
  with urllib.request.urlopen(req,timeout=10) as res: shell=res.read().decode()
  if 'pass-reference-20261206' in shell:
   req=urllib.request.Request('https://railandryeracing.com/assets/pick-tickets-dashboard.js?v=pass-reference-20261206',headers={'Cache-Control':'no-cache','User-Agent':'RailRyeCorePassQA/1'})
   with urllib.request.urlopen(req,timeout=10) as res: asset=res.read().decode()
   if 'PASS — reference ticket only; not recommended.' in asset and 'RR-PICK-1.1-CORE-PASS-2026-12-06' in asset:break
 except Exception:pass
 time.sleep(5)
else:raise RuntimeError('Deployed customer receiver not confirmed; no customer writes')
print('RR_PICK_OWNER_REVIEW_DEPLOYED_ASSET_PASS',flush=True)
updates=r['updates'];need(len(updates)==10 and M in updates,'Exact write scope')
# All inputs must still match their independently captured current source and parent hashes.
for t in packet['tracks']:
 slug=t['track'].lower().replace(' ','-')
 for k,h in [(P+slug+'.json',sha(objects[P+slug+'.json']['raw'].encode())),('projections/dashboard/'+D+'/'+slug+'.json',t['source_hash'])]:
  x=get(k);need(x and sha(x['raw'].encode())==h and x['etag']==objects[k]['etag'],'Current revision changed: '+t['slug'])
# Stage immutable archives and approval receipts before changing customer objects.
for k,v in updates.items():
 if k==M or k.startswith(P):continue
 prior=get(k)
 if prior:need(same(prior,v),'Immutable revision collision: '+k)
 else:put(k,v)
written=[]
try:
 for k,v in updates.items():
  if k.startswith(P):
   prior=objects[k];new=put(k,v,prior);written.append((k,prior,new))
 # Activate new policy only after every customer edition has passed its readback.
 marker=put(M,updates[M])
 load();r=run(True);need(r['tracks']==9 and r['sequences']==98,'Postwrite verification')
except Exception:
 # Restore exact originals only if the new revision remains the current object.
 if 'marker' in locals():s.delete_object(Bucket=BUCKET,Key=M,IfMatch=marker['etag'])
 for k,prior,new in reversed(written):put(k,prior,new)
 raise
print('RR_PICK_OWNER_REVIEW_PUBLISHED_AND_CUSTOMER_READER_VERIFIED',9,98,r['count'],flush=True)
