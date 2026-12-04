"""Historical reader replay with exact track inventory. No scoring, no storage writes."""
import base64,hashlib,json,os,subprocess,zlib
from pathlib import Path
from nacl.public import SealedBox
import boto3
from botocore.exceptions import ClientError
from scratch_release_inventory import load_track_inventory
from pick_private_score_bridge import private_key,BUCKET
D='2026-12-03'
sha=lambda b:hashlib.sha256(b).hexdigest()
client=boto3.client('s3',region_name='auto',endpoint_url='https://'+os.environ['TRI_CLOUDFLARE_ACCOUNT_ID'].strip()+'.r2.cloudflarestorage.com',aws_access_key_id=os.environ['TRI_R2_ACCESS_KEY_ID'].strip(),aws_secret_access_key=os.environ['TRI_R2_SECRET_ACCESS_KEY'].strip())
def get(k):
    try:
        o=client.get_object(Bucket=BUCKET,Key=k)
        return {'raw':o['Body'].read().decode(),'meta':o['Metadata'],'etag':o['ETag']}
    except ClientError as e:
        if e.response['Error']['Code'] in ('404','NoSuchKey','NotFound'):return None
        raise
def check(ok,msg):
    if not ok:raise RuntimeError(msg)
for slug in ['delta-downs','remington-park','turfway-park','fair-grounds']:
    records=[json.loads(p.read_text()) for p in Path('private-ingest/scratch-release/queue/'+D).glob(slug+'-*.json')]
    a=max(records,key=lambda v:v['notice_at'])
    enc=Path(a['path']).read_bytes().strip();check(sha(enc)==a['cipher_sha256'],'sealed identity')
    z=zlib.decompressobj();raw=z.decompress(SealedBox(private_key()).decrypt(base64.b64decode(enc,validate=True)),2000001)
    check(z.eof and not z.unused_data and len(raw)<=2000000 and sha(raw)==a['raw_sha256'],'packet identity')
    p=json.loads(raw)
    root='production/scratch-release/'+D+'/'+slug+'/'
    inv=load_track_inventory(get,D,slug)
    pk='racing-intelligence/product-tabs/pick-tickets/'+D+'/'+slug+'.json'
    oldhash=p['finished_pick']['tracks'][0]['parent_sha256']
    current=inv[pk];check(current is not None,'current pick missing')
    receipt=get(root+'receipts/'+a['raw_sha256']+'.json');r=json.loads(receipt['raw'])
    check(receipt['meta']['content_sha256']==sha(receipt['raw'].encode()) and r['status']=='VERIFIED_SCRATCH_RELEASE','release receipt')
    check(sha(current['raw'].encode())==r['objects'][pk],'current pick checksum')
    prior=get(root+'previous/'+oldhash+'.json');check(prior and sha(prior['raw'].encode())==oldhash,'original pick parent')
    inv[pk]=prior
    objects={k:{x:v[x] for x in ('raw','meta')} for k,v in inv.items() if v}
    proc=subprocess.run(['node','scripts/publish_scratch_products.mjs'],input=json.dumps({'package':p,'objects':objects,'now':r['published_at'],'mode':'core-pulse'},separators=(',',':')).encode(),capture_output=True)
    if proc.returncode:
        # Only print static error messages; no customer source payloads.
        print('READER_REPLAY_FAILED',slug,proc.stderr.decode(errors='replace').splitlines()[-3:],flush=True)
        raise SystemExit(1)
    result=json.loads(proc.stdout)
    for k,v in result.pop('objects').items():
        check(sha(v['raw'].encode())==r['objects'][k],'published product bytes differ')
    check(result==r['results'],'release summary differs')
    print('EXACT_TRACK_READER_REPLAY_PASS',slug,'inventory_reads',len(inv),'pick_sequences',result['pick_sequences'],flush=True)
print('NO_R2_WRITES_NO_SCORING',flush=True)
