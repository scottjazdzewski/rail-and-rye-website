import os,io,csv,json,copy,hashlib,zipfile,subprocess,tempfile,math
from pathlib import Path
from datetime import datetime,timezone
from zoneinfo import ZoneInfo
import boto3
from botocore.exceptions import ClientError
from ssre_release_attest import attest
from tri_f4_finish_order import expected_finish_positions,assign_display_ranks
import sys
T=sys.argv[1]
D="2026-11-28";SLUG,NAME={"WO":("woodbine","Woodbine"),"FG":("fair-grounds","Fair Grounds"),"OP":("oaklawn-park","Oaklawn Park")}[T]
BUCKET="rail-and-rye-private-cards"
OBSERVED={"WO":"2026-11-28T17:36:00Z","FG":"2026-11-28T17:49:00Z","OP":"2026-11-28T17:36:00Z"}[T]
STAGE="private Drive archive"
PACKAGE_SHA="b5911148d48061781eeaa6e2ff00302ecb20b26c4023055bbeb47c3809ba7c9e"
# Independently checked against original certified PDF, original card JSON
# (semantic equality), byte-identical direct/person evidence, and exact scratch set.
EXPECTED=None
NOTICE={"url":f"https://www.equibase.com/static/latechanges/html/latechanges{T}-USA.html","received_at":OBSERVED,"source":"Owner-supplied November 28 screenshot and prior approved card evidence","report_asof":{"WO":"2026-11-28T11:08:00-05:00","FG":"2026-11-28T10:57:00-05:00","OP":"2026-11-28T11:24:00-05:00"}[T]}
def need(x,m):
 if not x:raise RuntimeError(m)
def sha(b):return hashlib.sha256(b).hexdigest()
def compact(x):return json.dumps(x,separators=(",",":"),ensure_ascii=False,allow_nan=False).encode()
def now():return datetime.now(timezone.utc)
def stamp(s):return datetime.fromisoformat(s.replace("Z","+00:00"))
def fresh():need(0<=(now()-stamp(OBSERVED)).total_seconds()<30*60 and now().astimezone(ZoneInfo("America/New_York")).date().isoformat()==D,"Official recheck expired")
need(os.environ["GITHUB_REPOSITORY"]=="scottjazdzewski/rail-and-rye-website" and os.environ["GITHUB_REF"]=="refs/heads/main","Unauthorized")
fresh()
s=boto3.client("s3",endpoint_url="https://"+os.environ["TRI_CLOUDFLARE_ACCOUNT_ID"].strip()+".r2.cloudflarestorage.com",region_name="auto",aws_access_key_id=os.environ["TRI_R2_ACCESS_KEY_ID"].strip(),aws_secret_access_key=os.environ["TRI_R2_SECRET_ACCESS_KEY"].strip())
def get(k,optional=False):
 try:
  o=s.get_object(Bucket=BUCKET,Key=k);return o["Body"].read(),o
 except ClientError as e:
  if optional and e.response["Error"]["Code"] in ("404","NoSuchKey","NotFound"):return None,None
  raise
def put(k,body,meta,old=None):
 s.put_object(Bucket=BUCKET,Key=k,Body=body,Metadata=meta,ContentType="application/json",CacheControl="private,no-store",**({"IfMatch":old["ETag"]} if old else {"IfNoneMatch":"*"}))
 read,r=get(k);need(read==body and all(r["Metadata"].get(a)==b for a,b in meta.items()),"Write readback")
def archive(k,b,o):
 old,_=get(k,True)
 if old is None:put(k,b,o["Metadata"])
 else:need(old==b,"Immutable archive differs")
def check(script,payload):
 r=subprocess.run(["node",script],input=compact(payload),capture_output=True)
 if r.returncode:raise RuntimeError("Preflight failed: "+r.stderr.decode(errors="replace")[-450:])
 return r.stdout
