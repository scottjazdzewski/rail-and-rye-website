"""Stage verified output only; the proprietary engine never enters the site."""
import base64,hashlib,json,os,re,zlib,subprocess,math
from datetime import datetime,timezone
from pathlib import Path
from nacl.public import SealedBox
from pick_private_score_bridge import private_key,BUCKET,REPO
import boto3
from botocore.exceptions import ClientError
P=Path("private-ingest/20261201/mvr-supplement.json")
def sha(b):return hashlib.sha256(b).hexdigest()
def compact(o):return json.dumps(o,separators=(",",":"),ensure_ascii=False,allow_nan=False).encode()
def check(ok,msg):
 if not ok:raise ValueError(msg)
def get(s3,key):
 try:return s3.get_object(Bucket=BUCKET,Key=key)
 except ClientError as e:
  if e.response.get("Error",{}).get("Code") in ("404","NoSuchKey","NotFound"):return None
  raise
def data(obj):return obj["Body"].read() if obj else None
def put(s3,key,raw,meta):
 s3.put_object(Bucket=BUCKET,Key=key,Body=raw,ContentType="application/json",CacheControl="private,no-store",Metadata=meta,IfNoneMatch="*")
 check(data(get(s3,key))==raw,"R2 readback failed "+key)
def validate(c,f,pending,t,m):
 name=t["name"];date=m["date"]
 check(c["schema_version"]==1 and c["track_name"]==name and c["race_date"]==date and c["projection_status"]=="prescratch" and c["factor_basis"]=="verified_prescratch","Card identity")
 check(f["schema_version"]==2 and f["track_name"]==name and f["date"]==date and f["scratch_state"]=="PRESCRATCH" and f["model_id"]=="TRI_F4_ORDERING_MODEL_V2_RANK_OFFSET","F4 identity")
 check(f["source_sha256"]==m["source_sha256"] and f["f4_receipt_sha256"]==c["model_receipts"]["f4_sha256"],"F4 receipt identity")
 check(all(re.fullmatch("[a-f0-9]{64}",h) for h in (f["source_sha256"],f["badge_sha256"],f["prefix_file_sha256"],c["model_receipts"]["tri_sha256"],c["model_receipts"]["f4_sha256"])),"Receipt absent")
 check(len(c["races"])==len(f["races"])==t["races"] and {r["race_number"] for r in c["races"]}==set(t["race_numbers"]),"Race coverage")
 check(sum(len(r["entries"]) for r in c["races"])==t["runners"],"Runner coverage")
 actual=[]
 for r in c["races"]:
  check(r["scratches"]==[] and r["scratch_count"] is None and re.fullmatch(r"\$[1-9][0-9,]*",r["purse"]),"Race facts")
  es=r["entries"];n=len(es)
  check(n>=3 and len({e["program_number"] for e in es})==n,"Roster")
  check([e["rank"] for e in es]==list(range(1,n+1)) and es[0]["win_probability_exact"]==max(e["win_probability_exact"] for e in es),"Display order")
  check(abs(sum(e["win_probability_exact"] for e in es)-100)<1e-6,"PWIN mass")
  for e in es:
   p=e["f4_probabilities"];check(abs(p["exact_p1"]*100-e["win_probability_exact"])<1e-6 and abs(sum(p[k] for k in ("exact_p1","exact_p2","exact_p3","exact_p4","exact_p5","p6_plus"))-1)<1e-8,"F4 mass")
   check(e["horse_name"] and e["trainer"] and e["jockey"],"Missing connection disposition")
   if e["jockey"]=="Not assigned":actual.append((r["race_number"],e["program_number"],e["horse_name"]))
   check(len(e["metrics"])==5 and {x["label"] for x in e["metrics"]}=={"Speed","Form","Class","Pace Fit","Surface / Distance"} and all(x["value"] in ("green","gray","red") for x in e["metrics"]),"Factor evidence")
 check(set(actual)=={(x["race"],x["program"],x["horse"]) for x in pending},"Unassigned jockey evidence mismatch")
 check(not actual,"Unexpected missing active identity")
 check(c["swd_interim_policy"]["gamma"]==0.925 and c["swd_interim_policy"]["status"]=="PASS" and c["swd_interim_policy"]==f["swd_interim_policy"] and c["swd_interim_policy"]["effective_params_sha256"]=="b1634e0b524e8a80eb274a743f5cc08192ba5546cefbe6002d18c8821d6925b2","SWD lock")
 check({x["first_race_number"] for x in c["daily_double_pools"]}==set(t["dd_starts"]),"Exact DD inventory")
 by={r["race_number"]:r for r in c["races"]}
 for pool in c["daily_double_pools"]:
  first=pool["first_race_number"];check(pool["second_race_number"]==first+1 and first+1 in by and pool["source"]=="timeform_wagers" and pool["wager_text"]==by[first]["timeform_wagers"],"DD source text")
 # Exercise the site's exact prescratch F4 read gate, with private in-memory objects.
 js="""import {readCertifiedF4Exotics} from './src/f4-exotics.js';import {readMemberProjectionCards} from './src/projections.js';import {hasTimeformDailyDouble} from './src/daily-double-eligibility.js';import {requireProductionPurses,requireProductionStakesNames} from './src/projection-race-information.js';let s='';for await(const c of process.stdin)s+=c;const {card,model}=JSON.parse(s);requireProductionPurses(card);requireProductionStakesNames(card);const nums=new Set(card.races.map(r=>r.race_number));const actual=card.races.filter(r=>nums.has(r.race_number+1)&&hasTimeformDailyDouble(r.timeform_wagers,r.race_number,r.race_number+1)).map(r=>r.race_number);if(JSON.stringify(actual)!==JSON.stringify(card.daily_double_pools.map(p=>p.first_race_number)))throw Error('DD reader parity');const env={CARDS_BUCKET:{get:async key=>key.includes('/dashboard/')?{json:async()=>card,customMetadata:{source_sha256:model.source_sha256,badge_sha256:model.badge_sha256}}:{json:async()=>model}}};for(const r of card.races){const u=new URL('https://example.invalid/');u.searchParams.set('date',card.race_date);u.searchParams.set('track',card.track_name);u.searchParams.set('race',r.race_number);const v=await readCertifiedF4Exotics(env,u);if(!v.ok)throw Error('F4 gate failed race '+r.race_number);}const key='projections/dashboard/'+card.race_date+'/check.json';const memberEnv={CARDS_BUCKET:{list:async()=>({objects:[{key}]}),get:async k=>k===key?{text:async()=>JSON.stringify(card),customMetadata:{}}:null}};const cards=await readMemberProjectionCards(memberEnv,[{id:'qa',category:'Race Cards',race_date:card.race_date,track:card.track_name}]);if(cards.length!==1||cards[0].card.races.length!==card.races.length||cards[0].card.races.some((r,i)=>r.post_time_et!==card.races[i].post_time_et||r.entries.length!==card.races[i].entries.length))throw Error('Customer reader rejected stage');"""
 subprocess.run(["node","--input-type=module","-e",js],input=compact({"card":c,"model":f}),check=True)
