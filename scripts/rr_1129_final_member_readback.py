import os,json,hashlib,subprocess,boto3,urllib.request
from pick_private_score_bridge import BUCKET
D="2026-11-29";expected={"belmont-park":83,"churchill-downs":111,"gulfstream-park":70,"laurel-park":61,"mahoning-valley":57,"woodbine":74,"del-mar":82,"mountaineer":57}
s=boto3.client("s3",endpoint_url="https://"+os.environ["TRI_CLOUDFLARE_ACCOUNT_ID"].strip()+".r2.cloudflarestorage.com",region_name="auto",aws_access_key_id=os.environ["TRI_R2_ACCESS_KEY_ID"].strip(),aws_secret_access_key=os.environ["TRI_R2_SECRET_ACCESS_KEY"].strip())
def get(k):
 o=s.get_object(Bucket=BUCKET,Key=k);raw=o["Body"].read();return raw,o["Metadata"]
def sha(x):return hashlib.sha256(x).hexdigest()
records={}
for slug,n in expected.items():
 key=f"projections/dashboard/{D}/{slug}.json";b,bm=get(key);f,fm=get(f"projections/f4-ordered/{D}/{slug}.json");p,pm=get(f"projections/qa/{D}/final-fields/{slug}.json")
 c=json.loads(b);q=json.loads(p)
 assert c["projection_status"]=="scratch_final" and q["status"]=="VERIFIED_FINAL_FIELD" and q["dashboard_sha256"]==sha(b) and q["ordered_sha256"]==sha(f) and bm["customer_publish_approved"]=="true" and pm["customer_publish_approved"]=="true",slug
 assert sum(len(r["entries"]) for r in c["races"])==n,slug
 records[key]={"body":b.decode(),"metadata":bm,"f4":json.loads(f)}
 print("CANONICAL_FINAL_PASS",slug,len(c["races"]),n,sum(r["scratch_count"] for r in c["races"]),flush=True)
 req=None
request=urllib.request.Request("https://railandryeracing.com/api/products",headers={"User-Agent":"RailRyeReleaseQA/1","Cache-Control":"no-cache"})
v=json.load(urllib.request.urlopen(request,timeout=25));products=[p for p in v.get("products",[]) if p.get("category")=="Race Cards" and p.get("race_date")==D and p.get("track")]
assert set(p["track"] for p in products)=={json.loads(x["body"])["track_name"] for x in records.values()},"Public catalog mismatch"
print("PUBLIC_CATALOG_ALL_EIGHT_PASS",flush=True)
js="""import {readMemberProjectionCards} from './src/projections.js';
import {verifyCertifiedScratchFinalTrack} from './src/f4-exotics.js';
import fs from 'node:fs';import assert from 'node:assert/strict';
const {records,products}=JSON.parse(fs.readFileSync(0,'utf8'));
const env={CARDS_BUCKET:{list:async()=>({objects:Object.keys(records).map(key=>({key}))}),get:async key=>records[key]?{text:async()=>records[key].body,customMetadata:records[key].metadata}:null}};
const cards=await readMemberProjectionCards(env,products);
assert.equal(cards.length,8);
for(const c of cards){const raw=Object.values(records).find(r=>JSON.parse(r.body).track_name===c.card.track_name);const b=JSON.parse(raw.body);
assert.equal(c.card.projection_status,'scratch_final');assert.ok(c.product_id);
assert.deepEqual(c.card.races.map(r=>[r.race_number,r.entries.map(e=>e.program_number),r.scratches.map(e=>e.program_number)]),b.races.map(r=>[r.race_number,r.entries.map(e=>e.program_number),r.scratches.map(e=>e.program_number)]));
assert.ok(verifyCertifiedScratchFinalTrack(b,raw.f4));console.log('MEMBER_READER_PASS',c.card.track_name,c.card.races.length,c.card.races.reduce((a,r)=>a+r.entries.length,0));}
"""
subprocess.run(["node","--input-type=module","-e",js],input=json.dumps({"records":records,"products":products}),text=True,check=True)
print("ALL_EIGHT_MEMBER_READER_PASS",flush=True)
