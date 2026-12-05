import os,json,hashlib,base64,zlib
from pathlib import Path
from nacl.public import SealedBox
from pick_private_score_bridge import private_key
from daily_release import Storage,compact,sha
st=Storage(False);D='2026-12-05'
for slug,h in [('oaklawn-park','87dafd64a90b'),('woodbine','72430d25445b')]:
 m=json.loads(Path('private-ingest/scratch-release/queue/'+D+'/'+slug+'-'+h+'.json').read_text())
 enc=Path(m['path']).read_bytes().strip();assert sha(enc)==m['cipher_sha256']
 raw=zlib.decompress(SealedBox(private_key()).decrypt(base64.b64decode(enc)));assert sha(raw)==m['raw_sha256']
 p=json.loads(raw);n=p['notice'];q=p['proof'];s=q['ssre'];fr=json.loads(p['f4_receipt_raw'])
 n.update(distance_changes={},surface_changes=[])
 q['official_changes_sha256']=sha(compact(n))
 cb,cm=st.get('projections/dashboard/'+D+'/'+slug+'.json');pk,pm=st.get('racing-intelligence/product-tabs/pick-tickets/'+D+'/'+slug+'.json')
 assert cb and pk and cm['customer_publish_approved']=='true' and pm['customer_publish_approved']=='true', ('Parent availability',slug,bool(cb),bool(pk),cm.get('customer_publish_approved'),pm.get('customer_publish_approved'))
 c=json.loads(cb);prev=json.loads(pk);assert c['projection_status']=='prescratch' and prev['revision']==1
 earlier={r['race_number']:r for r in c['races']};new=[]
 for r in p['races']:
  i=r['race_number'];old=earlier[i];new.append({**old,'entries':r['entries'],'scratches':r['scratches'],'scratch_count':len(r['scratches']),'pace':r['pace'],'track_condition':n.get('condition') or old.get('track_condition'),'surface':n.get('surface') or old.get('surface')})
 lineage={'tri_sha256':s['tri_receipt_sha256'],'f4_sha256':s['f4_receipt_sha256'],'prescratch_parent_sha256':fr['parent_prescratch_receipt_sha256'],'official_changes_sha256':q['official_changes_sha256']}
 c.update(races=new,projection_status='scratch_final',factor_basis='verified_scratch_final',ssre_version='1.4.1',track_condition=n.get('condition') or c.get('track_condition'),model_receipts=lineage,swd_interim_policy=s['swd_interim_policy'])
 print('SCRATCH_BINDING',slug,sha(pk),sha(compact(c)),len(prev['sequences']),q['official_changes_sha256'],flush=True)
