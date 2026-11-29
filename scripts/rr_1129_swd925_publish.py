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
import sys,re
from copy import deepcopy
t=json.loads(Path(sys.argv[1]).read_text())
D=t["date"];slug=t["slug"];name=t["track"]
need(D=="2026-11-29" and (slug,name) in (("churchill-downs","Churchill Downs"),("mahoning-valley","Mahoning Valley")),"Track identity")
need(sha(t["ciphertext"].encode())==t["cipher_sha256"],"Encrypted payload changed")
dec=zlib.decompressobj();raw=dec.decompress(SealedBox(private_key()).decrypt(base64.b64decode(t["ciphertext"],validate=True)),200001)
need(dec.eof and not dec.unused_data and len(raw)<=200000 and sha(raw)==t["raw_sha256"],"Finished output hash")
d=json.loads(raw);ss=d["ssre"];need((ss["races"],ss["active_runners"])==({"churchill-downs":(12,110),"mahoning-valley":(8,56)}[slug]),"Slate identity")
swd=ss["swd_interim_policy"]
need(swd["policy_id"]=="TRI_SWD001_INTERIM_025_20261129" and swd["gamma"]==0.925 and swd["effective_params_sha256"]=="b1634e0b524e8a80eb274a743f5cc08192ba5546cefbe6002d18c8821d6925b2" and swd["status"]=="PASS" and swd["paired_prescratch_verified"] is True,"SWD lock")
def fresh():
 need(now().astimezone(ZoneInfo("America/New_York")).date().isoformat()==D and 0<=(now()-stamp(d["observed_at"])).total_seconds()<1800,"Official recheck stale")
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
bk=f"projections/dashboard/{D}/{slug}.json";fk=f"projections/f4-ordered/{D}/{slug}.json";pk=f"projections/qa/{D}/final-fields/{slug}.json"
ob,bo=get(bk);of,fo=get(fk);op,po=get(pk);b=json.loads(ob);f=json.loads(of);p=json.loads(op)
need(b["projection_status"]=="scratch_final" and b["track_name"]==name and b["race_date"]==D and f["scratch_state"]=="SCRATCH_FINAL","Current edition differs")
need(p["status"]=="VERIFIED_FINAL_FIELD" and p["dashboard_sha256"]==sha(ob) and p["ordered_sha256"]==sha(of) and po["Metadata"].get("customer_publish_approved")=="true","Prior official field unverified")
need(b["model_receipts"]["prescratch_parent_sha256"]==d["parent_f4_sha256"] and f["source_sha256"]==d["source_zip_sha256"],"Exact original parent mismatch")
notice={"url":d["notice_url"],"retrieved_at":d["observed_at"],"conditions":{"dirt":"Sloppy" if slug=="churchill-downs" else "Muddy","turf":"Good" if slug=="churchill-downs" else None},"scratches":{str(r["race_number"]):r["scratches"] for r in d["races"]},"rider_changes":d["jockey_custody"]["changes"]}
notice_hash=sha(compact(notice));need(stamp(d["observed_at"])>=stamp(p["latest_notice_received_at"]),"Official notice newer than replay")
for r in b["races"]:
 n=r["race_number"];rr=next(x for x in d["races"] if x["race_number"]==n);q=next(x for x in p["races"] if x["race_number"]==n);ro=next(x for x in d["rosters"] if x["race_number"]==n)
 old={e["program_number"]:e for e in r["entries"]};orig={e["program"]:e["horse"] for e in q["original"]}
 active={e["program_number"]:e["horse_name"] for e in rr["entries"]};scr={e["program_number"]:e["horse_name"] for e in rr["scratches"]}
 need(orig==ro["source"] and {**active,**scr}==orig and set(active).isdisjoint(scr),"Source/active roster mismatch R"+str(n))
 prior_scr={e["program"]:e["horse"] for e in q["official"] if e["status"]=="SCRATCHED"}
 expected_new=({3:{"10":"Alliemae"}} if slug=="churchill-downs" else {7:{"3":"Reasons We Drink"}}).get(n,{})
 need({k:v for k,v in scr.items() if k not in prior_scr}==expected_new and all(scr.get(k)==v for k,v in prior_scr.items()),"Unverified newer scratch R"+str(n))
 need(all(k in old and old[k]["horse_name"]==v for k,v in active.items()),"Unverified new runner R"+str(n))
 need(all(len(e["metrics"])==5 for e in rr["entries"]),"Factor rows absent")
 r.update(entries=[{**old[e["program_number"]],**e} for e in rr["entries"]],scratches=rr["scratches"],scratch_count=len(scr),pace=rr["pace"],pace_meta=rr["pace_meta"],track_condition=("Good" if n in (5,9,12) else "Sloppy") if slug=="churchill-downs" else "Muddy")
 if "field_size" in r:r["field_size"]=len(r["entries"])
 q["official"]=[{**e,"status":"ACTIVE" if e["program"] in active else "SCRATCHED"} for e in q["original"]]
 q["official_retrieved_at"]=d["observed_at"];q["official_url"]=d["notice_url"];q["official_evidence_sha256"]=sha(compact({"notice":notice_hash,"race_number":n,"official":q["official"]}))
 q["scoring_pdf_sha256"]=d["scoring_pdf_sha256"]
