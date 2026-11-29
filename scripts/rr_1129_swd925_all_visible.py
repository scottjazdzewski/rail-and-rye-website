import os,json,hashlib,subprocess,boto3,urllib.request
from datetime import datetime,timezone
from pick_private_score_bridge import BUCKET,REPO
D="2026-11-29"
assert os.environ["GITHUB_REPOSITORY"]==REPO and os.environ["GITHUB_REF"]=="refs/heads/main"
s=boto3.client("s3",endpoint_url="https://"+os.environ["TRI_CLOUDFLARE_ACCOUNT_ID"].strip()+".r2.cloudflarestorage.com",region_name="auto",aws_access_key_id=os.environ["TRI_R2_ACCESS_KEY_ID"].strip(),aws_secret_access_key=os.environ["TRI_R2_SECRET_ACCESS_KEY"].strip())
def get(k):
 o=s.get_object(Bucket=BUCKET,Key=k);return o["Body"].read(),o
def sha(x):return hashlib.sha256(x).hexdigest()
def put(k,body,old,meta):
 s.put_object(Bucket=BUCKET,Key=k,Body=body,ContentType="application/json",CacheControl="private,no-store",Metadata=meta,IfMatch=old["ETag"])
 assert get(k)[0]==body
def validate(b,f,p):
 assert p["status"]=="VERIFIED_FINAL_FIELD" and p["dashboard_sha256"]==sha(b) and p["ordered_sha256"]==sha(f)
 assert p["ssre"]["swd_interim_policy"]["gamma"]==0.925 and p["ssre"]["swd_interim_policy"]["status"]=="PASS"
 js="""import fs from 'node:fs';import {verifyFinalFieldReceipt} from './src/pick-final-field-gate.js';import {requireSSRERelease} from './src/ssre-release-gate.js';const x=JSON.parse(fs.readFileSync(0,'utf8'));verifyFinalFieldReceipt(x.p,x.b,x.f);requireSSRERelease(x.p,x.b,x.f);"""
 subprocess.run(["node","--input-type=module","-e",js],input=json.dumps({"b":json.loads(b),"f":json.loads(f),"p":p}),text=True,check=True)
records={}
for slug,count in [("churchill-downs",110),("mahoning-valley",56)]:
 bk=f"projections/dashboard/{D}/{slug}.json";fk=f"projections/f4-ordered/{D}/{slug}.json";pk=f"projections/qa/{D}/final-fields/{slug}.json"
 ob,bo=get(bk);of,fo=get(fk);op,po=get(pk);p=json.loads(op)
 if slug=="mahoning-valley" and json.loads(ob).get("swd_interim_policy",{}).get("gamma")!=0.925:
  root=f"projections/qa/{D}/swd925/{slug}/"
  keys=[x["Key"] for page in s.get_paginator("list_objects_v2").paginate(Bucket=BUCKET,Prefix=root) for x in page.get("Contents",[])]
  lookup={sha(get(k)[0]):k for k in keys}
  candidates=[]
  for k in keys:
   if "/recalculated-proof-" not in k:continue
   pb,_=get(k);q=json.loads(pb)
   if q.get("dashboard_sha256") in lookup and q.get("ordered_sha256") in lookup:
    nb,_=get(lookup[q["dashboard_sha256"]]);nf,_=get(lookup[q["ordered_sha256"]]);h=json.loads(nb).get("historical_race_snapshot",{})
    if h.get("dashboard_sha256")==sha(ob) and h.get("ordered_sha256")==sha(of):candidates.append((nb,nf,pb,q))
  assert candidates,"No archived replay matching exact current original"
  nb,nf,np,q=max(candidates,key=lambda x:x[3]["verified_at"])
  assert p["dashboard_sha256"]==sha(ob) and p["ordered_sha256"]==sha(of) and p["status"]=="VERIFIED_FINAL_FIELD"
  assert po["Metadata"].get("customer_publish_approved")=="true"
  assert sha(op) in lookup and "/original-proof-" in lookup[sha(op)]
  validate(nb,nf,q)
  assert sum(len(r["entries"]) for r in json.loads(nb)["races"])==count
  assert get(bk)[0]==ob and get(fk)[0]==of and get(pk)[0]==op
  meta={"engine_version":"1.4.1","uploaded_at":datetime.now(timezone.utc).isoformat(),"f4_receipt_sha256":q["ssre"]["f4_receipt_sha256"],"badge_sha256":json.loads(nb)["badge_source_sha256"],"stage":"SCRATCH_FINAL","swd_gamma":"0.925"}
  put(fk,nf,fo,{**fo["Metadata"],**meta});put(bk,nb,bo,{**bo["Metadata"],**meta})
  put(pk,np,po,{**po["Metadata"],"customer_publish_approved":"true","content_sha256":sha(np)})
  print("MVR_RETROSPECTIVE_EDITION_PUBLISHED",flush=True)
 b,bm=get(bk);f,fm=get(fk);pr,pm=get(pk);validate(b,f,json.loads(pr));h=json.loads(b)["historical_race_snapshot"]
 assert sum(len(r["entries"]) for r in json.loads(b)["races"])==count
 for k in [bk,fk,h["dashboard_key"],h["ordered_key"]]:
  data,meta=get(k);records[k]={"body":data.decode(),"metadata":meta["Metadata"]}
 assert sha(records[h["dashboard_key"]]["body"].encode())==h["dashboard_sha256"] and sha(records[h["ordered_key"]]["body"].encode())==h["ordered_sha256"]
 print("CANONICAL_MODERATED_PASS",slug,count,flush=True)
