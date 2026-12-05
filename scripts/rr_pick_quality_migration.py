#!/usr/bin/env python3
"""Exact 13-track, 155-sequence owner-authorized Pick-only revision.
Private finished selections are decrypted in memory; no private scores or picks are logged."""
import os,sys,json,hashlib,base64,zlib,subprocess
from datetime import datetime,timezone
from zoneinfo import ZoneInfo
from pathlib import Path
import boto3
from botocore.exceptions import ClientError
from nacl.public import SealedBox
from pick_private_score_bridge import private_key,BUCKET,REPO
D='2026-12-05'
P='racing-intelligence/product-tabs/pick-tickets/'+D+'/'
M='pick-tickets/construction-policy/'+D+'/rr-pick-quality.json'
PIN='fa96dbb46eb2bf265936964aa36e6b06ed8bfca8aeb506275f3aa14749c34cfe'
CIPHER='6952bd8b40430166250d08ff39f8502436a5fe19ec4b87613fd783e7defa1ef3'
def sha(b):return hashlib.sha256(b).hexdigest()
def need(ok,msg):
 if not ok:raise RuntimeError(msg)
def compact(v):return json.dumps(v,separators=(',',':'),ensure_ascii=False).encode()
need(os.environ.get('GITHUB_REPOSITORY')==REPO,'Repository authority')
need(datetime.now(ZoneInfo('America/New_York')).date().isoformat()==D,'Date boundary')
publish='--publish' in sys.argv
need(not publish or os.environ.get('GITHUB_REF')=='refs/heads/main','Main publication only')
sealed=Path('private-ingest/20261205/rr-pick-quality-migration.enc').read_bytes().strip()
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
 result=subprocess.run(['node','scripts/rr_pick_quality_migration.mjs'],input=compact({'packet':packet,'objects':objects,'packetHash':PIN,'stamp':stamp,'verifyOnly':verify}),capture_output=True)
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
 marker=get(M)
 if marker:objects[M]=marker
stamp=datetime.now(timezone.utc).isoformat().replace('+00:00','Z')
load()
if M in objects:
 need(objects[M]['md'].get('customer_publish_approved')=='true' and json.loads(objects[M]['raw']).get('packet_sha256')==PIN,'Different migration already active')
 r=run(True);print('RR_PICK_QUALITY_READBACK_PASS',r['tracks'],r['sequences'],r['overlaps'],flush=True);sys.exit(0)
r=run()
need(r['tracks']==13 and r['sequences']==155 and r['overlaps']==1322,'Full slate receiver count')
print('RR_PICK_QUALITY_PREFLIGHT_PASS',13,155,1322,flush=True)
if not publish:sys.exit(0)
updates=r['updates'];need(len(updates)==40 and M in updates,'Exact write scope')
# All inputs must still match their independently captured current source and parent hashes.
for t in packet['tracks']:
 for k,h in [(P+t['slug']+'.json',t['parent']),('projections/dashboard/'+D+'/'+t['slug']+'.json',t['source'])]:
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
 load();r=run(True);need(r['tracks']==13 and r['sequences']==155,'Postwrite verification')
except Exception:
 # Restore exact originals only if the new revision remains the current object.
 if 'marker' in locals():s.delete_object(Bucket=BUCKET,Key=M,IfMatch=marker['etag'])
 for k,prior,new in reversed(written):put(k,prior,new)
 raise
print('RR_PICK_QUALITY_PUBLISHED_AND_CUSTOMER_READER_VERIFIED',13,155,1322,flush=True)
