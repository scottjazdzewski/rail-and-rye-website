"""Publish reproducible corrected Dec 2 prescratch fields and all affected paid derivatives.
No model changes, no official scratches inferred, no plaintext customer data in logs."""
import base64,hashlib,json,math,os,re,subprocess,sys,zlib,copy,urllib.request
from pathlib import Path
from datetime import datetime,timezone
from zoneinfo import ZoneInfo
from nacl.public import SealedBox
from pick_private_score_bridge import private_key,BUCKET,REPO
from rr_1202_stage import validate
import boto3
from botocore.exceptions import ClientError
D='2026-12-02';ROOT='production/corrections/'+D+'/source-preparation-0002/';SOURCE='6f93f8031c066ab612d2e08d902f4c202937b283b529fe319999d6fb33f51887';PARENT='a432c33a5f562b9a3e1260a0a18d9a527f4fde5534c8de4f84bcf250a95ef26d'
ENC='794adb5b7125de0e8003ec070fc0ab48fb735790d86459027fe8dcac7ab9c4fd';PACKET='3fb318df8cbecba75800ce5459d076a58930074a9ba1d2bfd10336a50c20bf03'
SCOPE={'charles-town':[5,8],'delta-downs':[3],'mountaineer':[8],'tampa-bay-downs':[6],'turfway-park':[1,2,4,5,8,9]}
EXPECTED_EXCLUSIONS={'CT':{5:{'11','12'},8:{'11'}},'DED':{3:{'11','12'}},'MNR':{8:{'11'}},'TAM':{6:{'1','6'}},'TP':{1:{'13','14'},2:{'13','14'},4:{'13','14'},5:{'13'},8:{'13','14'},9:{'13','14'}}}
def need(ok,msg):
 if not ok:raise RuntimeError(msg)
def compact(x):return json.dumps(x,ensure_ascii=False,separators=(',',':'),allow_nan=False).encode()
def sha(x):return hashlib.sha256(x).hexdigest()
def norm(s):return ' '.join(str(s).casefold().split())
def slug(s):return re.sub(r'[^a-z0-9]+','-',norm(s)).strip('-')
def ml(s):
 a,b=re.split('[-/]',s);return int(a)/int(b)
