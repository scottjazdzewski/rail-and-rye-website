"""Append-only scratch intake. Each job processes all selected independent tracks.
No scoring, source inference or private data in queue manifests.
"""
from pathlib import Path
from datetime import datetime
from zoneinfo import ZoneInfo
import json,re,sys,subprocess
ROOT=Path('private-ingest/scratch-release')
def select(records,date):
    selected={}
    for p,m in records:
        if m.get('date')!=date:continue
        slug=m.get('slug','');h=m.get('raw_sha256','')
        if not re.fullmatch(r'[a-z0-9-]+',slug) or not re.fullmatch(r'[a-f0-9]{64}',h) or not re.fullmatch(r'[a-f0-9]{64}',m.get('cipher_sha256','')):
            raise ValueError('Invalid queue identity')
        if not re.fullmatch(r'private-ingest/[a-zA-Z0-9/_-]+\.enc',m.get('path','')):raise ValueError('Invalid sealed path')
        stamp=m.get('notice_at')
        if stamp:
            t=datetime.fromisoformat(stamp.replace('Z','+00:00'))
            if t.utcoffset() is None:raise ValueError('Queue notice lacks timezone')
            order=t.timestamp()
        elif p.name=='current.json':order=-1
        else:raise ValueError('Immutable intake requires notice_at')
        old=selected.get(slug)
        if old and old[0]==order and old[2]['raw_sha256']!=h:raise ValueError('Conflicting packets at identical notice revision: '+slug)
        if not old or order>old[0]:selected[slug]=(order,p,m)
    return [x[1] for x in sorted(selected.values(),key=lambda x:(x[0],x[2]['slug']))]
def main():
    now=datetime.now(ZoneInfo('America/New_York'))
    date=now.date().isoformat()
    paths=sorted((ROOT/'queue').glob('**/*.json'))
    if (ROOT/'current.json').is_file():paths.append(ROOT/'current.json')
    records=[(p,json.loads(p.read_text())) for p in paths]
    jobs=select(records,date)
    failed=[]
    for p in jobs:
        m=json.loads(p.read_text());print('SCRATCH_QUEUE_TRACK',m['slug'],flush=True)
        # Shared daily Radar/Target objects require serialized commits.
        r=subprocess.run([sys.executable,'scripts/publish_scratch_release.py','--manifest',str(p)])
        if r.returncode:failed.append(m['slug']);continue
        r=subprocess.run([sys.executable,'scripts/verify_scratch_release.py','--manifest',str(p)])
        if r.returncode:failed.append(m['slug'])
    print('SCRATCH_QUEUE_COMPLETE',len(jobs)-len(failed),'of',len(jobs),'tracks',flush=True)
    if failed:raise SystemExit('Held tracks: '+', '.join(failed))
if __name__=='__main__':main()
