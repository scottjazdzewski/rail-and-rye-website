import os,hashlib,json,subprocess
from daily_release import Storage,need
from pick_private_score_bridge import BUCKET,REPO
need(os.environ.get('GITHUB_REPOSITORY')==REPO,'Repository authority')
s=Storage(False).client
root='pick-tickets/staging/2026-12-10/'
def read(k,h):
 o=s.get_object(Bucket=BUCKET,Key=k);b=o['Body'].read();need(hashlib.sha256(b).hexdigest()==h and o['Metadata'].get('sha256')==h,'Exact stored identity');return json.loads(b)
a='a57c470aaf25886d954f09c817f9fa71354e9e67a8e3edaf32f06d587479ccb2'
b='a5d7571f706ee229dcf7cd3c01cc84c522ad880fb39e2b75baf0c6023fe41f94'
batch=read(root+'revision-0001.json',b);old=read(root+'superseded/'+a+'.json',a)
p=subprocess.run(['node','scripts/test_pick_canon_actual.mjs'],input=json.dumps({'batch':batch,'old':old}).encode(),capture_output=True)
if p.returncode:raise RuntimeError(p.stderr.decode(errors='replace')[-2400:])
print(p.stdout.decode(),flush=True)
