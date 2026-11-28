"""Owner-authorized SSRE 1.3.2 model-only replacement of existing verified Laurel Park November 28 field. Original source PDF and changed rider-only scoring inputs independently checked; direct latest changes report rechecked. No general gate change."""
import os,io,csv,json,copy,hashlib,zipfile,subprocess,tempfile,math
from pathlib import Path
from datetime import datetime,timezone
from zoneinfo import ZoneInfo
import boto3
from botocore.exceptions import ClientError
from ssre_release_attest import attest
from tri_f4_finish_order import expected_finish_positions,assign_display_ranks
D="2026-11-28";T="LRL";SLUG="laurel-park";NAME="Laurel Park"
BUCKET="rail-and-rye-private-cards"
OBSERVED="2026-11-28T16:48:25Z"
STAGE="projections/qa/2026-11-28/ssre-1.3.2/435-runner-reconciled.zip"
PACKAGE_SHA="507187f410a98d385b63d2211519cd7344f72e73b0ae6e06d8655d1576578344"
# Independently checked against original certified PDF, original card JSON
# (semantic equality), byte-identical direct/person evidence, and exact scratch set.
EXPECTED={"card.json":"19343090da4046602be79804af2f15f4026baea0d4b8488ab4199f95449512a9","direct.jsonl":"3fb4feb344ff7656a9380c945795dfb5d24d3ff18a11b815302fd06d4f281116","final.json":"6fca7216fd8e75573b5150e173b1c532e1b25d4dde915bbc2ec6df3d87c03fe5","11282026TFUSLRL99.pdf":"807f114aa3ad9cdb3fb440b4a7c03360833d2cd2f538d4e2074d7bc6eefc7e1e","people.jsonl":"122824f6a9d3c9733154ca92c8440c92f7ce812d6339d2ba2e6e4e7dd0d1a5c0","scratches.json":"a8be0e912782bf72cfdc388bb9ca66e8b40144d88d9be8c88bfc528021e11090"}
ORIGINAL_PDF="9b40e4e10f6b38585800d56ce4980a3eefb96e78a52f38a155a50db2e93dc644"
ALIASES={"Jose E. Vargas":"J. Vargas","Sheldon Russell":"S. Russell"}
NOTICE={"url":"https://tvg.equibase.com/static/latechanges/html/latechangesLRL-USA.html","report_asof":"2026-11-28T11:25:00-05:00","retrieved_at":"2026-11-28T16:48:25Z","scratches":{"1":["4","10","14","15"],"2":["1"],"3":["5","7","9"],"4":["6"],"5":["5"],"6":["1","1A","5","7","13","14","15"],"8":["10"]},"first_post":"12:00 PM","prior_field_basis":"Exact existing official entry proof retained; official changes report rechecked, not an independent new entry list.","surface":"All dirt, Fast; R6 1 mile","jockey_changes":[[1,"1","Jose E. Vargas"],[6,"12","Sheldon Russell"]],"weight_notices":[[1,"1",124],[4,"1",118],[4,"2",110],[4,"8",117]],"weight_basis":"No carried-weight or apprentice-type feature in frozen 79-feature matrix; preserve as official notice metadata, not a model input."}
def need(x,m):
 if not x:raise RuntimeError(m)
def sha(b):return hashlib.sha256(b).hexdigest()
def compact(x):return json.dumps(x,separators=(",",":"),ensure_ascii=False,allow_nan=False).encode()
def now():return datetime.now(timezone.utc)
def stamp(s):return datetime.fromisoformat(s.replace("Z","+00:00"))
def fresh():need(0<=(now()-stamp(OBSERVED)).total_seconds()<25*60 and now().astimezone(ZoneInfo("America/New_York")).date().isoformat()==D,"Official recheck expired")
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
blob,_=get(STAGE);need(sha(blob)==PACKAGE_SHA,"Stage bytes")
z=zipfile.ZipFile(io.BytesIO(blob));manifest=json.loads(z.read("manifest.json"));row=next(x for x in manifest["tracks"] if x["track"]==T)
need(row["runners"]==76 and row["races"]==9,"Stage scope")
def readrows(raw):return list(csv.DictReader(io.StringIO(raw.decode("utf-8-sig"))))
prefix=f"out/{T}/";fn="TRI_F4_V2_20261128_SCRATCH_FINAL_"
tri=z.read(prefix+"receipt.json");f4=z.read(prefix+"f4/"+fn+"SCORING_RECEIPT.json")
f=json.loads(f4);tr=json.loads(tri)
need(sha(tri)==row["receipt_sha256"] and sha(f4)==row["f4_sha256"],"Stage lineage")
# Byte-check all packaged sidecars against independently established manifest.
for n,h in EXPECTED.items():
 if not n.endswith(".pdf"):need(sha(z.read(f"inputs/{T}/{n}"))==h,"Source sidecar differs")
