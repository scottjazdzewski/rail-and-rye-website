import sys,os,json,hashlib,base64,zlib,subprocess,tempfile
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
t=json.loads(Path(sys.argv[1]).read_text());need(t["date"]=="2026-11-29" and (t["track"],t["slug"]) in (("Del Mar","del-mar"),("Mountaineer","mountaineer")),"Transfer identity")
need(sha(t["ciphertext"].encode())==t["cipher_sha256"],"Encrypted payload changed")
dec=zlib.decompressobj();raw=dec.decompress(SealedBox(private_key()).decrypt(base64.b64decode(t["ciphertext"],validate=True)),200001)
need(dec.eof and not dec.unused_data and len(raw)<=200000 and sha(raw)==t["raw_sha256"],"Finished output hash")
d=json.loads(raw);D=t["date"];slug=t["slug"];name=t["track"];ss=d["ssre"];need(d["date"]==D and d["track"]==name and (ss["races"],ss["active_runners"])==({"del-mar":(9,82),"mountaineer":(8,57)}[slug]),"Slate identity")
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
ob,bo=get(bk);of,fo=get(fk);op,po=get(pk);b=json.loads(ob);f=json.loads(of);pending=json.loads(op)
need(b["projection_status"]=="prescratch" and b["track_name"]==name and b["race_date"]==D and f["scratch_state"]=="PRESCRATCH","Current edition differs")
manifest=json.loads(get(f"projections/qa/{D}/staged-release.json")[0])
mt=next(t for t in manifest["tracks"] if t["slug"]==slug)
need(sha(ob)==mt["dashboard_sha256"] and sha(of)==mt["ordered_sha256"] and f["source_sha256"]==d["source_zip_sha256"],"Original release hash mismatch")
prior={(r["race_number"],e["program_number"],e["horse_name"]):e for r in b["races"] for e in r["entries"]}
replay={(e["race_number"],e["program"],e["horse"]):e for e in d["baseline_rows"]}
need(len(prior)==len(replay)==({"del-mar":88,"mountaineer":69}[slug]) and prior.keys()==replay.keys(),"Baseline roster differs")
for k,v in replay.items():
 e=prior[k];need(abs(e["win_probability_exact"]-v["pwin"])<1e-7,"Baseline PWIN differs R"+str(k[0]))
 for col,val in v["f4"].items():need(col in e["f4_probabilities"] and abs(e["f4_probabilities"][col]-val)<1e-8,"Baseline F4 differs R"+str(k[0])+" "+col)
if slug=="mountaineer":need(b["model_receipts"]["tri_sha256"]==d["parent_tri_sha256"] and f["f4_receipt_sha256"]==d["parent_f4_sha256"],"Mountaineer parent receipt mismatch")
print("EXACT_BASELINE_PARITY_PASS",slug,len(prior),flush=True)
ib,io=get(f"pick-tickets/certified-fields/{D}/{slug}.json");v=json.loads(ib);p=v["proof"]
need(v["scope"]=="PICK_TICKETS_ONLY" and io["Metadata"].get("customer_publish_approved")=="true" and io["Metadata"].get("content_sha256")==sha(ib),"Prior official evidence integrity")
need(sha(v["dashboard"].encode())==p["dashboard_sha256"] and sha(v["ordered"].encode())==p["ordered_sha256"],"Prior evidence output hashes")
need(pending["status"]=="PENDING" and pending["latest_notice_sha256"]==p["latest_notice_sha256"] and stamp(pending["latest_notice_received_at"])==stamp(p["latest_notice_received_at"]),"Pending notice superseded")
need(p["track"]==name and p["race_date"]==D and p["status"]=="VERIFIED_FINAL_FIELD" and p["unresolved_fields"]==0,"Official evidence identity")
for r in b["races"]:
 n=r["race_number"];rr=next(x for x in d["races"] if x["race_number"]==n);q=next(x for x in p["races"] if x["race_number"]==n);ro=next(x for x in d["rosters"] if x["race_number"]==n)
 old={e["program_number"]:e for e in r["entries"]};orig={e["program"]:e["horse"] for e in q["original"]};active={e["program"]:e["horse"] for e in q["official"] if e["status"]=="ACTIVE"}
 scratched={e["program"]:e["horse"] for e in q["official"] if e["status"]=="SCRATCHED"}
 need(orig=={**ro["source"],**ro["official_only_scratches"]},"Source roster differs R"+str(n))
 need(all(orig.get(k)==v["horse_name"] for k,v in old.items()) and {e["program_number"]:e["horse_name"] for e in rr["entries"]}==active and {e["program_number"]:e["horse_name"] for e in rr["scratches"]}==scratched,"Official final roster differs R"+str(n))
 need(rr["scratch_count"]==len(scratched) and set(active).isdisjoint(scratched),"Scratch count differs")
 need(all(len(e["metrics"])==5 and all(m["value"] in ("red","gray","green") for m in e["metrics"]) for e in rr["entries"]),"Factors incomplete")
 draws={k:e for k,e in active.items() if k not in old}
 expected=({5:{"11":"New York New York"},8:{"11":"Jazz With Denis","12":"Etretat"}}.get(n,{}) if slug=="mountaineer" else {})
 need(draws==expected,"Draw-in identity differs R"+str(n));need(all(e.get("morning_line") for e in rr["entries"] if e["program_number"] not in old),"Missing draw-in ML")
 r.update(entries=[{**old.get(e["program_number"],{}),**e} for e in rr["entries"]],scratches=rr["scratches"],scratch_count=rr["scratch_count"],pace=rr["pace"],pace_meta=rr["pace_meta"])
 if "field_size" in r:r["field_size"]=len(r["entries"])
 if slug=="del-mar":r["track_condition"]="Firm" if n in (1,3,5,7,9) else "Fast"
 q["prior_official_retrieved_at"]=q["official_retrieved_at"];q["prior_official_evidence_sha256"]=q["official_evidence_sha256"];q["official_retrieved_at"]=d["observed_at"];q["fresh_recheck_url"]=d["notice_url"]
 q["official_evidence_sha256"]=sha(compact({"prior":q["prior_official_evidence_sha256"],"notice":p["latest_notice_sha256"],"url":d["notice_url"],"observed_at":d["observed_at"],"official":q["official"]}))
