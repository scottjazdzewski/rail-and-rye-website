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
t=json.loads(Path("private-ingest/20261129-scratch01/lrl.json").read_text());need(t["date"]=="2026-11-29" and t["track"]=="Laurel Park" and t["slug"]=="laurel-park","Transfer identity")
need(sha(t["ciphertext"].encode())==t["cipher_sha256"],"Encrypted payload changed")
dec=zlib.decompressobj();raw=dec.decompress(SealedBox(private_key()).decrypt(base64.b64decode(t["ciphertext"],validate=True)),200001)
need(dec.eof and not dec.unused_data and len(raw)<=200000 and sha(raw)==t["raw_sha256"],"Finished output hash")
d=json.loads(raw);p=d["proof"];D=t["date"];slug=t["slug"];name=t["track"];ss=p["ssre"];need(d["date"]==D and d["track"]==name and p["race_date"]==D and p["track"]==name and ss["races"]==9 and ss["active_runners"]==61,"Slate identity")
def fresh():
 need(now().astimezone(ZoneInfo("America/New_York")).date().isoformat()==D and all(0<=(now()-stamp(r["official_retrieved_at"])).total_seconds()<1800 for r in p["races"]),"Official recheck stale")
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
replay=d["baseline_replay"]
need(sha(ob)==replay["published_dashboard_sha256"] and sha(of)==replay["published_ordered_sha256"] and b["model_receipts"]["tri_sha256"]==replay["published_tri_sha256"] and b["model_receipts"]["f4_sha256"]==replay["published_f4_sha256"]==f["f4_receipt_sha256"] and f["source_sha256"]==d["source_zip_sha256"],"Exact original published edition mismatch")
need(d["parent_tri_sha256"]==replay["reconstructed_tri_sha256"] and d["parent_f4_sha256"]==replay["reconstructed_f4_sha256"],"Reconstructed receipt lineage mismatch")
prior_rows={(r["race_number"],e["program_number"],e["horse_name"]):e for r in b["races"] for e in r["entries"]}
replay_rows={(e["race_number"],e["program"],e["horse"]):e for e in replay["rows"]}
need(len(prior_rows)==len(replay_rows)==73 and prior_rows.keys()==replay_rows.keys(),"Replayed roster differs")
for k,v in replay_rows.items():
 e=prior_rows[k]
 need(abs(e["win_probability_exact"]-v["pwin"])<1e-7,"Reconstructed PWIN differs")
 for col,val in v["f4"].items():
  need(col in e["f4_probabilities"] and abs(e["f4_probabilities"][col]-val)<1e-8,"Reconstructed F4 differs: "+col)
print("LRL_RECONSTRUCTED_BASELINE_PARITY_PASS races=9 runners=73",flush=True)
need(pending["status"]=="PENDING" and pending["latest_notice_sha256"]==p["latest_notice_sha256"] and stamp(pending["latest_notice_received_at"])==stamp(p["latest_notice_received_at"]),"Pending notice changed")
for r in b["races"]:
 n=r["race_number"];rr=next(x for x in d["races"] if x["race_number"]==n);q=next(x for x in p["races"] if x["race_number"]==n)
 old={e["program_number"]:e for e in r["entries"]};orig={e["program"]:e["horse"] for e in q["original"]};active={e["program"]:e["horse"] for e in q["official"] if e["status"]=="ACTIVE"}
 scratched={e["program"]:e["horse"] for e in q["official"] if e["status"]=="SCRATCHED"}
 need(all(orig.get(k)==v["horse_name"] for k,v in old.items()) and set(active).isdisjoint(scratched) and {**active,**scratched}==orig,"Revised roster differs")
 excluded={1:{"5","11","13","14","15","16"},3:{"7","10","13"}}.get(n,set())
 need(set(orig)-set(old)==excluded,"Published conditional roster mismatch")
 draws={1:{"11":"Biz Whiz","16":"All Fruits Ripe"},3:{"10":"Weekend Storm","13":"Unpause"}}.get(n,{})
 need({k:v for k,v in active.items() if k not in old}==draws,"Draw-in mismatch")
 need({e["program_number"]:e["horse_name"] for e in rr["entries"]}==active and {e["program_number"]:e["horse_name"] for e in rr["scratches"]}==scratched and rr["scratch_count"]==len(scratched),"Final field differs")
 need(all(e.get("morning_line") for e in rr["entries"] if e["program_number"] not in old),"Missing draw-in ML")
 r.update(entries=[{**old.get(e["program_number"],{}),**e} for e in rr["entries"]],scratches=rr["scratches"],scratch_count=rr["scratch_count"],pace=rr["pace"],track_condition="Fast",surface="Dirt")
 if n==3:r["distance"]="1 M"
 if "field_size" in r:r["field_size"]=len(r["entries"])
line={**b["model_receipts"],"tri_sha256":ss["tri_receipt_sha256"],"f4_sha256":ss["f4_receipt_sha256"],"prescratch_parent_sha256":d["parent_f4_sha256"],"official_changes_sha256":p["official_changes_sha256"]}
b["baseline_repair"]={k:v for k,v in replay.items() if k!="rows"}
b.update(projection_status="scratch_final",factor_basis="verified_scratch_final",model_receipts=line,ssre_version="1.4.1",badge_source_sha256=d["badge_sha256"],official_snapshot_utc=p["races"][0]["official_retrieved_at"],scratch_source_sha256=p["latest_notice_sha256"])
f.update(scratch_state="SCRATCH_FINAL",f4_receipt_sha256=ss["f4_receipt_sha256"],prefix_file_sha256=d["prefix_file_sha256"],dashboard_receipts=line,badge_sha256=d["badge_sha256"],races=d["models"],ssre_version="1.4.1")
nb,nf=compact(b),compact(f);p.update(dashboard_sha256=sha(nb),ordered_sha256=sha(nf))
subprocess.run(["node","scripts/verify_pick_final_release.mjs"],input=compact({"proof":p,"dashboard":nb.decode(),"ordered":nf.decode()}),check=True)
print("LRL_SCRATCH_FINAL_PREFLIGHT_PASS",flush=True)
fresh();need(get(bk)[0]==ob and get(fk)[0]==of and get(pk)[0]==op,"Concurrent source update")
for label,k,v,o in [("dashboard",bk,ob,bo),("ordered",fk,of,fo),("pending",pk,op,po)]:archive(f"projections/qa/{D}/scratch01/{slug}-before-{label}-{sha(v)[:16]}.json",v,o)
meta={"engine_version":"1.4.1","uploaded_at":now().isoformat(),"f4_receipt_sha256":ss["f4_receipt_sha256"],"badge_sha256":d["badge_sha256"],"stage":"SCRATCH_FINAL"}
put(fk,nf,{**fo["Metadata"],**meta},fo);put(bk,nb,{**bo["Metadata"],**meta},bo)
need(get(bk)[0]==nb and get(fk)[0]==nf,"Canonical readback")
print("LRL_RACE_CARDS_SCRATCH_FINAL_READBACK_PASS races=9 runners=61 scratches=21",flush=True)
with tempfile.TemporaryDirectory() as td:
 path=Path(td)/"proof.json";path.write_bytes(compact(p))
 subprocess.run(["python","scripts/pick_final_field_receipt_bridge.py","verify",str(path),"--receipt-only"],check=True)
print("LRL_FULL_FIELD_RECEIPT_PASS",flush=True)
