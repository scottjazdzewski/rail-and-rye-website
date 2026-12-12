"""Display-only PCI recovery for the exact Belmont scratch revision."""
import os,json,hashlib,copy,subprocess
from pathlib import Path
from datetime import datetime
from zoneinfo import ZoneInfo
from daily_release import Storage,open_sealed
from pick_private_score_bridge import BUCKET,REPO
from pci_card_overlay import load_bundle,overlay,rowmap,compact
def sha(x):return hashlib.sha256(x).hexdigest()
def need(v,m):
 if not v:raise RuntimeError(m)
D='2026-12-12';T='belmont-park'
need(os.environ['GITHUB_REPOSITORY']==REPO and os.environ['GITHUB_REF']=='refs/heads/main' and os.environ['GITHUB_ACTOR']=='scottjazdzewski','Authority')
need(datetime.now(ZoneInfo('America/New_York')).date().isoformat()==D,'Date scope')
enc=Path('private-ingest/20261212/bel-pci-drawin.enc.txt').read_bytes().strip()
p=open_sealed(enc,'dca668ceb825d3a63ebc653e2f2b308ddd822cdf4464c7af0c597dad562def65','146cfab4172a834e5b99e7513c4cc723f2a31ffc0b4dcacc8e8fdcc94515f74b',10000)
need(p['date']==D and p['track']=='Belmont Park' and p['policy']=='RR_PCI_V08_DRAW_IN_ORIGINAL_SOURCE_REPLAY_V1' and p['classifier_archive_sha256']=='b426cd505f940ab53384e95bcb49cda9cab7aea4492fd506074e0c1f62643056' and p['rules_sha256']=='0174a995285b29ae8136fdcc8bac254407a3e27e5d8c04ecebb55d1628e61464','PCI authority')
need({x['race_key'] for x in p['f4_checks']}=={'20261212|BEL|4','20261212|BEL|7','20261212|BEL|10'} and all(x['model_id']=='TRI_F4_ORDERING_MODEL_V2_RANK_OFFSET' and x['max_p1_identity_error']<=1e-12 and x['max_position_mass_error']<=1e-10 and x['max_ordered_prefix_sum_error']<=1e-10 for x in p['f4_checks']),'Original-source F4 parity')
s=Storage(False).client
def get(k):
 o=s.get_object(Bucket=BUCKET,Key=k);return o['Body'].read(),o['Metadata'],o['ETag']
root='production/scratch-release/'+D+'/'+T+'/'
rr,rm,_=get(root+'receipts/'+p['release_packet_sha256']+'.json');latest,_,_=get(root+'latest.json');need(rr==latest and sha(rr)==rm['content_sha256'] and rm['customer_publish_approved']=='true','Current release changed')
r=json.loads(rr);key='projections/dashboard/'+D+'/'+T+'.json';fk='projections/f4-ordered/'+D+'/'+T+'.json';qk='projections/qa/'+D+'/final-fields/'+T+'.json'
raw,md,etag=get(key);f,_,_=get(fk);q,_,_=get(qk);proof=json.loads(q);c=json.loads(raw)
need(sha(raw)==r['objects'][key]==p['canonical_card_sha256'] and sha(f)==r['objects'][fk] and sha(q)==r['objects'][qk] and proof['ssre']['tri_receipt_sha256']==p['tri_receipt_sha256'] and proof['ssre']['prescratch_reference_output_sha256']==p['pre_pwin_sha256'],'Exact final field and paired pre-source binding')
bundle,_=load_bundle(D,open_sealed);t=copy.deepcopy(bundle['tracks'][T]);old=rowmap(t);active={(r['race_number'],e['program_number']):e['horse_name'] for r in c['races'] for e in r['entries']};added={(n,k):h for n,k,h,l in p['rows']}
need(set(active)-set(old)==set(added) and len(added)==3 and set(added)=={(4,'13'),(7,'13'),(10,'13')} and all(active[k]==v for k,v in added.items()) and all(x[3] in ('H','M','L') for x in p['rows']),'Exact missing draw-in roster')
t['rows']+=p['rows'];new,report=overlay(raw,t);need(report['rated']==len(active)==108 and not report['held_races'],'All badges required')
out={**md,**new,'pci_drawin_replay_policy':p['policy'],'pci_drawin_replay_sha256':'146cfab4172a834e5b99e7513c4cc723f2a31ffc0b4dcacc8e8fdcc94515f74b'}
v=subprocess.run(['node','scripts/verify_pci_reader.mjs'],input=compact({'raw':raw.decode(),'meta':out,'ordered':f.decode(),'track':p['track'],'date':D}),capture_output=True)
need(v.returncode==0 and json.loads(v.stdout)['rated']==108,'Customer badge validation '+v.stderr.decode()[-500:])
if md!=out:s.put_object(Bucket=BUCKET,Key=key,Body=raw,Metadata=out,ContentType='application/json',CacheControl='private,no-store',IfMatch=etag)
a,b,_=get(key);need(a==raw and b==out,'PCI-only readback mismatch')
print('BELMONT_PCI_DRAWIN_CUSTOMER_READBACK_PASS',json.dumps(report),flush=True)

