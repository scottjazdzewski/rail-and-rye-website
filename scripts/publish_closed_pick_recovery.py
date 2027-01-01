"""One exact encrypted correction; never mutates existing ticket or scratch receipts."""
import base64,datetime,hashlib,json,os,subprocess,zlib
from pathlib import Path
import boto3
from botocore.exceptions import ClientError
from nacl.public import SealedBox
from pick_private_score_bridge import private_key,BUCKET
DATE='2027-01-01'; SLUG='oaklawn-park'; PACKET='9f84a46e2396a1376004a157a1fd258a49162e53fe472c018372ca68a6cd1fc3'
ROOT=f'production/scratch-release/{DATE}/{SLUG}/'
KEY=f'pick-tickets/closed-sequence-recovery/{DATE}/{SLUG}.json'
CARD=f'projections/dashboard/{DATE}/{SLUG}.json'
STAGE=f'pick-tickets/native-scratch-stage/{DATE}/{SLUG}.json'
def need(v,m):
 if not v: raise RuntimeError(m)
def sha(v): return hashlib.sha256(v).hexdigest()
def compact(v): return json.dumps(v,separators=(',',':'),ensure_ascii=False).encode()
s3=boto3.client('s3',region_name='auto',endpoint_url='https://'+os.environ['TRI_CLOUDFLARE_ACCOUNT_ID'].strip()+'.r2.cloudflarestorage.com',aws_access_key_id=os.environ['TRI_R2_ACCESS_KEY_ID'].strip(),aws_secret_access_key=os.environ['TRI_R2_SECRET_ACCESS_KEY'].strip())
def get(k):
 o=s3.get_object(Bucket=BUCKET,Key=k); return o['Body'].read(),o['Metadata']
sealed=Path('private-ingest/20270101/oaklawn-closed-pick-recovery.enc').read_bytes()
z=zlib.decompressobj(); raw=z.decompress(SealedBox(private_key()).decrypt(base64.b64decode(sealed,validate=True)),200001)
need(z.eof and not z.unused_data and len(raw)<200001,'Invalid encrypted payload')
p=json.loads(raw); need(p['date']==DATE and p['slug']==SLUG and p['packet_sha256']==PACKET,'Wrong recovery identity')
rr,meta=get(ROOT+'receipts/'+PACKET+'.json')
need(meta.get('customer_publish_approved')=='true' and meta.get('content_sha256')==sha(rr),'Unverified receipt')
c,cm=get(ROOT+'prepared/'+PACKET+'/'+CARD)
st,sm=get(ROOT+'prepared/'+PACKET+'/'+STAGE)
p['status']='VERIFIED_CLOSED_SEQUENCE_RECOVERY'
try:
 old,om=get(KEY)
 prev=json.loads(old)
 need({k:v for k,v in prev.items() if k!='published_at'}==p and om.get('customer_publish_approved')=='true' and om.get('content_sha256')==sha(old),'Different existing recovery')
 p=prev
except ClientError as e:
 if e.response['Error']['Code'] not in ('NoSuchKey','404','NotFound'): raise
 p['published_at']=datetime.datetime.now(datetime.timezone.utc).isoformat()
payload=compact(p)
# Execute exactly the same validator used by the customer reader.
check=subprocess.run(['node','--experimental-default-type=module','--input-type=module','-e',"""import {validatedRecoveredSequences} from './src/native-closed-pick-recovery.js';
const chunks=[];for await(const chunk of process.stdin)chunks.push(chunk);
const q=JSON.parse(Buffer.concat(chunks).toString());
const rows=await validatedRecoveredSequences(q.payload,q.receipt,q.card,q.stage);
if(rows.length!==4||rows.some(r=>!r.wagering_closed||r.builder.enabled))throw Error('Closed sequence validation');
console.log('VERIFIED_CUSTOMER_READER_ROWS',rows.length);"""],input=compact({'payload':p,'receipt':rr.decode(),'card':c.decode(),'stage':st.decode()}),check=True)
if 'old' not in locals():
 s3.put_object(Bucket=BUCKET,Key=KEY,Body=payload,ContentType='application/json; charset=utf-8',Metadata={'customer_publish_approved':'true','content_sha256':sha(payload),'publication_scope':'VERIFIED_CLOSED_SEQUENCE_RECOVERY_V1'},IfNoneMatch='*')
confirm,md=get(KEY)
need(confirm==payload and md.get('customer_publish_approved')=='true' and md.get('content_sha256')==sha(payload),'R2 readback failed')
print('VERIFIED_OAKLAWN_RECOVERED_TICKETS_PUBLISHED',len(p['rows']),p['published_at'],flush=True)
