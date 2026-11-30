import os,json,hashlib,base64,zlib,subprocess,tempfile
from pathlib import Path
from datetime import datetime,timezone
from zoneinfo import ZoneInfo
import boto3
from botocore.exceptions import ClientError
from nacl.public import SealedBox
from pick_private_score_bridge import BUCKET,REPO,private_key
def need(x,m):
 if not x:raise RuntimeError(m)
def sha(b):return hashlib.sha256(b).hexdigest()
def compact(o):return json.dumps(o,ensure_ascii=False,separators=(",",":"),allow_nan=False).encode()
def stamp(x):return datetime.fromisoformat(x.replace("Z","+00:00"))
def now():return datetime.now(timezone.utc)
need(os.environ["GITHUB_REPOSITORY"]==REPO and os.environ["GITHUB_REF"]=="refs/heads/main","Unauthorized publisher")
t=json.loads(Path("private-ingest/20261130-scratch04/mvr.json").read_text())
need(t["date"]=="2026-11-30" and t["track"]=="Mahoning Valley" and t["slug"]=="mahoning-valley","Transfer identity")
need(sha(t["ciphertext"].encode())==t["cipher_sha256"],"Encrypted payload changed")
dec=zlib.decompressobj();raw=dec.decompress(SealedBox(private_key()).decrypt(base64.b64decode(t["ciphertext"],validate=True)),200001)
need(dec.eof and not dec.unused_data and len(raw)<=200000 and sha(raw)==t["raw_sha256"],"Finished output hash")
d=json.loads(raw);D=t["date"];slug=t["slug"];name=t["track"];ss=d["ssre"]
need(d["date"]==D and d["track"]==name and ss["races"]==8 and ss["active_runners"]==49 and d["official_condition"]=="Sloppy","Slate identity")
need(ss["swd_interim_policy"]["gamma"]==0.925 and ss["swd_interim_policy"]["paired_prescratch_verified"] is True and ss["swd_interim_policy"]["effective_params_sha256"]=="b1634e0b524e8a80eb274a743f5cc08192ba5546cefbe6002d18c8821d6925b2","Wet-track coefficient lock")
def fresh():
 need(now().astimezone(ZoneInfo("America/New_York")).date().isoformat()==D and 0<=(now()-stamp(d["observed_at"])).total_seconds()<1800,"Official screenshot recheck stale")
fresh()
s=boto3.client("s3",endpoint_url="https://"+os.environ["TRI_CLOUDFLARE_ACCOUNT_ID"].strip()+".r2.cloudflarestorage.com",region_name="auto",aws_access_key_id=os.environ["TRI_R2_ACCESS_KEY_ID"].strip(),aws_secret_access_key=os.environ["TRI_R2_SECRET_ACCESS_KEY"].strip())
def get(k,optional=False):
 try:
  o=s.get_object(Bucket=BUCKET,Key=k);return o["Body"].read(),o
 except ClientError as e:
  if optional and e.response["Error"]["Code"] in ("404","NoSuchKey","NotFound"):return None,None
  raise
def put(k,b,meta,old=None):
 s.put_object(Bucket=BUCKET,Key=k,Body=b,Metadata=meta,ContentType="application/json",CacheControl="private,no-store",**({"IfMatch":old["ETag"]} if old else {"IfNoneMatch":"*"}))
 v,o=get(k);need(v==b and all(o["Metadata"].get(a)==b for a,b in meta.items()),"Write readback "+k)
def archive(k,b,o):
 old,_=get(k,True)
 if old is None:put(k,b,o["Metadata"])
 else:need(old==b,"Immutable archive differs")
