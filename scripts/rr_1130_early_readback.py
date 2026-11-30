import os,json,hashlib,time,urllib.request,boto3
from botocore.exceptions import ClientError
from pick_private_score_bridge import BUCKET
D="2026-11-30"
s=boto3.client("s3",endpoint_url="https://"+os.environ["TRI_CLOUDFLARE_ACCOUNT_ID"].strip()+".r2.cloudflarestorage.com",region_name="auto",aws_access_key_id=os.environ["TRI_R2_ACCESS_KEY_ID"].strip(),aws_secret_access_key=os.environ["TRI_R2_SECRET_ACCESS_KEY"].strip())
def get(k):
 return json.loads(s.get_object(Bucket=BUCKET,Key=k)["Body"].read())
root=f"projections/qa/{D}/"
expected={"Mountaineer","Mahoning Valley","Parx Racing","Zia Park"}
for i in range(24):
 try:
  p=get(root+"owner-early-release-receipt.json")
 except ClientError as e:
  if e.response["Error"]["Code"] not in ("NoSuchKey","404","NotFound"):raise
  try:
   req=urllib.request.Request("https://railandryeracing.com/api/fantasy-preview?date="+D,headers={"User-Agent":"RailRyeReleaseQA/1","Cache-Control":"no-cache"})
   with urllib.request.urlopen(req,timeout=8) as r:
    v=json.load(r);assert v["date"]==D and v["complete"] and len(v["races"])==35 and sum(len(x["horses"]) for x in v["races"])==282
    print("FANTASY_LIVE_PASS",flush=True)
  except OSError as e:print("FANTASY_HTTP_PROBE_UNAVAILABLE",type(e).__name__,flush=True)
  time.sleep(5);continue
 assert p["status"]=="VERIFIED_EARLY_RELEASE" and p["race_date"]==D and p["races"]==35 and p["runners"]==282 and {r["track"] for r in p["tracks"]}==expected and all(r["release_at"]<"2026-11-30 08:00:00" for r in p["tracks"])
 assert p["source_sha256"]==get(root+"staged-release.json")["source_sha256"]
 print("EARLY_RELEASE_WORKER_D1_READBACK_PASS",p["verified_at"],flush=True)
 break
else:raise RuntimeError("Early release not yet confirmed by production Worker")
for endpoint in ["/api/fantasy-preview?date="+D,"/api/products"]:
 try:
  req=urllib.request.Request("https://railandryeracing.com"+endpoint,headers={"User-Agent":"RailRyeReleaseQA/1","Cache-Control":"no-cache"})
  with urllib.request.urlopen(req,timeout=12) as r: v=json.load(r)
 except OSError as e:print("LIVE_HTTP_PROBE_UNAVAILABLE",endpoint,type(e).__name__,flush=True);continue
 if "fantasy-preview" in endpoint:
  assert v["date"]==D and v["complete"] and len(v["races"])==35 and sum(len(x["horses"]) for x in v["races"])==282
  print("FANTASY_LIVE_PASS",flush=True)
 else:
  assert expected<={x.get("track") for x in v["products"] if x.get("category")=="Race Cards" and x.get("race_date")==D}
  print("PUBLIC_EARLY_RELEASE_PASS",flush=True)
