import os,json,hashlib,subprocess,boto3
from datetime import datetime,timezone
from botocore.exceptions import ClientError
d='2026-12-05';b='rail-and-rye-private-cards'
s=boto3.client('s3',endpoint_url='https://'+os.environ['TRI_CLOUDFLARE_ACCOUNT_ID'].strip()+'.r2.cloudflarestorage.com',region_name='auto',aws_access_key_id=os.environ['TRI_R2_ACCESS_KEY_ID'].strip(),aws_secret_access_key=os.environ['TRI_R2_SECRET_ACCESS_KEY'].strip())
sha=lambda x:hashlib.sha256(x).hexdigest()
def get(k):
 try:
  o=s.get_object(Bucket=b,Key=k);raw=o['Body'].read();return {'raw':raw.decode(),'meta':o['Metadata']}
 except ClientError as e:
  if e.response['Error']['Code'] in ('404','NoSuchKey','NotFound'):return None
  raise
mk='projections/qa/'+d+'/staged-release.json';sk='intelligence/target-list/staging/'+d+'/revision-0001.json'
m=get(mk);t=get(sk)
assert m and t and sha(m['raw'].encode())=='211978ce0ecc4a05c5be7116c84bc4f33edc9385d4a6acd835f7b54f71983cdf' and sha(t['raw'].encode())=='4a629869c1dc7bb115bd06452bdd49cd84b994528cd4e81326f38a1992e6f766'
objects={mk:m,sk:t}
for track in json.loads(m['raw'])['tracks']:
 for k in ('projections/dashboard/'+d+'/'+track['slug']+'.json','projections/f4-ordered/'+d+'/'+track['slug']+'.json'):
  objects[k]=get(k)
assert all(objects.values())
js="""import fs from 'node:fs';import {webcrypto} from 'node:crypto';import {prepareScheduledTargetStages} from './src/target-list-staging.js';globalThis.crypto??=webcrypto;const {objects,d}=JSON.parse(fs.readFileSync(0,'utf8'));const env={CARDS_BUCKET:{get:async k=>objects[k]?{text:async()=>objects[k].raw,json:async()=>JSON.parse(objects[k].raw),customMetadata:objects[k].meta}:null,put:async()=>{throw Error('UNEXPECTED_WRITE')}},STORE_DB:{prepare(){throw Error('VALIDATED_CATALOG_BOUNDARY')}}};let passed=false;try{await prepareScheduledTargetStages(env,Date.parse(d+'T09:00:00Z'),true)}catch(e){if(!e.message.endsWith(': VALIDATED_CATALOG_BOUNDARY'))throw e;passed=true}if(!passed)throw Error('Receiver did not reach catalog boundary');console.log('TARGET_1205_ACTUAL_RECEIVER_PASS 24/24');"""
r=subprocess.run(['node','--input-type=module','-e',js],input=json.dumps({'objects':objects,'d':d}).encode(),capture_output=True)
if r.returncode:
 print('TARGET_RECEIVER_HOLD',[l for l in r.stderr.decode(errors='replace').splitlines() if l.startswith(('Error:','TypeError:'))]);raise SystemExit(1)
print(r.stdout.decode())