p.update(latest_notice_sha256=notice_hash,latest_notice_received_at=d["observed_at"],official_changes_sha256=notice_hash,verified_at=now().isoformat(),ssre=ss)
line={**b["model_receipts"],"tri_sha256":ss["tri_receipt_sha256"],"f4_sha256":ss["f4_receipt_sha256"],"official_changes_sha256":notice_hash}
b.update(model_receipts=line,ssre_version="1.4.1",badge_source_sha256=d["badge_sha256"],official_snapshot_utc=d["observed_at"],scratch_source_sha256=notice_hash,swd_interim_policy=swd)
f.update(f4_receipt_sha256=ss["f4_receipt_sha256"],prefix_file_sha256=d["prefix_file_sha256"],dashboard_receipts=line,badge_sha256=d["badge_sha256"],races=d["models"],ssre_version="1.4.1",swd_interim_policy=swd)
# Preserve exact prior customer projections before release, with per-race read
# selection of historical forecasts. The newly scored full track stays certified.
root=f"projections/qa/{D}/swd925/{slug}"
oldkeys={label:f"{root}/original-{label}-{sha(v)[:16]}.json" for label,v in [("dashboard",ob),("ordered",of),("proof",op)]}
for label,v,o in [("dashboard",ob,bo),("ordered",of,fo),("proof",op,po)]:archive(oldkeys[label],v,o)
def past(r):
 m=re.search(r"(\d{1,2}):(\d{2})\s*(AM|PM)",str(r["post_time_et"]),re.I)
 need(m is not None,"Post time not parseable")
 h=int(m[1])%12+(12 if m[3].upper()=="PM" else 0)
 at=datetime.fromisoformat(D).replace(hour=h,minute=int(m[2]),tzinfo=ZoneInfo("America/New_York"))
 return now()>=at
frozen=[r["race_number"] for r in json.loads(ob)["races"] if past(r)]
b["historical_race_snapshot"]={"schema_version":1,"race_numbers":frozen,"dashboard_key":oldkeys["dashboard"],"ordered_key":oldkeys["ordered"],"dashboard_sha256":sha(ob),"ordered_sha256":sha(of),"original_model_receipts":json.loads(ob)["model_receipts"]}
nb,nf=compact(b),compact(f);p.update(dashboard_sha256=sha(nb),ordered_sha256=sha(nf))
subprocess.run(["node","scripts/verify_pick_final_release.mjs"],input=compact({"proof":p,"dashboard":nb.decode(),"ordered":nf.decode()}),check=True)
print("SWD925_FULL_RERUN_PREFLIGHT_PASS",slug,ss["active_runners"],"frozen",frozen,flush=True)
meta={"engine_version":"1.4.1","uploaded_at":now().isoformat(),"f4_receipt_sha256":ss["f4_receipt_sha256"],"badge_sha256":d["badge_sha256"],"stage":"SCRATCH_FINAL","swd_gamma":"0.925"}
# Full corrected edition preserved privately for review even if no future races.
for label,v,o in [("dashboard",nb,bo),("ordered",nf,fo),("proof",compact(p),po)]:
 archive(f"{root}/recalculated-{label}-{sha(v)[:16]}.json",v,o)
if len(frozen)==len(b["races"]):
 print("ALL_POSTS_PASSED_REPLAY_ARCHIVED",slug,flush=True);sys.exit(0)
# Verify deployed site revision reader before switching the active canonical pair.
import urllib.request
request=urllib.request.Request("https://railandryeracing.com/assets/rr-swd925-reader-v1.txt",headers={"User-Agent":"RailRyeReleaseQA/1","Cache-Control":"no-cache","Accept":"text/plain"})
with urllib.request.urlopen(request,timeout=20) as resp:
 need(resp.read().strip()==b"rr-swd925-historical-reader-v1","Historical reader deployment not verified")
fresh();need(get(bk)[0]==ob and get(fk)[0]==of and get(pk)[0]==op,"Concurrent update")
# Check scheduled posts again immediately before publishing. Never backdate.
need(frozen==[r["race_number"] for r in json.loads(ob)["races"] if past(r)],"Post passed; reconstruct freeze set")
subprocess.run(["python","scripts/pick_final_field_receipt_bridge.py","pending",D,slug,notice_hash,d["observed_at"]],check=True)
put(fk,nf,{**fo["Metadata"],**meta},fo);put(bk,nb,{**bo["Metadata"],**meta},bo)
with tempfile.TemporaryDirectory() as td:
 path=Path(td)/"proof.json";path.write_bytes(compact(p));subprocess.run(["python","scripts/pick_final_field_receipt_bridge.py","verify",str(path),"--receipt-only"],check=True)
need(get(bk)[0]==nb and get(fk)[0]==nf and get(pk)[0]==compact(p),"Canonical readback")
print("SWD925_RACE_CARDS_READBACK_PASS",slug,"frozen",frozen,"updated",[r["race_number"] for r in b["races"] if r["race_number"] not in frozen],flush=True)
