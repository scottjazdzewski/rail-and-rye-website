"""One-time owner-requested late Oaklawn release; no other track writes."""
import os,json,hashlib,base64,zlib,subprocess,urllib.request,time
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
 need(datetime.fromisoformat(D+'T08:00:00+00:00')<=now<datetime.fromisoformat(D+'T18:30:00+00:00'),'Initial supplement must publish before first post')
 a=json.loads(Path('private-ingest/20261211/oaklawn-supplement.json').read_text());enc=Path(a['path']).read_bytes().strip()
 need(a['raw_sha256']=='1e1633f22b0cb59c3bf81988ee5311b8b3f9d33e5bb80fc7a386b58dcb658e7f' and sha(enc)==a['cipher_sha256'],'Sealed identity')
 dz=zlib.decompressobj();raw=dz.decompress(SealedBox(private_key()).decrypt(base64.b64decode(enc,validate=True)),500001)
 need(dz.eof and not dz.unused_data and len(raw)==a['size'] and sha(raw)==a['raw_sha256'],'Payload integrity')
 p=json.loads(raw);c=json.loads(p['card_raw']);f=json.loads(p['model_raw']);q=json.loads(p['proof_raw']);s=q['ssre'];tr=json.loads(p['tri_receipt_raw']);fr=json.loads(p['f4_receipt_raw'])
 need(p['date']==D and p['slug']==T and p['track']==N and q['race_date']==D and q['track']==N,'Scope')
 need(sha(p['tri_receipt_raw'].encode())==s['tri_receipt_sha256'] and sha(p['f4_receipt_raw'].encode())==s['f4_receipt_sha256'] and sha(C(p['notice']))==q['official_changes_sha256'],'Receipt identity')
 need(tr['status']=='PASS_TRI_TJ_V4_PERMANENT_FORWARD_RUNTIME' and tr['source_to_consumed_model_score_parity']=='PASS' and tr['scratch_full_active_field_rerun'] and tr['permanent_tj_v4_role_proof']['all_roles_complete'] and tr['permanent_tj_v4_role_proof']['exact_consumed_model_matrix_verified'] and tr['permanent_tj_v4_role_proof']['trainer_jockey_roles_proven']==176 and tr['scratch_feature_guard_receipt']['status']=='PASS' and tr['scratch_final_utility_receipt']['survivor_probability_drops_without_pace_change']==0,'TRI evidence')
 need(fr['status']=='PASS' and fr['official_scratches_verified'] and not fr['pwin_mutated'] and fr['starter_rows']==88 and fr['pwin_output_sha256']==s['pwin_sha256']==tr['scored_pwin_output_sha256'] and fr['consumed_feature_matrix_sha256']==s['feature_sha256']==tr['scored_79_feature_matrix_sha256'] and fr['pwin_receipt_sha256']==s['tri_receipt_sha256'],'F4 evidence')
 need(p['factor_evaluator_sha256']=='26d720690875a06cef9cf0bb3db4a699e7ca56aa5ed1ca4997717f3c2bfeadac','Factor evaluator')
 need(p['source_pdf_sha256'] in tr['full_source_input_hashes'].values() and p['layout_evidence']['original_sha256']==p['original_pdf_sha256'] and p['layout_evidence']['normalized_sha256']==p['source_pdf_sha256'],'Source layout evidence')
 need(0<=(now-datetime.fromisoformat(q['verified_at'].replace('Z','+00:00'))).total_seconds()<=1800,'Fresh source verification')
 need(sha(p['card_raw'].encode())==q['dashboard_sha256'] and sha(p['model_raw'].encode())==q['ordered_sha256'] and sha(p['baseline_raw'].encode())==q['pulse_same_state']['dashboard_sha256'],'Canonical bytes')
 need(len(c['races'])==10 and sum(len(r['entries']) for r in c['races'])==88 and sum(len(r['scratches']) for r in c['races'])==8 and len(p['pick'])==len(p['menu'])==15,'Inventory')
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
 origstage=get('projections/qa/'+D+'/staged-release.json');need(origstage and origstage['meta'].get('customer_publish_approved')=='true' and all(z['slug']!=T for z in json.loads(origstage['raw'])['tracks']),'Existing slate authority')
 result=node('scripts/oaklawn_1211_supplement.mjs',{'package':p,'objects':updates,'now':stamp});updates.update(result['objects'])
 pci=node('scripts/verify_pci_reader.mjs',{'raw':p['card_raw'],'ordered':p['model_raw'],'meta':updates[ck]['meta'],'date':D,'track':N})
 need(pci['rated']==88,'Confidence customer display')
 print('OAKLAWN_ALL_CUSTOMER_PREFLIGHT_PASS',result['sequences'],pci,flush=True)
 # Do not modify original published tracks or daily research editions.
 original={k:get(k) for k in updates};need(all(v is None or same_object(v,updates[k]) for k,v in original.items()),'Existing Oaklawn product differs; refuse overwrite')
 publish_verified_updates(updates,original,write,verify,rollback)
 need(get('projections/qa/'+D+'/staged-release.json')['raw']==origstage['raw'],'Original slate mutated')
 receipt={'schema_version':1,'race_date':D,'track':N,'status':'VERIFIED_SUPPLEMENT_STORAGE','races':10,'runners':88,'scratches':8,'sequences':15,'dashboard_sha256':q['dashboard_sha256'],'ordered_sha256':q['ordered_sha256'],'official_changes_sha256':q['official_changes_sha256'],'source_pdf_sha256':p['source_pdf_sha256'],'original_pdf_sha256':p['original_pdf_sha256'],'published_at':stamp,'objects':{k:sha(v['raw'].encode()) for k,v in updates.items()}}
 rr=C(receipt);key=root+'catalog-intake.json';old=get(key);v=obj(rr.decode(),{'customer_publish_approved':'true','sha256':sha(rr)})
 if old:need(json.loads(old['raw'])['objects']==receipt['objects'],'Existing supplemental receipt differs')
 else:verify(key,v,write(key,v,None))
 print('OAKLAWN_VERIFIED_STORAGE_READY_FOR_CATALOG',flush=True)
 # Official scratch-only DFS ledger; no salaries or other entries changed.
 dk='fantasy/scratches/'+D+'.json';prior=get(dk);notices=[{'track':N,'race':z['race'],'program':z['program'],'horse':z['horse'],'observed_at':q['latest_notice_received_at'],'source':p['notice']['official_url']} for z in p['notice']['scratches']]
 dfs=node('scripts/publish_fantasy_scratches.mjs',{'notice':{'schema_version':1,'date':D,'notices':notices},'prior':json.loads(prior['raw']) if prior else None})
 dv=obj(dfs['raw'],{'sha256':dfs['sha256'],'official_scratch_only':'true','revision':str(dfs['revision']),'customer_publish_approved':'true'})
 if not same_object(prior,dv):verify(dk,dv,write(dk,dv,prior))
 print('OAKLAWN_DFS_SCRATCH_READBACK',dfs['count'],flush=True)
 for _ in range(18):
  try:
   with urllib.request.urlopen('https://railandryeracing.com/api/products?qa=oaklawn1211-release',timeout=12) as response:items=json.load(response)['products']
   live=items+[v for x in items for v in x.get('included_products',[])]
   if all(any(v.get('race_date')==D and v.get('category')==cat and v.get('track')==N for v in live) for cat in ('Race Cards','Pick Tickets')):
    print('OAKLAWN_LIVE_CATALOG_PASS',flush=True);return
  except Exception as e:print('Catalog readback pending',type(e).__name__,flush=True)
  time.sleep(8)
 raise RuntimeError('Supplement storage verified; catalog readback pending')
if __name__=='__main__':main()
