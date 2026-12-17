import os,json,hashlib,urllib.request
import boto3
BUCKET="rail-and-rye-private-cards"
from pathlib import Path
from datetime import date as calendar_date,timedelta
control=json.loads(Path("private-ingest/daily-release/verify-customer.json").read_text());date=control["race_date"];due=date+"T08:00:00Z"
assert date in ("2026-12-05","2026-12-17") and control["mode"]=="approved_catalog_recovery"
expiry=(calendar_date.fromisoformat(date)+timedelta(days=1)).isoformat()+" 08:00:00"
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
import uuid,re,datetime,urllib.error
expected={"2026-12-05":("211978ce0ecc4a05c5be7116c84bc4f33edc9385d4a6acd835f7b54f71983cdf",10),"2026-12-17":("0e361865334490393a1c57c8d349d8287606d9f68755117be2606fe8f40de3f5",8)}[date]
assert sha(raw)==expected[0] and len(names)==expected[1]==control["expected_verified_tracks"] and m["scope"]==("VERIFIED_COMPLETE_SLATE" if date=="2026-12-17" else "VERIFIED_PARTIAL_SLATE")
if date=="2026-12-17":
 assert names=={"Fair Grounds","Gulfstream Park","Penn National","Turfway Park","Belmont Park","Charles Town","Delta Downs","Remington Park"} and not m["missing_source_tracks"]
start=datetime.datetime.fromisoformat(due.replace("Z","+00:00"));assert start<=datetime.datetime.now(datetime.timezone.utc)<start+datetime.timedelta(days=1)
def public():
 req=urllib.request.Request("https://railandryeracing.com/api/products?qa="+date+"-core-recovery",headers={"Cache-Control":"no-cache","User-Agent":"RailRyeReleaseQA/1"})
 with urllib.request.urlopen(req,timeout=25) as response:products=json.load(response)["products"]
 return products+[item for p in products for item in p.get("included_products",[])]
rows=public()
visible={p.get("track") for p in rows if p.get("category")=="Race Cards" and p.get("race_date")==date}
print("BEFORE_VISIBLE",sorted(visible),flush=True)
missing=names-visible
if missing:
 token=os.environ.get("CLOUDFLARE_API_TOKEN","").strip()
 assert token,"Catalog recovery credential unavailable"
 url="https://api.cloudflare.com/client/v4/accounts/"+os.environ["TRI_CLOUDFLARE_ACCOUNT_ID"].strip()+"/d1/database/9109de34-c3f1-4482-af87-02c3461b84f1/query"
 def query(sql,params=()):
  req=urllib.request.Request(url,data=json.dumps({"sql":sql,"params":list(params)}).encode(),headers={"Authorization":"Bearer "+token,"Content-Type":"application/json"},method="POST")
  try:
   with urllib.request.urlopen(req,timeout=20) as r:j=json.load(r)
  except urllib.error.HTTPError as e:raise RuntimeError("D1 HTTP "+str(e.code)) from None
  assert j["success"] and len(j["result"])==1 and j["result"][0]["success"],"D1 query rejected"
  return j["result"][0]["results"]
 price=query("SELECT price_cents FROM gpt_product_price_defaults WHERE category='Race Cards'")
 assert len(price)==1 and isinstance(price[0]["price_cents"],int) and 50<=price[0]["price_cents"]<=500000
 select="SELECT p.id,p.status,p.price_cents,p.pdf_expires_at,s.release_at FROM products p LEFT JOIN product_release_schedule s ON s.product_id=p.id WHERE p.category='Race Cards' AND p.race_date=? AND LOWER(TRIM(p.track))=? AND p.status<>'archived' AND (p.pdf_key IS NULL OR p.pdf_key='') AND NOT EXISTS(SELECT 1 FROM bundle_only_assets a WHERE a.product_id=p.id)"
 for name in sorted(missing):
  found=query(select,[date,name.lower()])
  if not found:
   uid=bytearray(hashlib.sha256(("rr-gpt-product-v1|Race Cards|"+date+"|"+name.lower()).encode()).digest()[:16]);uid[6]=(uid[6]&15)|80;uid[8]=(uid[8]&63)|128
   pid=str(uuid.UUID(bytes=bytes(uid)));title=name+" — "+date+" Race Card";slug=re.sub("[^a-z0-9]+","-",title.lower()).strip("-")[:70]+"-"+pid[:8]
   query("INSERT INTO products (id,title,slug,category,race_date,track,description,price_cents,pdf_key,image_url,status,pdf_expires_at) SELECT ?,?,?,'Race Cards',?,?,?,?,NULL,NULL,'published',? WHERE NOT EXISTS (SELECT 1 FROM products WHERE category='Race Cards' AND race_date=? AND LOWER(TRIM(track))=? AND status<>'archived') ON CONFLICT(id) DO NOTHING",[pid,title,slug,date,name,"Digital access to the published Race Cards for "+name+" edition dated "+date+". Open it in the Rail & Rye Racing Intelligence Hub.",price[0]["price_cents"],expiry,date,name.lower()])
  found=query(select,[date,name.lower()])
  assert len(found)==1 and found[0]["status"]=="published" and found[0]["pdf_expires_at"]==expiry and (not found[0]["release_at"] or found[0]["release_at"]<=date+" 08:00:00"),"Existing catalog differs; no overwrite"
  print("CATALOG_REGISTERED",name,flush=True)
rows=public()
visible={p.get("track") for p in rows if p.get("category")=="Race Cards" and p.get("race_date")==date}
print("CUSTOMER_VISIBLE",sorted(visible),flush=True)
assert names<=visible,"Catalog still incomplete"
from collections import Counter
print("LIVE_CATEGORIES",dict(Counter(x.get("category") for x in rows if x.get("race_date")==date)),flush=True)
print("LIVE_CATALOG_PASS",date,len(names),flush=True)