# Read-only whole-slate audit of ACTUAL stored metadata, not hypothetical overlay.
st,sm,_=get('projections/qa/'+D+'/staged-release.json');stage=json.loads(st)
need(stage['race_date']==D and stage['source_sha256']==bundle['source_sha256'] and sm.get('customer_publish_approved')=='true','Stage authority')
need(len(stage['tracks'])==13 and len(bundle['tracks'])==13,'Full track inventory')
total=0;nr=0;nf=0;levels={'H':0,'M':0,'L':0};held=[]
for track in stage['tracks']:
 slug=track['slug'];t0=copy.deepcopy(bundle['tracks'][slug]);ck='projections/dashboard/'+D+'/'+slug+'.json';fk='projections/f4-ordered/'+D+'/'+slug+'.json';cb,cm,_=get(ck);fb,fm,_=get(fk);card=json.loads(cb)
 need(cm.get('customer_publish_approved')==fm.get('customer_publish_approved')=='true' and track['dashboard_sha256']==t0['morning_card_sha256'],'Approved source '+slug)
 if slug==T:t0['rows']+=p['rows']
 if card['projection_status']=='prescratch':
  need(sha(cb)==track['dashboard_sha256'] and sha(fb)==track['ordered_sha256'],'Morning parity '+slug)
  expected,rep=overlay(cb,t0,morning=True)
 else:
  qb,qm,_=get('projections/qa/'+D+'/final-fields/'+slug+'.json');proof=json.loads(qb)
  need(qm.get('customer_publish_approved')=='true' and proof['dashboard_sha256']==sha(cb) and proof['ordered_sha256']==sha(fb),'Scratch parity '+slug)
  expected,rep=overlay(cb,t0)
 need(all(cm.get(k)==v for k,v in expected.items()),'Actual stored PCI metadata differs '+slug)
 v=subprocess.run(['node','scripts/verify_daily_badge_reader_1212.mjs'],input=compact({'raw':cb.decode(),'meta':cm,'ordered':fb.decode(),'track':card['track_name'],'date':D}),capture_output=True)
 need(v.returncode==0,'Customer badge reader gate '+slug+': '+v.stderr.decode()[-500:])
 q=json.loads(v.stdout);need(q['rated']==rep['rated'],'Reader coverage '+slug)
 n=sum(len(r['entries']) for r in card['races'])
 need(q['factors']==5*n and q['pace_badges']==len(card['races']),'Badge inventory '+slug)
 total+=n;nr+=len(card['races']);nf+=q['factors']
 for l,v in q['levels'].items():levels[l]+=v
 if rep['held_races']:held.append({'track':slug,'races':rep['held_races']})
 print('LIVE_STORED_CUSTOMER_BADGES_PASS',slug,n,q['rated'],q['factors'],q['pace_badges'],flush=True)
need(not held and total==sum(levels.values()) and nr==121 and total==975 and nf==5*total,'Incomplete badge coverage')
print('ALL_TRACK_BADGES_READBACK_PASS',json.dumps({'tracks':len(stage['tracks']),'races':nr,'active':total,'confidence':sum(levels.values()),'levels':levels,'factor_badges':nf,'pace_badges':nr,'held':held,'model_runs':0}),flush=True)