def reconcile_notice(previous,notice,observed):
 if stamp(previous["latest_notice_received_at"])<stamp(observed) or (stamp(previous["latest_notice_received_at"])==stamp(observed) and previous["latest_notice_sha256"]==notice):
  return notice,observed,None
 if previous["latest_notice_sha256"]==notice:
  return notice,previous["latest_notice_received_at"],None
 ib,io=get(f"pick-tickets/certified-fields/{D}/{slug}.json",True)
 need(ib is not None and io["Metadata"].get("customer_publish_approved")=="true" and io["Metadata"].get("content_sha256")==sha(ib),"Newer notice not independently approved")
 v=json.loads(ib);q=v["proof"]
 need(v.get("scope")=="PICK_TICKETS_ONLY" and q["status"]=="VERIFIED_FINAL_FIELD" and q["race_date"]==D and q["track"]==name and q["latest_notice_sha256"]==previous["latest_notice_sha256"] and stamp(q["latest_notice_received_at"])==stamp(previous["latest_notice_received_at"]),"Independent notice identity")
 qb=v["dashboard"];qf=v["ordered"]
 need(isinstance(qb,str) and isinstance(qf,str),"Independent field serialization")
 subprocess.run(["node","scripts/verify_pick_final_release.mjs"],input=compact({"proof":q,"dashboard":qb,"ordered":qf}),check=True)
 card=json.loads(qb)
 need(card["race_date"]==D and card["track_name"]==name and len(q["races"])==8,"Independent field scope")
 for rr in d["races"]:
  rn=rr["race_number"];qr=next(x for x in q["races"] if x["race_number"]==rn);cr=next(x for x in card["races"] if x["race_number"]==rn)
  got={(str(x["program"]),x["horse"],x["status"]) for x in qr["official"]}
  expected={(x["program_number"],x["horse_name"],"ACTIVE") for x in rr["entries"]}|{(x["program_number"],x["horse_name"],"SCRATCHED") for x in rr["scratches"]}
  need(got==expected,"Newer notice roster differs")
  if d["official_condition"] is not None and cr.get("track_condition"):need(str(cr["track_condition"]).lower()==d["official_condition"].lower(),"Newer condition differs")
  elif d["official_condition"] is None:need(str(cr.get("track_condition") or "").lower() not in ("sloppy","muddy","wet fast","heavy"),"Newer wet condition")
  # Independent receipt supplies official roster evidence only; never import its scoring or policy.
  need({(x["program_number"],x["horse_name"]) for x in cr["entries"]}=={(x["program_number"],x["horse_name"]) for x in rr["entries"]},"Independent active identities differ")
 print("INDEPENDENT_NEWER_NOTICE_EXACT_FIELD_PASS",name,flush=True)
 return q["latest_notice_sha256"],q["latest_notice_received_at"],q
bk=f"projections/dashboard/{D}/{slug}.json";fk=f"projections/f4-ordered/{D}/{slug}.json";pk=f"projections/qa/{D}/final-fields/{slug}.json"
ob,bo=get(bk);of,fo=get(fk);op,po=get(pk);b=json.loads(ob);f=json.loads(of);prior=json.loads(op)
manifest=json.loads(get(f"projections/qa/{D}/staged-release.json")[0])
mt=next(x for x in manifest["tracks"] if x["slug"]==slug)
need(b["projection_status"]=="scratch_final" and b["track_name"]==name and b["race_date"]==D and f["scratch_state"]=="SCRATCH_FINAL","Current edition differs")
need(bo["Metadata"].get("customer_publish_approved")=="true" and f["source_sha256"]==manifest["source_sha256"]==d["source_zip_sha256"],"Source identity")
repair=b["baseline_repair"]
need(repair["published_dashboard_sha256"]==mt["dashboard_sha256"] and repair["published_ordered_sha256"]==mt["ordered_sha256"],"Original staged lineage")
original_raw,_=get(f"projections/qa/{D}/scratch01/{slug}-before-dashboard-{mt['dashboard_sha256'][:16]}.json")
need(sha(original_raw)==mt["dashboard_sha256"],"Immutable original mismatch")
original_card=json.loads(original_raw)
roster=json.loads(get(f"projections/qa/{D}/conditional-roster/{slug}.json")[0])
need(roster["scoring_pdf_sha256"]==d["source_pdf_sha256"] and roster["conditional_roster"]==[],"Current source PDF or conditional roster differs")
if prior["status"]=="VERIFIED_FINAL_FIELD":
 need(prior["dashboard_sha256"]==sha(ob) and prior["ordered_sha256"]==sha(of) and po["Metadata"].get("customer_publish_approved")=="true","Prior certified field mismatch")
else:
 need(prior["status"]=="PENDING","Prior receipt state")
