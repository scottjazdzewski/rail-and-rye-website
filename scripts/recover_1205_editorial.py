"""Dated recovery of the morning-only editorial editions, on certified partial source."""
from daily_release import *
D='2026-12-05';P=Path('private-ingest/20261205')
c=json.loads((P/'editorial-recovery.json').read_text())
need(os.environ['GITHUB_REPOSITORY']==REPO and os.environ['GITHUB_REF']=='refs/heads/main','Unauthorized')
need(c['date']==D and c['radar']==21 and c['target']==24 and c['decisions']==50,'Scope')
now=datetime.now(ZoneInfo('America/New_York'));need(now.date().isoformat()==D,'Wrong date')
st=Storage(False);mb,md=st.get('projections/qa/'+D+'/staged-release.json')
need(mb and sha(mb)==c['source_manifest_sha256']=='211978ce0ecc4a05c5be7116c84bc4f33edc9385d4a6acd835f7b54f71983cdf' and md.get('customer_publish_approved')=='true','Canonical manifest mismatch')
m=json.loads(mb);need(m['scope']=='VERIFIED_PARTIAL_SLATE' and len(m['tracks'])==10,'Exact partial scope')
local=json.loads((P/'manifest.json').read_text());cards=[];proofs=[];receipts=[];exclusions=[]
for t in m['tracks']:
 slug=t['slug'];cb,cm=st.get('projections/dashboard/'+D+'/'+slug+'.json')
 need(cb and sha(cb)==t['dashboard_sha256'] and cm.get('customer_publish_approved')=='true','Canonical field changed '+slug)
 card=json.loads(cb);need(card['projection_status']=='prescratch' and card['race_date']==D and card['track_name']==t['name'],'Card identity')
 first=min(datetime.combine(now.date(),datetime.strptime(r['post_time_et'].replace(' ET',''),'%I:%M %p').time(),now.tzinfo) for r in card['races'])
 need(first-datetime.now(now.tzinfo)>=timedelta(seconds=60),'Already started '+slug)
 mt=next(x for x in local['tracks'] if x['slug']==slug)
 d=open_sealed((P/(slug+'.txt')).read_bytes().strip(),mt['cipher_sha256'],mt['raw_sha256'],200000);need(compact(d['card'])==cb,'Card bytes')
 r=json.loads(d['tri_receipt_raw']);f=json.loads(d['f4_receipt_raw']);need(sha(d['tri_receipt_raw'].encode())==card['model_receipts']['tri_sha256'] and sha(d['f4_receipt_raw'].encode())==card['model_receipts']['f4_sha256'],'Receipt hash')
 cards.append(card);proofs.append({'track':t,'receipt':r,'f4':f,'scoring_pdf_sha256':d['scoring_pdf_sha256'],'original_pdf_sha256':d['original_pdf_sha256'],'excluded':d['conditional_roster']})
 exclusions.extend([{'track':t['name'],**x} for x in d['conditional_roster']])
 receipts.append({'track':t['name'],'track_code':slug,'races':t['races'],'runners':t['runners'],'listed_runners':t['runners']+len(d['conditional_roster']),'receipt_status':r['status'],'tj_role_receipt':r['permanent_tj_v4_role_proof'],'receipt_sha256':card['model_receipts']['tri_sha256'],'score_sha256':r['scored_pwin_output_sha256'],'effective_79_sha256':r['scored_79_feature_matrix_sha256'],'audit_sha256':r['trainer_jockey_model_input_audit_sha256'],'pdf_sha256':d['original_pdf_sha256'],'max_mass_error':r['max_race_probability_mass_error']})
e=open_sealed((P/'editorial-recovery.enc.txt').read_bytes().strip(),c['cipher_sha256'],c['raw_sha256'],1000000)
e['target'].update(source_receipts=receipts,source_exclusions=exclusions,source_listed_runners=782+len(exclusions),source_scope='VERIFIED_PARTIAL_SLATE',missing_source_tracks=m['missing_source_tracks'])
control={'date':D,'release_at':m['release_at'],'source_sha256':m['source_sha256'],'counts':{'decisions':c['decisions'],'radar':c['radar'],'target':c['target']}}
failed=[]
for mode in ['radar','target']:
 try:product(mode,control,m,mb,cards,proofs,e,st)
 except Exception as exc:
  print('EDITORIAL_RECOVERY_HOLD',mode,str(exc)[:250],flush=True);failed.append(mode)
need(not failed,'Editorial held '+','.join(failed))
print('EDITORIAL_RECOVERY_STAGE_PASS',c['radar'],c['target'],flush=True)
