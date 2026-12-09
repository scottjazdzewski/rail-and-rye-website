#!/usr/bin/env python3
"""Pre-rollover, Pick-only replacement using an immutable exact parent.
No rescoring or unrelated product writes. Branch runs perform read-only preflight."""
import argparse,base64,hashlib,json,os,subprocess,time,urllib.request
from datetime import datetime,timezone,timedelta
from zoneinfo import ZoneInfo
from pathlib import Path
from botocore.exceptions import ClientError
from daily_release import Storage,open_sealed,compact,sha,need,h64
from pick_private_score_bridge import REPO,BUCKET
def main():
 p=argparse.ArgumentParser();p.add_argument('date');p.add_argument('--publish',action='store_true');a=p.parse_args()
 D=a.date;P=Path('private-ingest')/D.replace('-','');control=json.loads((P/'pick-refinement-control.json').read_text());due=control['release_at'];src=control['source_sha256'];deadline=datetime.fromisoformat(due.replace('Z','+00:00'))
 need(os.environ.get('GITHUB_REPOSITORY')==REPO and control['date']==D and h64(src) and h64(control['superseded_pick_stage_sha256']) and h64(control['canonical_stage_manifest_sha256']),'Authority')
 need(not a.publish or os.environ.get('GITHUB_REF')=='refs/heads/main','Main-only publication')
 def clock():
  n=datetime.now(timezone.utc);need(n<deadline-timedelta(seconds=90),'Pre-rollover window closed')
 clock()
 s=Storage(False).client
 def get(k):
  try:
   x=s.get_object(Bucket=BUCKET,Key=k);return {'raw':x['Body'].read(),'md':x['Metadata'],'etag':x['ETag']}
  except ClientError as e:
   if e.response['Error']['Code'] in ('404','NoSuchKey','NotFound'):return None
   raise
 def put(k,b,md,old=None):
  s.put_object(Bucket=BUCKET,Key=k,Body=b,ContentType='application/json',CacheControl='private,no-store',Metadata=md,**({'IfMatch':old['etag']} if old else {'IfNoneMatch':'*'}))
  x=get(k);need(x and x['raw']==b and x['md']==md,'Readback '+k);return x
 sk='pick-tickets/staging/'+D+'/revision-0001.json';oldsha=control['superseded_pick_stage_sha256'];ak='pick-tickets/staging/'+D+'/superseded/'+oldsha+'.json';stage=get(sk)
 need(stage and stage['md'].get('stage_only')=='true' and sha(stage['raw'])==stage['md'].get('sha256'),'Approved stage identity')
 old=stage if sha(stage['raw'])==oldsha else get(ak)
 need(old and sha(old['raw'])==oldsha and old['md'].get('sha256')==oldsha,'Exact parent stage')
 mf=get('projections/qa/'+D+'/staged-release.json');need(mf and sha(mf['raw'])==control['canonical_stage_manifest_sha256'] and mf['md'].get('customer_publish_approved')=='true','Canonical manifest identity')
 m=json.loads(mf['raw']);need(m['race_date']==D and m['source_sha256']==src and m['release_at']==due,'Date/source/release')
 local=json.loads((P/'manifest.json').read_text());need(local['date']==D and local['source_sha256']==src and local['release_at']==due,'Local manifest identity')
 cards=[];proofs=[]
 for t in local['tracks']:
  slug=t['slug'];q=open_sealed((P/(slug+'.txt')).read_bytes().strip(),t['cipher_sha256'],t['raw_sha256'],200000);c=q['card'];f=q['model'];r=json.loads(q['tri_receipt_raw']);fr=json.loads(q['f4_receipt_raw']);mt=next(v for v in m['tracks'] if v['slug']==slug)
  co=get('projections/dashboard/'+D+'/'+slug+'.json');fo=get('projections/f4-ordered/'+D+'/'+slug+'.json')
  need(co and fo and co['md'].get('customer_publish_approved')=='true' and co['raw']==compact(c) and fo['raw']==compact(f) and sha(co['raw'])==mt['dashboard_sha256'] and sha(fo['raw'])==mt['ordered_sha256'],'Canonical source changed '+slug)
  need(sha(q['tri_receipt_raw'].encode())==c['model_receipts']['tri_sha256'] and sha(q['f4_receipt_raw'].encode())==c['model_receipts']['f4_sha256'] and r['status']=='PASS_TRI_TJ_V4_PERMANENT_FORWARD_RUNTIME' and fr['status']=='PASS' and fr['pwin_output_sha256']==r['scored_pwin_output_sha256'],'Original scoring receipts '+slug)
  cards.append(c);proofs.append({'track':mt,'receipt':r,'f4':fr,'scoring_pdf_sha256':q['scoring_pdf_sha256'],'original_pdf_sha256':q['original_pdf_sha256'],'excluded':q['conditional_roster']})
 fp=control['finished_pick'];packet=open_sealed((P/'finished-picks-refined.enc.txt').read_bytes().strip(),fp['cipher_sha256'],fp['raw_sha256'],4000000)
 def node(path,x):
  y=subprocess.run(['node',path],input=compact(x),capture_output=True)
  if y.returncode:raise RuntimeError('Receiver '+path+': '+y.stderr.decode(errors='replace')[-1600:])
  return y.stdout
 newraw=node('scripts/build_daily_pick_stage.mjs',{'manifest':m,'cards':cards,'proofs':proofs,'control':control,'finished':packet})
 verified=json.loads(node('scripts/verify_unreleased_pick_refinement.mjs',{'old':json.loads(old['raw']),'next':json.loads(newraw),'canonical':cards,'control':control}))
 digest=sha(newraw)
 print('PICK_REFINEMENT_PREFLIGHT_PASS',json.dumps(verified['summary']),flush=True)
 if not a.publish:return
 if stage['raw']!=old['raw']:
  need(stage['raw']==newraw and stage['md'].get('sha256')==digest,'Different refinement already staged')
 # The real deployed worker and customer asset must accept explicit legs before private R2 changes.
 def fetch(path):
  req=urllib.request.Request('https://railandryeracing.com'+path,headers={'Cache-Control':'no-cache','User-Agent':'RailRyePickExplicitQA/1'})
  with urllib.request.urlopen(req,timeout=10) as r:return r.read().decode()
 for i in range(18):
  clock()
  try:
   health=json.loads(fetch('/api/health?explicit-pick-qa='+str(i)))
   asset=fetch('/assets/pick-tickets-dashboard.js?v=explicit-legs-20261210&qa='+str(i))
   if health.get('pick_explicit_legs')=='RR-PICK-EXPLICIT-LEGS-V1' and 'const raceLabel=' in asset and 'seq.leg_races?.length' in asset:break
  except Exception:pass
  time.sleep(5)
 else:raise RuntimeError('Deployed explicit-leg receiver not confirmed; no stage or customer writes')
 print('PICK_EXPLICIT_DEPLOYED_RECEIVER_PASS',flush=True)
 clock()
 prefix='racing-intelligence/product-tabs/pick-tickets/'+D+'/'
 def inspect(row,prev=None):
  k=prefix+row['slug']+'.json';x=get(k)
  if not x:return k,None
  if x['raw']==row['next'].encode() and x['md'].get('initial_stage_sha256')==digest:return k,x
  need(x['raw']==row['old'].encode() and x['md'].get('initial_stage_sha256')==oldsha and x['md'].get('customer_publish_approved')=='true' and x['md'].get('revision')=='1' and x['md'].get('staged_release_at')==due,'Future prepared customer parent differs '+row['slug'])
  return k,x
 for row in verified['customers']:inspect(row)
 archived=get(ak)
 if archived:need(archived['raw']==old['raw'] and archived['md']==old['md'],'Archive collision')
 else:put(ak,old['raw'],old['md'])
 written=[];stage_changed=False
 try:
  clock();current=get(sk);need(current and current['raw'] in (old['raw'],newraw),'Stage changed')
  if current['raw']==old['raw']:
   newmd={**old['md'],'sha256':digest,'supersedes_sha256':oldsha}
   updated=put(sk,newraw,newmd,current);stage_changed=True
  for row in verified['customers']:
   clock();k,x=inspect(row)
   if not x or x['md'].get('initial_stage_sha256')==digest:continue
   b=row['next'].encode();md={**x['md'],'content_sha256':sha(b),'initial_stage_sha256':digest}
   y=put(k,b,md,x);written.append((k,x,y))
  result=get(sk);need(result and result['raw']==newraw and result['md'].get('sha256')==digest,'New stage readback')
  for row in verified['customers']:
   k,x=inspect(row)
   if x:need(x['raw']==row['next'].encode() and x['md'].get('initial_stage_sha256')==digest,'Prepared customer readback '+row['slug'])
 except Exception:
  for k,x,y in reversed(written):put(k,x['raw'],x['md'],y)
  if stage_changed:put(sk,old['raw'],old['md'],updated)
  raise
 print('PICK_REFINEMENT_STAGE_AND_PREPARED_READBACK_PASS',json.dumps({**verified['summary'],'sha256':digest,'superseded_sha256':oldsha,'prepared_customers_updated':len(written),'release_at':due}),flush=True)
if __name__=='__main__':main()
