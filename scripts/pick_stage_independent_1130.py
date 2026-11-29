import base64,hashlib,json,os,zlib,subprocess
from pathlib import Path
from datetime import datetime,timezone
import boto3
from botocore.exceptions import ClientError
from nacl.public import SealedBox
from pick_private_score_bridge import private_key,BUCKET,REPO
def need(x,m):
 if not x:raise RuntimeError(m)
def sha(b):return hashlib.sha256(b).hexdigest()
D="2026-11-30";due=D+"T08:00:00Z";key=f"pick-tickets/staging/{D}/revision-0001.json"
need(os.environ["GITHUB_REPOSITORY"]==REPO and os.environ["GITHUB_REF"]=="refs/heads/main","Unauthorized")
need(datetime.now(timezone.utc)<datetime.fromisoformat(due.replace("Z","+00:00")),"Stage deadline passed")
t=json.loads(Path("private-ingest/pick-20261130/stage.json").read_text());need(t["scope"]=="PICK_TICKETS_ONLY" and t["date"]==D and sha(t["ciphertext"].encode())==t["cipher_sha256"],"Envelope identity")
z=zlib.decompressobj();raw=z.decompress(SealedBox(private_key()).decrypt(base64.b64decode(t["ciphertext"],validate=True)),500001);need(z.eof and not z.unused_data and len(raw)<=500000 and sha(raw)==t["raw_sha256"],"Stage hash")
batch=json.loads(raw);need(batch["date"]==D and batch["release_at"]==due and batch["prescratch"] is True and batch["revision"]==1,"Stage date")
need(len(batch["tracks"])==4 and sum(r["races"] for r in batch["tracks"])==35 and sum(r["runners"] for r in batch["tracks"])==280 and sum(r["proof"]["trainer_jockey_roles_proven"] for r in batch["tracks"])==560,"Stage field inventory")
need(all(r.get("independent_source") and not r.get("canonical_source") for r in batch["tracks"]),"Independent source required")
# Construct with locked production algorithm if the sealed batch carries source-only sequence templates.
js="""import fs from 'node:fs';import {chooseProductionTicket} from './src/pick-tickets-v34.js';import {sequenceQuality} from './src/pick-tickets-sqr.js';import {validateStagedPickBatch} from './src/pick-tickets-staging.js';const b=JSON.parse(fs.readFileSync(0,'utf8'));for(const r of b.tracks){for(const s of r.card.sequences){const legs=s.race_fields.map(f=>({race_number:f.race_number,entries:f.programs.map(program_number=>({program_number,pwin:s.review_probabilities[String(f.race_number)][program_number]/100}))}));const t=s.tickets[0],v=chooseProductionTicket(legs,t.unit_cents),x=v.ticket,q=sequenceQuality(legs,x);s.play_status=v.classification==='PASS'?'PASS':q.classification;t.legs=x.picks.map((programs,i)=>({race_number:legs[i].race_number,programs}));t.combinations=x.combinations;t.total_cents=x.total_cents;t.hit_rate_display=s.hit_rate_display=(100*x.hit_probability).toFixed(1)+'%';}}validateStagedPickBatch(b);process.stdout.write(JSON.stringify(b));"""
raw=subprocess.run(["node","--input-type=module","-e",js],input=raw,capture_output=True,check=True).stdout
batch=json.loads(raw);need(sum(len(r["card"]["sequences"]) for r in batch["tracks"])==32,"Sequence inventory")
s=boto3.client("s3",endpoint_url="https://"+os.environ["TRI_CLOUDFLARE_ACCOUNT_ID"].strip()+".r2.cloudflarestorage.com",region_name="auto",aws_access_key_id=os.environ["TRI_R2_ACCESS_KEY_ID"].strip(),aws_secret_access_key=os.environ["TRI_R2_SECRET_ACCESS_KEY"].strip())
def get(k):
 try:
  o=s.get_object(Bucket=BUCKET,Key=k);return o["Body"].read(),o["Metadata"]
 except ClientError as e:
  if e.response["Error"]["Code"] in ("NoSuchKey","404","NotFound"):return None,{}
  raise
md={"stage_only":"true","sha256":sha(raw),"release_at":due,"customer_publish_approved":"false"}
old,om=get(key);need(old is None or (old==raw and all(om.get(k)==v for k,v in md.items())),"Stage already exists with different contents")
if old is None:s.put_object(Bucket=BUCKET,Key=key,Body=raw,Metadata=md,ContentType="application/json",CacheControl="private,no-store",IfNoneMatch="*")
b,m=get(key);need(b==raw and all(m.get(k)==v for k,v in md.items()),"Stage readback")
for r in batch["tracks"]:
 c=r["card"];print("PICK_1130_STAGE_TRACK",c["track"],r["races"],r["runners"],len(c["sequences"]),{k:sum(q["play_status"]==k for q in c["sequences"]) for k in ["PLAY","CONDITIONAL","PASS"]},flush=True)
print("PICK_1130_STAGE_VERIFIED",sha(raw),due,"4 tracks 35 races 280 runners 32 sequences",flush=True)
