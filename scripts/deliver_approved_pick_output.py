"""Owner-approved finished-product delivery. Never constructs tickets or prints decrypted content."""
import base64,hashlib,json,os,subprocess,sys,zlib,time,urllib.request
from datetime import datetime,timezone
from zoneinfo import ZoneInfo
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from nacl.public import SealedBox
from pick_private_score_bridge import private_key,BUCKET,REPO
import boto3
from botocore.exceptions import ClientError
D="2026-12-03"; AUTH="CSF-1.4-owner-2026-12-03"
CIPHER="99e8b50961f9a0932c9a1224257b498e42cd4cb477ea827cb327f72ac5019ee9"
RAW="dd6e0ad33d60492b551acad09ae63a630237986855b57642411fe51f4877c795"
sha=lambda b:hashlib.sha256(b).hexdigest()
def need(ok,msg):
 if not ok:raise RuntimeError(msg)
def api(path):
 with urllib.request.urlopen(urllib.request.Request("https://railandryeracing.com"+path,headers={"Cache-Control":"no-cache","User-Agent":"RailRyeRelease/1"}),timeout=15) as r:return json.load(r)
def main():
 need(os.environ.get("GITHUB_REPOSITORY")==REPO and os.environ.get("GITHUB_REF")=="refs/heads/main","REPOSITORY_IDENTITY")
 need(datetime.now(ZoneInfo("America/New_York")).date().isoformat()==D,"EXPIRED_DATE")
 enc=Path("private-ingest/finished-output/2026-12-03/pick-revision.enc.txt").read_bytes().strip()
 need(sha(enc)==CIPHER,"CIPHER_HASH");z=zlib.decompressobj();raw=z.decompress(SealedBox(private_key()).decrypt(base64.b64decode(enc,validate=True)),200001)
 need(z.eof and not z.unused_data and len(raw)<=200000 and sha(raw)==RAW,"FINISHED_PAYLOAD_HASH")
 packet=json.loads(raw);need(packet["date"]==D and packet["policy"]=="CSF-1.4" and len(packet["tracks"])==10,"PACKET_IDENTITY")
 print("PRIVATE_OUTPUT_HASH_PASS",flush=True)
 # Do not replace an edition until the deployed reader explicitly supports this approval.
 ready=False
 for i in range(5):
  try:
   if api("/api/health?release_qa="+str(time.time_ns())).get("pick_construction_revision")==AUTH:ready=True;break
  except Exception:pass
  if i<4:time.sleep(7)
 need(ready,"LIVE_READER_NOT_READY")
 print("LIVE_READER_READY",flush=True)
 s=boto3.client("s3",endpoint_url="https://"+os.environ["TRI_CLOUDFLARE_ACCOUNT_ID"].strip()+".r2.cloudflarestorage.com",region_name="auto",aws_access_key_id=os.environ["TRI_R2_ACCESS_KEY_ID"].strip(),aws_secret_access_key=os.environ["TRI_R2_SECRET_ACCESS_KEY"].strip())
 def get(k):
  try:
   o=s.get_object(Bucket=BUCKET,Key=k);return {"raw":o["Body"].read().decode(),"meta":o["Metadata"],"etag":o["ETag"]}
  except ClientError as e:
   if e.response["Error"]["Code"] in ("NoSuchKey","404","NotFound"):return None
   raise
 def put(k,v,prior=None):
  s.put_object(Bucket=BUCKET,Key=k,Body=v["raw"].encode(),Metadata=v["meta"],ContentType="application/json",CacheControl="private,no-store",**({"IfMatch":prior["etag"]} if prior else {"IfNoneMatch":"*"}))
  a=get(k);need(a and a["raw"]==v["raw"] and all(a["meta"].get(x)==y for x,y in v["meta"].items()),"READBACK_MISMATCH")
 def immutable(k,v):
  a=get(k)
  if a:need(a["raw"]==v["raw"] and all(a["meta"].get(x)==y for x,y in v["meta"].items()),"IMMUTABLE_CONFLICT")
  else:put(k,v)
 def keys(prefix):return [o["Key"] for page in s.get_paginator("list_objects_v2").paginate(Bucket=BUCKET,Prefix=prefix) for o in page.get("Contents",[]) if o["Key"].endswith(".json")]
 prefixes=["racing-intelligence/product-tabs/pick-tickets/","projections/dashboard/","projections/f4-ordered/","projections/qa/","pick-tickets/staging/","pick-tickets/construction-revisions/","pick-tickets/customer-revisions/","pick-tickets/certified-fields/"]
 with ThreadPoolExecutor(max_workers=4) as pool:
  allkeys=sorted(set(k for batch in pool.map(keys,[p+D+"/" for p in prefixes]) for k in batch))
  objects={k:v for k,v in zip(allkeys,pool.map(get,allkeys)) if v}
 x={"packet":packet,"packet_hash":RAW,"now":datetime.now(timezone.utc).isoformat().replace("+00:00","Z"),"objects":objects}
 run=subprocess.run(["node","scripts/deliver-approved-pick-output.mjs"],input=json.dumps(x).encode(),capture_output=True)
 need(run.returncode==0,"PRIVATE_DELIVERY_VALIDATION_FAILED")
 result=json.loads(run.stdout);ready=[a for a in result["results"] if a["state"]=="READY"]
 print("DELIVERY_PREFLIGHT",json.dumps({"tracks":len(ready),"changed":sum(a["changed"] for a in ready),"holds":result["holds"],"other":[{k:a[k] for k in ("track","state","sequences","changed")} for a in result["results"] if a["state"]!="READY"]}),flush=True)
 if not ready:need(not result["holds"],"NO_ELIGIBLE_RELEASE");return
 catalog=api("/api/products")["products"];live=catalog+[v for x in catalog for v in x.get("included_products",[])]
 done=[];held=list(result["holds"])
 for a in ready:
  try:
   need(any(v.get("category")=="Pick Tickets" and v.get("race_date")==D and v.get("track")==a["track"] for v in live),"LIVE_CATALOG_MISSING")
   old=objects[a["key"]];need(sha(old["raw"].encode())==a["priorHash"],"PARENT_HASH")
   def verify_current():
    p=get(a["key"]);c=get(a["sourceKey"])
    need(p and p["etag"]==old["etag"] and p["raw"]==old["raw"] and c and sha(c["raw"].encode())==a["sourceHash"] and not get(a["noticeKey"]),"SOURCE_OR_NOTICE_CHANGED")
    need(datetime.now(timezone.utc).timestamp()*1000<a["cutoff_ms"],"SEQUENCE_CUTOFF")
   verify_current();immutable(a["parentKey"],old);immutable(a["approvalKey"],a["approval"]);verify_current()
   put(a["key"],a["proposed"],old);done.append(a)
   print("FINISHED_OUTPUT_PUBLISHED",a["track"],a["changed"],a["sequences"],flush=True)
  except Exception as e:
   code=str(e) if isinstance(e,RuntimeError) and str(e).replace("_","").isalnum() else "STORAGE_RELEASE_HOLD"
   held.append({"track":a["track"],"reason":code});print("DELIVERY_HOLD",a["track"],code,flush=True)
 print("FINISHED_OUTPUT_RELEASE",json.dumps({"tracks":len(done),"changed":sum(a["changed"] for a in done),"sequences":sum(a["sequences"] for a in done),"held":held}),flush=True)
 need(not held,"SOME_RELEASES_HELD")
if __name__=="__main__":
 try:main()
 except Exception as e:
  print("DELIVERY_STOP",str(e) if isinstance(e,RuntimeError) and str(e).replace("_","").isalnum() else type(e).__name__,flush=True);sys.exit(1)