bk=f"projections/dashboard/{D}/{SLUG}.json";ok=f"projections/f4-ordered/{D}/{SLUG}.json";pk=f"projections/qa/{D}/final-fields/{SLUG}.json";ck=f"racing-intelligence/product-tabs/pick-tickets/{D}/{SLUG}.json"
ob,bo=get(bk);of,fo=get(ok);op,po=get(pk);ot,to=get(ck)
b=json.loads(ob);o=json.loads(of);p=json.loads(op);prior=json.loads(ot)
stage_receipt,_=get("projections/qa/2026-11-28/ssre-1.3.2/435-runner-stage-receipt.json")
snap=json.loads(stage_receipt)["current_fields"][T]
need(sha(ob)==snap["dashboard"] and sha(of)==snap["ordered"] and sha(op)==snap["field_proof"],"Newer canonical revision exists")
need(p["status"]=="VERIFIED_FINAL_FIELD" and p["unresolved_fields"]==0 and po["Metadata"].get("customer_publish_approved")=="true","Prior field not approved")
need(p["latest_notice_sha256"]=="fde649b721660b64038748d4356d05c4434538f456875ff5252d0b40d3485fd3","New notice")
need({str(r["race_number"]):sorted(x["program"] for x in r["official"] if x["status"]=="SCRATCHED") for r in p["races"] if any(x["status"]=="SCRATCHED" for x in r["official"])}=={k:sorted(v) for k,v in NOTICE["scratches"].items()},"Latest official scratch set differs")
need(all(r["source_sha256"]==ORIGINAL_PDF for r in p["races"]),"Prior official source PDF differs")
card=json.loads(z.read(f"inputs/{T}/card.json"))["rows"]; src={(int(x["race"]),x["program"]):x for x in card}
for r in b["races"]:
 for e in r["entries"]:
  q=src[r["race_number"],e["program_number"]]
  need(q["horse"]==e["horse_name"] and ALIASES.get(q["jockey_person"],q["jockey_person"])==e["jockey"] and q["trainer"]==e["trainer"],"Current connection identity differs")
# Bind actual SSRE/F4 receipts, exact score and consumed matrix, active roster.
with tempfile.TemporaryDirectory() as td:
 run=Path(td);(run/"f4").mkdir()
 for srcname,dst in [("receipt.json","ssre_receipt.json"),("pwin.csv","pwin.csv"),("pwin.csv.consumed_79.csv","features.csv")]:
  (run/dst).write_bytes(z.read(prefix+srcname))
 for n in f["output_hashes"]:(run/"f4"/n).write_bytes(z.read(prefix+"f4/"+n))
 (run/"f4"/(fn+"SCORING_RECEIPT.json")).write_bytes(f4)
 att=attest(run,EXPECTED,p)
 need(att["races"]==9 and att["active_runners"]==76,"Attestation scope")
# Same verified current raw field and surface/connection state; existing factor badges describe raw field evidence, not SSRE PWIN. Preserve them independently; compare approved pace decisions.
need(sorted(att["pace_recomputed_races"])==sorted(["20261128|LRL|3","20261128|LRL|6"]),"Unexpected pace change")
pos=readrows(z.read(prefix+"f4/"+fn+"RUNNER_POSITIONS.csv"))
prs=readrows(z.read(prefix+"f4/"+fn+"ORDERED_PREFIXES.csv"))
keys=["exact_p1","exact_p2","exact_p3","exact_p4","exact_p5","p6_plus","top2","top3","top4","top5"]
models=[]
for r in b["races"]:
 n=r["race_number"];key=f"20261128|{T}|{n}"
 rr={q["program"]:q for q in pos if q["race_key"]==key};ps=list(rr);pre={tuple(q["programs"].split("-")):float(q["probability"]) for q in prs if q["race_key"]==key}
 need(set(ps)=={x["program_number"] for x in r["entries"]},"Field mismatch")
 p1={k:float(v["exact_p1"]) for k,v in rr.items()};w2={ps[0]:1.};w3={ps[0]:1.}
 for k in ps[1:]:
  i,j=[x for x in ps if x not in (ps[0],k)][:2];w2[k]=pre[i,k]/pre[i,ps[0]];w3[k]=pre[i,j,k]/pre[i,j,ps[0]]
 for e in r["entries"]:
  k=e["program_number"];q=rr[k];need(q["horse_name"]==e["horse_name"],"Horse identity")
  win=100*p1[k];fair=1/p1[k]-1
  e.update(win_probability_exact=win,win_probability=round(win,1),fair_odds_net_to_1_exact=fair,fair_odds=f"{fair:.2f}/1",f4_probabilities={a:float(q[a] or 0) for a in keys})
 expected=expected_finish_positions(r["entries"],pre);assign_display_ranks(r["entries"],expected);r["entries"].sort(key=lambda e:e["rank"])
 models.append(dict(race_number=n,programs=ps,pwin=[p1[k] for k in ps],p2_weights=[w2[k] for k in ps],p3_weights=[w3[k] for k in ps]))
