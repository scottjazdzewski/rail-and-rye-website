"""Owner-authorized dated late Pick recovery, reuses immutable certified cards."""
from daily_release import *
D='2026-12-05'
P=Path('private-ingest/20261205')
c=json.loads((P/'pick-recovery.json').read_text())
need(os.environ['GITHUB_REPOSITORY']==REPO and os.environ['GITHUB_REF']=='refs/heads/main','Unauthorized')
need(c['date']==D and c['policy']=='CSF-1.4' and c['tracks']==10 and c['sequences']==116,'Recovery scope')
now=datetime.now(ZoneInfo('America/New_York'))
need(now.date().isoformat()==D,'Wrong racing day')
st=Storage(False)
mb,md=st.get('projections/qa/'+D+'/staged-release.json')
need(mb and sha(mb)==c['source_manifest_sha256']=='211978ce0ecc4a05c5be7116c84bc4f33edc9385d4a6acd835f7b54f71983cdf' and md.get('customer_publish_approved')=='true','Original release not approved')
m=json.loads(mb)
need(m['race_date']==D and m['status']=='VERIFIED_STAGED' and m['scope']=='VERIFIED_PARTIAL_SLATE' and len(m['tracks'])==10,'Original release scope')
local=json.loads((P/'manifest.json').read_text())
cards=[];proofs=[]
for t in m['tracks']:
 slug=t['slug'];key='projections/dashboard/'+D+'/'+slug+'.json'
 cb,cm=st.get(key);need(cb and sha(cb)==t['dashboard_sha256'] and cm.get('customer_publish_approved')=='true','Canonical card changed '+slug)
 card=json.loads(cb);need(card['projection_status']=='prescratch' and card['race_date']==D and card['track_name']==t['name'],'Card identity')
 # Do not issue a new morning ticket once any race on that track has begun.
 first=min(datetime.combine(now.date(),datetime.strptime(r['post_time_et'].replace(' ET',''),'%I:%M %p').time(),now.tzinfo) for r in card['races'])
 need(first-datetime.now(now.tzinfo)>=timedelta(seconds=60),'First-post guard '+slug)
 old,_=st.get('racing-intelligence/product-tabs/pick-tickets/'+D+'/'+slug+'.json');need(old is None,'Pick already issued '+slug)
 mt=next(x for x in local['tracks'] if x['slug']==slug)
 packet=open_sealed((P/(slug+'.txt')).read_bytes().strip(),mt['cipher_sha256'],mt['raw_sha256'],200000)
 need(compact(packet['card'])==cb,'Card bytes differ')
 r=json.loads(packet['tri_receipt_raw']);f=json.loads(packet['f4_receipt_raw'])
 need(sha(packet['tri_receipt_raw'].encode())==card['model_receipts']['tri_sha256'] and sha(packet['f4_receipt_raw'].encode())==card['model_receipts']['f4_sha256'],'Receipt mismatch')
 cards.append(card);proofs.append({'track':t,'receipt':r,'f4':f,'scoring_pdf_sha256':packet['scoring_pdf_sha256'],'original_pdf_sha256':packet['original_pdf_sha256'],'excluded':packet['conditional_roster']})
control={'date':D,'release_at':m['release_at'],'source_sha256':m['source_sha256'],'counts':{'tracks':c['tracks'],'sequences':c['sequences']},'pick_specs':c['pick_specs'],'finished_pick':{k:c[k] for k in ['policy','raw_sha256','cipher_sha256']}}
product('pick',control,m,mb,cards,proofs,None,st)
print('RECOVERY_PICK_STAGE_PASS',c['tracks'],c['sequences'],flush=True)
