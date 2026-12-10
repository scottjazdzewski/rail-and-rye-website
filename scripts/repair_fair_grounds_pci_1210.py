"""Display-only PCI recovery for the exact Fair Grounds scratch revision."""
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
D='2026-12-10';T='fair-grounds'
need(os.environ['GITHUB_REPOSITORY']==REPO and os.environ['GITHUB_REF']=='refs/heads/main' and os.environ['GITHUB_ACTOR']=='scottjazdzewski','Authority')
need(datetime.now(ZoneInfo('America/New_York')).date().isoformat()==D,'Date scope')
enc=Path('private-ingest/20261210/fg-pci-drawin.enc.txt').read_bytes().strip()
p=open_sealed(enc,'c6a482549d33db7906016af894f8e5838a5c186d4e783913b52035c1c80b4b2f','e04b1f45077919c0d72f5a8b828c3ed99402f7b45a987b03b38fecb44aebbb14',10000)
need(p['date']==D and p['track']=='Fair Grounds' and p['policy']=='RR_PCI_V08_DRAW_IN_ORIGINAL_SOURCE_REPLAY_V1' and p['classifier_archive_sha256']=='b426cd505f940ab53384e95bcb49cda9cab7aea4492fd506074e0c1f62643056' and p['rules_sha256']=='0174a995285b29ae8136fdcc8bac254407a3e27e5d8c04ecebb55d1628e61464','PCI authority')
need({x['race_key'] for x in p['f4_checks']}=={'20261210|FG|2','20261210|FG|4'} and all(x['model_id']=='TRI_F4_ORDERING_MODEL_V2_RANK_OFFSET' and x['max_p1_identity_error']<=1e-12 and x['max_position_mass_error']<=1e-10 and x['max_ordered_prefix_sum_error']<=1e-10 for x in p['f4_checks']),'Original-source F4 parity')
s=Storage(False).client
def get(k):
 o=s.get_object(Bucket=BUCKET,Key=k);return o['Body'].read(),o['Metadata'],o['ETag']
root='production/scratch-release/'+D+'/'+T+'/'
rr,rm,_=get(root+'receipts/'+p['release_packet_sha256']+'.json');latest,_,_=get(root+'latest.json');need(rr==latest and sha(rr)==rm['content_sha256'] and rm['customer_publish_approved']=='true','Current release changed')
r=json.loads(rr);key='projections/dashboard/'+D+'/'+T+'.json';fk='projections/f4-ordered/'+D+'/'+T+'.json';qk='projections/qa/'+D+'/final-fields/'+T+'.json'
raw,md,etag=get(key);f,_,_=get(fk);q,_,_=get(qk);proof=json.loads(q);c=json.loads(raw)
need(sha(raw)==r['objects'][key]==p['canonical_card_sha256'] and sha(f)==r['objects'][fk] and sha(q)==r['objects'][qk] and proof['ssre']['tri_receipt_sha256']==p['tri_receipt_sha256'] and proof['ssre']['prescratch_reference_output_sha256']==p['pre_pwin_sha256'],'Exact final field and paired pre-source binding')
bundle,_=load_bundle(D,open_sealed);t=copy.deepcopy(bundle['tracks'][T]);old=rowmap(t);active={(r['race_number'],e['program_number']):e['horse_name'] for r in c['races'] for e in r['entries']};added={(n,k):h for n,k,h,l in p['rows']}
need(set(active)-set(old)==set(added) and len(added)==2 and set(added)=={(2,'8'),(4,'10')} and all(active[k]==v for k,v in added.items()) and all(x[3] in ('H','M','L') for x in p['rows']),'Exact missing draw-in roster')
t['rows']+=p['rows'];new,report=overlay(raw,t);need(report['rated']==len(active)==54 and not report['held_races'],'All badges required')
out={**md,**new,'pci_drawin_replay_policy':p['policy'],'pci_drawin_replay_sha256':'e04b1f45077919c0d72f5a8b828c3ed99402f7b45a987b03b38fecb44aebbb14'}
v=subprocess.run(['node','scripts/verify_pci_reader.mjs'],input=compact({'raw':raw.decode(),'meta':out,'ordered':f.decode(),'track':p['track'],'date':D}),capture_output=True)
need(v.returncode==0 and json.loads(v.stdout)['rated']==54,'Customer badge validation '+v.stderr.decode()[-500:])
s.put_object(Bucket=BUCKET,Key=key,Body=raw,Metadata=out,ContentType='application/json',CacheControl='private,no-store',IfMatch=etag)
a,b,_=get(key);need(a==raw and b==out,'PCI-only readback mismatch')
print('FAIR_GROUNDS_PCI_DRAWIN_CUSTOMER_READBACK_PASS',json.dumps(report),flush=True)
