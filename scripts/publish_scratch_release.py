"""Single receipt-bound scratch publication for an existing daily track."""
import os,json,hashlib,base64,zlib,subprocess,urllib.request,sys,re,argparse
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime,timezone
from zoneinfo import ZoneInfo
import boto3
from botocore.exceptions import ClientError
from nacl.public import SealedBox
from pick_private_score_bridge import private_key,BUCKET,REPO
def sha(b):return hashlib.sha256(b).hexdigest()
def compact(x):return json.dumps(x,separators=(',',':'),ensure_ascii=False,allow_nan=False).encode()
def need(v,m):
 if not v:raise RuntimeError(m)
def clock(s):return datetime.fromisoformat(s.replace('Z','+00:00'))
def main():
 now=datetime.now(timezone.utc);stamp=now.isoformat().replace('+00:00','Z')
 ap=argparse.ArgumentParser();ap.add_argument('--manifest',type=Path,default=Path('private-ingest/scratch-release/current.json'));args=ap.parse_args()
 a=json.loads(args.manifest.read_text())
 D,T=a['date'],a['slug'];need(re.fullmatch(r'[a-z0-9-]+',T) and re.fullmatch(r'\d{4}-\d{2}-\d{2}',D),'Intake identity')
 need(os.environ['GITHUB_REPOSITORY']==REPO and os.environ['GITHUB_REF']=='refs/heads/main','Authority')
 enc=Path(a['path']).read_bytes().strip();need(sha(enc)==a['cipher_sha256'],'Cipher identity')
 dz=zlib.decompressobj();raw=dz.decompress(SealedBox(private_key()).decrypt(base64.b64decode(enc,validate=True)),2000001)
 need(dz.eof and not dz.unused_data and len(raw)<2000001 and sha(raw)==a['raw_sha256'],'Packet identity')
 p=json.loads(raw);N=p['track'];q=p['proof'];s=q['ssre'];n=p['notice'];tr=json.loads(p['tri_receipt_raw']);fr=json.loads(p['f4_receipt_raw'])
 need(p['date']==D and p['slug']==T and q['race_date']==D and q['track']==N and n['race_date']==D and n['track']==N,'Date/track')
 need(not a.get('notice_at') or a['notice_at']==n['latest_notice_received_at'],'Queue notice identity')
 need(sha(compact(n))==q['official_changes_sha256'] and sha(p['tri_receipt_raw'].encode())==s['tri_receipt_sha256'] and sha(p['f4_receipt_raw'].encode())==s['f4_receipt_sha256'],'Receipt hashes')
 need(tr['status']=='PASS_TRI_TJ_V4_PERMANENT_FORWARD_RUNTIME' and tr['source_to_consumed_model_score_parity']=='PASS' and tr['scratch_full_active_field_rerun'] and tr['scratch_feature_guard_receipt']['status']=='PASS' and tr['scratch_final_utility_receipt']['survivor_probability_drops_without_pace_change']==0 and tr['permanent_tj_v4_role_proof']['all_roles_complete'] and tr['permanent_tj_v4_role_proof']['exact_consumed_model_matrix_verified'] and tr['permanent_tj_v4_role_proof']['trainer_jockey_roles_proven']==2*s['active_runners'],'TRI gate')
 need(fr['status']=='PASS' and fr['official_scratches_verified'] and not fr['pwin_mutated'] and fr['pwin_output_sha256']==s['pwin_sha256']==tr['scored_pwin_output_sha256'] and fr['consumed_feature_matrix_sha256']==s['feature_sha256']==tr['scored_79_feature_matrix_sha256'] and fr['pwin_receipt_sha256']==s['tri_receipt_sha256'] and fr['starter_rows']==s['active_runners'] and tr['prescratch_reference_output_sha256']==s['prescratch_reference_output_sha256'],'F4 gate')
 need(p['factor_evaluator_sha256']=='26d720690875a06cef9cf0bb3db4a699e7ca56aa5ed1ca4997717f3c2bfeadac','Factor authority')
 client=boto3.client('s3',region_name='auto',endpoint_url='https://'+os.environ['TRI_CLOUDFLARE_ACCOUNT_ID'].strip()+'.r2.cloudflarestorage.com',aws_access_key_id=os.environ['TRI_R2_ACCESS_KEY_ID'].strip(),aws_secret_access_key=os.environ['TRI_R2_SECRET_ACCESS_KEY'].strip())
 def get(k):
  try:
   o=client.get_object(Bucket=BUCKET,Key=k);return {'raw':o['Body'].read().decode(),'meta':o['Metadata'],'etag':o['ETag']}
  except ClientError as e:
   if e.response['Error']['Code'] in ('404','NoSuchKey','NotFound'):return None
   raise
 def put(k,v,prior):
  client.put_object(Bucket=BUCKET,Key=k,Body=v['raw'].encode(),ContentType='application/json',CacheControl='private,no-store',Metadata=v['meta'],**({'IfMatch':prior['etag']} if prior else {'IfNoneMatch':'*'}))
  r=get(k);need(r['raw']==v['raw'] and all(r['meta'].get(x)==y for x,y in v['meta'].items()),'Readback '+k);return r
 def immutable(k,v):
  old=get(k)
  if old:need(old['raw']==v['raw'],'Archive conflict '+k)
  else:put(k,v,None)
 def node(script,x):
  r=subprocess.run(['node',script],input=compact(x),capture_output=True)
  need(r.returncode==0,'Reader gate: '+r.stderr.decode(errors='replace')[-2000:]);return json.loads(r.stdout)
 def obj(x,meta):return {'raw':compact(x).decode(),'meta':meta}
 root='production/scratch-release/'+D+'/'+T+'/'
 receiptkey=root+'receipts/'+a['raw_sha256']+'.json'
 prior_release=get(receiptkey)
 if prior_release:
  r=json.loads(prior_release['raw'])
  need(prior_release['meta'].get('customer_publish_approved')=='true' and prior_release['meta'].get('content_sha256')==sha(prior_release['raw'].encode()) and r['status']=='VERIFIED_SCRATCH_RELEASE' and r['packet_sha256']==a['raw_sha256'] and r['date']==D and r['slug']==T,'Stored release receipt integrity')
  print('ALREADY_RELEASED_REUSE_VERIFIED_RECEIPT',D,T,flush=True);return
 need(0<=(now-clock(q['verified_at'])).total_seconds()<=1800,'Official recheck expired')
 # DFS consumes only official withdrawals, never model prices.
 dk='fantasy/scratches/'+D+'.json';prior=get(dk);old=json.loads(prior['raw']) if prior else None
 notices=[{'track':N,'race':x['race'],'program':x['program'],'horse':x['horse'],'observed_at':n['latest_notice_received_at'],'source':n['official_url']} for x in n['scratches']]
 dfs=node('scripts/publish_fantasy_scratches.mjs',{'notice':{'schema_version':1,'date':D,'notices':notices},'prior':old})
 dv={'raw':dfs['raw'],'meta':{'sha256':dfs['sha256'],'official_scratch_only':'true','revision':str(dfs['revision']),'customer_publish_approved':'true'}}
 if not prior or prior['raw']!=dv['raw'] or any(prior['meta'].get(k)!=v for k,v in dv['meta'].items()):
  if prior:immutable(root+'previous/dfs-'+sha(prior['raw'].encode())+'.json',prior)
  put(dk,dv,prior)
 print('DFS_SCRATCH_READBACK_SALARIES_UNCHANGED',dfs['count'],flush=True)
 objects={};original={};updates={}
 def load(k):
  if k not in original:
   original[k]=get(k)
   if original[k]:objects[k]={x:original[k][x] for x in ('raw','meta')}
  return json.loads(original[k]['raw']) if original[k] else None
 # Bounded parallel reads, deduplicated across prefixes. Writes still serialized
 # and guarded by existing compare-and-swap + full readback.
 prefixes=['projections/dashboard/'+D+'/','projections/f4-ordered/'+D+'/','projections/qa/'+D+'/final-fields/','projections/qa/'+D+'/supplemental-release/','pick-tickets/staging/'+D+'/','pick-tickets/construction-revisions/'+D+'/','pick-tickets/customer-revisions/'+D+'/','racing-intelligence/product-tabs/pick-tickets/'+D+'/','racing-intelligence/target-list/'+D+'/']
 def list_keys(prefix):
  return [o['Key'] for page in client.get_paginator('list_objects_v2').paginate(Bucket=BUCKET,Prefix=prefix) for o in page.get('Contents',[]) if o['Key'].endswith('.json')]
 with ThreadPoolExecutor(max_workers=4) as pool:
  keys=set(k for batch in pool.map(list_keys,prefixes) for k in batch)
  keys.update(['projections/qa/'+D+'/staged-release.json','racing-intelligence/product-tabs/longshot-radar/'+D+'.json','racing-intelligence/product-tabs/target-list/'+D+'.json','intelligence/longshot-radar/review/'+D+'.json'])
  ordered=sorted(keys)
  for k,v in zip(ordered,pool.map(get,ordered)):
   original[k]=v
   if v:objects[k]={x:v[x] for x in ('raw','meta')}
 print('RELEASE_INVENTORY_LOADED',len(original),flush=True)
 ck='projections/dashboard/'+D+'/'+T+'.json';fk='projections/f4-ordered/'+D+'/'+T+'.json';qk='projections/qa/'+D+'/final-fields/'+T+'.json';bk='race-day-pulse/same-state/'+D+'/'+T+'.json'
 c=load(ck);f=load(fk);priorproof=load(qk);load(bk)
 need(c['track_name']==N and c['race_date']==D and original[ck]['meta']['customer_publish_approved']=='true','Current card identity')
 if priorproof:need(clock(priorproof['latest_notice_received_at'])<=clock(n['latest_notice_received_at']),'Newer official notice')
 cr=load('projections/qa/'+D+'/conditional-roster/'+T+'.json')
 def norm(x):return ' '.join(x.casefold().split())
 exclusions={(z['race'],str(z['program'])) for z in (cr or {}).get('conditional_roster',[]) if z['status']=='NOT_DRAWN'}
 earlier={r['race_number']:r for r in c['races']}
 first=min(datetime.combine(datetime.fromisoformat(D).date(),datetime.strptime(r['post_time_et'].replace(' ET','').strip().upper(),'%I:%M %p').time(),ZoneInfo('America/New_York')) for r in c['races'])
 need((first-now).total_seconds()>120,'Pre-off cutoff')
 newr=[];base=[]
 for r in p['races']:
  i=r['race_number'];oldr=earlier[i];proofr=next(x for x in q['races'] if x['race_number']==i)
  orig={str(z['program']):norm(z['horse']) for z in proofr['original']}
  oldnames={str(z['program_number']):norm(z['horse_name']) for z in oldr['entries']+oldr.get('scratches',[])}
  need(all(orig.get(k)==v for k,v in oldnames.items()) and set(orig)-set(oldnames)<={k for j,k in exclusions if j==i},'Prior original roster mismatch R'+str(i))
  nr={**oldr,'entries':r['entries'],'scratches':r['scratches'],'scratch_count':len(r['scratches']),'pace':r['pace'],'track_condition':n.get('condition') or oldr.get('track_condition'),'surface':n.get('surface') or oldr.get('surface')}
  if str(i) in n['distance_changes']:nr['distance']=n['distance_changes'][str(i)]
  if i in n['surface_changes']:nr['temporary_rail_feet']=None
  newr.append(nr)
  b=next(v for v in p['same_state'] if v['race_number']==i)
  base.append({k:nr.get(k) for k in ('race_number','surface','distance','track_condition','temporary_rail_feet','pace','post_time_et')}|{'entries':b['entries']})
 lineage={'tri_sha256':s['tri_receipt_sha256'],'f4_sha256':s['f4_receipt_sha256'],'prescratch_parent_sha256':fr['parent_prescratch_receipt_sha256'],'official_changes_sha256':q['official_changes_sha256']}
 c.update(races=newr,projection_status='scratch_final',factor_basis='verified_scratch_final',ssre_version='1.4.1',track_condition=n.get('condition') or c.get('track_condition'),model_receipts=lineage,swd_interim_policy=s['swd_interim_policy'])
 f.update(races=[r['model'] for r in p['races']],scratch_state='SCRATCH_FINAL',f4_receipt_sha256=s['f4_receipt_sha256'],prefix_file_sha256=p['prefix_file_sha256'],badge_sha256=p['badge_sha256'],source_sha256=p['source_pdf_sha256'],dashboard_receipts=lineage,swd_interim_policy=s['swd_interim_policy'])
 meta={'customer_publish_approved':'true','source_sha256':p['source_pdf_sha256'],'badge_sha256':p['badge_sha256'],'f4_receipt_sha256':s['f4_receipt_sha256'],'uploaded_at':stamp,'stage':'SCRATCH_FINAL','engine_version':'1.4.1','official_changes_sha256':q['official_changes_sha256']}
 def propose(k,v,m):
  load(k);updates[k]=obj(v,m);objects[k]=updates[k]
 propose(ck,c,meta);propose(fk,f,meta)
 baseline={'schema_version':1,'race_date':D,'track_name':N,'projection_status':'prescratch','factor_basis':'verified_prescratch','races':base}
 propose(bk,baseline,{'customer_publish_approved':'true','engine_version':'1.4.1','prescratch_pwin_sha256':s['prescratch_reference_output_sha256']})
 q.update(dashboard_sha256=sha(compact(c)),ordered_sha256=sha(compact(f)),pulse_same_state={'status':'VERIFIED_SAME_STATE_PRESCRATCH','prescratch_pwin_sha256':s['prescratch_reference_output_sha256'],'tri_receipt_sha256':s['tri_receipt_sha256'],'dashboard_sha256':sha(compact(baseline))})
 propose(qk,q,meta|{'content_sha256':sha(compact(q))})
 # Every numeric qualifier must be accounted for; only source-reviewed PASS candidates enter.
 def ml(e):
  x,y=re.split('[-/]',e['morning_line']);return int(x)/int(y)
 decisions={(d['race'],d['program']):d for d in p['editorial']};used=set();rad=[];target=[]
 for r in newr:
  i=r['race_number'];es=r['entries'];g=sorted(es,key=ml);fav=g[0]
  for e in es:
   prob=e['win_probability_exact']/100;net=ml(e)
   rd=net>=6 and prob>=1/7 and prob*(1+net)-1>=.5
   td=ml(g[0])<ml(g[1]) and e['win_probability_exact']-fav['win_probability_exact']>=10 and net>max(ml(fav),1/prob-1)
   if not(rd or td):continue
   k=(i,e['program_number']);need(k in decisions,'Missing editorial decision');d=decisions[k];used.add(k)
   if rd:
    need(d.get('radar') in ('PASS','HOLD'),'Radar decision')
    if d['radar']=='PASS':rad.append({'track':N,'race_number':i,'program_number':e['program_number'],'horse_name':e['horse_name'],'original_morning_line':e['morning_line'],'pwin_exact':prob,'pwin_display':e['win_probability'],'fair_odds_display':e['fair_odds'],'jockey':e['jockey'],'trainer':e['trainer'],'betting_case':d['case'],'source_causal_evidence':d['evidence'],'counterargument_checked':d['counter'],'post_time_et':r['post_time_et']})
   if td:
    need(d.get('target') in ('PASS','HOLD'),'Target decision')
    if d['target']=='PASS':
     rt=lambda v:{k:v[k] for k in ('program_number','horse_name','morning_line','win_probability','win_probability_exact','fair_odds','trainer','jockey')}
     target.append({**{k:r[k] for k in ('race_number','post_time_et','surface','distance','conditions','race_name','is_stakes')},'rank':1,'track':N,'tier':'STRONG','analysis':d['analysis'],'favorite':rt(fav),'attack':rt(e),'also_live':None,'scratches':r['scratches']})
 need(used==set(decisions),'Editorial coverage differs')
 p.update(radar=rad,target=target,decisions=p['editorial'])
 result=node('scripts/publish_scratch_products.mjs',{'package':p,'objects':objects,'now':stamp,'mode':'all'})
 for k,v in result.pop('objects').items():load(k);updates[k]=v
 print('ALL_CUSTOMER_READER_GATES_PASS',result,flush=True)
 with urllib.request.urlopen(urllib.request.Request('https://railandryeracing.com/api/products',headers={'User-Agent':'RailRyeReleaseQA/1','Cache-Control':'no-cache'}),timeout=20) as resp:items=json.load(resp)['products']
 live=items+[v for x in items for v in x.get('included_products',[])]
 need(all(any(v.get('race_date')==D and v.get('category')==cat and v.get('track')==N for v in live) for cat in ('Race Cards','Pick Tickets')),'Live catalog missing track')
 need(all(any(v.get('race_date')==D and v.get('category')==cat for v in live) for cat in ('Longshot Radar','Target List')),'Live intelligence listing missing')
 for k,v in updates.items():
  prior=original[k];cur=get(k);need((cur or {}).get('etag')==(prior or {}).get('etag'),'Concurrent change '+k)
  if prior:immutable(root+'previous/'+sha(prior['raw'].encode())+'.json',prior)
  immutable(root+'prepared/'+a['raw_sha256']+'/'+k,v|{'meta':v['meta']|{'customer_publish_approved':'false'}})
 need((first-datetime.now(timezone.utc)).total_seconds()>120 and (datetime.now(timezone.utc)-clock(q['verified_at'])).total_seconds()<=1800,'Publication cutoff')
 written=[]
 try:
  for k,v in updates.items():written.append((k,put(k,v,original[k])))
  for k,v in updates.items():need(get(k)['raw']==v['raw'],'Final product readback '+k)
 except Exception:
  for k,cur in reversed(written):
   prior=original[k]
   if prior:put(k,prior,cur)
   else:client.delete_object(Bucket=BUCKET,Key=k,IfMatch=cur['etag'])
  raise
 receipt={'schema_version':1,'status':'VERIFIED_SCRATCH_RELEASE','date':D,'track':N,'slug':T,'packet_sha256':a['raw_sha256'],'races':s['races'],'runners':s['active_runners'],'scratches':len(n['scratches']),'results':result,'dfs_revision':dfs['revision'],'objects':{k:sha(v['raw'].encode()) for k,v in updates.items()},'published_at':stamp}
 rr=obj(receipt,{'customer_publish_approved':'true','content_sha256':sha(compact(receipt))})
 immutable(receiptkey,rr);put(root+'latest.json',rr,get(root+'latest.json'))
 print('VERIFIED_SCRATCH_RELEASE',D,T,s['races'],s['active_runners'],len(n['scratches']),result,flush=True)
if __name__=='__main__':main()