def stamp():return datetime.now(timezone.utc).isoformat().replace('+00:00','Z')
def customerkey(cat,track=''):return 'racing-intelligence/product-tabs/'+cat+'/'+D+('/'+track if track else '')+'.json'
def main():
 need(os.environ.get('GITHUB_REPOSITORY')==REPO and os.environ.get('GITHUB_REF')=='refs/heads/main','Authorized release repository')
 need(datetime.now(ZoneInfo('America/New_York')).date().isoformat()==D,'Correction date ended')
 enc=Path('private-ingest/20261202/corrected-release.enc').read_bytes()
 need(sha(enc)==ENC,'Sealed transport hash')
 dec=zlib.decompressobj();raw=dec.decompress(SealedBox(private_key()).decrypt(base64.b64decode(enc,validate=True)),500001)
 need(dec.eof and not dec.unused_data and len(raw)==416420 and sha(raw)==PACKET,'Actual correction package identity')
 p=json.loads(raw);need(p['date']==D and p['source_sha256']==SOURCE and p['parent_manifest_sha256']==PARENT and set(p['tracks'])==set(SCOPE),'Correction identity')
 s=boto3.client('s3',endpoint_url='https://'+os.environ['TRI_CLOUDFLARE_ACCOUNT_ID'].strip()+'.r2.cloudflarestorage.com',region_name='auto',aws_access_key_id=os.environ['TRI_R2_ACCESS_KEY_ID'].strip(),aws_secret_access_key=os.environ['TRI_R2_SECRET_ACCESS_KEY'].strip())
 def get(k,optional=False):
  try:
   o=s.get_object(Bucket=BUCKET,Key=k);return {'raw':o['Body'].read().decode('utf8'),'meta':o.get('Metadata',{}),'etag':o['ETag']}
  except ClientError as e:
   if optional and e.response['Error']['Code'] in ('NoSuchKey','404','NotFound'):return None
   raise
 def write(k,v,prior=None):
  b=v['raw'].encode();kw={'IfMatch':prior['etag']} if prior else {'IfNoneMatch':'*'}
  s.put_object(Bucket=BUCKET,Key=k,Body=b,ContentType='application/json',CacheControl='private,no-store',Metadata=v['meta'],**kw)
  a=get(k);need(a['raw']==v['raw'] and all(a['meta'].get(k)==val for k,val in v['meta'].items()),'Private readback failed '+k)
  return a
 def immutable(k,v):
  old=get(k,True)
  if old is not None:need(old['raw']==v['raw'] and all(old['meta'].get(k)==val for k,val in v['meta'].items()),'Immutable conflict '+k)
  else:write(k,v)
 old={};objects={};replacements={};now=stamp()
 def capture(k,optional=False):
  a=get(k,optional);old[k]=a
  if a is not None:objects[k]={'raw':a['raw'],'meta':a['meta']}
  return json.loads(a['raw']) if a else None
 def propose(k,x,meta):
  v={'raw':compact(x).decode(),'meta':meta};objects[k]=v;replacements[k]=v
 def approved(k):
  a=old[k];need(a and a['meta'].get('customer_publish_approved')=='true','Original object not approved '+k)
  return a
 mk='projections/qa/'+D+'/staged-release.json';manifest=capture(mk);need(sha(approved(mk)['raw'].encode())==PARENT and manifest['status']=='VERIFIED_STAGED' and manifest['source_sha256']==SOURCE and len(manifest['tracks'])==8,'Original manifest changed')
 stagekey='pick-tickets/staging/'+D+'/revision-0001.json';stage=capture(stagekey);need(old[stagekey]['meta'].get('sha256')==sha(old[stagekey]['raw'].encode()) and stage['revision']==1 and len(stage['tracks'])==8,'Original Pick stage')
 earliest=[];cards=[];revised=[];proofs=[];totalchanged=0
 for mt in manifest['tracks']:
  t=mt['slug'];ck='projections/dashboard/'+D+'/'+t+'.json';fk='projections/f4-ordered/'+D+'/'+t+'.json';rk='projections/qa/'+D+'/conditional-roster/'+t+'.json';pk=customerkey('pick-tickets',t)
  c=capture(ck);f=capture(fk);r=capture(rk);prior=capture(pk);need(sha(approved(ck)['raw'].encode())==mt['dashboard_sha256'] and sha(approved(fk)['raw'].encode())==mt['ordered_sha256'] and c['projection_status']=='prescratch' and prior['status']=='initial_current','Current field changed '+t)
  approved(rk);approved(pk)
  if t not in SCOPE:cards.append(c);continue
  a=p['tracks'][t];code=a['code'];tri=json.loads(a['tri_receipt_raw']);fr=json.loads(a['f4_receipt_raw']);tr=next(v for v in p['replay_summary']['tracks'] if v['track']==code)
  need(a['changed_races']==SCOPE[t] and len(a['races'])==mt['races'] and sum(len(v['entries']) for v in a['races'])==mt['runners'] and a['original_pdf_sha256']==r['original_pdf_sha256']==tr['original_sha256'] and a['scoring_pdf_sha256']==tr['prepared_sha256'],'Source roster '+t)
  ex={}
  for z in r['conditional_roster']:
   need(z['status']=='NOT_DRAWN','Not an initial conditional exclusion');ex.setdefault(z['race'],set()).add(z['program'])
  need(ex==EXPECTED_EXCLUSIONS[code] and tr['status']=='PASS_PREPARED_PDF_SPAN_FIDELITY' and tr['inputs_equal'] and tr['replay_output_sha256']['pwin.csv']==a['pwin_sha256'] and tr['replay_output_sha256']['effective.csv']==a['feature_sha256'],'Rebuilt identical-input proof '+t)
  need(sha(a['tri_receipt_raw'].encode())==a['tri_receipt_sha256'] and sha(a['f4_receipt_raw'].encode())==a['f4_receipt_sha256'] and tri['status']=='PASS_TRI_TJ_V4_PERMANENT_FORWARD_RUNTIME' and tri['source_to_consumed_model_score_parity']=='PASS' and tri['rating_resolution_gate']['status']=='PASS' and tri['rating_resolution_gate']['model_feature_count']==79 and tri['rating_resolution_gate']['unresolved_fields']==0 and tri['permanent_tj_v4_role_proof']['all_roles_complete'] and tri['permanent_tj_v4_role_proof']['trainer_jockey_roles_proven']==2*mt['runners'] and tri['permanent_tj_v4_role_proof']['exact_consumed_model_matrix_verified'] and tri['scored_pwin_output_sha256']==a['pwin_sha256'] and tri['scored_79_feature_matrix_sha256']==a['feature_sha256'],'Actual TRI proof '+t)
  need(tri['swd_interim_policy']==a['swd'] and a['swd']['gamma']==.925 and a['swd']['status']=='PASS' and fr['status']=='PASS' and fr['pwin_output_sha256']==a['pwin_sha256'] and fr['pwin_receipt_sha256']==a['tri_receipt_sha256'] and fr['consumed_feature_matrix_sha256']==a['feature_sha256'] and fr['starter_rows']==mt['runners'] and fr['race_count']==mt['races'] and fr['scratch_state']=='PRESCRATCH' and not fr['pwin_mutated'],'Actual F4 proof '+t)
  need(a['factor_evaluator_sha256']=='26d720690875a06cef9cf0bb3db4a699e7ca56aa5ed1ca4997717f3c2bfeadac','Factor authority')
  ar={v['race_number']:v for v in a['races']};changes=[]
  for race in c['races']:
   n=race['race_number'];new=ar[n];original={e['program_number']:e for e in race['entries']};need(set(original)=={e['program_number'] for e in new['entries']},'Active roster changed '+t+' R'+str(n))
   different=False;nextentries=[]
   for e in new['entries']:
    o=original[e['program_number']]
    need(norm(e['horse_name'])==norm(o['horse_name']) and ml(e['morning_line'])==ml(o['morning_line']),'Source identity or morning line mismatch '+t+' R'+str(n))
    # The new source-verified role identity is carried; no role or score is inferred from old display.
    need(bool(e['trainer']) and bool(e['jockey']),'Connection source absent '+t)
    if abs(o['win_probability_exact']-e['win_probability_exact'])>1e-7:different=True
    e={**o,**e,'horse_name':o['horse_name'],'morning_line':o['morning_line']}
    nextentries.append(e)
   if different:changes.append(n)
   race['entries']=nextentries;race['pace']=new['pace']
   post=str(race['post_time_et']).replace(' ET','').strip().upper()
   earliest.append(datetime.combine(datetime.fromisoformat(D).date(),datetime.strptime(post,'%I:%M %p').time(),ZoneInfo('America/New_York')))
  need(sorted(changes)==SCOPE[t],'Unexpected PWIN change scope '+t+' '+str(changes))
  totalchanged+=len(changes)
  c['model_receipts']['tri_sha256']=a['tri_receipt_sha256'];c['model_receipts']['f4_sha256']=a['f4_receipt_sha256'];c['swd_interim_policy']=a['swd']
  f.update(f4_receipt_sha256=a['f4_receipt_sha256'],prefix_file_sha256=a['prefix_file_sha256'],badge_sha256=a['badge_sha256'],swd_interim_policy=a['swd'],races=[ar[v['race_number']]['model'] for v in c['races']])
  if 'dashboard_receipts' in f:f['dashboard_receipts']=c['model_receipts']
  r['scoring_pdf_sha256']=a['scoring_pdf_sha256']
  # Reuse original production release validation: source race facts, DD menu, all 5 factors, exact F4 and real member reader.
  spec={**mt,'race_numbers':[v['race_number'] for v in c['races']],'dd_starts':[v['first_race_number'] for v in c['daily_double_pools']]}
  validate(c,f,r.get('pending_jockeys',[]),spec,{'date':D,'source_sha256':SOURCE})
  meta={**old[ck]['meta'],'uploaded_at':now,'source_sha256':SOURCE,'badge_sha256':a['badge_sha256'],'f4_receipt_sha256':a['f4_receipt_sha256'],'correction_sha256':PACKET}
  propose(ck,c,meta);propose(fk,f,{**old[fk]['meta'],**meta});propose(rk,r,{**old[rk]['meta'],'correction_sha256':PACKET})
  mt['dashboard_sha256']=sha(objects[ck]['raw'].encode());mt['ordered_sha256']=sha(objects[fk]['raw'].encode());cards.append(c);revised.append(t)
  proofs.append(dict(track=t,races=changes,runners=mt['runners'],dashboard_sha256=mt['dashboard_sha256'],ordered_sha256=mt['ordered_sha256'],tri_sha256=a['tri_receipt_sha256'],f4_sha256=a['f4_receipt_sha256'],feature_sha256=a['feature_sha256'],prepared_pdf_sha256=a['scoring_pdf_sha256'],factor_sha256=a['badge_sha256']))
  print('CORRECTED_CARD_VALIDATED',t,len(changes),'changed races',mt['runners'],'runners',flush=True)
 need(totalchanged==11 and len(revised)==5 and len(cards)==8,'Correction scope')
 need((min(earliest)-datetime.now(ZoneInfo('America/New_York'))).total_seconds()>300,'Pre-off correction cutoff')
 manifest.update(correction_revision=2,parent_manifest_sha256=PARENT,correction_packet_sha256=PACKET,corrected_at=now)
 propose(mk,manifest,{**old[mk]['meta'],'correction_sha256':PACKET})
 fields={(slug(c['track_name']),r['race_number']):(c,r) for c in cards for r in c['races']};changed={(t,n) for t in SCOPE for n in SCOPE[t]}
 rk=customerkey('longshot-radar');radar=capture(rk);approved(rk);need(radar['status']=='prescratch','Radar newer scratch edition')
 capture('intelligence/longshot-radar/review/'+D+'.json',True)
 tk=customerkey('target-list');target=capture(tk);approved(tk);need(target['status'] in ('initial','editorial_update'),'Target newer scratch edition')
 # Preserve previously approved race-specific editorial only for unaffected races.
 def rowFor(c):
  _,race=fields[(slug(c['track']),c['race_number'])]
  return next(e for e in race['entries'] if e['program_number']==c['program_number'])
 def radarOK(e):
  p=e['win_probability_exact']/100;net=ml(e['morning_line']);return net>=6 and p>=1/7 and p*(1+net)-1>=.5
 def updateRadar(c,e):
  return {**c,'horse_name':e['horse_name'],'original_morning_line':e['morning_line'],'pwin_exact':e['win_probability_exact']/100,'pwin_display':e['win_probability'],'fair_odds_display':e['fair_odds'].replace('-','/'),'jockey':e['jockey'],'trainer':e['trainer']}
 rc=[]
 for c in radar['candidates']:
  if (slug(c['track']),c['race_number']) not in changed:
   e=rowFor(c);need(radarOK(e),'Unchanged Radar qualifier no longer valid');rc.append(updateRadar(c,e))
 def rt(e):return {k:e[k] for k in ('program_number','horse_name','morning_line','win_probability','win_probability_exact','fair_odds','trainer','jockey')}
 def targetOK(race,e,fav):
  g=sorted(race['entries'],key=lambda v:ml(v['morning_line']));return ml(g[0]['morning_line'])<ml(g[1]['morning_line']) and e['win_probability_exact']-fav['win_probability_exact']>=10 and ml(e['morning_line'])>max(ml(fav['morning_line']),100/e['win_probability_exact']-1)
 tc=[]
 for t in target['targets']:
  key=(slug(t['track']),t['race_number'])
  if key not in changed:
   _,race=fields[key];g=sorted(race['entries'],key=lambda v:ml(v['morning_line']));e=next(v for v in g if v['program_number']==t['attack']['program_number']);need(g[0]['program_number']==t['favorite']['program_number'] and targetOK(race,e,g[0]),'Unchanged Target qualifier no longer valid')
   tc.append({**t,'favorite':rt(g[0]),'attack':rt(e),'also_live':None})
 decisions=p['editorial'];used=set();targs=0;radars=0
 for key in sorted(changed):
  c,r=fields[key];g=sorted(r['entries'],key=lambda v:ml(v['morning_line']));fav=g[0];possible=[]
  for e in g:
   k=key[0]+'|'+str(key[1])+'|'+e['program_number'];rd=radarOK(e);td=targetOK(r,e,fav)
   if not rd and not td:continue
   need(k in decisions,'Unreviewed new qualifier '+key[0]+' R'+str(key[1]));v=decisions[k];used.add(k)
   if rd:
    need(v.get('radar') in ('PASS','HOLD'),'Missing Radar editorial decision')
    if v['radar']=='PASS':
     radars+=1;rc.append(updateRadar({'track':c['track_name'],'race_number':r['race_number'],'program_number':e['program_number'],'betting_case':v['case'],'source_causal_evidence':v['evidence'],'counterargument_checked':v['counter'],'post_time_et':r['post_time_et']},e))
   if td:
    need(v.get('target') in ('PASS','HOLD'),'Missing Target editorial decision')
    if v['target']=='PASS':possible.append((e,v))
  if possible:
   e,v=max(possible,key=lambda x:x[0]['win_probability_exact']);targs+=1;tc.append({**{k:r[k] for k in ('race_number','post_time_et','surface','distance','conditions','race_name','is_stakes')},'rank':1,'track':c['track_name'],'tier':'STRONG','analysis':v['analysis'],'favorite':rt(fav),'attack':rt(e),'also_live':None,'scratches':[]})
 need(used==set(decisions) and radars==2 and targs==2,'Complete corrected editorial candidate disposition')
 for i,v in enumerate(tc,1):v['rank']=i
 radar.update(revision=radar['revision']+1,generated_at=now,candidates=rc);radar['receipts']['editorial_qa_sha256']=sha(compact({'correction_packet':PACKET,'decisions':decisions,'candidates':rc}))
 target.update(revision=target['revision']+1,status='editorial_update',targets=tc,source={'editorial_sha256':sha(compact(tc))})
 data={'objects':objects,'cards':cards,'corrected':revised,'radar':radar,'target':target,'patch_sha256':PACKET,'now':now}
 proc=subprocess.run(['node','scripts/rr_1202_corrected_products.mjs'],input=compact(data),capture_output=True)
 need(proc.returncode==0,'Customer validator failed: '+proc.stderr.decode(errors='replace')[-1000:])
 result=json.loads(proc.stdout)
 for k,v in result['objects'].items():
  if k not in old:capture(k,True)
  replacements[k]=v;objects[k]=v
 print('ALL_CUSTOMER_READERS_PASSED',result['pick_tracks'],'Pick tracks',result['pick_sequences'],'sequences',result['radar_count'],'Radar',result['target_count'],'Target',flush=True)
 # Stage complete correction privately and preserve every original byte before changing the active keys.
 journal={'status':'VERIFIED_PREOFF_CORRECTION_READY','date':D,'parent_manifest_sha256':PARENT,'packet_sha256':PACKET,'new_manifest_sha256':sha(replacements[mk]['raw'].encode()),'tracks':proofs,'replacements':{k:sha(v['raw'].encode()) for k,v in replacements.items()},'prior':{k:sha(old[k]['raw'].encode()) if old[k] else None for k in replacements},'pick_sequences':result['pick_sequences'],'radar_count':result['radar_count'],'target_count':result['target_count'],'prepared_at':now}
 for k,v in replacements.items():
  if old[k]:immutable(ROOT+'previous/'+k,{'raw':old[k]['raw'],'meta':{**old[k]['meta'],'preserved_prior':'true'}})
  immutable(ROOT+'prepared/'+k,{'raw':v['raw'],'meta':{**v['meta'],'correction_staging':'true','customer_publish_approved':'false'}})
 # Preflight the actual storefront registration before writing.
 req=urllib.request.Request('https://railandryeracing.com/api/products?qa=correction1202',headers={'User-Agent':'RailRyeReleaseQA/1','Cache-Control':'no-cache'})
 with urllib.request.urlopen(req,timeout=20) as response:items=json.load(response)['products']
 live=items+[v for q in items for v in q.get('included_products',[])]
 need(all(any(v.get('race_date')==D and v.get('category')==cat and v.get('track')==c['track_name'] for v in live) for c in cards for cat in ('Race Cards','Pick Tickets')),'Live catalog missing track')
 need(all(any(v.get('race_date')==D and v.get('category')==cat for v in live) for cat in ('Longshot Radar','Target List')),'Live intelligence listing missing')
 for k,v in old.items():
  a=get(k,True);need((a['etag'] if a else None)==(v['etag'] if v else None),'Concurrent source/revision change '+k)
 need((min(earliest)-datetime.now(ZoneInfo('America/New_York'))).total_seconds()>300,'Pre-off cutoff at publication')
 # New approval records first; original editions stay intact in private history.
 order=[k for k in replacements if 'construction-revisions/' in k]+[k for k in replacements if k.startswith('projections/') and k!=mk]+[mk]+[k for k in replacements if k.startswith('racing-intelligence/') or k.startswith('intelligence/')]
 need(len(set(order))==len(order)==len(replacements),'Complete release write order')
 written=[]
 try:
  for k in order:
   rb=write(k,replacements[k],old[k]);written.append((k,rb))
  # Read every active object directly from R2, not from the staged in-memory copy.
  for k,v in replacements.items():need(get(k)['raw']==v['raw'],'Final live storage readback '+k)
 except Exception:
  # Restore only our own writes, never overwrite concurrent changes. Retain immutable prior/stage for recovery.
  for k,a in reversed(written):
   try:
    if old[k]:write(k,old[k],a)
    else:s.delete_object(Bucket=BUCKET,Key=k,IfMatch=a['etag'])
   except Exception:print('ROLLBACK_REQUIRES_OPERATOR',k,flush=True)
  raise
 journal.update(status='VERIFIED_CORRECTION_PUBLISHED',published_at=stamp(),customer_reader_validation='PASS',catalog_verified=True)
 rr=compact(journal);immutable(ROOT+'release-receipt.json',{'raw':rr.decode(),'meta':{'customer_publish_approved':'true','sha256':sha(rr),'status':'VERIFIED_CORRECTION_PUBLISHED'}})
 print('CUSTOMER_CORRECTION_PUBLISHED 8 tracks 65 races 551 runners; 11 corrected races; 77 Pick sequences; Radar='+str(result['radar_count'])+' Target='+str(result['target_count'])+' receipt='+sha(rr),flush=True)
if __name__=='__main__':
 try:main()
 except Exception as e:raise SystemExit('RR_CORRECTION_HOLD '+type(e).__name__+': '+str(e)[:1200])
