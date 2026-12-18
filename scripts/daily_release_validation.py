"""Stage verified output only; the proprietary engine never enters the site."""
import base64,hashlib,json,os,re,zlib,subprocess,math
from datetime import datetime,timezone
from pathlib import Path
from nacl.public import SealedBox
from pick_private_score_bridge import private_key,BUCKET,REPO
import boto3
from botocore.exceptions import ClientError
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
def validate(c,f,pending,t,m,*,native_timeform=False):
 name=t["name"];date=m["date"]
 check(c["schema_version"]==1 and c["track_name"]==name and c["race_date"]==date and c["projection_status"]=="prescratch" and c["factor_basis"]=="verified_prescratch","Card identity")
 check(f["schema_version"]==2 and f["track_name"]==name and f["date"]==date and f["scratch_state"]=="PRESCRATCH" and f["model_id"]=="TRI_F4_ORDERING_MODEL_V2_RANK_OFFSET","F4 identity")
 check(f["source_sha256"]==m["source_sha256"] and f["f4_receipt_sha256"]==c["model_receipts"]["f4_sha256"],"F4 receipt identity")
 check(all(re.fullmatch("[a-f0-9]{64}",h) for h in (f["source_sha256"],f["badge_sha256"],f["prefix_file_sha256"],c["model_receipts"]["tri_sha256"],c["model_receipts"]["f4_sha256"])),"Receipt absent")
 check(len(c["races"])==len(f["races"])==t["races"] and {r["race_number"] for r in c["races"]}==set(t["race_numbers"]),"Race coverage")
 check(sum(len(r["entries"]) for r in c["races"])==t["runners"],"Runner coverage")
 if native_timeform:
  check(c.get("source_metadata_kind")=="RR_OWNER_TIMEFORM_PRODUCT_METADATA_V1" and c.get("official_entry_verified") is False and c.get("release_approval") is False and not pending,"Native source boundary")
 actual=[]
 for r in c["races"]:
  check(r["scratches"]==[] and r["scratch_count"] is None,"Prescratch state")
  if native_timeform:
   check(r["purse"] is None and r.get("post_time_basis")=="TIMEFORM_PRINTED_TIME_ZONE_NOT_INDEPENDENTLY_VERIFIED" and re.fullmatch(r"\d{1,2}:\d{2} [AP]M",r["post_time_et"]),"Native race facts")
  else:check(re.fullmatch(r"\$[1-9][0-9,]*",r["purse"]),"Race facts")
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
 # A source-confirmed unassigned rider is not an unresolved identity.
 # Preserve exact runner/official entry/PDF proof and neutral model treatment.
 check(len(actual)==len(pending),"Duplicate unassigned jockey evidence")
 if actual:
  check(re.fullmatch("[A-Z0-9]{2,5}",t.get("track_code","")) is not None and re.fullmatch("[a-f0-9]{64}",t.get("original_pdf_sha256","")) is not None,"Missing unassigned rider source binding")
  for x in pending:
   p=x.get("proof") or {}
   expected_url="https://tvg.equibase.com/static/entry/"+t["track_code"]+date[5:7]+date[8:10]+date[2:4]+"USA"+str(x["race"])+"-EQB.html"
   check(p.get("status")=="VERIFIED_UNASSIGNED" and p.get("date")==date and p.get("track_code")==t["track_code"] and p.get("race")==x["race"] and p.get("program")==x["program"] and p.get("horse")==x["horse"] and p.get("source_pdf_sha256")==t["original_pdf_sha256"] and p.get("official_entry_url")==expected_url and "official_jockey" in p and p["official_jockey"] in (None,"") and type(p.get("pdf_page")) is int and p["pdf_page"]>0 and bool(p.get("observation")),"Unverified unassigned rider")
 check(c["swd_interim_policy"]["gamma"]==0.925 and c["swd_interim_policy"]["status"]=="PASS" and c["swd_interim_policy"]==f["swd_interim_policy"] and c["swd_interim_policy"]["effective_params_sha256"] in (("b1634e0b524e8a80eb274a743f5cc08192ba5546cefbe6002d18c8821d6925b2","6d3bf7d0044a53e4a2346768228b581dbd321fd6d94fb66656bde9d1b9f4c29e") if native_timeform else ("b1634e0b524e8a80eb274a743f5cc08192ba5546cefbe6002d18c8821d6925b2",)),"SWD lock")
 check({x["first_race_number"] for x in c["daily_double_pools"]}==set(t["dd_starts"]),"Exact DD inventory")
 by={r["race_number"]:r for r in c["races"]}
 for pool in c["daily_double_pools"]:
  first=pool["first_race_number"];check(pool["second_race_number"]==first+1 and first+1 in by and pool["source"]=="timeform_wagers" and pool["wager_text"]==by[first]["timeform_wagers"],"DD source text")
 # Exercise the site's exact prescratch F4 read gate, with private in-memory objects.
 js="""import {readCertifiedF4Exotics} from './src/f4-exotics.js';import {readMemberProjectionCards} from './src/projections.js';import {hasTimeformDailyDouble} from './src/daily-double-eligibility.js';import {requireProductionPurses,requireProductionStakesNames} from './src/projection-race-information.js';import {nativeTimeformView,NATIVE_SCOPE} from './src/native-timeform-view.js';let s='';for await(const c of process.stdin)s+=c;const {card,model,native}=JSON.parse(s);if(!native){requireProductionPurses(card);requireProductionStakesNames(card);}const nums=new Set(card.races.map(r=>r.race_number));const actual=card.races.filter(r=>nums.has(r.race_number+1)&&hasTimeformDailyDouble(r.timeform_wagers,r.race_number,r.race_number+1)).map(r=>r.race_number);if(!native&&JSON.stringify(actual)!==JSON.stringify(card.daily_double_pools.map(p=>p.first_race_number)))throw Error('DD reader parity');const env={CARDS_BUCKET:{get:async key=>key.includes('/dashboard/')?{json:async()=>card,customMetadata:{source_sha256:model.source_sha256,badge_sha256:model.badge_sha256}}:{json:async()=>model}}};for(const r of card.races){const u=new URL('https://example.invalid/');u.searchParams.set('date',card.race_date);u.searchParams.set('track',card.track_name);u.searchParams.set('race',r.race_number);const v=await readCertifiedF4Exotics(env,u);if(!v.ok)throw Error('F4 gate failed race '+r.race_number);}const key='projections/dashboard/'+card.race_date+'/check.json';const memberEnv={CARDS_BUCKET:{list:async()=>({objects:[{key}]}),get:async k=>k===key?{text:async()=>JSON.stringify(card),customMetadata:native?{source_scope:NATIVE_SCOPE}:{}}:null}};const cards=await readMemberProjectionCards(memberEnv,[{id:'qa',category:'Race Cards',race_date:card.race_date,track:card.track_name}]);if(cards.length!==1||cards[0].card.races.length!==card.races.length||cards[0].card.races.some((r,i)=>r.post_time_et!==(native?card.races[i].post_time_et+' (TF; zone unverified)':card.races[i].post_time_et)||r.entries.length!==card.races[i].entries.length))throw Error('Customer reader rejected stage');"""
 subprocess.run(["node","--input-type=module","-e",js],input=compact({"card":c,"model":f,"native":native_timeform}),check=True)