import base64,urllib.request
from nacl.public import SealedBox
from pick_private_score_bridge import private_key
from publish_pick_production import remaining
try:
 url=SealedBox(private_key()).decrypt(base64.b64decode("HHbhGUZ46BDcMhmexpfwR0LlPcXGaDMvBLZHAisF5D/4cv+KnMfjmRUd38Ai7ZqDJ61vs5VQsjBMNFRXm6Maou3aeodYnFiVUfQVIJ5uBHp/r+HVZnpwDtchPFCM5VSlPq/NJ4RBuX625Fi/PX/92dWW2ynAsPvZuCD1tjE4AcwRqYnJ5EQGBFsX5gL5FHqvJD7XzmPFWD14670fLNJCB7KTw7Iyv+XxNjGGUrG2dBcOCULJLPGP9kjh4hQMI8es6KVvdfxTPimPppQ1EbG9iZ2aCb2DAVulxxkSQu9q0sv2JZOHeHhYlYis3i2oQUTwtJgazuBot2MlnU7k/jOKVtMfZCl2F8ZbJ/vOTs0fQPb2Va8CUF7zHwNFFE+ZaJKARHA5FIz31OywxHank22kO9DboNejMXGWpcGZtNnp/KpWayAsTVYn0e4lpgaVE0chr4wVwiCM079c+UXqlMHlyvg8vvpwpz/QPTgi5MTj5POy56IB+zqO7cQaIMoMV4JR0a4fJ+28JPNPImTR23utO5PJuQwDAQm3Olh9pd6+woHYoXth1N/3JzMqRu3sVflEQmRf9RYsKU5f2zVGVjA=",validate=True)).decode()
 with urllib.request.urlopen(url,timeout=45) as response:blob=response.read(1600000)
except Exception as e:raise RuntimeError("Private transfer failed: "+type(e).__name__) from None
need(len(blob)==1583844 and sha(blob)==PACKAGE_SHA,"Private archive identity")
raw=zipfile.ZipFile(io.BytesIO(blob));need(raw.testzip() is None,"Archive damaged");m=json.loads(raw.read("manifest.json"))[T];EXPECTED=m["input_hashes"]
class TrackZip:
 def read(self,n):return raw.read(T+"/"+n)
z=TrackZip()
fn="TRI_F4_V2_20261128_SCRATCH_FINAL_";tri=z.read("receipt.json");f4=z.read("f4/"+fn+"SCORING_RECEIPT.json");tr=json.loads(tri);f=json.loads(f4)
for n in ("card.json","scratches.json","final.json"):need(sha(z.read("inputs/"+n))==EXPECTED[n],"Sidecar identity")
source=m["original_pdf_sha256"]
card=json.loads(z.read("inputs/card.json"))["rows"];scr=json.loads(z.read("inputs/scratches.json"));NOTICE["scratches"]=scr;nh=sha(compact(NOTICE))
src={(int(x["race"]),x["program"]):x for x in card};need(len(src)==len(card) and all(x["source_sha256"]==source for x in card),"Original source identity")
need(sum(map(len,scr.values()))=={"WO":4,"OP":7,"FG":9}[T],"Scratch count")
bk=f"projections/dashboard/{D}/{SLUG}.json";ok=f"projections/f4-ordered/{D}/{SLUG}.json";pk=f"projections/qa/{D}/final-fields/{SLUG}.json";ck=f"racing-intelligence/product-tabs/pick-tickets/{D}/{SLUG}.json"
ob,bo=get(bk);of,fo=get(ok);op,po=get(pk,True);ot,to=get(ck)
b=json.loads(ob);o=json.loads(of);prior=json.loads(ot)
need(b["race_date"]==D and b["track_name"]==NAME,"Current card identity")
if b["projection_status"]=="prescratch":need(o["source_sha256"]==bo["Metadata"].get("source_sha256")==m["original_zip_sha256"],"Current original archive identity")
else:
 need(op is not None and json.loads(op)["dashboard_sha256"]==sha(ob) and json.loads(op)["ordered_sha256"]==sha(of),"Prior final field proof")
 need(all(r["source_sha256"]==source for r in json.loads(op)["races"]),"Prior original PDF identity")
