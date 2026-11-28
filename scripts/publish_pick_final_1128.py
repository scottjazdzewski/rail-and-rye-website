"""Date-scoped scratch release. All three submitted tracks must pass before any customer write."""
import json,os,hashlib,re,subprocess
from datetime import datetime
from zoneinfo import ZoneInfo
import boto3
from botocore.exceptions import ClientError
D="2026-11-28";B="rail-and-rye-private-cards";P="5fa5be231f630ebeee4eb7c92ebd036aa600c0d85ba4b6e1f61aac2668f3116d"
TRACKS={"Belmont Park":"belmont-park","Laurel Park":"laurel-park","Tampa Bay Downs":"tampa-bay-downs"}
def sha(b):return hashlib.sha256(b).hexdigest()
def need(x,m):
 if not x:raise ValueError(m)
def compact(o):return json.dumps(o,separators=(",",":"),allow_nan=False).encode()
need(os.environ["GITHUB_REPOSITORY"]=="scottjazdzewski/rail-and-rye-website" and os.environ["GITHUB_REF"]=="refs/heads/main","Unauthorized repository/branch")
now=lambda:datetime.now(ZoneInfo("America/New_York"))
need(now().date().isoformat()==D,"Race day closed")
s=boto3.client("s3",endpoint_url="https://"+os.environ["TRI_CLOUDFLARE_ACCOUNT_ID"].strip()+".r2.cloudflarestorage.com",region_name="auto",aws_access_key_id=os.environ["TRI_R2_ACCESS_KEY_ID"].strip(),aws_secret_access_key=os.environ["TRI_R2_SECRET_ACCESS_KEY"].strip())
def get(k,optional=False):
 try:
  o=s.get_object(Bucket=B,Key=k);return o["Body"].read(),o
 except ClientError as e:
  if optional and e.response["Error"]["Code"] in ("404","NoSuchKey","NotFound"):return None,None
  raise
def write_once(k,b,m):
 old,_=get(k,True)
 if old is None:s.put_object(Bucket=B,Key=k,Body=b,Metadata=m,ContentType="application/json",CacheControl="private,no-store",IfNoneMatch="*")
 need(get(k)[0]==b,"Immutable archive conflict")
def before_post(c):
 for q in c["sequences"]:
  t=c["post_times_by_race"][str(q["start_race"])].upper().strip().removesuffix(" ET")
  v=None
  for fmt in ("%I:%M %p","%H:%M"):
   try:v=datetime.strptime(t,fmt).time();break
   except ValueError:pass
  need(v is not None and (datetime.combine(now().date(),v,now().tzinfo)-now()).total_seconds()>300,"Sequence started or near cutoff")
stage,st=get("pick-tickets/staging/"+D+"/revision-0001.json");need(sha(stage)==P and st["Metadata"].get("sha256")==P,"Original stage integrity")
rows={x["card"]["track"]:x["card"] for x in json.loads(stage)["tracks"]}
ready=[];holds=[]
for name,slug in TRACKS.items():
 try:
  fk=f"projections/qa/{D}/final-fields/{slug}.json"
  fb,fo=get(fk,True)
  need(fb and fo["Metadata"].get("customer_publish_approved")=="true","Approved official-field receipt absent")
  p=json.loads(fb);need(p["status"]=="VERIFIED_FINAL_FIELD" and p["unresolved_fields"]==0,"Official field pending")
  bk=f"projections/dashboard/{D}/{slug}.json";ok=f"projections/f4-ordered/{D}/{slug}.json";b,_=get(bk);o,_=get(ok)
  need(sha(b)==p["dashboard_sha256"] and sha(o)==p["ordered_sha256"],"Canonical readback differs from receipt")
  ck=f"racing-intelligence/product-tabs/pick-tickets/{D}/{slug}.json";prior,po=get(ck)
  need(po["Metadata"].get("customer_publish_approved")=="true" and po["Metadata"].get("content_sha256")==sha(prior),"Customer prior checksum")
  current=json.loads(prior);before_post(current)
  if current.get("status")=="scratch_updated" and current.get("source_input_sha256")==p["dashboard_sha256"]:
   check=subprocess.run(["node","scripts/verify_pick_final_release.mjs"],input=compact({"proof":p,"dashboard":b.decode(),"ordered":o.decode(),"card":current}),capture_output=True)
   need(check.returncode==0,"Existing revision no longer current")
   print("PICK_1128_FINAL_ALREADY_CURRENT",name,flush=True);continue
  inp={"proof":p,"dashboard":b.decode(),"ordered":o.decode(),"prior":prior.decode(),"stageCard":rows[name],"slug":slug}
  run=subprocess.run(["node","scripts/build_pick_final_1128.mjs"],input=compact(inp),capture_output=True)
  need(run.returncode==0,"Canonical ticket construction/reader rejected")
  v=json.loads(run.stdout);body=v["body"].encode();meta=v["meta"];c=json.loads(body)
  need(c["revision"]==current["revision"]+1 and c["track"]==name and len(c["sequences"])==len(rows[name]["sequences"]) and sha(body)==meta["content_sha256"],"Revised customer identity")
  ready.append((name,slug,ck,prior,po,body,meta,fk,fb,bk,b,ok,o,v["classes"]))
  print("PICK_1128_FINAL_PREFLIGHT_PASS",name,len(c["sequences"]),flush=True)
 except Exception as e:
  holds.append(name);print("PICK_1128_FINAL_HOLD",name,type(e).__name__,str(e)[:140],flush=True)
need(not holds,"Whole submitted batch not certified; no customer write")
# Recheck every candidate prior, canonical source and fresh receipt before writes.
for name,slug,ck,prior,po,body,meta,fk,fb,bk,b,ok,o,classes in ready:
 need(get(ck)[0]==prior and get(ck)[1]["ETag"]==po["ETag"] and get(fk)[0]==fb and get(bk)[0]==b and get(ok)[0]==o,"Concurrent change")
 before_post(json.loads(body))
 check=subprocess.run(["node","scripts/verify_pick_final_release.mjs"],input=compact({"proof":json.loads(fb),"dashboard":b.decode(),"ordered":o.decode(),"card":json.loads(body)}),capture_output=True)
 need(check.returncode==0,"Final field freshness changed")
for name,slug,ck,prior,po,body,meta,fk,fb,bk,b,ok,o,classes in ready:
 need(get(ck)[0]==prior and get(fk)[0]==fb and get(bk)[0]==b and get(ok)[0]==o,"Concurrent source changed immediately before write")
 before_post(json.loads(body));rev=json.loads(prior)["revision"]
 write_once(f"pick-tickets/customer-revisions/{D}/{slug}/r{rev:05d}-{sha(prior)[:16]}.json",prior,po["Metadata"])
 s.put_object(Bucket=B,Key=ck,Body=body,Metadata=meta,ContentType="application/json",CacheControl="private,no-store",IfMatch=po["ETag"])
 saved,so=get(ck);need(saved==body and all(so["Metadata"].get(k)==v for k,v in meta.items()),"Customer readback mismatch")
 print("PICK_1128_FINAL_PUBLISHED_READBACK",name,len(json.loads(body)["sequences"]),classes,flush=True)
print("PICK_1128_FINAL_BATCH_COMPLETE",len(ready),flush=True)
