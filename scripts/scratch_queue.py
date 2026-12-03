"""Append-only scratch intake. Each job processes all selected independent tracks.
No scoring, source inference or private data in queue manifests.
"""
from pathlib import Path
from datetime import datetime,timedelta
from zoneinfo import ZoneInfo
import json,re,sys,subprocess,os,hashlib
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
    # Racing date follows the 03:00 ET storefront boundary.
    date=(now-timedelta(hours=3)).date().isoformat()
    paths=sorted((ROOT/'queue'/date).glob('*.json'))
    # Legacy pointer is fallback only. Immutable queue supersedes it.
    if not any(json.loads(p.read_text()).get('date')==date for p in paths) and (ROOT/'current.json').is_file():paths.append(ROOT/'current.json')
    records=[(p,json.loads(p.read_text())) for p in paths]
    jobs=select(records,date)
    import boto3
    from botocore.exceptions import ClientError
    from pick_private_score_bridge import BUCKET
    client=boto3.client('s3',region_name='auto',endpoint_url='https://'+os.environ['TRI_CLOUDFLARE_ACCOUNT_ID'].strip()+'.r2.cloudflarestorage.com',aws_access_key_id=os.environ['TRI_R2_ACCESS_KEY_ID'].strip(),aws_secret_access_key=os.environ['TRI_R2_SECRET_ACCESS_KEY'].strip())
    def delivered(m):
        key='production/scratch-release/'+m['date']+'/'+m['slug']+'/delivery-receipts/'+m['raw_sha256']+'.json'
        try:o=client.get_object(Bucket=BUCKET,Key=key)
        except ClientError as e:
            if e.response['Error']['Code'] in ('404','NoSuchKey','NotFound'):return False
            raise
        raw=o['Body'].read();r=json.loads(raw)
        if o['Metadata'].get('sha256')!=hashlib.sha256(raw).hexdigest() or o['Metadata'].get('customer_publish_approved')!='true' or r.get('status')!='VERIFIED_CUSTOMER_DELIVERY' or (r.get('date'),r.get('slug'),r.get('packet_sha256'))!=(m['date'],m['slug'],m['raw_sha256']):
            raise ValueError('Invalid delivery checkpoint')
        return True
    failed=[]
    for p in jobs:
        m=json.loads(p.read_text());print('SCRATCH_QUEUE_TRACK',m['slug'],flush=True)
        if delivered(m):
            print('DELIVERY_ALREADY_VERIFIED',m['slug'],flush=True);continue
        # Serialize core scratch writes; morning editorial remains immutable.
        r=subprocess.run([sys.executable,'scripts/publish_scratch_release.py','--manifest',str(p)])
        if r.returncode:failed.append(m['slug']);continue
        r=subprocess.run([sys.executable,'scripts/verify_scratch_release.py','--manifest',str(p)])
        if r.returncode:failed.append(m['slug'])
    print('SCRATCH_QUEUE_COMPLETE',len(jobs)-len(failed),'of',len(jobs),'tracks',flush=True)
    if failed:raise SystemExit('Held tracks: '+', '.join(failed))
if __name__=='__main__':main()