line={**b["model_receipts"],"tri_sha256":sha(tri),"f4_sha256":sha(f4),"prescratch_parent_sha256":f["parent_prescratch_receipt_sha256"]}
b.update(model_receipts=line,ssre_version="1.3.2",ssre_migration_source=PACKAGE_SHA,official_snapshot_utc=OBSERVED)
o.update(f4_receipt_sha256=sha(f4),prefix_file_sha256=f["output_hashes"][fn+"ORDERED_PREFIXES.csv"],dashboard_receipts=line,races=models,ssre_version="1.3.2")
nb,no=compact(b),compact(o)
p.update(dashboard_sha256=sha(nb),ordered_sha256=sha(no),verified_at=now().isoformat(),ssre=att,official_recheck=NOTICE,prior_official_field_proof_sha256=sha(op))
for r in p["races"]:
 r["prior_official_evidence_sha256"]=r["official_evidence_sha256"]
 r["official_evidence_sha256"]=sha(compact({"prior_evidence":r["prior_official_evidence_sha256"],"race":r["race_number"],"recheck":NOTICE}))
 r["official_retrieved_at"]=OBSERVED
 r["official_url"]=NOTICE["url"]
np=compact(p)
payload={"proof":p,"dashboard":nb.decode(),"ordered":no.decode()}
check("scripts/verify_pick_final_release.mjs",payload)
initial,_=get("pick-tickets/staging/"+D+"/revision-0001.json")
need(sha(initial)=="5fa5be231f630ebeee4eb7c92ebd036aa600c0d85ba4b6e1f61aac2668f3116d","Initial stage integrity")
sc=next(r["card"] for r in json.loads(initial)["tracks"] if r["card"]["track"]==NAME)
need(prior["date"]==D and prior["track"]==NAME and sha(ot)==to["Metadata"].get("content_sha256") and to["Metadata"].get("customer_publish_approved")=="true","Existing customer edition")
def before_post():
 local=now().astimezone(ZoneInfo("America/New_York"));post=datetime.combine(local.date(),datetime.strptime("12:00 PM","%I:%M %p").time(),local.tzinfo)
 need((post-local).total_seconds()>300,"First post cutoff")
before_post()
res=json.loads(check("scripts/build_pick_final_1128.mjs",{**payload,"prior":ot.decode(),"stageCard":sc,"slug":SLUG}))
nt=res["body"].encode();tc=json.loads(nt);need(tc["revision"]==prior["revision"]+1 and len(tc["sequences"])==len(sc["sequences"]) and sha(nt)==res["meta"]["content_sha256"],"Ticket replacement identity")
check("scripts/verify_pick_final_release.mjs",{**payload,"card":tc})
print("SSRE_LRL_FULL_PREFLIGHT_PASS 9 races 76 runners",flush=True)
fresh()
for k,old in [(bk,ob),(ok,of),(pk,op),(ck,ot)]:need(get(k)[0]==old,"Concurrent change")
for label,k,old,meta in [("dashboard",bk,ob,bo),("ordered",ok,of,fo),("proof",pk,op,po),("tickets",ck,ot,to)]:archive(f"projections/qa/{D}/ssre-1.3.2/lrl-before-{label}-{sha(old)[:16]}.json",old,meta)
# Conditional writes; preflight all outputs before customer mutations.
fresh();before_post()
for k,old in [(bk,ob),(ok,of),(pk,op),(ck,ot)]:need(get(k)[0]==old,"Concurrent change before publication")
meta={"engine_version":"1.3.2","uploaded_at":now().isoformat(),"f4_receipt_sha256":sha(f4)}
put(ok,no,{**fo["Metadata"],**meta},fo)
put(bk,nb,{**bo["Metadata"],**meta},bo)
put(pk,np,{"customer_publish_approved":"true","content_sha256":sha(np),"engine_version":"1.3.2"},po)
need(get(bk)[0]==nb and get(ok)[0]==no and get(pk)[0]==np,"Canonical readback")
fresh();need(get(ck)[0]==ot,"Concurrent ticket revision")
check("scripts/verify_pick_final_release.mjs",{**payload,"card":tc})
put(ck,nt,{**res["meta"],"engine_version":"1.3.2"},to)
need(get(ck)[0]==nt and get(bk)[0]==nb and get(ok)[0]==no and get(pk)[0]==np,"Complete release readback")
print("SSRE_LRL_CUSTOMER_RELEASE_PASS",len(tc["sequences"]),res["classes"],"revision",tc["revision"],flush=True)
