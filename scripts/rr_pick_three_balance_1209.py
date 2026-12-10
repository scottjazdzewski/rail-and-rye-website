#!/usr/bin/env python3
"""Exact 3-track, 27-sequence owner-authorized Pick-only revision.
Private finished selections are decrypted in memory; no private scores or picks are logged."""
import os,sys,json,hashlib,base64,zlib,subprocess
from datetime import datetime,timezone
from zoneinfo import ZoneInfo
from pathlib import Path
import boto3
from botocore.exceptions import ClientError
from nacl.public import SealedBox
from pick_private_score_bridge import private_key,BUCKET,REPO
D='2026-12-09'
P='racing-intelligence/product-tabs/pick-tickets/'+D+'/'
M='pick-tickets/construction-revisions/'+D+'/three-track-balance-delivery.json'
PIN='46125ac7746de4bde2b6c345a0226612e799772d2d2edde0d4d21e928165a175'
CIPHER='2f1d3915a36e1b9069f9c43539c8630e494d72f584a2e994f23ede05851f47b1'
def sha(b):return hashlib.sha256(b).hexdigest()
def need(ok,msg):
 if not ok:raise RuntimeError(msg)
def compact(v):return json.dumps(v,separators=(',',':'),ensure_ascii=False).encode()
need(os.environ.get('GITHUB_REPOSITORY')==REPO,'Repository authority')
need(datetime.now(ZoneInfo('America/New_York')).date().isoformat()==D,'Date boundary')
publish='--publish' in sys.argv
need(not publish or os.environ.get('GITHUB_REF')=='refs/heads/main','Main publication only')
sealed=Path('private-ingest/20261209/rr-pick-three-track-balance.enc').read_bytes().strip()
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
 result=subprocess.run(['node','scripts/rr_pick_three_balance_1209.mjs'],input=compact({'packet':packet,'objects':objects,'packetHash':PIN,'stamp':stamp,'verifyOnly':verify}),capture_output=True)
 if result.returncode:
  # Errors contain gate/track identifiers only; never emit stdout/private objects.
  raise RuntimeError('Customer receiver gate: '+result.stderr.decode(errors='replace')[-1000:])
 return json.loads(result.stdout)
objects={}
def load():
 objects.clear()
 keys=['pick-tickets/staging/'+D+'/revision-0001.json','projections/qa/'+D+'/staged-release.json']
 for t in packet['tracks']:
  slug=t['slug']
  keys.extend([P+slug+'.json','projections/dashboard/'+D+'/'+slug+'.json','projections/f4-ordered/'+D+'/'+slug+'.json','projections/qa/'+D+'/final-fields/'+slug+'.json','pick-tickets/staging/'+D+'/supplements/'+slug+'.json'])
 for k in keys:
  x=get(k)
  if x:objects[k]=x
 for t in packet['tracks']:
  po=objects[P+t['slug']+'.json'];md=po['md']
  if md.get('csf_revision_authority') in ('RR-PICK-whole-sequence-full-slate-owner-2026-12-09','RR-PICK-three-track-balance-owner-2026-12-09'):
   name='rrpick-balance-1209' if md.get('csf_revision_authority')=='RR-PICK-three-track-balance-owner-2026-12-09' else 'rrpick-whole-1209'
   rev=int(md['revision']);k='pick-tickets/construction-revisions/'+D+'/'+t['slug']+'/'+name+'-r'+str(rev).zfill(5)+'.json'
   a=get(k);need(a,'Approval absent');objects[k]=a
   h=json.loads(a['raw'])['parent_sha256'];k='pick-tickets/customer-revisions/'+D+'/'+t['slug']+'/csf-parent-r'+str(rev-1).zfill(5)+'-'+h+'.json'
   a=get(k);need(a,'Parent absent');objects[k]=a
 marker=get(M)
 if marker:objects[M]=marker
