"""Process date-scoped immutable supplements independently; retain completion receipts."""
import json, os, re, subprocess, sys
from pathlib import Path
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo
from daily_release import Storage, compact, sha, need
from production_queue_isolation import run_stage

def changed_controls(paths):
    """A push receipt must describe that submission, not unrelated older holds.
    Fall back to a full sweep if the Git event or parent is unavailable; never
    infer a scope from missing history. Explicit dispatch is a full sweep.
    """
    if os.environ.get('GITHUB_EVENT_NAME')!='push':return paths
    try:
        event=json.loads(Path(os.environ['GITHUB_EVENT_PATH']).read_text())
        before,after=event['before'],event['after']
        if not all(re.fullmatch('[a-f0-9]{40}',h) for h in (before,after)):return paths
        if subprocess.check_output(['git','rev-parse','HEAD'],text=True).strip()!=after:return paths
        diff=subprocess.check_output(['git','diff','--name-only',before,after,'--','private-ingest/native-supplement'],text=True,stderr=subprocess.DEVNULL)
        changed=set(diff.splitlines())
        scoped=[p for p in paths if str(p) in changed]
        return scoped or paths
    except (OSError,ValueError,KeyError,subprocess.CalledProcessError):return paths

def main():
    now=datetime.now(ZoneInfo('America/New_York'))
    day=(now-timedelta(hours=3)).date().isoformat()
    base=Path('private-ingest/native-supplement')
    storage=Storage(False); failures=[]
    days=[(now-timedelta(hours=3)+timedelta(days=i)).date().isoformat() for i in range(8)]
    paths=changed_controls([p for d in days for p in sorted((base/d).glob('*/control.json'))])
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
                need(run_stage([sys.executable,'scripts/daily_release.py','--supplement-control',str(path)],timeout=240)==0,'Supplement receiver held')
                storage.put(key,receipt,md)
                prior,pm=storage.get(key)
                need(prior==receipt and all(pm.get(k)==v for k,v in md.items()),'Supplement receipt readback failed')
            print('SUPPLEMENT_STORAGE_VERIFIED',day,slug,flush=True)
        except Exception as e:
            failures.append(day+'/'+slug);print('SUPPLEMENT_HOLD',slug,str(e)[:300],flush=True)
    if failures:raise SystemExit('Held supplements: '+','.join(failures))
if __name__=='__main__':main()
