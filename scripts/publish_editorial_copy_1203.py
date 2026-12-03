"""Owner-approved Dec 3 copy-only correction; no scoring, catalog or scratch writes."""
import base64, copy, hashlib, json, os, re, subprocess, zlib
from datetime import datetime, timezone
from zoneinfo import ZoneInfo
from pathlib import Path
import boto3
from botocore.exceptions import ClientError
from nacl.public import SealedBox
from pick_private_score_bridge import private_key, BUCKET, REPO
D="2026-12-03"
SRC="652b0fa845c45cef7f8cf94db69332e7c158f266f64daf5b3f599aa2fbccf8c5"
RAW="490037fa2c74b3016a061a07a9d88c6bb9cdf2c09f86a4eb959bcaa98fe34a23"
CIPHER="bb217be383df41265572f5bad451b87b0b6dff77c3549e2a0ad80cc33003a746"
PREFIX="racing-intelligence/product-tabs/"
def sha(v):return hashlib.sha256(v).hexdigest()
def compact(v):return json.dumps(v,ensure_ascii=False,separators=(",",":"),allow_nan=False).encode()
def need(ok,msg):
 if not ok:raise RuntimeError(msg)
def main():
 need(os.environ.get("GITHUB_REPOSITORY")==REPO and os.environ.get("GITHUB_REF")=="refs/heads/main" and os.environ.get("GITHUB_ACTOR")=="scottjazdzewski","Unauthorized production correction")
 now=datetime.now(timezone.utc)
 need(now.astimezone(ZoneInfo("America/New_York")).date().isoformat()==D and now.astimezone(ZoneInfo("America/New_York")).hour>=3,"Wrong racing day")
 enc=Path("private-ingest/editorial-copy/2026-12-03.enc.txt").read_bytes().strip()
 need(sha(enc)==CIPHER,"Sealed copy checksum")
 z=zlib.decompressobj();raw=z.decompress(SealedBox(private_key()).decrypt(base64.b64decode(enc,validate=True)),100001)
 need(z.eof and not z.unused_data and len(raw)<=100000 and sha(raw)==RAW,"Private copy integrity")
 packet=json.loads(raw)
 need(packet["date"]==D and packet["schema_version"]==1 and packet["source_archive_sha256"]==SRC and packet["review"]=="SOURCE_REVIEW_AND_FULL_EDITION_READTHROUGH","Wrong review authority")
 specs={PREFIX+"longshot-radar/"+D+".json":("radar","candidates","betting_case",8),PREFIX+"target-list/"+D+".json":("target","targets","analysis",20)}
 need(set(packet["editions"])==set(specs),"Wrong product scope")
 s=boto3.client("s3",endpoint_url="https://"+os.environ["TRI_CLOUDFLARE_ACCOUNT_ID"].strip()+".r2.cloudflarestorage.com",region_name="auto",aws_access_key_id=os.environ["TRI_R2_ACCESS_KEY_ID"].strip(),aws_secret_access_key=os.environ["TRI_R2_SECRET_ACCESS_KEY"].strip())
 def get(k,optional=False):
  try:
   o=s.get_object(Bucket=BUCKET,Key=k);return {"raw":o["Body"].read(524289),"meta":o["Metadata"],"etag":o["ETag"]}
  except ClientError as e:
   if optional and e.response["Error"]["Code"] in ("NoSuchKey","404","NotFound"):return None
   raise
 def put(k,v,prior=None):
  r=s.put_object(Bucket=BUCKET,Key=k,Body=v["raw"],Metadata=v["meta"],ContentType="application/json; charset=utf-8",CacheControl="private,no-store",**({"IfMatch":prior["etag"]} if prior else {"IfNoneMatch":"*"}))
  return {"etag":r["ETag"]}
 def verify(k,v):
  g=get(k);need(g["raw"]==v["raw"] and g["meta"]==v["meta"],"Copy-only readback failure")
 def archive(k,v):
  old=get(k,True)
  if old:need(old["raw"]==v["raw"] and old["meta"]==v["meta"],"Archive identity differs")
  else:put(k,v)
  verify(k,v)
 # Existing customer-approved morning edition is the immutable factual authority.
 manifest=get("projections/qa/"+D+"/staged-release.json")
 need(json.loads(manifest["raw"])["source_sha256"]==SRC,"Morning source differs")
 originals={};updates={}
 for k,(mode,rows,field,count) in specs.items():
  old=get(k); change=packet["editions"][k];body=json.loads(old["raw"])
  need(old["meta"].get("customer_publish_approved")=="true" and old["meta"].get("content_sha256")==sha(old["raw"])==change["prior_sha256"],"Customer edition changed since audit")
  need(body["race_date"]==D and body["revision"]==1 and old["meta"].get("revision")=="1" and body["status"]==("prescratch" if mode=="radar" else "initial"),"Not the audited morning edition")
  need(change["field"]==field and len(body[rows])==len(change["edits"])==count,"Copy scope differs")
  new=copy.deepcopy(body)
  for row,edit in zip(new[rows],change["edits"]):
   h=row if mode=="radar" else row["attack"]
   need(set(edit)=={"track","race_number","program_number","horse_name","new"} and (row["track"],row["race_number"],h["program_number"],h["horse_name"])==(edit["track"],edit["race_number"],edit["program_number"],edit["horse_name"]),"Editorial runner identity differs")
   value=edit["new"];need(isinstance(value,str) and 0<len(value)<= (360 if mode=="radar" else 4000) and value!=row[field],"Invalid revised prose")
   row[field]=value
  new["revision"]=2
  if mode=="target":new["status"]="editorial_update"
  # Revert exactly the allowed text and administrative fields; compare everything else.
  check=copy.deepcopy(new);check["revision"]=body["revision"];check["status"]=body["status"]
  for a,b in zip(check[rows],body[rows]):a[field]=b[field]
  need(check==body,"Non-editorial content changed")
  payload=compact(new)
  validator="""import fs from 'node:fs';import {validateLongshotEdition} from './src/longshot-radar.js';import {validateGPTReleasedTargetList} from './src/target-list.js';import {requireEditorialVoice} from './src/editorial-voice-gate.js';const e=JSON.parse(fs.readFileSync(0,'utf8'));const mode=process.argv[1];if(mode==='radar')validateLongshotEdition(e);else validateGPTReleasedTargetList(e);requireEditorialVoice(e,mode);"""
  result=subprocess.run(["node","--input-type=module","-e",validator,mode],input=payload,capture_output=True)
  need(result.returncode==0,"Customer edition or voice validation failed for "+mode)
  metadata={**old["meta"],"revision":"2","content_sha256":sha(payload),"editorial_copy_sha256":RAW,"editorial_copy_at":now.isoformat(),"editorial_parent_sha256":sha(old["raw"])}
  originals[k]=old;updates[k]={"raw":payload,"meta":metadata}
 # Preserve both originals and prepared revisions, independently of live keys.
 for k,v in originals.items():
  mode=specs[k][0];root="intelligence/editorial-copy-revisions/"+D+"/"+mode+"/"
  archive(root+"before-"+sha(v["raw"])+".json",v)
  n=updates[k];archive(root+"prepared-"+sha(n["raw"])+".json",n)
 written=[]
 try:
  for k,v in updates.items():
   rev=put(k,v,originals[k]);written.append((k,rev));verify(k,v)
  for k,v in updates.items():verify(k,v)
 except Exception:
  failures=[]
  for k,rev in reversed(written):
   try:put(k,originals[k],rev);verify(k,originals[k])
   except Exception:failures.append(specs[k][0])
  need(not failures,"Rollback incomplete: "+",".join(failures))
  raise
 print("EDITORIAL_COPY_ONLY_CUSTOMER_READBACK_PASS",D,"radar=8 target=20 revision=2 original selections, probabilities, QA and catalog preserved",flush=True)
if __name__=="__main__":main()