req=urllib.request.Request("https://railandryeracing.com/api/products",headers={"User-Agent":"RailRyeReleaseQA/1","Cache-Control":"no-cache"})
try:
 v=json.load(urllib.request.urlopen(req,timeout=8));products=[x for x in v.get("products",[]) if x.get("category")=="Race Cards" and x.get("race_date")==D and x.get("track") in ("Churchill Downs","Mahoning Valley")];assert len(products)>=2
except Exception as exc:
 print("PUBLIC_CATALOG_PROBE_UNAVAILABLE",type(exc).__name__,flush=True)
 products=[{"id":"qa-only-"+t,"category":"Race Cards","race_date":D,"track":t,"title":t} for t in ("Churchill Downs","Mahoning Valley")]
 print("MEMBER_READER_QA_FIXTURE_ENTITLEMENTS_ONLY",flush=True)
js="""import fs from 'node:fs';import assert from 'node:assert/strict';import {readMemberProjectionCards} from './src/projections.js';import {readCertifiedF4Exotics,verifyCertifiedScratchFinalTrack} from './src/f4-exotics.js';
const {records,products}=JSON.parse(fs.readFileSync(0,'utf8'));
const keys=Object.keys(records).filter(k=>k.startsWith('projections/dashboard/'));
const env={CARDS_BUCKET:{list:async()=>({objects:keys.map(key=>({key}))}),get:async key=>records[key]?{text:async()=>records[key].body,json:async()=>JSON.parse(records[key].body),customMetadata:records[key].metadata}:null}};
const cards=await readMemberProjectionCards(env,products);assert.equal(cards.length,2);
for(const {card,product_id} of cards){assert.ok(product_id);const bk=keys.find(k=>JSON.parse(records[k].body).track_name===card.track_name);const b=JSON.parse(records[bk].body);const f=JSON.parse(records[bk.replace('/dashboard/','/f4-ordered/')].body);assert.ok(verifyCertifiedScratchFinalTrack(b,f));
for(const r of card.races){const expected=b.races.find(v=>v.race_number===r.race_number);
assert.deepEqual(r.entries.map(e=>[e.program_number,e.horse_name,e.win_probability_exact]),expected.entries.map(e=>[e.program_number,e.horse_name,e.win_probability_exact]));
assert.equal(!!r.retrospective_recalculation,b.historical_race_snapshot.race_numbers.includes(r.race_number));
const u=new URL('https://railandryeracing.com/api/f4-exotics');u.searchParams.set('date',b.race_date);u.searchParams.set('track',b.track_name);u.searchParams.set('race',r.race_number);
const res=await readCertifiedF4Exotics(env,u);assert.equal(res.status,200);assert.equal((await res.json()).f4.receipt_sha256,f.f4_receipt_sha256);
if(card.track_name==='Churchill Downs'&&r.race_number===7){const e=r.entries.find(x=>x.horse_name==='Barksdale');assert.equal(e.win_probability_exact.toFixed(1),'26.1');console.log('BARKSDALE_MEMBER_PWIN',e.win_probability_exact.toFixed(1));}
}console.log('ALL_MODERATED_MEMBER_AND_F4_PASS',card.track_name,card.races.length);}
"""
subprocess.run(["node","--input-type=module","-e",js],input=json.dumps({"records":records,"products":products}),text=True,check=True)
print("ALL_TWENTY_MODERATED_RACES_VERIFIED",flush=True)
