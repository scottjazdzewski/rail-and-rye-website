"""Recover only the exact issued Turfway morning F4 receipt, sealed to the existing owner request key."""
import json,hashlib,os,base64
from pathlib import Path
from datetime import datetime,timezone
from daily_release import open_sealed
from recover_current_parent import seal,REPO
from cryptography.hazmat.primitives import serialization
assert os.environ['GITHUB_REPOSITORY']==REPO and os.environ['GITHUB_REF']=='refs/heads/main' and os.environ['GITHUB_ACTOR']=='scottjazdzewski'
H=lambda b:hashlib.sha256(b).hexdigest()
q=json.loads(Path('.github/rr-parent-recovery-request.json').read_text())
assert q['request_id']=='2815892bb1554144b244054dcec1f832' and q['date']=='2026-12-16' and q['tracks']==['turfway-park']
pub=serialization.load_der_public_key(base64.b64decode(q['public_key'],validate=True))
packet=open_sealed(Path('private-ingest/20261216/turfway-park.txt').read_bytes().strip(),'44903f461e4836f4515488b6b594d567ff1ebf368ddd8639a2913ab109130d3a','62113acc866edbfcd2b5c8b7dc302b63af2d0c7990f01bab4121bc977f5bf5e4',2000000)
b=packet['f4_receipt_raw'].encode();assert H(b)=='f6c5fdbd5de3082ee9ccc6afcc290eae643367c86205e58282005b999580ec84'
assert packet['card']['track_name']=='Turfway Park' and packet['card']['race_date']=='2026-12-16' and sum(len(r['entries']) for r in packet['card']['races'])==97
assert H(packet['tri_receipt_raw'].encode())=='5fcad3629c6a54981ea743da7f9689d5c5f515e771d615d8961ee12a09d81e89'
records={'f4-receipt.json':{'raw_b64':base64.b64encode(b).decode(),'sha256':H(b)},'morning-card.json':{'raw_b64':base64.b64encode(json.dumps(packet['card'],separators=(',',':'),ensure_ascii=False).encode()).decode()}}
payload=seal(records,'2026-12-16',pub,os.environ['GITHUB_RUN_ID'],os.environ['GITHUB_SHA'],datetime.now(timezone.utc))
Path('/tmp/tp-morning-receipt.sealed').write_bytes(payload);print('TP_EXACT_MORNING_RECEIPT_EXPORT_PASS',H(payload),flush=True)
