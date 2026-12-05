import os,json,hashlib,urllib.request
import boto3
BUCKET="rail-and-rye-private-cards"
date="2026-12-05";due=date+"T08:00:00Z"
s=boto3.client("s3",region_name="auto",endpoint_url="https://"+os.environ["TRI_CLOUDFLARE_ACCOUNT_ID"]+".r2.cloudflarestorage.com",aws_access_key_id=os.environ["TRI_R2_ACCESS_KEY_ID"],aws_secret_access_key=os.environ["TRI_R2_SECRET_ACCESS_KEY"])
def get(k):
 o=s.get_object(Bucket=BUCKET,Key=k);return o["Body"].read(),o.get("Metadata",{})
def sha(b):return hashlib.sha256(b).hexdigest()
base="projections/qa/"+date+"/";raw,meta=get(base+"staged-release.json");m=json.loads(raw)
assert m["status"]=="VERIFIED_STAGED" and m["race_date"]==date and m["release_at"]==due and meta.get("customer_publish_approved")=="true"
names=set()
for t in m["tracks"]:
 c,cm=get("projections/dashboard/"+date+"/"+t["slug"]+".json");f,fm=get("projections/f4-ordered/"+date+"/"+t["slug"]+".json")
 assert sha(c)==t["dashboard_sha256"] and sha(f)==t["ordered_sha256"] and cm.get("release_at")==due and fm.get("release_at")==due
 names.add(t["name"]);print("STORAGE_PASS",t["name"],t["races"],t["runners"],flush=True)
import time
for attempt in range(20):
 try:
  q=json.loads(get(base+"staged-catalog-receipt.json")[0]);break
 except s.exceptions.NoSuchKey:
  if attempt==19:raise
  time.sleep(15)
 print("CATALOG_RECEIPT_TRACKS", sorted(t["track"] for t in q["tracks"]),flush=True)
assert q["race_date"]==date and q["release_at"]==due and q["source_sha256"]==m["source_sha256"]
req=urllib.request.Request("https://railandryeracing.com/api/products?qa=dec05-recovery",headers={"Cache-Control":"no-cache","User-Agent":"RailRyeReleaseQA/1"})
with urllib.request.urlopen(req,timeout=25) as response:products=json.load(response)["products"]
rows=products+[item for p in products for item in p.get("included_products",[])]
visible={p.get("track") for p in rows if p.get("category")=="Race Cards" and p.get("race_date")==date and p.get("track")}
print("CUSTOMER_VISIBLE",sorted(visible),flush=True)
assert names=={t["track"] for t in q["tracks"]} and names<=visible,"Catalog not caught up to storage"
print("DEC05_LIVE_CATALOG_PASS",len(names),flush=True)

import concurrent.futures
def probe(path):
 try:
  req=urllib.request.Request("https://railandryeracing.com"+path,headers={"Cache-Control":"no-cache","User-Agent":"Mozilla/5.0 (iPhone; CPU iPhone OS 26_6 like Mac OS X) AppleWebKit/605.1.15 Version/26.6 Mobile/15E148 Safari/604.1","Accept":"application/json"})
  with urllib.request.urlopen(req,timeout=35) as response:
   b=json.load(response)
   print("HUB_PROBE",path,response.status,"keys",list(b),flush=True)
   rows=b.get("products",b.get("days",[]))
   from collections import Counter
   print("HUB_CATEGORIES",path,dict(Counter(x.get("category") for x in rows if x.get("race_date")==date)),flush=True)
   return response.status==200 and isinstance(rows,list)
 except Exception as e:
  print("HUB_PROBE_ERROR",path,type(e).__name__,str(e)[:180],flush=True)
  return False
with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
 results=list(pool.map(probe,["/api/products","/api/product-tabs/library"]))
assert all(results),"Live Hub endpoint failure"
