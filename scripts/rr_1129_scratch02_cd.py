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
t=json.loads(Path("private-ingest/20261129-scratch02/cd.json").read_text());need(t["date"]=="2026-11-29" and t["track"]=="Churchill Downs" and t["slug"]=="churchill-downs","Transfer identity")
need(sha(t["ciphertext"].encode())==t["cipher_sha256"],"Encrypted payload changed")
dec=zlib.decompressobj();raw=dec.decompress(SealedBox(private_key()).decrypt(base64.b64decode(t["ciphertext"],validate=True)),200001)
need(dec.eof and not dec.unused_data and len(raw)<=200000 and sha(raw)==t["raw_sha256"],"Finished output hash")
d=json.loads(raw);p=d["proof"];D=t["date"];slug=t["slug"];name=t["track"];ss=p["ssre"];need(d["date"]==D and d["track"]==name and p["race_date"]==D and p["track"]==name and ss["races"]==12 and ss["active_runners"]==111,"Slate identity")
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
need(b["projection_status"]=="scratch_final" and b["track_name"]==name and b["race_date"]==D and f["scratch_state"]=="SCRATCH_FINAL","Current edition differs")
need(b["model_receipts"]["tri_sha256"]=="d2b3705b8d0c23d85cf4dcd38690ed9adbb5ea1752abdeff3161f2feb9494302" and b["model_receipts"]["f4_sha256"]=="219c3acc963c37a22802f7a7a3292d9020c45a41cc66da21d7cbc6a825f29811"==f["f4_receipt_sha256"] and b["model_receipts"]["prescratch_parent_sha256"]==d["parent_f4_sha256"] and f["source_sha256"]==d["source_zip_sha256"],"Exact published parent mismatch")
need(pending["status"]=="PENDING" and pending["latest_notice_sha256"]==p["latest_notice_sha256"] and stamp(pending["latest_notice_received_at"])==stamp(p["latest_notice_received_at"]),"Pending notice changed")
for r in b["races"]:
 n=r["race_number"];rr=next(x for x in d["races"] if x["race_number"]==n);q=next(x for x in p["races"] if x["race_number"]==n)
 old={e["program_number"]:e for e in r["entries"]};orig={e["program"]:e["horse"] for e in q["original"]};active={e["program"]:e["horse"] for e in q["official"] if e["status"]=="ACTIVE"}
 scratched={e["program"]:e["horse"] for e in q["official"] if e["status"]=="SCRATCHED"}
 excluded={e["program"]:e["horse"] for e in q["official"] if e["status"]=="NOT_DRAWN"}
 need(all(orig.get(k)==v["horse_name"] for k,v in old.items()) and {**active,**scratched,**excluded}==orig,"Published active/conditional field mismatch R"+str(n))
 need({e["program_number"]:e["horse_name"] for e in rr["entries"]}==active and {e["program_number"]:e["horse_name"] for e in rr["scratches"]}==scratched and rr["scratch_count"]==len(scratched),"Revised field mismatch")
 expected_draw={3:{"13":"Maui Meow"},9:{"13":"Culture War","15":"Sinister Smile"}}.get(n,{})
 need({k:v for k,v in active.items() if k not in old}==expected_draw,"Unverified draw-in")
 need(all(e.get("morning_line") for e in rr["entries"] if e["program_number"] not in old),"Missing draw-in source ML")
 r.update(entries=[{**old.get(e["program_number"],{}),**e} for e in rr["entries"]],scratches=rr["scratches"],scratch_count=rr["scratch_count"],pace=rr["pace"],track_condition="Good" if n in (5,9,12) else "Sloppy")
 if n==1:r["official_wagering_restrictions"]=["No Superfecta","No Odd or Even","No Super High Five"]
 if "field_size" in r:r["field_size"]=len(r["entries"])
line={**b["model_receipts"],"tri_sha256":ss["tri_receipt_sha256"],"f4_sha256":ss["f4_receipt_sha256"],"prescratch_parent_sha256":d["parent_f4_sha256"],"official_changes_sha256":p["official_changes_sha256"]}
b.update(projection_status="scratch_final",factor_basis="verified_scratch_final",model_receipts=line,ssre_version="1.4.1",badge_source_sha256=d["badge_sha256"],official_snapshot_utc=p["races"][0]["official_retrieved_at"],scratch_source_sha256=p["latest_notice_sha256"])
f.update(scratch_state="SCRATCH_FINAL",f4_receipt_sha256=ss["f4_receipt_sha256"],prefix_file_sha256=d["prefix_file_sha256"],dashboard_receipts=line,badge_sha256=d["badge_sha256"],races=d["models"],ssre_version="1.4.1")
nb,nf=compact(b),compact(f);p.update(dashboard_sha256=sha(nb),ordered_sha256=sha(nf))
subprocess.run(["node","scripts/verify_pick_final_release.mjs"],input=compact({"proof":p,"dashboard":nb.decode(),"ordered":nf.decode()}),check=True)
print("CD_SCRATCH_FINAL_PREFLIGHT_PASS",flush=True)
fresh();need(get(bk)[0]==ob and get(fk)[0]==of and get(pk)[0]==op,"Concurrent source update")
for label,k,v,o in [("dashboard",bk,ob,bo),("ordered",fk,of,fo),("pending",pk,op,po)]:archive(f"projections/qa/{D}/scratch02/{slug}-before-{label}-{sha(v)[:16]}.json",v,o)
meta={"engine_version":"1.4.1","uploaded_at":now().isoformat(),"f4_receipt_sha256":ss["f4_receipt_sha256"],"badge_sha256":d["badge_sha256"],"stage":"SCRATCH_FINAL"}
put(fk,nf,{**fo["Metadata"],**meta},fo);put(bk,nb,{**bo["Metadata"],**meta},bo)
need(get(bk)[0]==nb and get(fk)[0]==nf,"Canonical readback")
print("CD_RACE_CARDS_SCRATCH_FINAL_READBACK_PASS races=12 runners=111 scratches=24",flush=True)
with tempfile.TemporaryDirectory() as td:
 path=Path(td)/"proof.json";path.write_bytes(compact(p))
 subprocess.run(["python","scripts/pick_final_field_receipt_bridge.py","verify",str(path),"--receipt-only"],check=True)
print("CD_FULL_FIELD_RECEIPT_PASS",flush=True)
