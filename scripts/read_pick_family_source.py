"""Owner-authorized, read-only export of current Pick products. Encrypted artifact only."""
import os, json, hashlib, base64, zlib
from pathlib import Path
from datetime import datetime
from zoneinfo import ZoneInfo
from nacl.public import PublicKey, SealedBox
from daily_release import Storage
from pick_private_score_bridge import REPO
def need(ok,msg):
    if not ok: raise ValueError(msg)
def sha(b): return hashlib.sha256(b).hexdigest()
need(os.environ.get('GITHUB_REPOSITORY')==REPO,'Repository authority')
need(os.environ.get('GITHUB_REF')=='refs/heads/main','Main authority')
m=json.loads(Path('private-ingest/pick-family/source-request.json').read_text())
d=m['date']; now=datetime.now(ZoneInfo('America/New_York'))
need(d==now.date().isoformat(),'Current date only')
allowed={'delta-downs','penn-national','turfway-park','charles-town','remington-park'}
need(m['tracks'] and len(set(m['tracks']))==len(m['tracks']) and set(m['tracks'])<=allowed,'Exact owner requested track scope')
s=Storage(False); result={'date':d,'observed_at':now.isoformat(),'tracks':[]}
for slug in m['tracks']:
    p,pm=s.get('racing-intelligence/product-tabs/pick-tickets/'+d+'/'+slug+'.json')
    c,cm=s.get('projections/dashboard/'+d+'/'+slug+'.json')
    q,qm=s.get('projections/qa/'+d+'/final-fields/'+slug+'.json')
    need(p and c and q and all(v.get('customer_publish_approved')=='true' for v in (pm,cm,qm)),'Approved objects required')
    card=json.loads(c); pick=json.loads(p); proof=json.loads(q)
    need(pick['date']==card['race_date']==d and pick['track']==card['track_name'] and pick['source_input_sha256']==sha(c)==proof['dashboard_sha256'] and pm.get('content_sha256')==sha(p),'Exact current approved parent')
    result['tracks'].append({'slug':slug,'pick_raw':p.decode(),'pick_metadata':pm,'pick_sha256':sha(p),'card_sha256':sha(c),'model_receipts':card['model_receipts'],'post_times':{str(r['race_number']):r['post_time_et'] for r in card['races']}})
raw=json.dumps(result,separators=(',',':'),ensure_ascii=False).encode()
key=PublicKey(base64.b64decode(m['public_key'],validate=True))
enc=base64.b64encode(SealedBox(key).encrypt(zlib.compress(raw,9)))
Path('sealed-pick-family-source.enc').write_bytes(enc)
print('SEALED_PICK_FAMILY_READBACK',d,len(result['tracks']),len(enc),sha(enc),flush=True)