stamp=datetime.now(timezone.utc).isoformat().replace('+00:00','Z')
load()
if M in objects:
 need(objects[M]['md'].get('customer_publish_approved')=='true' and json.loads(objects[M]['raw']).get('packet_sha256')==PIN,'Different migration already active')
 r=run(True);print('THREE_TRACK_BALANCE_READBACK_PASS',r['tracks'],r['sequences'],r['changed'],flush=True);sys.exit(0)
r=run()
need(r['tracks']==3 and r['sequences']==27,'Three-track receiver count')
print('THREE_TRACK_BALANCE_PREFLIGHT_PASS',r['tracks'],r['sequences'],r['changed'],r['priorCost'],r['currentCost'],r['coreExceptions'],flush=True)
if not publish:sys.exit(0)
# Confirm the actual deployed worker recognizes the new approval and serves
# the restored, always-visible renderer before replacing customer objects.
import urllib.request,time
for attempt in range(24):
 try:
  def fetch(path):
   req=urllib.request.Request('https://railandryeracing.com'+path,headers={'Cache-Control':'no-cache','User-Agent':'RailRyeWholeSequenceQA/1'})
   with urllib.request.urlopen(req,timeout=10) as res:return res.read().decode()
  health=json.loads(fetch('/api/health?qa=whole-1209-'+str(attempt)))
  if health.get('pick_balance_review_1209')=='RR-PICK-three-track-balance-owner-2026-12-09':
   shell=fetch('/intelligence/pick-tickets/?date='+D+'&qa=whole-1209-'+str(attempt))
   if 'always-visible-20261209' in shell:
    asset=fetch('/assets/pick-tickets-dashboard.js?v=always-visible-20261209')
    if 'box.append(meta,ticketRows(chosen),stats(chosen))' in asset and 'const isPassSequence=' not in asset:break
 except Exception:pass
 time.sleep(5)
else:raise RuntimeError('Deployed customer receiver not confirmed; no customer writes')
print('THREE_TRACK_BALANCE_DEPLOYED_ASSET_PASS',flush=True)
updates=r['updates'];need(len(updates)==9 and sum(k.startswith(P) for k in updates)==3,'Exact write scope')
for t in packet['tracks']:
 for k,h in [(P+t['slug']+'.json',sha(objects[P+t['slug']+'.json']['raw'].encode())),('projections/dashboard/'+D+'/'+t['slug']+'.json',t['source'])]:
  x=get(k);need(x and sha(x['raw'].encode())==h and x['etag']==objects[k]['etag'],'Current revision changed: '+t['slug'])
for k,v in updates.items():
 if k.startswith(P):continue
 prior=get(k)
 if prior:need(same(prior,v),'Immutable revision collision: '+k)
 else:put(k,v)
written=[]
try:
 for k,v in updates.items():
  if k.startswith(P):
   prior=objects[k]
   response=s.put_object(Bucket=BUCKET,Key=k,Body=v['raw'].encode(),ContentType='application/json',CacheControl='private,no-store',Metadata=v['md'],IfMatch=prior['etag'])
   written.append((k,prior,{'etag':response['ETag']}));need(same(get(k),v),'Customer readback failed '+k)
 load();r=run(True);need(r['tracks']==3 and r['sequences']==27,'Postwrite verification')
 for t in packet['tracks']:
  k='projections/dashboard/'+D+'/'+t['slug']+'.json'
  need(sha(get(k)['raw'].encode())==t['source'],'Canonical changed during publication')
 mr=compact({'date':D,'policy':packet['policy'],'packet_sha256':PIN,'tracks':3,'sequences':27,'changed':r['changed'],'published_at':stamp}).decode()
 put(M,{'raw':mr,'md':{'sha256':sha(mr.encode()),'customer_publish_approved':'true'}})
except Exception:
 for k,prior,new in reversed(written):put(k,prior,new)
 raise
print('THREE_TRACK_BALANCE_PUBLISHED_AND_CUSTOMER_READER_VERIFIED',3,27,r['changed'],r['priorCost'],r['currentCost'],r['coreExceptions'],flush=True)
