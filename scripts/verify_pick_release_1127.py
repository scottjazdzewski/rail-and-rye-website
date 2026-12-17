"""Read-only current-date Pick Tickets release verification; no private selections logged."""
import boto3,hashlib,json,os,time,urllib.request,urllib.error
from botocore.exceptions import ClientError
DATE="2026-12-17"
BUCKET="rail-and-rye-private-cards"
EXPECTED="17554726c2d688c9d694d1cf049d6149830c5ac473ec44368b838e27e0bdf2b9"
TRACKS={"Belmont Park":11,"Charles Town":12,"Delta Downs":10,"Fair Grounds":12,"Gulfstream Park":13,"Penn National":7,"Remington Park":10,"Turfway Park":12}
def require(ok,msg):
 if not ok:raise ValueError(msg)
def sha(raw):return hashlib.sha256(raw).hexdigest()
s=boto3.client("s3",endpoint_url="https://"+os.environ["TRI_CLOUDFLARE_ACCOUNT_ID"].strip()+".r2.cloudflarestorage.com",region_name="auto",aws_access_key_id=os.environ["TRI_R2_ACCESS_KEY_ID"].strip(),aws_secret_access_key=os.environ["TRI_R2_SECRET_ACCESS_KEY"].strip())
def get(k):
 try:
  o=s.get_object(Bucket=BUCKET,Key=k);return o["Body"].read(),o.get("Metadata",{})
 except ClientError as e:
  if e.response["Error"]["Code"] in ("404","NoSuchKey","NotFound"):return None,{}
  raise
stage,meta=get("pick-tickets/staging/"+DATE+"/revision-0001.json")
require(stage and sha(stage)==EXPECTED and meta.get("sha256")==EXPECTED,"Stage hash mismatch")
b=json.loads(stage);require(b["date"]==DATE and len(b["tracks"])==8,"Stage identity mismatch")
import re
def verify_objects():
 for name,count in TRACKS.items():
  slug=re.sub("[^a-z0-9]+","-",name.lower()).strip("-")
  raw,m=get("racing-intelligence/product-tabs/pick-tickets/"+DATE+"/"+slug+".json")
  require(raw and m.get("customer_publish_approved")=="true" and sha(raw)==m.get("content_sha256"),"Customer checksum failed "+name)
  c=json.loads(raw);require(c["track"]==name and c["date"]==DATE and c["revision"]==1 and c["status"]=="initial_current" and len(c["sequences"])==count,"Customer identity failed "+name)
 print("DEC17_FINAL_R2_PASS 8 tracks 87 sequences",flush=True)
for attempt in range(8):
 try:
  verify_objects()
  break
 except ValueError as e:
  print("CUSTOMER_RECONCILIATION_PENDING",str(e),flush=True)
  if attempt==7:raise
  time.sleep(20)
for attempt in range(5):
 prepared,_=get("pick-tickets/staging/"+DATE+"/prepared-0001.json")
 if prepared:
  p=json.loads(prepared)
  require(p["sha256"]==EXPECTED and p["date"]==DATE and {t["track"]:t["sequence_count"] for t in p["tracks"]}==TRACKS,"Prepared catalog receipt mismatch")
  print("DEC17_PREPARED_RECEIPT_PASS 8 tracks",flush=True)
 try:
  req=urllib.request.Request("https://railandryeracing.com/api/products?qa=pick1217-final",headers={"Cache-Control":"no-cache","User-Agent":"RailRyeReleaseQA/1"})
  with urllib.request.urlopen(req,timeout=20) as response:products=json.load(response)["products"]
  rows=products+[x for p in products for x in p.get("included_products",[])]
  actual={p.get("track") for p in rows if p.get("category")=="Pick Tickets" and p.get("race_date")==DATE and p.get("track")}
  print("DEC17_PUBLIC_PICK_CATALOG",len(actual),"tracks; missing:",sorted(set(TRACKS)-actual),flush=True)
  if actual==set(TRACKS):
   print("DEC17_PUBLIC_CATALOG_PASS 8 tracks 87 verified sequences",flush=True);break
 except (urllib.error.URLError,TimeoutError) as e:print("DEC17_PUBLIC_HTTP_UNAVAILABLE",type(e).__name__,flush=True)
 if attempt<4:time.sleep(10)
else:raise RuntimeError("R2 passed; public catalog not yet confirmed")
