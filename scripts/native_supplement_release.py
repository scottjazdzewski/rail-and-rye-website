"""Process date-scoped immutable supplements independently; retain completion receipts."""
import json, re, subprocess, sys
from pathlib import Path
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo
from daily_release import Storage, compact, sha, need

def main():
    now=datetime.now(ZoneInfo('America/New_York'))
    day=(now-timedelta(hours=3)).date().isoformat()
    base=Path('private-ingest/native-supplement')
    storage=Storage(False); failures=[]
    days=[(now-timedelta(hours=3)+timedelta(days=i)).date().isoformat() for i in range(8)]
    paths=[p for d in days for p in sorted((base/d).glob('*/control.json'))]
    for path in paths:
        day=path.parent.parent.name
        slug=path.parent.name
        try:
            need(re.fullmatch('[a-z0-9-]+',slug),'Supplement slug')
            raw=path.read_bytes();c=json.loads(raw)
            need(c['date']==day and c['supplement_slug']==slug and c['mode']=='native_timeform_supplement_core_v1','Supplement control identity')
            key=f'production/native-supplements/{day}/{slug}/delivery.json'
            receipt=compact({'date':day,'slug':slug,'control_sha256':sha(raw),'status':'STORAGE_READBACK_VERIFIED'})
            md={'customer_publish_approved':'true','sha256':sha(receipt)}
            prior,pm=storage.get(key)
            if prior:
                need(prior==receipt and all(pm.get(k)==v for k,v in md.items()),'Supplement delivery conflict')
            else:
                subprocess.run([sys.executable,'scripts/daily_release.py','--supplement-control',str(path)],check=True)
                storage.put(key,receipt,md)
            print('SUPPLEMENT_STORAGE_VERIFIED',day,slug,flush=True)
        except Exception as e:
            failures.append(day+'/'+slug);print('SUPPLEMENT_HOLD',slug,str(e)[:300],flush=True)
    if failures:raise SystemExit('Held supplements: '+','.join(failures))
if __name__=='__main__':main()
