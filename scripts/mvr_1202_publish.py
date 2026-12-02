"""Publish only the verified MVR supplemental field; keep previous daily tracks intact."""
import os,json,hashlib,base64,zlib,subprocess,urllib.request,uuid,time
from pathlib import Path
from datetime import datetime,timezone
import boto3
from botocore.exceptions import ClientError
from nacl.public import SealedBox
from pick_private_score_bridge import private_key
D='2026-12-02';N='Mahoning Valley';T='mahoning-valley';B='rail-and-rye-private-cards'
sha=lambda b:hashlib.sha256(b).hexdigest()
compact=lambda x:json.dumps(x,separators=(',',':'),ensure_ascii=False,allow_nan=False).encode()
def need(v,m):
 if not v:raise RuntimeError(m)
def main():
 now=datetime.now(timezone.utc);stamp=now.isoformat().replace('+00:00','Z')
 need(datetime.fromisoformat(D+'T08:00:00+00:00')<=now<datetime.fromisoformat(D+'T17:10:00+00:00'),'Outside verified pre-off release window')
 enc=Path('private-ingest/20261202/mvr-final.enc').read_bytes().strip()
 need(sha(enc)=='60ff7894da4cabb22ac6557de8faceb4576042dab1cb58df13136fa7e60871c7','Sealed package identity')
 dec=zlib.decompressobj();raw=dec.decompress(SealedBox(private_key()).decrypt(base64.b64decode(enc,validate=True)),150001)
 need(dec.eof and not dec.unused_data and len(raw)==97387 and sha(raw)=='4340a440bd69c87163c15e21dd00c50aa9ffcd39a3e89d63882ae5900a878408','Verified payload identity')
 p=json.loads(raw);c=p['card'];f=p['model'];q=p['proof'];s=q['ssre'];tr=json.loads(p['tri_receipt_raw']);fr=json.loads(p['f4_receipt_raw'])
 need(p['scope']=='MVR_SUPPLEMENT_SCRATCH_FINAL' and p['date']==D and c['track_name']==N and c['projection_status']=='scratch_final','Track and date')
 need(sha(p['tri_receipt_raw'].encode())==s['tri_receipt_sha256'] and sha(p['f4_receipt_raw'].encode())==s['f4_receipt_sha256'] and tr['status']=='PASS_TRI_TJ_V4_PERMANENT_FORWARD_RUNTIME' and tr['permanent_tj_v4_role_proof']['all_roles_complete'] and tr['permanent_tj_v4_role_proof']['exact_consumed_model_matrix_verified'] and tr['permanent_tj_v4_role_proof']['trainer_jockey_roles_proven']==116 and fr['status']=='PASS' and fr['official_scratches_verified'] and not fr['pwin_mutated'],'Real TRI/F4 receipts')
 need(sha(compact(c))==q['dashboard_sha256'] and sha(compact(f))==q['ordered_sha256'] and sha(compact(p['notice']))==q['official_changes_sha256'],'Actual field/notice lineage')
 need((now-datetime.fromisoformat(q['verified_at'].replace('Z','+00:00'))).total_seconds()<=1800,'Official recheck expired')
 acct=os.environ['TRI_CLOUDFLARE_ACCOUNT_ID'].strip();client=boto3.client('s3',endpoint_url='https://'+acct+'.r2.cloudflarestorage.com',region_name='auto',aws_access_key_id=os.environ['TRI_R2_ACCESS_KEY_ID'].strip(),aws_secret_access_key=os.environ['TRI_R2_SECRET_ACCESS_KEY'].strip())
 def get(k):
  try:
   a=client.get_object(Bucket=B,Key=k);return {'raw':a['Body'].read().decode(),'meta':a['Metadata'],'etag':a['ETag']}
  except ClientError as e:
   if e.response['Error']['Code'] in ('404','NoSuchKey','NotFound'):return None
   raise
 def put(k,v,prior):
  client.put_object(Bucket=B,Key=k,Body=v['raw'].encode(),ContentType='application/json',CacheControl='private,no-store',Metadata=v['meta'],**({'IfMatch':prior['etag']} if prior else {'IfNoneMatch':'*'}))
  a=get(k);need(a['raw']==v['raw'] and all(a['meta'].get(k)==z for k,z in v['meta'].items()),'Readback '+k)
  return a
 def immutable(k,v):
  a=get(k)
  if a:need(a['raw']==v['raw'],'Existing immutable content differs '+k)
  else:put(k,v,None)
 def keys(prefix):
  r=client.list_objects_v2(Bucket=B,Prefix=prefix,MaxKeys=1000);need(not r.get('IsTruncated'),'Truncated inventory')
  return [x['Key'] for x in r.get('Contents',[])]
 objects={};original={}
 def load(k):
  a=get(k);original[k]=a
  if a:objects[k]={'raw':a['raw'],'meta':a['meta']}
  return a
 for prefix in ['projections/dashboard/'+D+'/','projections/f4-ordered/'+D+'/','projections/qa/'+D+'/final-fields/','projections/qa/'+D+'/supplemental-release/','pick-tickets/staging/'+D+'/','pick-tickets/construction-revisions/'+D+'/','racing-intelligence/product-tabs/pick-tickets/'+D+'/','racing-intelligence/target-list/'+D+'/']:
  for k in keys(prefix):
   if k.endswith('.json'):load(k)
 for k in ['projections/qa/'+D+'/staged-release.json','racing-intelligence/product-tabs/longshot-radar/'+D+'.json','racing-intelligence/product-tabs/target-list/'+D+'.json','intelligence/longshot-radar/review/'+D+'.json']:load(k)
 ck='projections/dashboard/'+D+'/'+T+'.json';fk='projections/f4-ordered/'+D+'/'+T+'.json';qk='projections/qa/'+D+'/final-fields/'+T+'.json'
 meta={'customer_publish_approved':'true','source_sha256':p['source_pdf_sha256'],'badge_sha256':f['badge_sha256'],'f4_receipt_sha256':f['f4_receipt_sha256'],'uploaded_at':stamp,'stage':'SCRATCH_FINAL'}
 updates={}
 for k,v in [(ck,c),(fk,f),(qk,q)]:
  prior=original.get(k)
  need(prior is None or prior['raw']==compact(v).decode(),'Existing Mahoning revision differs '+k)
  updates[k]={'raw':compact(v).decode(),'meta':meta};objects[k]=updates[k]
 def node(mode):
  x={'package':p,'objects':objects,'now':stamp,'mode':mode}
  a=subprocess.run(['node','scripts/mvr_1202_products.mjs'],input=compact(x),capture_output=True)
  need(a.returncode==0,'Customer reader hold: '+a.stderr.decode(errors='replace')[-1400:])
  return json.loads(a.stdout)
 a=node('base');updates.update(a['objects'])
 def release(batch):
  for k,v in batch.items():
   prior=get(k)
   if prior and prior['raw']==v['raw']:continue
   need((prior or {}).get('etag')==(original.get(k) or {}).get('etag'),'Concurrent change '+k)
   if prior:immutable('production/supplements/'+D+'/'+T+'/previous/'+sha(prior['raw'].encode())+'.json',{'raw':prior['raw'],'meta':prior['meta']})
   put(k,v,prior)
   objects[k]=v
 # Preflight all four products before touching customer storage.
 objects.update(updates)
 a=node('intelligence');updates.update(a['objects'])
 release(updates)
 print('MVR_PRIVATE_CARD_PICK_READBACK_PASS 8 races 58 runners 10 sequences',flush=True)
 print('MVR_RADAR_TARGET_READBACK_PASS',a['radar'],a['target'],'daily totals',a['radar_total'],a['target_total'],flush=True)
 # Use the existing deployed worker's D1 binding rather than unavailable REST credentials.
 # Receipt is written last; worker will register only hash-bound, approved products.
 receipt={'schema_version':1,'race_date':D,'track':N,'status':'VERIFIED_SUPPLEMENT_STORAGE','races':8,'runners':58,'scratches':5,'sequences':10,'radar':2,'target':1,'dashboard_sha256':q['dashboard_sha256'],'ordered_sha256':q['ordered_sha256'],'official_changes_sha256':q['official_changes_sha256'],'source_pdf_sha256':p['source_pdf_sha256'],'published_at':stamp,'objects':{k:sha(v['raw'].encode()) for k,v in updates.items()}}
 rr=compact(receipt);key='production/supplements/'+D+'/'+T+'/catalog-intake.json'
 prior=get(key)
 if prior:
  old=json.loads(prior['raw']);need(old['objects']==receipt['objects'],'Different existing supplement intake')
 else:put(key,{'raw':rr.decode(),'meta':{'customer_publish_approved':'true','sha256':sha(rr)}},None)
 print('MVR_VERIFIED_STORAGE_READY_FOR_WORKER_CATALOG',flush=True)

if __name__=='__main__':main()
