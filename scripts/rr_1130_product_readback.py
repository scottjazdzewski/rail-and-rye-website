import os,json,hashlib,urllib.request,urllib.error,subprocess,boto3
from pick_private_score_bridge import BUCKET
D="2026-11-30";expected={"Mountaineer":(8,70),"Mahoning Valley":(8,64),"Parx Racing":(9,66),"Zia Park":(10,82)}
s=boto3.client("s3",endpoint_url="https://"+os.environ["TRI_CLOUDFLARE_ACCOUNT_ID"].strip()+".r2.cloudflarestorage.com",region_name="auto",aws_access_key_id=os.environ["TRI_R2_ACCESS_KEY_ID"].strip(),aws_secret_access_key=os.environ["TRI_R2_SECRET_ACCESS_KEY"].strip())
def get(k):
 o=s.get_object(Bucket=BUCKET,Key=k);return o["Body"].read(),o["Metadata"]
def sha(b):return hashlib.sha256(b).hexdigest()
root=f"projections/qa/{D}/"
m=json.loads(get(root+"staged-release.json")[0]);p=json.loads(get(root+"owner-early-release-receipt.json")[0])
assert p["status"]=="VERIFIED_EARLY_RELEASE" and p["races"]==35 and p["runners"]==282
assert p["source_sha256"]==m["source_sha256"]
records={}
for t in m["tracks"]:
 k=f"projections/dashboard/{D}/{t['slug']}.json";b,bm=get(k);f,fm=get(f"projections/f4-ordered/{D}/{t['slug']}.json")
 assert sha(b)==t["dashboard_sha256"] and sha(f)==t["ordered_sha256"] and bm["customer_publish_approved"]=="true"
 records[k]={"body":b.decode(),"metadata":bm}
def http(path):
 req=urllib.request.Request("https://railandryeracing.com"+path,headers={"User-Agent":"RailRyeReleaseQA/1","Cache-Control":"no-cache"})
 with urllib.request.urlopen(req,timeout=20) as r:return r.read()
products=[x for x in json.loads(http("/api/products"))["products"] if x["category"]=="Race Cards" and x["race_date"]==D and x.get("track")]
assert {x["track"] for x in products}==set(expected)
library=json.loads(http("/api/product-tabs/library"))
assert {x["track"] for x in library["days"] if x["category"]=="Race Cards" and x["race_date"]==D and x["published"]}==set(expected)
print("LIVE_RACE_CARDS_PRODUCT_LIBRARY_PASS four tracks",flush=True)
html=http("/intelligence/race-cards/?date="+D).decode()
assert 'data-rr-customer="true"' in html and "rr-customer-reader.js" in html
print("LIVE_CUSTOMER_RACE_CARD_SHELL_PASS",flush=True)
try:
 http("/api/product-tabs/edition?category=Race%20Cards&date="+D)
except urllib.error.HTTPError as e:
 assert e.code==403 and "Purchase an edition" in e.read().decode()
else:raise RuntimeError("Unexpected unauthenticated access")
js="""import fs from 'node:fs';import assert from 'node:assert/strict';import {readProductTabEdition} from './src/product-tab-content.js';const {records,products,date,expected}=JSON.parse(fs.readFileSync(0,'utf8'));const env={CARDS_BUCKET:{list:async()=>({objects:Object.keys(records).map(key=>({key}))}),get:async key=>records[key]?{text:async()=>records[key].body,customMetadata:records[key].metadata}:null}};const e=await readProductTabEdition(env,'Race Cards',date,products);assert.equal(e.cards.length,4);for(const c of e.cards){assert.ok(c.product_id);assert.deepEqual([c.card.races.length,c.card.races.reduce((n,r)=>n+r.entries.length,0)],expected[c.track]);assert.ok(c.card.races.every(r=>r.entries.every(h=>Number.isFinite(h.win_probability_exact)&&h.metrics.length===5)));console.log('RACE_CARD_PRODUCT_READER_PASS',c.track);}"""
subprocess.run(["node","--input-type=module","-e",js],input=json.dumps({"records":records,"products":products,"date":D,"expected":expected}),text=True,check=True)
print("ALL_35_RACE_CARD_PRODUCT_RACES_PASS",flush=True)
