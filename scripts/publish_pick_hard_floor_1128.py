"""Construction-only correction against current approved SSRE field. No model or official evidence edits."""
import os,json,hashlib,subprocess
from datetime import datetime,timezone
from zoneinfo import ZoneInfo
import boto3
from botocore.exceptions import ClientError
D="2026-11-28";B="rail-and-rye-private-cards"
tracks={"belmont-park":"Belmont Park","tampa-bay-downs":"Tampa Bay Downs","laurel-park":"Laurel Park","gulfstream-park":"Gulfstream Park","fair-grounds":"Fair Grounds","charles-town":"Charles Town"}
def sha(b):return hashlib.sha256(b).hexdigest()
def compact(o):return json.dumps(o,separators=(",",":"),ensure_ascii=False,allow_nan=False).encode()
def need(v,m):
 if not v:raise RuntimeError(m)
def now():return datetime.now(ZoneInfo("America/New_York"))
need(os.environ["GITHUB_REPOSITORY"]=="scottjazdzewski/rail-and-rye-website" and os.environ["GITHUB_REF"]=="refs/heads/main" and now().date().isoformat()==D,"Wrong release identity")
s=boto3.client("s3",endpoint_url="https://"+os.environ["TRI_CLOUDFLARE_ACCOUNT_ID"].strip()+".r2.cloudflarestorage.com",region_name="auto",aws_access_key_id=os.environ["TRI_R2_ACCESS_KEY_ID"].strip(),aws_secret_access_key=os.environ["TRI_R2_SECRET_ACCESS_KEY"].strip())
def get(k):
 o=s.get_object(Bucket=B,Key=k);return o["Body"].read(),o
def check(path,payload):
 r=subprocess.run(["node",path],input=compact(payload),capture_output=True)
 if r.returncode:raise RuntimeError(r.stderr.decode(errors="replace")[-650:])
 return r.stdout
def upcoming(c):
 local=now();out=[]
 for q in c["sequences"]:
  t=c["post_times_by_race"][str(q["start_race"])].strip().upper().removesuffix(" ET")
  try:v=datetime.strptime(t,"%I:%M %p").time()
  except ValueError:v=datetime.strptime(t,"%H:%M").time()
  if (datetime.combine(local.date(),v,local.tzinfo)-local).total_seconds()>300:out.append(q)
 return out
def archive(k,b,m):
 try:s.put_object(Bucket=B,Key=k,Body=b,Metadata=m,ContentType="application/json",CacheControl="private,no-store",IfNoneMatch="*")
 except ClientError as e:
  if e.response["Error"]["Code"] not in ("PreconditionFailed","412"):raise
 need(get(k)[0]==b,"Archive readback")
stage,_=get("pick-tickets/staging/"+D+"/revision-0001.json")
need(sha(stage)=="5fa5be231f630ebeee4eb7c92ebd036aa600c0d85ba4b6e1f61aac2668f3116d","Original menu stage")
menus={x["card"]["track"]:x["card"] for x in json.loads(stage)["tracks"]}
holds=[];total=0
for slug,name in tracks.items():
 try:
  bk=f"projections/dashboard/{D}/{slug}.json";ok=f"projections/f4-ordered/{D}/{slug}.json";pk=f"projections/qa/{D}/final-fields/{slug}.json";ck=f"racing-intelligence/product-tabs/pick-tickets/{D}/{slug}.json"
  b,bo=get(bk);o,oo=get(ok);p,po=get(pk);old,co=get(ck);prior=json.loads(old);proof=json.loads(p)
  need(po["Metadata"].get("customer_publish_approved")=="true" and co["Metadata"].get("customer_publish_approved")=="true" and co["Metadata"].get("content_sha256")==sha(old),"Missing approved current revision")
  need(prior["source_input_sha256"]==sha(b),"Ticket source is not current")
  candidates=upcoming(prior)
  if not candidates:print("FLOOR_NO_FUTURE",name,flush=True);continue
  orig={ (q["name"],q["start_race"],q["end_race"]):q for q in menus[name]["sequences"]}
  ids=[(q["name"],q["start_race"],q["end_race"]) for q in candidates]
  menu={**menus[name],"sequences":[orig[x] for x in ids]}
  nxt={**prior,"sequences":candidates}
  payload={"proof":proof,"dashboard":b.decode(),"ordered":o.decode()}
  check("scripts/verify_pick_final_release.mjs",payload)
  out=json.loads(check("scripts/build_pick_floor_correction_1128.mjs",{**payload,"prior":compact(nxt).decode(),"stageCard":menu,"slug":slug}))
  if not out["changes"]:print("FLOOR_ALREADY_COMPLIANT",name,len(candidates),flush=True);continue
  body=out["body"].encode();card=json.loads(body);meta={**out["meta"],"engine_version":"1.3.2","construction_standard":"BALANCED_40_ALL_LABELS_V1"}
  need(card["revision"]==prior["revision"]+1 and len(card["sequences"])==len(candidates) and sha(body)==meta["content_sha256"],"Candidate identity")
  check("scripts/verify_pick_final_release.mjs",{**payload,"card":card})
  need(len(upcoming(nxt))==len(candidates),"Sequence reached cutoff")
  archive(f"pick-tickets/customer-revisions/{D}/{slug}/r{prior['revision']:05d}-{sha(old)[:16]}.json",old,co["Metadata"])
  for k,v in [(bk,b),(ok,o),(pk,p),(ck,old)]:need(get(k)[0]==v,"Concurrent source/notice changed")
  need(len(upcoming(nxt))==len(candidates),"Sequence reached cutoff")
  s.put_object(Bucket=B,Key=ck,Body=body,Metadata=meta,ContentType="application/json",CacheControl="private,no-store",IfMatch=co["ETag"])
  saved,so=get(ck);need(saved==body and all(so["Metadata"].get(k)==v for k,v in meta.items()),"Customer readback")
  total+=len(out["changes"])
  print("FLOOR_CUSTOMER_RELEASE_PASS",name,"corrected",len(out["changes"]),"upcoming",len(candidates),"archived",len(prior["sequences"])-len(candidates),flush=True)
  if slug=="belmont-park":
   for x in out["changes"]:
    if (x["start"],x["end"]) in ((6,10),(2,4)):print("BEL_CORRECTED_SEQUENCE",json.dumps(x),flush=True)
 except Exception as e:
  holds.append(name);print("FLOOR_HOLD",name,str(e)[:650],flush=True)
print("FLOOR_TOTAL",total,"HOLDS",holds,flush=True)
need(not holds,"Some track corrections held")
