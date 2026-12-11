"""One-time owner-requested late Oaklawn release; no other track writes."""
import os,json,hashlib,base64,zlib,subprocess,urllib.request,time,argparse
from pathlib import Path
from datetime import datetime,timezone
import boto3
from botocore.exceptions import ClientError
from nacl.public import SealedBox
from pick_private_score_bridge import private_key,BUCKET,REPO
from scratch_release_inventory import publish_verified_updates,same_object
sha=lambda b:hashlib.sha256(b).hexdigest()
C=lambda x:json.dumps(x,separators=(',',':'),ensure_ascii=False,allow_nan=False).encode()
def need(v,m):
 if not v:raise RuntimeError(m)
D='2026-12-11';T='oaklawn-park';N='Oaklawn Park';root='production/supplements/'+D+'/'+T+'/'
def main():
 now=datetime.now(timezone.utc);stamp=now.isoformat().replace('+00:00','Z')
 need(os.environ['GITHUB_REPOSITORY']==REPO and os.environ['GITHUB_REF']=='refs/heads/main','Authority')
 need(now.astimezone(__import__('zoneinfo').ZoneInfo('America/New_York')).date().isoformat()==D,'Current racing date')
 ap=argparse.ArgumentParser();ap.add_argument('--manifest',type=Path,required=True);args=ap.parse_args();a=json.loads(args.manifest.read_text());enc=Path(a['path']).read_bytes().strip()
 need(a['raw_sha256']=='89c6f7c36e897ebcab1c62c3d71cc547b0655c88193cebac6aeb44b643cfb3c1' and sha(enc)==a['cipher_sha256'],'Sealed identity')
 dz=zlib.decompressobj();raw=dz.decompress(SealedBox(private_key()).decrypt(base64.b64decode(enc,validate=True)),500001)
 need(dz.eof and not dz.unused_data and len(raw)==a['size'] and sha(raw)==a['raw_sha256'],'Payload integrity')
 p=json.loads(raw);c=json.loads(p['card_raw']);f=json.loads(p['model_raw']);q=json.loads(p['proof_raw']);s=q['ssre'];tr=json.loads(p['tri_receipt_raw']);fr=json.loads(p['f4_receipt_raw'])
 need(p['date']==D and p['slug']==T and p['track']==N and q['race_date']==D and q['track']==N,'Scope')
 need(sha(p['tri_receipt_raw'].encode())==s['tri_receipt_sha256'] and sha(p['f4_receipt_raw'].encode())==s['f4_receipt_sha256'] and sha(C(p['notice']))==q['official_changes_sha256'],'Receipt identity')
 need(tr['status']=='PASS_TRI_TJ_V4_PERMANENT_FORWARD_RUNTIME' and tr['source_to_consumed_model_score_parity']=='PASS' and tr['scratch_full_active_field_rerun'] and tr['permanent_tj_v4_role_proof']['all_roles_complete'] and tr['permanent_tj_v4_role_proof']['exact_consumed_model_matrix_verified'] and tr['permanent_tj_v4_role_proof']['trainer_jockey_roles_proven']==174 and tr['scratch_feature_guard_receipt']['status']=='PASS' and tr['scratch_final_utility_receipt']['survivor_probability_drops_without_pace_change']==0,'TRI evidence')
 need(fr['status']=='PASS' and fr['official_scratches_verified'] and not fr['pwin_mutated'] and fr['starter_rows']==87 and fr['pwin_output_sha256']==s['pwin_sha256']==tr['scored_pwin_output_sha256'] and fr['consumed_feature_matrix_sha256']==s['feature_sha256']==tr['scored_79_feature_matrix_sha256'] and fr['pwin_receipt_sha256']==s['tri_receipt_sha256'],'F4 evidence')
 need(p['factor_evaluator_sha256']=='26d720690875a06cef9cf0bb3db4a699e7ca56aa5ed1ca4997717f3c2bfeadac','Factor evaluator')
 need(p['source_pdf_sha256'] in tr['full_source_input_hashes'].values() and p['layout_evidence']['original_sha256']==p['original_pdf_sha256'] and p['layout_evidence']['normalized_sha256']==p['source_pdf_sha256'],'Source layout evidence')
 need(sha(C(p['evidence']))==q['latest_notice_sha256']==p['notice']['notice_image_sha256'] and p['notice']['latest_notice_received_at']==a['notice_at'],'Exact official evidence')
 need(sha(p['card_raw'].encode())==q['dashboard_sha256'] and sha(p['model_raw'].encode())==q['ordered_sha256'] and sha(p['baseline_raw'].encode())==q['pulse_same_state']['dashboard_sha256'],'Canonical bytes')
 need(len(c['races'])==10 and sum(len(r['entries']) for r in c['races'])==88 and sum(len(r['scratches']) for r in c['races'])==9 and len(p['pick'])==len(p['menu'])==15,'Inventory')
 need(p['confidence']['policy']=='OWNER_AUTHORIZED_LOW_CONFIDENCE_WHEN_EVIDENCE_INSUFFICIENT' and len(p['confidence']['rows'])==88 and all(x['display_level']=='L' for x in p['confidence']['fallbacks']),'Confidence display fallback')
 client=boto3.client('s3',region_name='auto',endpoint_url='https://'+os.environ['TRI_CLOUDFLARE_ACCOUNT_ID'].strip()+'.r2.cloudflarestorage.com',aws_access_key_id=os.environ['TRI_R2_ACCESS_KEY_ID'].strip(),aws_secret_access_key=os.environ['TRI_R2_SECRET_ACCESS_KEY'].strip())
 def get(k):
  try:
   o=client.get_object(Bucket=BUCKET,Key=k);return {'raw':o['Body'].read().decode(),'meta':o['Metadata'],'etag':o['ETag']}
  except ClientError as e:
   if e.response['Error']['Code'] in ('404','NoSuchKey','NotFound'):return None
   raise
 def write(k,v,prior):
  return client.put_object(Bucket=BUCKET,Key=k,Body=v['raw'].encode(),ContentType='application/json',CacheControl='private,no-store',Metadata=v['meta'],**({'IfMatch':prior['etag']} if prior else {'IfNoneMatch':'*'}))['ETag']
 def verify(k,v,revision=None):
  o=get(k);need(o and o['raw']==v['raw'] and all(o['meta'].get(x)==y for x,y in v['meta'].items()) and (revision is None or o['etag']==revision),'Readback '+k);return o
 def rollback(k,prior,revision):
  if prior:write(k,prior,{'etag':revision})
  else:client.delete_object(Bucket=BUCKET,Key=k,IfMatch=revision)
 def node(script,x):
  r=subprocess.run(['node',script],input=C(x),capture_output=True)
  need(r.returncode==0,'Reader gate: '+r.stderr.decode(errors='replace')[-3000:]);return json.loads(r.stdout)
 def obj(raw,meta):return {'raw':raw,'meta':meta}
 meta={'customer_publish_approved':'true','source_sha256':p['source_pdf_sha256'],'badge_sha256':f['badge_sha256'],'f4_receipt_sha256':f['f4_receipt_sha256'],'uploaded_at':stamp,'stage':'SCRATCH_FINAL','engine_version':'1.4.1','official_changes_sha256':q['official_changes_sha256']}
 ck='projections/dashboard/'+D+'/'+T+'.json';fk='projections/f4-ordered/'+D+'/'+T+'.json';qk='projections/qa/'+D+'/final-fields/'+T+'.json';bk='race-day-pulse/same-state/'+D+'/'+T+'.json'
 updates={ck:obj(p['card_raw'],meta|p['pci_meta']),fk:obj(p['model_raw'],meta),qk:obj(p['proof_raw'],meta|{'content_sha256':sha(p['proof_raw'].encode())}),bk:obj(p['baseline_raw'],{'customer_publish_approved':'true','engine_version':'1.4.1','prescratch_pwin_sha256':s['prescratch_reference_output_sha256']})}
 pk='racing-intelligence/product-tabs/pick-tickets/'+D+'/'+T+'.json';mk=root+'pick-menu.json'
 release_root='production/scratch-release/'+D+'/'+T+'/'
 rk=release_root+'receipts/'+a['raw_sha256']+'.json';dk=release_root+'delivery-receipts/'+a['raw_sha256']+'.json'
 def immutable(k,v):
  old=get(k)
  if old:verify(k,v)
  else:verify(k,v,write(k,v,None))
 def approved(k):
  v=get(k);need(v and v['meta'].get('customer_publish_approved')=='true','Unapproved object '+k);return v
 prior_release=get(rk)
 if prior_release:
  rr=prior_release['raw'].encode();receipt=json.loads(rr)
  need(prior_release['meta'].get('content_sha256')==sha(rr) and receipt['status']=='VERIFIED_SCRATCH_RELEASE' and receipt['packet_sha256']==a['raw_sha256'] and receipt['scratches']==9,'Stored receipt identity')
  for k,digest in receipt['objects'].items():need(sha(approved(k)['raw'].encode())==digest,'Newer or inconsistent revision '+k)
  print('OAKLAWN_REUSE_PUBLISHED_DELIVERY_ONLY',flush=True)
 else:
  need(0<=(now-datetime.fromisoformat(q['verified_at'].replace('Z','+00:00'))).total_seconds()<=1800,'Fresh source verification')
  # Initial catalog receipt is immutable and proves the previous supplemental edition.
  first=approved(root+'catalog-intake.json');fi=json.loads(first['raw']);need(first['meta']['sha256']==sha(first['raw'].encode()) and fi['status']=='VERIFIED_SUPPLEMENT_STORAGE' and fi['scratches']==8 and fi['runners']==88,'Original supplement approval')
  catalog=approved(root+'catalog-receipt.json');ca=json.loads(catalog['raw']);need(ca['status']=='VERIFIED_CATALOG_REGISTERED' and ca['intake_sha256']==sha(first['raw'].encode()),'Registered initial catalog')
  original={k:approved(k) for k in (ck,fk,qk,bk,pk,mk)}
  for k,v in original.items():need(sha(v['raw'].encode())==fi['objects'][k],'Exact issued parent changed '+k)
  for k,key in [(ck,'prior_dashboard_sha256'),(fk,'prior_ordered_sha256'),(qk,'prior_proof_sha256'),(bk,'prior_baseline_sha256')]:need(sha(original[k]['raw'].encode())==p[key],'Prior canonical hash')
  pc=json.loads(original[ck]['raw']);pf=json.loads(original[fk]['raw']);pp=json.loads(original[qk]['raw']);prior=json.loads(original[pk]['raw'])
  need(prior['revision']==1 and prior['source_input_sha256']==p['prior_dashboard_sha256'] and original[pk]['meta']['content_sha256']==sha(original[pk]['raw'].encode()),'Issued pick parent')
  need(datetime.fromisoformat(pp['latest_notice_received_at'].replace('Z','+00:00'))<datetime.fromisoformat(q['latest_notice_received_at'].replace('Z','+00:00')),'Superseded notice')
  before={(r['race_number'],z['program'],z['horse']):z['status'] for r in pp['races'] for z in r['official']};after={(r['race_number'],z['program'],z['horse']):z['status'] for r in q['races'] for z in r['official']};changed=(1,'1','Ce La Vi Charli')
  need(set(before)==set(after) and before[changed]=='ACTIVE' and after[changed]=='SCRATCHED' and all(before[k]==after[k] for k in before if k!=changed),'Exact cumulative single withdrawal')
  need(pp['races'][0]['coupled_interests'][0]['members']==['1','1A'] and q['races'][0].get('coupled_interests')==[] and p['notice']['uncoupled_interests']==[{'race':1,'program':'1A','horse':'Seeyouinabit'}],'Official uncoupled survivor')
  need(all(x['entries']==y['entries'] and x['scratches']==y['scratches'] for x,y in zip(pc['races'][1:],c['races'][1:])) and pf['races'][1:]==f['races'][1:],'Unchanged nine canonical races')
  need(p['changed_races']==[1] and p['changed_sequences']==[0,1],'Delta scope')
  result=node('scripts/oaklawn_1211_delta.mjs',{'package':p,'objects':updates,'now':stamp,'prior':original[pk]['raw']});updates.update(result['objects'])
  pci=node('scripts/verify_pci_reader.mjs',{'raw':p['card_raw'],'ordered':p['model_raw'],'meta':updates[ck]['meta'],'date':D,'track':N})
  need(pci['rated']==87,'Confidence customer display')
  print('OAKLAWN_DELTA_PREFLIGHT_PASS',87,15,2,pci,flush=True)
  # Preserve prior public issue and every canonical parent, conditional writes only.
  for k,v in original.items():
   if k==pk:archive='pick-tickets/customer-revisions/'+D+'/'+T+'/r00001-'+sha(v['raw'].encode())[:16]+'.json'
   else:archive=release_root+'previous/'+k.split('/')[-2]+'-'+sha(v['raw'].encode())+'.json'
   immutable(archive,v)
  for k,v in original.items():need(get(k)['etag']==v['etag'],'Concurrent newer product '+k)
  publish_verified_updates(updates,original,write,verify,rollback)
  receipt={'schema_version':1,'status':'VERIFIED_SCRATCH_RELEASE','date':D,'track':N,'slug':T,'packet_sha256':a['raw_sha256'],'races':10,'runners':87,'scratches':9,'changed_races':[1],'changed_sequences':[0,1],'prior_issued_preserved':True,'post_start_display_revision':True,'dfs_status':'NOT_IN_FROZEN_SLATE','pci':pci,'objects':{k:sha(v['raw'].encode()) for k,v in updates.items()},'published_at':stamp}
  rr=C(receipt);v=obj(rr.decode(),{'customer_publish_approved':'true','content_sha256':sha(rr)});immutable(rk,v);old=get(release_root+'latest.json');verify(release_root+'latest.json',v,write(release_root+'latest.json',v,old))
  print('OAKLAWN_NINE_SCRATCHES_STORAGE_AND_READER_PASS',flush=True)
 # Unrelated frozen DFS exclusion is already verified; no fabricated entries.
 need(not any('oaklawn' in x['track'].lower() for x in json.loads(Path('public/fantasy/slate-'+D+'.json').read_text())['races']),'Unexpected frozen DFS roster')
 def api(path):
  req=urllib.request.Request('https://railandryeracing.com'+path,headers={'Cache-Control':'no-cache','User-Agent':'RailRyeScratchQA/1'})
  with urllib.request.urlopen(req,timeout=20) as res:return json.load(res)
 for _ in range(3):
  try:
   items=api('/api/products')['products'];live=items+[v for x in items for v in x.get('included_products',[])]
   need(all(any(v.get('race_date')==D and v.get('category')==cat and v.get('track')==N for v in live) for cat in ('Race Cards','Pick Tickets')),'Catalog delivery')
   pulse=api('/api/race-day-pulse');need(pulse.get('date')==D and pulse.get('status')=='ok','Pulse feed unavailable')
   # Verify current bytes again, not a stale catalog-only success.
   for k,digest in receipt['objects'].items():need(sha(approved(k)['raw'].encode())==digest,'Current object changed '+k)
   print('OAKLAWN_DELTA_LIVE_CATALOG_AND_PULSE_PASS',flush=True)
   delivery={'schema_version':1,'status':'VERIFIED_CUSTOMER_DELIVERY','date':D,'slug':T,'packet_sha256':a['raw_sha256'],'release_receipt_sha256':sha(rr),'dfs_status':'NOT_IN_FROZEN_SLATE','verified_at':datetime.now(timezone.utc).isoformat(),'scope':'CURRENT_CUSTOMER_OBJECTS_AND_READER_PLUS_LIVE_CATALOG_AND_PULSE'}
   raw=C(delivery);v=obj(raw.decode(),{'customer_publish_approved':'true','sha256':sha(raw)});old=get(dk)
   if old:need(json.loads(old['raw'])['release_receipt_sha256']==sha(rr) and old['meta']['sha256']==sha(old['raw'].encode()),'Delivery receipt identity')
   else:immutable(dk,v)
   print('OAKLAWN_DELIVERY_CHECKPOINT_SAVED',flush=True);return
  except Exception as exc:print('OAKLAWN_DELIVERY_RETRY',type(exc).__name__,str(exc)[:130],flush=True)
 raise RuntimeError('Verified current storage; live readback pending')
if __name__=='__main__':main()