def main():
 check(os.environ["GITHUB_REPOSITORY"]==REPO,"Wrong repository")
 rawbundle=P.read_bytes();check(sha(rawbundle)=="954399a7341de48c55b41c76bfa4e13ce28e5ba66b31b7fbf22de18a30e0450b","Wrong sealed source")
 bundle=json.loads(rawbundle);m=bundle["manifest"];date="2026-12-01";due=date+"T08:00:00Z";slug="mahoning-valley"
 check(m["date"]==date and m["release_at"]==due and m["source_sha256"]=="d77d7e3a46fb745e50493a15a16ff420466b875688c96bfebaf6d32813d6335f" and len(m["tracks"])==1,"Wrong supplemental release")
 check(datetime.fromisoformat(due.replace("Z","+00:00"))<=datetime.now(timezone.utc)<datetime.fromisoformat("2026-12-02T08:00:00+00:00"),"Outside live racing day")
 t=m["tracks"][0];check(t["slug"]==slug and t["name"]=="Mahoning Valley" and t["races"]==8 and t["race_numbers"]==list(range(1,9)) and t["runners"]==54 and t["dd_starts"]==list(range(1,8)),"MVR scope")
 encoded=bundle["encrypted"][slug].encode();check(sha(encoded)==t["cipher_sha256"],"Cipher hash")
 dec=zlib.decompressobj();raw=dec.decompress(SealedBox(private_key()).decrypt(base64.b64decode(encoded,validate=True)),200001)
 check(dec.eof and not dec.unused_data and len(raw)<=200000 and sha(raw)==t["raw_sha256"],"Certified payload hash")
 d=json.loads(raw);c,f,pending=d["card"],d["model"],d["pending"];validate(c,f,pending,t,m)
 check(d["original_pdf_sha256"]==d["scoring_pdf_sha256"]==m["source_sha256"] and d["conditional_roster"]==[] and not pending,"Source identity")
 s3=boto3.client("s3",endpoint_url="https://"+os.environ["TRI_CLOUDFLARE_ACCOUNT_ID"]+".r2.cloudflarestorage.com",region_name="auto",aws_access_key_id=os.environ["TRI_R2_ACCESS_KEY_ID"],aws_secret_access_key=os.environ["TRI_R2_SECRET_ACCESS_KEY"])
 base="projections/qa/"+date+"/";original=get(s3,base+"staged-release.json");check(original is not None and original["Metadata"].get("customer_publish_approved")=="true","Original release missing")
 orig=data(original);old=json.loads(orig)
 check(old["race_date"]==date and old["status"]=="VERIFIED_STAGED" and old["release_at"]==due and {x["slug"] for x in old["tracks"]}=={"parx-racing","zia-park","mountaineer","turf-paradise"},"Original four-track manifest differs")
 cb,fb=compact(c),compact(f);ck="projections/dashboard/"+date+"/"+slug+".json";fk="projections/f4-ordered/"+date+"/"+slug+".json"
 meta={"uploaded_at":datetime.now(timezone.utc).isoformat(),"source_sha256":f["source_sha256"],"badge_sha256":f["badge_sha256"],"f4_receipt_sha256":f["f4_receipt_sha256"],"stage":"PRESCRATCH","customer_publish_approved":"true","release_at":due,"release_sha256":t["raw_sha256"]}
 rk=base+"conditional-roster/"+slug+".json"
 roster=compact({"race_date":date,"track":t["name"],"original_pdf_sha256":d["original_pdf_sha256"],"scoring_pdf_sha256":d["scoring_pdf_sha256"],"conditional_roster":[],"pending_jockeys":[]})
 for key,b in ((ck,cb),(fk,fb),(rk,roster)):
  existing=get(s3,key)
  if existing is None:put(s3,key,b,meta)
  else:check(data(existing)==b and existing["Metadata"].get("customer_publish_approved")=="true","Different existing MVR edition "+key)
  print("MVR_PRIVATE_READBACK_PASS "+key,flush=True)
 # Separate supplemental proof deliberately leaves prior product-window bindings unchanged.
 receipt={"schema_version":1,"status":"VERIFIED_SUPPLEMENT","race_date":date,"release_at":due,"source_sha256":m["source_sha256"],"original_manifest_sha256":sha(orig),"track":{"name":t["name"],"slug":slug,"races":8,"runners":54,"dashboard_sha256":sha(cb),"ordered_sha256":sha(fb)}}
 k=base+"supplemental-release/"+slug+".json";b=compact(receipt);existing=get(s3,k)
 if existing is None:put(s3,k,b,{"customer_publish_approved":"true","release_at":due,"source_sha256":m["source_sha256"]})
 else:check(data(existing)==b and existing["Metadata"].get("customer_publish_approved")=="true","Supplement receipt differs")
 check(data(get(s3,base+"staged-release.json"))==orig,"Original stage changed")
 print("MVR_CUSTOMER_STORAGE_PASS races=8 runners=54 pools=7 original_manifest_unchanged=true",flush=True)
if __name__=="__main__":
 main()
