import os,json,hashlib,subprocess,boto3,urllib.request
from pick_private_score_bridge import BUCKET
D="2026-11-29";slug="churchill-downs"
s=boto3.client("s3",endpoint_url="https://"+os.environ["TRI_CLOUDFLARE_ACCOUNT_ID"].strip()+".r2.cloudflarestorage.com",region_name="auto",aws_access_key_id=os.environ["TRI_R2_ACCESS_KEY_ID"].strip(),aws_secret_access_key=os.environ["TRI_R2_SECRET_ACCESS_KEY"].strip())
def get(k):
 o=s.get_object(Bucket=BUCKET,Key=k);raw=o["Body"].read();return {"body":raw.decode(),"metadata":o["Metadata"]}
def sha(x):return hashlib.sha256(x.encode()).hexdigest()
bk=f"projections/dashboard/{D}/{slug}.json";fk=f"projections/f4-ordered/{D}/{slug}.json";pk=f"projections/qa/{D}/final-fields/{slug}.json"
records={k:get(k) for k in [bk,fk,pk]};b=json.loads(records[bk]["body"]);p=json.loads(records[pk]["body"]);h=b["historical_race_snapshot"]
assert p["dashboard_sha256"]==sha(records[bk]["body"]) and p["ordered_sha256"]==sha(records[fk]["body"]) and p["ssre"]["swd_interim_policy"]["gamma"]==0.925
for k in [h["dashboard_key"],h["ordered_key"]]:records[k]=get(k)
assert sha(records[h["dashboard_key"]]["body"])==h["dashboard_sha256"] and sha(records[h["ordered_key"]]["body"])==h["ordered_sha256"]
req=urllib.request.Request("https://railandryeracing.com/api/products",headers={"User-Agent":"RailRyeReleaseQA/1","Cache-Control":"no-cache"})
v=json.load(urllib.request.urlopen(req,timeout=25));products=[x for x in v.get("products",[]) if x.get("category")=="Race Cards" and x.get("race_date")==D and x.get("track")=="Churchill Downs"];assert products
js="""import {readMemberProjectionCards} from './src/projections.js';
import {readCertifiedF4Exotics,verifyCertifiedScratchFinalTrack} from './src/f4-exotics.js';
import fs from 'node:fs';import assert from 'node:assert/strict';
const {records,products,bk,fk}=JSON.parse(fs.readFileSync(0,'utf8'));
const env={CARDS_BUCKET:{list:async()=>({objects:[{key:bk}]}),get:async key=>records[key]?{text:async()=>records[key].body,json:async()=>JSON.parse(records[key].body),customMetadata:records[key].metadata}:null}};
const b=JSON.parse(records[bk].body),f=JSON.parse(records[fk].body),h=b.historical_race_snapshot,old=JSON.parse(records[h.dashboard_key].body),oldf=JSON.parse(records[h.ordered_key].body);
assert.ok(verifyCertifiedScratchFinalTrack(b,f));assert.ok(verifyCertifiedScratchFinalTrack(old,oldf));
const cards=await readMemberProjectionCards(env,products);assert.equal(cards.length,1);assert.ok(cards[0].product_id);
for(const r of cards[0].card.races){
 const prior=h.race_numbers.includes(r.race_number),src=prior?old:b,fr=prior?oldf:f;
 const expected=src.races.find(v=>v.race_number===r.race_number);
 assert.deepEqual(r.entries.map(e=>[e.program_number,e.horse_name,e.win_probability_exact]),expected.entries.map(e=>[e.program_number,e.horse_name,e.win_probability_exact]));
 assert.deepEqual(r.scratches.map(e=>e.program_number),expected.scratches.map(e=>e.program_number));
 const url=new URL('https://railandryeracing.com/api/f4-exotics');url.searchParams.set('date',b.race_date);url.searchParams.set('track',b.track_name);url.searchParams.set('race',r.race_number);
 const res=await readCertifiedF4Exotics(env,url);assert.equal(res.status,200);const data=await res.json();
 assert.equal(data.f4.receipt_sha256,fr.f4_receipt_sha256);console.log('MEMBER_AND_F4_PASS',r.race_number,prior?'ORIGINAL_PREPOST':'MODERATED_0.925');
}
assert.equal(cards[0].card.races.length,12);
"""
subprocess.run(["node","--input-type=module","-e",js],input=json.dumps({"records":records,"products":products,"bk":bk,"fk":fk}),text=True,check=True)
print("SWD925_CHURCHILL_MEMBER_READBACK_PASS",flush=True)
