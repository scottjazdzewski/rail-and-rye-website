"""Single receipt-bound scratch publication for an existing daily track."""
import os,json,hashlib,base64,zlib,subprocess,urllib.request,sys,re,argparse
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime,timezone,timedelta
from zoneinfo import ZoneInfo
import boto3
from botocore.exceptions import ClientError
from nacl.public import SealedBox
from pick_private_score_bridge import private_key,BUCKET,REPO
from pci_card_overlay import load_bundle,overlay
from pci_scratch_guard import verified_scratch_overlay
from daily_release import open_sealed
from scratch_release_inventory import load_track_inventory,publish_verified_updates,same_object,owner_notice_valid,certified_scratch_inventory,prior_excluded_dfs_withdrawals
def sha(b):return hashlib.sha256(b).hexdigest()
def compact(x):return json.dumps(x,separators=(',',':'),ensure_ascii=False,allow_nan=False).encode()
def need(v,m):
 if not v:raise RuntimeError(m)
def clock(s):return datetime.fromisoformat(s.replace('Z','+00:00'))
def main():
 now=datetime.now(timezone.utc);stamp=now.isoformat().replace('+00:00','Z')
 ap=argparse.ArgumentParser();ap.add_argument('--manifest',type=Path,default=Path('private-ingest/scratch-release/current.json'));ap.add_argument('--minimum-scratches',type=int,default=0);args=ap.parse_args()
 a=json.loads(args.manifest.read_text())
 D,T=a['date'],a['slug'];need(re.fullmatch(r'[a-z0-9-]+',T) and re.fullmatch(r'\d{4}-\d{2}-\d{2}',D),'Intake identity')
 need(os.environ['GITHUB_REPOSITORY']==REPO and os.environ['GITHUB_REF']=='refs/heads/main','Authority')
 def packet(manifest):
  need(re.fullmatch(r'private-ingest/[a-zA-Z0-9/_-]+\.enc',manifest['path']),'Sealed packet path')
  enc=Path(manifest['path']).read_bytes().strip();need(sha(enc)==manifest['cipher_sha256'],'Cipher identity')
  dz=zlib.decompressobj();raw=dz.decompress(SealedBox(private_key()).decrypt(base64.b64decode(enc,validate=True)),2000001)
  need(dz.eof and not dz.unused_data and len(raw)<2000001 and sha(raw)==manifest['raw_sha256'],'Packet identity')
  return json.loads(raw)
 p=packet(a);N=p['track'];q=p['proof'];s=q['ssre'];n=p['notice'];tr=json.loads(p['tri_receipt_raw']);fr=json.loads(p['f4_receipt_raw'])
 core_only=a.get('release_lane')=='SCRATCH_CORE_ONLY_V1'
 explicit_core=core_only
 automatic_core_eligible=bool(re.fullmatch('[a-f0-9]{64}',p.get('prior_canonical_sha256','')) and q.get('evidence_policy')!='OWNER_SUPPLIED_TEXT_AMENDMENT')
 need(core_only==(p.get('release_lane')=='SCRATCH_CORE_ONLY_V1'),'Core-only sealed scope mismatch')
 if core_only:need(re.fullmatch('[a-f0-9]{64}',p.get('prior_canonical_sha256','')) and p.get('finished_pick') is None and p.get('competitive_scratch') is None,'Core-only scope and exact parent required')
 need(p['date']==D and p['slug']==T and q['race_date']==D and q['track']==N and n['race_date']==D and n['track']==N,'Date/track')
 need(not a.get('notice_at') or a['notice_at']==n['latest_notice_received_at'],'Queue notice identity')
 replacement=a.get('supersedes_raw_sha256')
 need(replacement==p.get('supersedes_raw_sha256'),'Sealed replacement identity')
 if replacement is not None:
  need(isinstance(replacement,str) and re.fullmatch('[a-f0-9]{64}',replacement) and replacement!=a['raw_sha256'],'Replacement digest')
  candidates=[]
  for mp in sorted((Path('private-ingest/scratch-release/queue')/D).glob('*.json')):
   try:previous=json.loads(mp.read_text())
   except (OSError,ValueError):continue
   if previous.get('raw_sha256')==replacement and previous.get('date')==D and previous.get('slug')==T and previous.get('notice_at')==a.get('notice_at') and previous.get('release_lane')==a.get('release_lane'):
    candidates.append(previous)
  need(bool(candidates) and all(v==candidates[0] for v in candidates),'Exact predecessor manifest absent or conflicting')
  old=packet(candidates[0])
  need(old.get('date')==D and old.get('slug')==T and old.get('track')==N and old.get('notice')==n and old.get('supersedes_raw_sha256')==candidates[0].get('supersedes_raw_sha256'),'Replacement changed original notice')
  # This lane repairs downstream products, not numerical/source evidence.
  for k in ('tri_receipt_raw','f4_receipt_raw','source_pdf_sha256','factor_evaluator_sha256','badge_sha256','prefix_file_sha256','races','same_state'):
   need(k in old and k in p and old[k]==p[k],'Replacement changed frozen output '+k)
  for k in ('official_changes_sha256','latest_notice_sha256'):
   need(old['proof'].get(k)==q.get(k),'Replacement evidence identity '+k)
  need(old['proof']['ssre']==s,'Replacement changed scoring proof')
  print('SEALED_SAME_NOTICE_REPLACEMENT_PASS',T,flush=True)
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
 def head(k):
  try:return client.head_object(Bucket=BUCKET,Key=k)
  except ClientError as e:
   if e.response['Error']['Code'] in ('404','NoSuchKey','NotFound'):return None
   raise
 def write(k,v,prior):
  response=client.put_object(Bucket=BUCKET,Key=k,Body=v['raw'].encode(),ContentType='application/json',CacheControl='private,no-store',Metadata=v['meta'],**({'IfMatch':prior['etag']} if prior else {'IfNoneMatch':'*'}))
  return response['ETag']
 def verify(k,v,revision=None):
  r=get(k);need(r and r['raw']==v['raw'] and all(r['meta'].get(x)==y for x,y in v['meta'].items()) and (revision is None or r['etag']==revision),'Readback '+k);return r
 def put(k,v,prior):
  return verify(k,v,write(k,v,prior))
 def rollback(k,prior,revision):
  if prior:put(k,prior,{'etag':revision})
  else:client.delete_object(Bucket=BUCKET,Key=k,IfMatch=revision)
 def immutable(k,v):
  old=get(k)
  if old:need(old['raw']==v['raw'],'Archive conflict '+k)
  else:put(k,v,None)
 def node(script,x):
  r=subprocess.run(['node',script],input=compact(x),capture_output=True)
  need(r.returncode==0,'Reader gate: '+r.stderr.decode(errors='replace')[-2000:]);return json.loads(r.stdout)
 def obj(x,meta):return {'raw':compact(x).decode(),'meta':meta}
 root='production/scratch-release/'+D+'/'+T+'/'
 receiptkey=root+('core-receipts/' if core_only else 'receipts/')+a['raw_sha256']+'.json'
 prior_release=get(receiptkey)
 if prior_release:
  r=json.loads(prior_release['raw'])
  need(prior_release['meta'].get('customer_publish_approved')=='true' and prior_release['meta'].get('content_sha256')==sha(prior_release['raw'].encode()) and r['status']==('VERIFIED_SCRATCH_CORE_RELEASE' if core_only else 'VERIFIED_SCRATCH_RELEASE') and r['packet_sha256']==a['raw_sha256'] and r['date']==D and r['slug']==T,'Stored release receipt integrity')
  if core_only:
   keys={'projections/dashboard/'+D+'/'+T+'.json','projections/f4-ordered/'+D+'/'+T+'.json','projections/qa/'+D+'/final-fields/'+T+'.json','race-day-pulse/same-state/'+D+'/'+T+'.json'}
   need(set(r['objects'])==keys,'Core receipt scope')
   for key,digest in r['objects'].items():
    current=get(key);need(current and current['meta'].get('customer_publish_approved')=='true' and sha(current['raw'].encode())==digest,'Core receipt superseded or changed '+key)
  print('ALREADY_RELEASED_REUSE_VERIFIED_RECEIPT',D,T,flush=True);return
 need(0<=(now-clock(q['verified_at'])).total_seconds()<=1800,'Official recheck expired')
 if q.get('evidence_policy')=='OWNER_SUPPLIED_NOTICE_AS_OF':
  need(owner_notice_valid(D,n,q,now),'Owner screenshot provenance mismatch')
 elif q.get('evidence_policy')=='OWNER_SUPPLIED_TEXT_AMENDMENT':
  # A direct owner amendment is not a new Equibase screenshot. Authenticate
  # the complete previous published receipt and allow exactly one withdrawal.
  atext=n.get('owner_text_amendment') or {};added=atext.get('added') or {}
  need(atext==q.get('owner_text_amendment') and atext.get('origin')=='OWNER_SUPPLIED_TEXT_AMENDMENT' and atext.get('race_date')==D and atext.get('track')==N and atext.get('received_at')==n['latest_notice_received_at']==q['official_snapshot_at']==q['latest_notice_received_at'] and sha(compact(atext))==q['latest_notice_sha256']==n['notice_image_sha256'],'Owner amendment evidence identity')
  need(clock(atext['received_at'])<=clock(q['verified_at'])<=now and clock(atext['received_at']).astimezone(ZoneInfo('America/New_York')).date().isoformat()==D,'Owner amendment chronology')
  prevhash=q.get('prior_release_packet_sha256','');need(re.fullmatch('[a-f0-9]{64}',prevhash),'Prior release binding')
  prev=get(root+'receipts/'+prevhash+'.json');latest=get(root+'latest.json')
  need(prev and latest and prev['raw']==latest['raw'] and prev['meta'].get('content_sha256')==sha(prev['raw'].encode()) and prev['meta'].get('customer_publish_approved')=='true','Prior approved release receipt absent')
  pr=json.loads(prev['raw']);need(pr['status']=='VERIFIED_SCRATCH_RELEASE' and pr['date']==D and pr['slug']==T and pr['packet_sha256']==prevhash,'Prior approved release identity')
  oldkey='projections/qa/'+D+'/final-fields/'+T+'.json';old=get(oldkey);need(old and old['meta'].get('customer_publish_approved')=='true' and sha(old['raw'].encode())==pr['objects'][oldkey],'Prior official field changed')
  op=json.loads(old['raw']);need(op['track']==N and op['race_date']==D and op['latest_notice_sha256']==atext.get('prior_screenshot_sha256') and clock(op['latest_notice_received_at'])<clock(n['latest_notice_received_at']),'Prior source/notice binding')
  need(p.get('prior_canonical_sha256')==pr['objects']['projections/dashboard/'+D+'/'+T+'.json'],'Prior canonical binding')
  def roster(rows):return {(r['race_number'],v['program'],v['horse']):v['status'] for r in rows for v in r['official']}
  before=roster(op['races']);after=roster(q['races']);ak=(added.get('race'),added.get('program'),added.get('horse'))
  need(set(before)==set(after) and before.get(ak)=='ACTIVE' and after.get(ak)=='SCRATCHED' and all(after[k]==before[k] for k in before if k!=ak),'Amendment must be exactly one previously active runner withdrawal')
  need({(x['race'],x['program'],x['horse']) for x in n['scratches']}=={k for k,v in after.items() if v=='SCRATCHED'} and len(n['scratches'])==pr['scratches']+1,'Cumulative scratch ledger mismatch')
  need(all(r['official_evidence_origin']=='OWNER_SUPPLIED_TEXT_AMENDMENT' and r['official_evidence_sha256']==q['latest_notice_sha256'] and r['official_retrieved_at']==q['official_snapshot_at'] for r in q['races']),'Owner amendment provenance')
 else:
  need(q.get('evidence_policy')!='OWNER_SUPPLIED_TEXT_AMENDMENT','Unknown amendment policy')
 need(args.minimum_scratches>=0 and len(n['scratches'])>=args.minimum_scratches,'Packet does not cover expected withdrawal count; no writes')
 # Complete source roster before any product writes, including DFS.
 conditional=None
 if D>='2026-12-09':
  from verify_reserve_roster import roster_gate
  morning=get('race-day-pulse/prescratch/'+D+'/'+T+'.json')
  conditional=get('projections/qa/'+D+'/conditional-roster/'+T+'.json')
  need(morning and conditional,'Immutable morning roster authority missing')
  ae=roster_gate(json.loads(morning['raw']),json.loads(conditional['raw']),q,n,p['races'])
  print('FULL_SOURCE_RESERVE_ROSTER_PASS',T,ae,flush=True)
 # Full packet may independently release its certified core if only Pick
 # validation fails. No exception is permitted for the shared source gates.
 finished=p.get('finished_pick')
 competitive=p.get('competitive_scratch')
 health_cache=None
 def live_health():
  nonlocal health_cache
  if health_cache is None:
   req=urllib.request.Request('https://railandryeracing.com/api/health?qa=scratch-'+str(int(now.timestamp())),headers={'Cache-Control':'no-cache'})
   with urllib.request.urlopen(req,timeout=15) as resp:
    health_cache=json.loads(resp.read(65537))
  return health_cache
 def require_core_reader():
  health=live_health()
  need(health.get('scratch_core_independent')=='SCRATCH_CORE_ONLY_V1' and health.get('storage')=='connected' and health.get('database')=='bound','Independent core reader not deployed; no core writes')
  print('LIVE_INDEPENDENT_CORE_READER_PASS',T,flush=True)
 def check_pick():
  if competitive is not None:
   need(finished is None and isinstance(competitive,dict) and competitive.get('kind')=='RR-PICK-COMPETITIVE-OWNER-REVIEW-V1' and competitive.get('scope')=='OWNER_AUTHORIZED_FULL_DAY_SCRATCH' and isinstance(a.get('competitive_pins'),dict) and a['competitive_pins'].get('scope')==competitive['scope'],'Separate sealed competitive scratch approval required')
   health=live_health()
   need(health.get('pick_competitive_scratch')=='OWNER_AUTHORIZED_FULL_DAY_SCRATCH' and health.get('pick_competitive_review')=='RR-PICK-COMPETITIVE-OWNER-REVIEW-V1' and health.get('storage')=='connected' and health.get('database')=='bound','Competitive scratch reader not deployed; no Pick writes')
   print('LIVE_COMPETITIVE_SCRATCH_READER_PASS',T,flush=True)
  else:
   need(isinstance(finished,dict) and finished.get('schema_version')==1 and finished.get('date')==D and finished.get('mode')=='scratch' and finished.get('policy') in ('CSF-1.4','RR-PICK-1.0-2026-12-05','RR-PICK-1.1-QUALITY-2026-12-05','RR-PICK-1.1-CORE-PASS-2026-12-06') and isinstance(finished.get('tracks'),list) and len(finished['tracks'])==1 and finished['tracks'][0].get('track')==N,'Private finished ticket payload required; no constructor fallback')
 pick_error=None
 if core_only:
  need(finished is None and competitive is None,'Core lane cannot write Picks')
  require_core_reader()
 else:
  try:check_pick()
  except Exception as error:
   if not automatic_core_eligible:raise
   pick_error=error
   print('PICK_QUALIFICATION_HELD_CORE_REVIEW_CONTINUES',T,type(error).__name__,flush=True)
 # DFS consumes only official withdrawals, never model prices.
 dk='fantasy/scratches/'+D+'.json';prior=get(dk);old=json.loads(prior['raw']) if prior else None
 excluded=prior_excluded_dfs_withdrawals(N,json.loads(conditional['raw']) if conditional else {},json.loads(Path('public/fantasy/slate-'+D+'.json').read_text()))
 notices=[{'track':N,'race':x['race'],'program':x['program'],'horse':x['horse'],'observed_at':clock(n['latest_notice_received_at']).astimezone(timezone.utc).isoformat(timespec='milliseconds').replace('+00:00','Z'),'source':'OWNER_SUPPLIED_OFFICIAL_NOTICE' if q.get('evidence_policy') in ('OWNER_SUPPLIED_NOTICE_AS_OF','OWNER_SUPPLIED_TEXT_AMENDMENT') else n['official_url']} for x in n['scratches'] if (x['race'],x['program'],x['horse'].casefold()) not in excluded]
 if excluded:print('DFS_ALREADY_EXCLUDED_FROM_FROZEN_SALARY_SLATE',len(excluded),flush=True)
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
 # Exact track and shared stage reads. No day-wide object enumeration.
 original.update(load_track_inventory(get,D,T))
 objects.update({k:{x:v[x] for x in ('raw','meta')} for k,v in original.items() if v})
 # Read the exact supplemental stage only when the immutable main stage lacks this track.
 main_stage=load('pick-tickets/staging/'+D+'/revision-0001.json')
 if main_stage and not any(z['card']['track']==N for z in main_stage['tracks']):
  load('pick-tickets/staging/'+D+'/supplements/'+T+'.json')
 print('RELEASE_INVENTORY_LOADED',len(original),flush=True)
 ck='projections/dashboard/'+D+'/'+T+'.json';fk='projections/f4-ordered/'+D+'/'+T+'.json';qk='projections/qa/'+D+'/final-fields/'+T+'.json';bk='race-day-pulse/same-state/'+D+'/'+T+'.json'
 c=load(ck);f=load(fk);priorproof=load(qk);load(bk)
 load('pick-tickets/construction-policy/'+D+'/rr-pick-1-0.json')
 load('pick-tickets/construction-policy/'+D+'/rr-pick-quality.json')
 load('pick-tickets/construction-policy/'+D+'/rr-pick-core-pass.json')
 resumed_core=None
 core_keys={ck,fk,qk,bk}
 if p.get('prior_canonical_sha256') and sha(original[ck]['raw'].encode())!=p['prior_canonical_sha256']:
  # Same authenticated packet may have committed its core earlier.
  # Only exact, still-current core bytes and the archived original parent qualify.
  need(not explicit_core and automatic_core_eligible,'Canonical parent changed')
  saved_receipt=get(root+'core-receipts/'+a['raw_sha256']+'.json')
  need(saved_receipt and saved_receipt['meta'].get('customer_publish_approved')=='true' and saved_receipt['meta'].get('content_sha256')==sha(saved_receipt['raw'].encode()),'Canonical parent changed without authenticated core receipt')
  resumed_core=json.loads(saved_receipt['raw'])
  need(resumed_core.get('schema_version')==1 and resumed_core.get('status')=='VERIFIED_SCRATCH_CORE_RELEASE' and (resumed_core.get('date'),resumed_core.get('slug'),resumed_core.get('packet_sha256'))==(D,T,a['raw_sha256']) and set(resumed_core.get('objects',{}))==core_keys,'Core receipt identity')
  need(all(original[k] and original[k]['meta'].get('customer_publish_approved')=='true' and sha(original[k]['raw'].encode())==digest for k,digest in resumed_core['objects'].items()),'Core revision superseded')
  archived=get(root+'previous/'+p['prior_canonical_sha256']+'.json')
  need(archived and archived['meta'].get('customer_publish_approved')=='true' and sha(archived['raw'].encode())==p['prior_canonical_sha256'],'Original core parent archive unavailable')
  c=json.loads(archived['raw'])
  print('CORE_RECEIPT_REUSE',T,flush=True)
 need(c['track_name']==N and c['race_date']==D and original[ck]['meta']['customer_publish_approved']=='true','Current card identity')
 if priorproof:need(clock(priorproof['latest_notice_received_at'])<=clock(n['latest_notice_received_at']),'Newer official notice')
 cr=load('projections/qa/'+D+'/conditional-roster/'+T+'.json')
 def norm(x):return ' '.join(x.casefold().split())
 exclusions={(z['race'],str(z['program'])) for z in (cr or {}).get('conditional_roster',[]) if z['status'] in ('NOT_DRAWN','SCRATCHED')}
 earlier={r['race_number']:r for r in c['races']}
 first=min(datetime.combine(datetime.fromisoformat(D).date(),datetime.strptime(r['post_time_et'].replace(' ET','').strip().upper(),'%I:%M %p').time(),ZoneInfo('America/New_York')) for r in c['races'])
 # Scheduled first post is not a track-wide publication cutoff. DFS retains its own entry locks.
 newr=[];base=[]
 for r in p['races']:
  i=r['race_number'];oldr=earlier[i];proofr=next(x for x in q['races'] if x['race_number']==i)
  orig={str(z['program']):norm(z['horse']) for z in proofr['original']}
  oldnames={str(z['program_number']):norm(z['horse_name']) for z in oldr['entries']+oldr.get('scratches',[])}
  need(all(orig.get(k)==v for k,v in oldnames.items()) and set(orig)-set(oldnames)<={k for j,k in exclusions if j==i},'Prior original roster mismatch R'+str(i))
  nr={**oldr,'entries':r['entries'],'scratches':r['scratches'],'scratch_count':len(r['scratches']),'pace':r['pace'],'track_condition':n.get('condition') or oldr.get('track_condition'),'surface':n.get('surface') or oldr.get('surface')}
  if n.get('surface_by_race'):
   state=n.get('scoring_final_state',{});digest=n.get('scoring_final_state_sha256')
   need(digest==sha(compact(state))==tr.get('condition_receipt',{}).get('final_state_json_sha256') and digest in tr.get('full_source_input_hashes',{}).values(),'Race-specific state must match frozen scored input')
   need(set(n['surface_by_race'])==set(map(str,n['surface_changes'])),'Mixed surface race scope')
   if str(i) in n['surface_by_race']:
    v=n['surface_by_race'][str(i)]
    match=[x for k,x in state.items() if k.split('|')[-1]==str(i)]
    need(len(match)==1 and v in ('All Weather','Dirt','Turf') and match[0].get('surface_family')=={'All Weather':'synthetic','Dirt':'dirt','Turf':'turf'}[v],'Race-specific surface mismatch')
    nr['surface']=v
    nr['track_condition']=None
    if str(i) in n['distance_changes']:
     import math
     dist=n['distance_changes'][str(i)]
     if dist in ('1 MILE 40 YARDS','1 MILE 70 YARDS'):need(math.isclose(match[0].get('target_dist_f',0),8+int(dist.split()[2])/220,abs_tol=1e-10),'Race-specific distance mismatch')
     else:raise RuntimeError('Unverified mixed-surface distance format')
  if str(i) in n['distance_changes']:nr['distance']=n['distance_changes'][str(i)]
  if str(i) in n.get('condition_by_race',{}):
   condition=n['condition_by_race'][str(i)]
   need(condition in ({'Firm','Good','Yielding','Soft','Heavy'} if str(nr.get('surface','')).lower()=='turf' else {'Fast','Good','Wet Fast','Muddy','Sloppy','Sloppy (Sealed)','Muddy (Sealed)'}),'Official condition/surface mismatch')
   nr['track_condition']=condition
  if i in n['surface_changes']:nr['temporary_rail_feet']=None
  if str(i) in n.get('temporary_rail_feet_by_race',{}):nr['temporary_rail_feet']=n['temporary_rail_feet_by_race'][str(i)]
  changes=[v for v in n.get('wagering_changes',[]) if v['race']==i]
  if changes:
   need(len(changes)==1 and changes[0]['type']=='SUPERFECTA_CANCELED' and clock(changes[0]['posted_at'])<=clock(n['latest_notice_received_at']),'Unsupported official wagering change')
   nr['official_wagering_changes']=changes
   warning='Official change: No Superfecta Wagering.'
   prior_summary=str(nr.get('summary') or '')
   if warning not in prior_summary:nr['summary']=(warning+' '+prior_summary).strip()[:1000]
  newr.append(nr)
  b=next(v for v in p['same_state'] if v['race_number']==i)
  base.append({k:nr.get(k) for k in ('race_number','surface','distance','track_condition','temporary_rail_feet','pace','post_time_et')}|{'entries':b['entries']})
 lineage={'tri_sha256':s['tri_receipt_sha256'],'f4_sha256':s['f4_receipt_sha256'],'prescratch_parent_sha256':fr['parent_prescratch_receipt_sha256'],'official_changes_sha256':q['official_changes_sha256']}
 certified_scratch_inventory({'races':newr},q,n)
 c.update(races=newr,projection_status='scratch_final',factor_basis='verified_scratch_final',ssre_version='1.4.1',track_condition=n.get('condition') or c.get('track_condition'),model_receipts=lineage,swd_interim_policy=s['swd_interim_policy'])
 f.update(races=[r['model'] for r in p['races']],scratch_state='SCRATCH_FINAL',f4_receipt_sha256=s['f4_receipt_sha256'],prefix_file_sha256=p['prefix_file_sha256'],badge_sha256=p['badge_sha256'],source_sha256=p['source_pdf_sha256'],dashboard_receipts=lineage,swd_interim_policy=s['swd_interim_policy'])
 meta={'customer_publish_approved':'true','source_sha256':p['source_pdf_sha256'],'badge_sha256':p['badge_sha256'],'f4_receipt_sha256':s['f4_receipt_sha256'],'uploaded_at':stamp,'stage':'SCRATCH_FINAL','engine_version':'1.4.1','official_changes_sha256':q['official_changes_sha256']}
 def propose(k,v,m):
  load(k);updates[k]=obj(v,m);objects[k]=updates[k]
 pci_meta={};pci_report={'rated':0,'held_races':[r['race_number'] for r in c['races']]}
 try:
  bundle,_=load_bundle(D,open_sealed)
  if D>='2026-12-07':
   pci_meta,pci_report=verified_scratch_overlay(c,bundle['tracks'][T],(cr or {}).get('conditional_roster',[]))
   readback=node('scripts/verify_pci_reader.mjs',{'raw':compact(c).decode(),'meta':meta|pci_meta,'ordered':compact(f).decode(),'track':N,'date':D})
   need(readback['rated']==pci_report['rated'],'Scratch customer PCI coverage')
  else:
   pci_meta,pci_report=overlay(compact(c),bundle['tracks'][T])
  print('PCI_FROZEN_CARRY_FORWARD',T,pci_report,flush=True)
 except Exception as exc:
  if D>='2026-12-07':raise RuntimeError('Scratch confidence preservation failed; retain current rated card') from exc
  print('PCI_EXCEPTION_CARD_REMAINS_AVAILABLE',T,type(exc).__name__,str(exc)[:120],flush=True)
 propose(ck,c,meta|pci_meta);propose(fk,f,meta)
 baseline={'schema_version':1,'race_date':D,'track_name':N,'projection_status':'prescratch','factor_basis':'verified_prescratch','races':base}
 propose(bk,baseline,{'customer_publish_approved':'true','engine_version':'1.4.1','prescratch_pwin_sha256':s['prescratch_reference_output_sha256']})
 q.update(dashboard_sha256=sha(compact(c)),ordered_sha256=sha(compact(f)),pulse_same_state={'status':'VERIFIED_SAME_STATE_PRESCRATCH','prescratch_pwin_sha256':s['prescratch_reference_output_sha256'],'tri_receipt_sha256':s['tri_receipt_sha256'],'dashboard_sha256':sha(compact(baseline))})
 propose(qk,q,meta|{'content_sha256':sha(compact(q))})
 # Owner policy: morning research editions are immutable during scratch processing.
 if resumed_core:
  # Reconstruct and compare exact bytes, then retain original approved metadata
  # to avoid a second write solely because the run timestamp changed.
  for k in core_keys:
   need(sha(updates[k]['raw'].encode())==resumed_core['objects'][k],'Reconstructed core differs '+k)
   updates[k]={x:original[k][x] for x in ('raw','meta')};objects[k]=updates[k]
 def core_result():
  require_core_reader()
  core_packet={k:v for k,v in p.items() if k not in ('finished_pick','competitive_scratch')}
  core_packet['release_lane']='SCRATCH_CORE_ONLY_V1'
  return node('scripts/publish_scratch_products.mjs',{'package':core_packet,'objects':objects,'now':stamp,'mode':'core-only'})
 def full_result():
  prior_card_raw=original[ck]['raw']
  if competitive is not None:
   pk='racing-intelligence/product-tabs/pick-tickets/'+D+'/'+T+'.json'
   issued=load(pk);need(issued is not None,'Actual issued Pick parent required')
   issued_source=issued.get('source_input_sha256','')
   need(re.fullmatch('[a-f0-9]{64}',issued_source),'Issued source identity')
   if sha(prior_card_raw.encode())!=issued_source:
    saved=get(root+'previous/'+issued_source+'.json')
    need(saved and saved['meta'].get('customer_publish_approved')=='true' and sha(saved['raw'].encode())==issued_source,'Archived issued canonical parent absent')
    prior_card_raw=saved['raw']
  return node('scripts/publish_scratch_products.mjs',{'package':p,'objects':objects,'now':stamp,'mode':'core-pulse',**({'prior_card_raw':prior_card_raw,'approved_competitive_pins':a['competitive_pins']} if competitive is not None else {})})
 if core_only:
  result=core_result()
 else:
  try:
   if pick_error is not None:raise pick_error
   result=full_result()
  except Exception as error:
   if not automatic_core_eligible:raise
   # Independent receiver must pass all Race Card/Pulse gates before fallback.
   result=core_result()
   core_only=True
   receiptkey=root+'core-receipts/'+a['raw_sha256']+'.json'
   print('PICK_GATE_HELD_CORE_VALIDATED',T,type(error).__name__,flush=True)
   if resumed_core:
    raise SystemExit('Core already verified; Pick remains pending')
 for k,v in result.pop('objects').items():load(k);updates[k]=v
 print('ALL_CUSTOMER_READER_GATES_PASS',result,flush=True)
 # Public catalog network verification belongs to resumable delivery, not storage writes.
 allowed={ck,fk,qk,bk}
 if not core_only:allowed.update({'racing-intelligence/product-tabs/pick-tickets/'+D+'/'+T+'.json','production/supplements/'+D+'/'+T+'/pick-menu.json'})
 need(set(updates)==allowed,'Scratch write scope must be Race Cards, Pick Tickets and Pulse only')
 for k,v in updates.items():
  prior=original[k];cur=head(k);need((cur or {}).get('ETag')==(prior or {}).get('etag'),'Concurrent change '+k)
  if same_object(prior,v):continue
  if prior:immutable(root+'previous/'+sha(prior['raw'].encode())+'.json',prior)
  immutable(root+'prepared/'+a['raw_sha256']+'/'+k,v|{'meta':v['meta']|{'customer_publish_approved':'false'}})
 need((datetime.now(timezone.utc)-clock(q['verified_at'])).total_seconds()<=1800,'Official evidence freshness cutoff')
 publish_verified_updates(updates,original,write,verify,rollback)
 receipt={'schema_version':1,'status':'VERIFIED_SCRATCH_CORE_RELEASE' if core_only else 'VERIFIED_SCRATCH_RELEASE','date':D,'track':N,'slug':T,'packet_sha256':a['raw_sha256'],'races':s['races'],'runners':s['active_runners'],'scratches':len(n['scratches']),'results':result,'pci':pci_report,'dfs_revision':dfs['revision'],'objects':{k:sha(v['raw'].encode()) for k,v in updates.items()},'published_at':stamp}
 rr=obj(receipt,{'customer_publish_approved':'true','content_sha256':sha(compact(receipt))})
 immutable(receiptkey,rr)
 latestkey=root+('latest-core.json' if core_only else 'latest.json')
 put(latestkey,rr,get(latestkey))
 print('VERIFIED_SCRATCH_CORE_RELEASE_PICK_PENDING' if core_only else 'VERIFIED_SCRATCH_RELEASE',D,T,s['races'],s['active_runners'],len(n['scratches']),result,flush=True)
 if core_only and not explicit_core:raise SystemExit('Core release verified; Pick remains pending')
if __name__=='__main__':main()