need(b["model_receipts"]["f4_sha256"]==f["f4_receipt_sha256"],"Prior TRI/F4 lineage")
notice=d["notice_sha256"];observed=d["observed_at"]
need(sha(compact(d["notice_evidence"]))==notice,"Notice evidence hash")
need(d["notice_evidence"]["observed_at"]==observed,"Notice observation identity")
notice,observed,independent=reconcile_notice(prior,notice,observed)
p={"schema_version":1,"status":"VERIFIED_FINAL_FIELD","unresolved_fields":0,"race_date":D,"track":name,"latest_notice_sha256":notice,"latest_notice_received_at":observed,"official_changes_sha256":notice,"ssre":ss,"races":[]}
wanted={2:{"2","5","6"},3:{"6","7"},4:{"1","3","4","8"},5:{"4","10"},7:{"6"},8:{"3","4","5"}}
old_wanted={2:{"2","5","6"},3:{"6","7"},4:{"1","3","4"},5:{"4","10"},7:{"6"},8:{"3","4","5"}}
for r in b["races"]:
 n=r["race_number"];rr=next(x for x in d["races"] if x["race_number"]==n);orig={x["program"]:x["horse"] for x in d["original"] if x["race_number"]==n}
 initial=next(x for x in original_card["races"] if x["race_number"]==n)
 need({e["program_number"]:e["horse_name"] for e in initial["entries"]}==orig,"Original roster")
 old={e["program_number"]:e for e in r["entries"]};old_s={e["program_number"]:e["horse_name"] for e in r["scratches"]}
 active={e["program_number"]:e["horse_name"] for e in rr["entries"]};scr={e["program_number"]:e["horse_name"] for e in rr["scratches"]}
 need(set(old_s)==old_wanted.get(n,set()) and {**{k:v["horse_name"] for k,v in old.items()},**old_s}==orig,"Prior active roster")
 need(set(scr)==wanted.get(n,set()) and {**active,**scr}==orig and set(active).isdisjoint(scr) and all(k in old for k in active) and rr["scratch_count"]==len(scr),"Official new roster")
 need(all(len(e["metrics"])==5 and all(m["value"] in ("red","gray","green") for m in e["metrics"]) for e in rr["entries"]),"Factor rows")
 if set(scr)==set(old_s):
  for e in rr["entries"]:
   pe=old[e["program_number"]];need(abs(pe["win_probability_exact"]-e["win_probability_exact"])<1e-7,"Unchanged race PWIN drift")
   need(all(abs(pe["f4_probabilities"][c]-v)<1e-8 for c,v in e["f4_probabilities"].items()),"Unchanged race F4 drift")
 else:
  r.update(entries=[{**old[e["program_number"]],**e} for e in rr["entries"]],scratches=rr["scratches"],scratch_count=len(scr),pace=rr["pace"],pace_meta=rr["pace_meta"],track_condition="Sloppy")
 if "field_size" in r:r["field_size"]=len(r["entries"])
 if n==2:
  r["official_wager_restrictions"]=["Show","Superfecta"]
  note="Official change: No Show or Superfecta wagering."
  if note not in str(r.get("summary") or ""):r["summary"]=(str(r.get("summary") or "")+" "+note).strip()
 p["races"].append({"race_number":n,"race_date":D,"track":name,"source_sha256":d["source_zip_sha256"],"scoring_pdf_sha256":d["source_pdf_sha256"],"official_url":d["notice_url"],"official_retrieved_at":observed,"official_evidence_sha256":sha(compact({"notice":notice,"race":n,"scratches":scr,"condition":"Sloppy"})),"original":[{"program":k,"horse":v} for k,v in orig.items()],"official":[{"program":k,"horse":v,"status":"ACTIVE" if k in active else "SCRATCHED"} for k,v in orig.items()],"coupled_interests":[]})
p["verified_at"]=now().isoformat()
p["owner_supplied_notice_evidence"]=d["notice_evidence"]
if independent:
 p["races"]=independent["races"]
 if "notice_evidence" in independent:p["notice_evidence"]=independent["notice_evidence"]