p["verified_at"]=now().isoformat();p["ssre"]=ss
line={**b["model_receipts"],"tri_sha256":ss["tri_receipt_sha256"],"f4_sha256":ss["f4_receipt_sha256"],"prescratch_parent_sha256":d["parent_f4_sha256"],"official_changes_sha256":p["official_changes_sha256"]}
b["baseline_repair"]={"published_dashboard_sha256":sha(ob),"published_ordered_sha256":sha(of),"published_tri_sha256":b["model_receipts"]["tri_sha256"],"published_f4_sha256":f["f4_receipt_sha256"],"reconstructed_tri_sha256":d["parent_tri_sha256"],"reconstructed_f4_sha256":d["parent_f4_sha256"]}
b.update(projection_status="scratch_final",factor_basis="verified_scratch_final",model_receipts=line,ssre_version="1.4.1",badge_source_sha256=d["badge_sha256"],official_snapshot_utc=d["observed_at"],scratch_source_sha256=p["latest_notice_sha256"])
f.update(scratch_state="SCRATCH_FINAL",f4_receipt_sha256=ss["f4_receipt_sha256"],prefix_file_sha256=d["prefix_file_sha256"],dashboard_receipts=line,badge_sha256=d["badge_sha256"],races=d["models"],ssre_version="1.4.1")
nb,nf=compact(b),compact(f);p.update(dashboard_sha256=sha(nb),ordered_sha256=sha(nf))
subprocess.run(["node","scripts/verify_pick_final_release.mjs"],input=compact({"proof":p,"dashboard":nb.decode(),"ordered":nf.decode()}),check=True)
print("SCRATCH_FINAL_PREFLIGHT_PASS",slug,flush=True)
fresh();need(get(bk)[0]==ob and get(fk)[0]==of and get(pk)[0]==op,"Concurrent source update")
from pulse_prescratch_archive import preserve
try:
 preserve(s,BUCKET,slug,D,name,ob,mt["dashboard_sha256"])
except AssertionError as exc:
 if str(exc)!="Existing immutable original differs; hold Pulse for track":raise
 print("PULSE_ARCHIVE_CONFLICT_PRESERVED",slug,"Race Card original independently verified against staged receipt; existing Pulse archive untouched",flush=True)
for label,k,val,o in [("dashboard",bk,ob,bo),("ordered",fk,of,fo),("pending",pk,op,po)]:archive(f"projections/qa/{D}/scratch-final/{slug}-before-{label}-{sha(val)[:16]}.json",val,o)
meta={"engine_version":"1.4.1","uploaded_at":now().isoformat(),"f4_receipt_sha256":ss["f4_receipt_sha256"],"badge_sha256":d["badge_sha256"],"stage":"SCRATCH_FINAL"}
put(fk,nf,{**fo["Metadata"],**meta},fo);put(bk,nb,{**bo["Metadata"],**meta},bo)
need(get(bk)[0]==nb and get(fk)[0]==nf,"Canonical readback")
print("RACE_CARDS_SCRATCH_FINAL_READBACK_PASS",slug,ss["races"],ss["active_runners"],sum(r["scratch_count"] for r in b["races"]),flush=True)
with tempfile.TemporaryDirectory() as td:
 path=Path(td)/"proof.json";path.write_bytes(compact(p));subprocess.run(["python","scripts/pick_final_field_receipt_bridge.py","verify",str(path),"--receipt-only"],check=True)
print("FULL_FIELD_RECEIPT_PASS",slug,flush=True)
