import os,json,hashlib,urllib.request
import boto3
from pick_private_score_bridge import BUCKET
date="2026-11-29";due=date+"T08:00:00Z"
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
q=json.loads(get(base+"staged-catalog-receipt.json")[0]); print("CATALOG_RECEIPT_TRACKS", sorted(t["track"] for t in q["tracks"]),flush=True)
assert q["race_date"]==date and q["release_at"]==due and q["source_sha256"]==m["source_sha256"]
req=urllib.request.Request("https://railandryeracing.com/api/products?qa=nov29-live",headers={"Cache-Control":"no-cache","User-Agent":"RailRyeReleaseQA/1"})
with urllib.request.urlopen(req,timeout=25) as response:products=json.load(response)["products"]
rows=products+[item for p in products for item in p.get("included_products",[])]
visible={p.get("track") for p in rows if p.get("category")=="Race Cards" and p.get("race_date")==date and p.get("track")}
print("CUSTOMER_VISIBLE",sorted(visible),flush=True)
assert names=={t["track"] for t in q["tracks"]} and names<=visible,"Catalog not caught up to storage"
print("NOV29_LIVE_CATALOG_PASS",len(names),flush=True)