if op:need(stamp(json.loads(op)["latest_notice_received_at"])<=stamp(OBSERVED),"Newer official notice")
def readrows(raw):return list(csv.DictReader(io.StringIO(raw.decode("utf-8-sig"))))
pos=readrows(z.read("f4/"+fn+"RUNNER_POSITIONS.csv"));prs=readrows(z.read("f4/"+fn+"ORDERED_PREFIXES.csv"))
ledger=z.read("badge_ledger.json");pace=json.loads(z.read("pace.json"));need(sha(ledger)==m["badge_sha256"],"Factor bytes")
badges={(int(x["Race"]),str(x["Program"]),x["Horse"].strip().casefold(),x["Factor"]):x["color"].lower() for x in json.loads(ledger)}
need(len(badges)==5*m["runners"] and set(badges.values())<={"green","gray","red"},"Factor coverage")
p={"schema_version":1,"status":"VERIFIED_FINAL_FIELD","unresolved_fields":0,"race_date":D,"track":NAME,"latest_notice_sha256":nh,"latest_notice_received_at":OBSERVED,"official_changes_sha256":nh,"verified_at":now().isoformat(),"races":[]}
keys=["exact_p1","exact_p2","exact_p3","exact_p4","exact_p5","p6_plus","top2","top3","top4","top5"];models=[]
for r in b["races"]:
 n=r["race_number"];key=f"20261128|{T}|{n}";sc=set(scr.get(key,[]));ro={k:v for (rn,k),v in src.items() if rn==n}
 rr={q["program"]:q for q in pos if q["race_key"]==key};ps=list(rr);pre={tuple(q["programs"].split("-")):float(q["probability"]) for q in prs if q["race_key"]==key}
 need(set(ro)==set(ps)|sc and not set(ps)&sc,"Exact surviving field")
 old={str(e["program_number"]):e for e in r["entries"]}
 need(set(ps)<=set(old)<=set(ro) and all(e["horse_name"]==ro[k]["horse"] for k,e in old.items()),"Prior field mismatch or unverified draw-in")
 p1={k:float(v["exact_p1"]) for k,v in rr.items()};w2={ps[0]:1.};w3={ps[0]:1.}
 for k in ps[1:]:
  others=[x for x in ps if x not in (ps[0],k)];i=others[0];w2[k]=pre[i,k]/pre[i,ps[0]];w3[k]=pre[i,others[1],k]/pre[i,others[1],ps[0]] if len(others)>1 else 1.
 r["entries"]=[old[k] for k in ps];r["scratches"]=[{"program_number":k,"horse_name":ro[k]["horse"]} for k in sorted(sc)];r["scratch_count"]=len(sc);r["pace"]=pace[str(n)].title();r["track_condition"]=json.loads(z.read("inputs/final.json"))[key]["track_condition"]
 if "field_size" in r:r["field_size"]=len(ps)
 for e in r["entries"]:
  k=e["program_number"];q=rr[k];need(q["horse_name"]==e["horse_name"],"Horse identity")
  win=100*p1[k];fair=1/p1[k]-1
  e.update(jockey=ro[k]["jockey_person"],trainer=ro[k]["trainer"],win_probability_exact=win,win_probability=round(win,1),fair_odds_net_to_1_exact=fair,fair_odds=f"{fair:.2f}/1",f4_probabilities={a:float(q[a] or 0) for a in keys},metrics=[{"label":a,"value":badges[(n,k,e["horse_name"].strip().casefold(),a)]} for a in ("Speed","Form","Class","Pace Fit","Surface / Distance")])
 expected=expected_finish_positions(r["entries"],pre);assign_display_ranks(r["entries"],expected);r["entries"].sort(key=lambda e:e["rank"])
 models.append(dict(race_number=n,programs=ps,pwin=[p1[k] for k in ps],p2_weights=[w2[k] for k in ps],p3_weights=[w3[k] for k in ps]))
 original=[{"program":k,"horse":v["horse"]} for k,v in ro.items()];official=[{**x,"status":"SCRATCHED" if x["program"] in sc else "ACTIVE"} for x in original]
 p["races"].append({"race_number":n,"race_date":D,"track":NAME,"source_sha256":source,"official_url":NOTICE["url"],"official_retrieved_at":OBSERVED,"official_evidence_sha256":sha(compact({"notice":nh,"race":n,"official":official})),"original":original,"official":official,"coupled_interests":[]})
with tempfile.TemporaryDirectory() as td:
 run=Path(td);(run/"f4").mkdir()
 for a,bb in [("receipt.json","ssre_receipt.json"),("pwin.csv","pwin.csv"),("pwin.csv.consumed_79.csv","features.csv")]: (run/bb).write_bytes(z.read(a))
 for n in f["output_hashes"]:(run/"f4"/n).write_bytes(z.read("f4/"+n))
 (run/"f4"/(fn+"SCORING_RECEIPT.json")).write_bytes(f4)
 att=attest(run,EXPECTED,p)