else:p["notice_evidence"]=d["notice_evidence"]
line={**b["model_receipts"],"tri_sha256":ss["tri_receipt_sha256"],"f4_sha256":ss["f4_receipt_sha256"],"official_changes_sha256":notice}
b.update(projection_status="scratch_final",factor_basis="verified_scratch_final",model_receipts=line,ssre_version="1.4.1",badge_source_sha256=d["badge_sha256"],official_snapshot_utc=observed,scratch_source_sha256=notice,swd_interim_policy=ss["swd_interim_policy"])
f.update(scratch_state="SCRATCH_FINAL",f4_receipt_sha256=ss["f4_receipt_sha256"],prefix_file_sha256=d["prefix_file_sha256"],dashboard_receipts=line,badge_sha256=d["badge_sha256"],races=d["models"],ssre_version="1.4.1",swd_interim_policy=ss["swd_interim_policy"])
nb,nf=compact(b),compact(f);p.update(dashboard_sha256=sha(nb),ordered_sha256=sha(nf))
subprocess.run(["node","scripts/verify_pick_final_release.mjs"],input=compact({"proof":p,"dashboard":nb.decode(),"ordered":nf.decode()}),check=True)
print("MVR_SLOPPY_SCRATCH_PREFLIGHT_PASS",flush=True)
fresh();need(get(bk)[0]==ob and get(fk)[0]==of and get(pk)[0]==op,"Concurrent update")
for label,v,o in [("dashboard",ob,bo),("ordered",of,fo),("receipt",op,po)]:archive(f"projections/qa/{D}/scratch04/{slug}-before-{label}-{sha(v)[:16]}.json",v,o)
subprocess.run(["python","scripts/pick_final_field_receipt_bridge.py","pending",D,slug,notice,observed],check=True)
meta={"engine_version":"1.4.1","uploaded_at":now().isoformat(),"f4_receipt_sha256":ss["f4_receipt_sha256"],"badge_sha256":d["badge_sha256"],"stage":"SCRATCH_FINAL","swd_gamma":"0.925"}
put(fk,nf,{**fo["Metadata"],**meta},fo);put(bk,nb,{**bo["Metadata"],**meta},bo)
with tempfile.TemporaryDirectory() as td:
 path=Path(td)/"proof.json";path.write_bytes(compact(p));subprocess.run(["python","scripts/pick_final_field_receipt_bridge.py","verify",str(path),"--receipt-only"],check=True)
need(get(bk)[0]==nb and get(fk)[0]==nf and get(pk)[0]==compact(p),"Canonical readback")
print("MVR_SLOPPY_RACE_CARDS_READBACK_PASS races=8 runners=49 scratches=15",flush=True)
js="""import fs from 'node:fs';import assert from 'node:assert/strict';import {readMemberProjectionCards} from './src/projections.js';import {readCertifiedF4Exotics} from './src/f4-exotics.js';const {card,model,meta}=JSON.parse(fs.readFileSync(0,'utf8'));const bk='projections/dashboard/'+card.race_date+'/mahoning-valley.json';const fk='projections/f4-ordered/'+card.race_date+'/mahoning-valley.json';const env={CARDS_BUCKET:{list:async()=>({objects:[{key:bk}]}),get:async k=>k===bk?{text:async()=>JSON.stringify(card),json:async()=>card,customMetadata:meta}:k===fk?{json:async()=>model}:null}};const a=await readMemberProjectionCards(env,[{id:'qa-only',category:'Race Cards',race_date:card.race_date,track:card.track_name}]);assert.equal(a.length,1);assert.equal(a[0].card.races.reduce((n,r)=>n+r.entries.length,0),49);for(const r of a[0].card.races){const ref=card.races.find(x=>x.race_number===r.race_number);assert.deepEqual(r.entries.map(x=>[x.program_number,x.win_probability_exact]),ref.entries.map(x=>[x.program_number,x.win_probability_exact]));const u=new URL('https://example.invalid');u.searchParams.set('date',card.race_date);u.searchParams.set('track',card.track_name);u.searchParams.set('race',r.race_number);assert.equal((await readCertifiedF4Exotics(env,u)).status,200);}console.log('MVR_MEMBER_AND_F4_READER_PASS');"""
subprocess.run(["node","--input-type=module","-e",js],input=compact({"card":json.loads(get(bk)[0]),"model":json.loads(get(fk)[0]),"meta":get(bk)[1]["Metadata"]}),check=True)