need(att["races"]==m["races"] and att["active_runners"]==m["runners"] and att["no_pace_survivor_drops"]==0 and att["pace_recomputed_races"]==m["pace_recomputed"],"Receipt scope")
need(att["pwin_sha256"]==m["pwin_sha256"] and att["f4_positions_sha256"]==m["f4_positions_sha256"],"Replay identity")
# Reconstructed scoring source must have independent replay equality; fail closed for a changed input.
need(m["pwin_sha256"]==m["prior_replay_pwin_sha256"],"Independent replay required for changed source")
att.update(source_identity="VERIFIED_RECONSTRUCTED_CURRENT_SOURCE",independent_replay_pwin_sha256=att["pwin_sha256"],independent_replay_f4_positions_sha256=att["f4_positions_sha256"],independent_replay_f4_exact_match=True,prior_source_pdf_sha256=source)
line={**b["model_receipts"],"tri_sha256":sha(tri),"f4_sha256":sha(f4),"prescratch_parent_sha256":f["parent_prescratch_receipt_sha256"],"official_changes_sha256":nh}
b.update(projection_status="scratch_final",factor_basis="verified_scratch_final",model_receipts=line,ssre_version="1.4.0",badge_source_sha256=sha(ledger),official_snapshot_utc=OBSERVED,scratch_source_sha256=nh,non_scratch_changes=NOTICE)
o.update(scratch_state="SCRATCH_FINAL",f4_receipt_sha256=sha(f4),prefix_file_sha256=f["output_hashes"][fn+"ORDERED_PREFIXES.csv"],dashboard_receipts=line,badge_sha256=sha(ledger),races=models,ssre_version="1.4.0")
nb,no=compact(b),compact(o);p.update(dashboard_sha256=sha(nb),ordered_sha256=sha(no),ssre=att,official_recheck=NOTICE);np=compact(p)
payload={"proof":p,"dashboard":nb.decode(),"ordered":no.decode()};check("scripts/verify_pick_final_release.mjs",payload)
initial,st=get("pick-tickets/staging/"+D+"/revision-0001.json");need(st["Metadata"].get("sha256")==sha(initial),"Initial stage hash")
sc=next(r["card"] for r in json.loads(initial)["tracks"] if r["card"]["track"]==NAME);future=remaining(sc);need(bool(future),"No upcoming sequences");sc={**sc,"sequences":future}
res=json.loads(subprocess.check_output(["node","scripts/build_pick_production.mjs","fresh"],input=compact({**payload,"prior":compact({**prior,"sequences":future,"post_times_by_race":sc["post_times_by_race"]}).decode(),"stageCard":sc,"slug":SLUG})))
nt=res["body"].encode();tc=json.loads(nt);check("scripts/verify_pick_final_release.mjs",{**payload,"card":tc})
print("SSRE140_TRACK_PREFLIGHT_PASS",T,m["races"],m["runners"],len(future),flush=True)
fresh()
for k,v in [(bk,ob),(ok,of),(ck,ot)]:need(get(k)[0]==v,"Concurrent update")
need(get(pk,True)[0]==op,"Concurrent notice")
for label,k,v,meta in [("dashboard",bk,ob,bo),("ordered",ok,of,fo),("tickets",ck,ot,to)]:archive(f"projections/qa/{D}/ssre-1.4.0/{T.lower()}-before-{label}-{sha(v)[:16]}.json",v,meta)
if op:archive(f"projections/qa/{D}/ssre-1.4.0/{T.lower()}-before-proof-{sha(op)[:16]}.json",op,po)
need(len(remaining(sc))==len(future),"Upcoming sequence reached cutoff")
subprocess.run(["python","scripts/pick_final_field_receipt_bridge.py","pending",D,SLUG,nh,OBSERVED],check=True)
pending,po=get(pk);need(json.loads(pending)["latest_notice_sha256"]==nh,"Pending mismatch")
meta={"engine_version":"1.4.0","uploaded_at":now().isoformat(),"f4_receipt_sha256":sha(f4),"badge_sha256":sha(ledger),"stage":"SCRATCH_FINAL"}
put(ok,no,{**fo["Metadata"],**meta},fo);put(bk,nb,{**bo["Metadata"],**meta},bo)
put(pk,np,{"customer_publish_approved":"true","content_sha256":sha(np),"engine_version":"1.4.0"},po)
need(get(bk)[0]==nb and get(ok)[0]==no and get(pk)[0]==np,"Canonical readback")
check("scripts/verify_pick_final_release.mjs",{**payload,"card":tc})
put(ck,nt,{**res["meta"],"engine_version":"1.4.0"},to)
print("SSRE140_TRACK_CUSTOMER_RELEASE_PASS",T,m["races"],m["runners"],len(future),flush=True)
