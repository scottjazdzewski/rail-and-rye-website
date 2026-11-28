"""Release owner-authorized SSRE 1.4.0 Charles Town replacement from verified current field; archive prior edition and require full new utility gate."""
import os,io,csv,json,copy,hashlib,zipfile,subprocess,tempfile,math
from pathlib import Path
from datetime import datetime,timezone
from zoneinfo import ZoneInfo
import boto3
from botocore.exceptions import ClientError
from ssre_release_attest import attest
from tri_f4_finish_order import expected_finish_positions,assign_display_ranks
D="2026-11-28";T="CT";SLUG="charles-town";NAME="Charles Town"
BUCKET="rail-and-rye-private-cards"
OBSERVED="2026-11-28T17:49:00Z"
STAGE="projections/qa/2026-11-28/ssre-1.4.0/verified-nine-track-ssre140.zip"
PACKAGE_SHA="3d1718e50e67c7cfc07e0c85c0cf5e213a81b5c27f7c49ad75313001e1f6672b"
# Independently checked against original certified PDF, original card JSON
# (semantic equality), byte-identical direct/person evidence, and exact scratch set.
EXPECTED={"card.json":"07d43ec863dd28d1da223cba56cf7a580388cf14c7fb676c87d1b616e4b718f9","direct.jsonl":"c0e8e6ac10352c1c28230a235e8d44f67f1c590697cffda29dd095aed61ff7bb","final.json":"44136fa355b3678a1146ad16f7e8649e94fb4fc21fe77e8310c060f61caaff8a","11282026TFUSCT99.pdf":"e459dbc3bf9ca588efcee8d4753f0978f46a7f58d132d896253931e8cd40f8f3","people.jsonl":"cb83c4e2d8188e20ccb7963cea0f200306c53098aaaab244401c1ea4fc0d1700","scratches.json":"42af1834e4b5115963dceccc75a4347e5c912ecf0d618d8ba2671a3d8c24d37c"}
NOTICE={"url":"https://tvg.equibase.com/static/latechanges/html/latechangesCT-USA.html","report_asof":"2026-11-28T10:43:00-05:00","retrieved_at":OBSERVED,"scratches":{"5":["4"],"6":["6","8"],"8":["6","9","12","13","14"]},"jockey_changes":[],"gelding_notices":{"1":["2"],"7":["1"]},"first_post":"19:00 ET","drawin":"Race 8 #11 retained per previous owner-authorized rule-derived activation; no additional withdrawal reported; prior official entry proof retained, not independently refreshed."}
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
# Download the authorized private Drive package through the existing sealed transfer lane.
import base64,urllib.request
from nacl.public import SealedBox
from pick_private_score_bridge import private_key
try:
 url=SealedBox(private_key()).decrypt(base64.b64decode("ZbNcjItNspoU3hizQ9h5he7MDraFtfd2RzvRyvCe2CTNFMdT1pDW+xYQcDGd1Yr4EMM8nqrLnYL1eEeduumLCzjeuK49gg5Rcv2OfmkkEq0u8r0MPss4e+q1S6HPgAhpZ5zVIPyDWSBEtMchQ4M1QFW76injPlNE3R7G8serxPF5hItlQvlTpxbGFProdhHeA7BnSzyrffxDQ7Xr8HerF695gZ7mD9l+KhUgcQhkfMZplZfR/9b4E2NxS/Ynbip92w4zWW41QgKKikXf0PXV3e9pDRYkT/T1hTSZEJnSki0z2Y1/oVQRtr7sbwB0jnlaQPxrkYK3Y0r7PhlqHb6y9CyW4MUuD26XBkn6Babm04xrd1LxeaOnj2ZQ4B/yiW1FfDukC01L8yKwkYVbBoXwPxg22W9S9YBFeLdhFVFn5g64J3nNnYNw+/gFShIRTX92eMEOZpbxTd7JCTZMts42JuKaG/bTAk0vCcBu3NjYbbPLsolal24DLTOr8FobmOPRv2VgmdtnPPj/ivewOcZo8kZGeDyDKfPu/X0MJjNo7SSqNgIbQf7stN+d3tCk6MAtzy6m4nsQdzMUT0fDs40ZOZ5E1ts=",validate=True)).decode()
 with urllib.request.urlopen(url,timeout=60) as response:blob=response.read(12000000)
except Exception as e:raise RuntimeError("Private package retrieval failed: "+type(e).__name__) from None
need(len(blob)==11226665 and sha(blob)==PACKAGE_SHA,"Archive bytes")
# Do not put raw source or feature matrices into R2; retain the Drive archive and compact receipts only.

z=zipfile.ZipFile(io.BytesIO(blob));manifest=json.loads(z.read("manifest.json"));row=next(x for x in manifest["tracks"] if x["track"]==T)
need(row["runners"]==59 and row["races"]==8,"Stage scope")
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
need(p["dashboard_sha256"]==sha(ob) and p["ordered_sha256"]==sha(of),"Current approved field bytes changed")
need(p["status"]=="VERIFIED_FINAL_FIELD" and p["unresolved_fields"]==0 and po["Metadata"].get("customer_publish_approved")=="true","Prior field not approved")
need(p["latest_notice_sha256"]=="8214a197139bcb6ebe54ab7cc1eda8d432f2a7f5ef6cd7a45bebb66116849af3","New notice")
need({str(r["race_number"]):sorted(x["program"] for x in r["official"] if x["status"]=="SCRATCHED") for r in p["races"] if any(x["status"]=="SCRATCHED" for x in r["official"])}=={k:sorted(v) for k,v in NOTICE["scratches"].items()},"Latest official scratch set differs")
need(all(r["source_sha256"]==EXPECTED["11282026TFUSCT99.pdf"] for r in p["races"]),"Prior official source PDF differs")
card=json.loads(z.read(f"inputs/{T}/card.json"))["rows"]; src={(int(x["race"]),x["program"]):x for x in card}
for r in b["races"]:
 for e in r["entries"]:
  q=src[r["race_number"],e["program_number"]]
  need(q["horse"]==e["horse_name"] and q["jockey_person"]==e["jockey"] and q["trainer"]==e["trainer"],"Current connection identity differs")
# Bind actual SSRE/F4 receipts, exact score and consumed matrix, active roster.
with tempfile.TemporaryDirectory() as td:
 run=Path(td);(run/"f4").mkdir()
 for srcname,dst in [("receipt.json","ssre_receipt.json"),("pwin.csv","pwin.csv"),("pwin.csv.consumed_79.csv","features.csv")]:
  (run/dst).write_bytes(z.read(prefix+srcname))
 for n in f["output_hashes"]:(run/"f4"/n).write_bytes(z.read(prefix+"f4/"+n))
 (run/"f4"/(fn+"SCORING_RECEIPT.json")).write_bytes(f4)
 att=attest(run,EXPECTED,p)
 need(att["races"]==8 and att["active_runners"]==59,"Attestation scope")
# Preserve existing independently certified factor and pace display data: CT
# official state and field unchanged, no approved pace-feature recomputation.
need(att["pace_recomputed_races"]==[] and att["no_pace_survivor_drops"]==0,"Unexpected pace change or survivor PWIN drop")
pos=readrows(z.read(prefix+"f4/"+fn+"RUNNER_POSITIONS.csv"))
prs=readrows(z.read(prefix+"f4/"+fn+"ORDERED_PREFIXES.csv"))
keys=["exact_p1","exact_p2","exact_p3","exact_p4","exact_p5","p6_plus","top2","top3","top4","top5"]
models=[]
for r in b["races"]:
 n=r["race_number"];key=f"20261128|CT|{n}"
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
b.update(model_receipts=line,ssre_version="1.4.0",ssre_migration_source=PACKAGE_SHA,official_snapshot_utc=OBSERVED)
o.update(f4_receipt_sha256=sha(f4),prefix_file_sha256=f["output_hashes"][fn+"ORDERED_PREFIXES.csv"],dashboard_receipts=line,races=models,ssre_version="1.4.0")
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
need(now().astimezone(ZoneInfo("America/New_York")).hour<18,"CT cutoff")
# The new date-independent builder uses the immutable wager menu; fresh mode rebuilds all upcoming legs.
result=subprocess.run(["node","scripts/build_pick_production.mjs","fresh"],input=compact({**payload,"prior":compact({**prior,"sequences":sc["sequences"],"post_times_by_race":sc["post_times_by_race"]}).decode(),"stageCard":sc,"slug":SLUG}),capture_output=True)
need(result.returncode==0,"Canonical ticket builder held: "+result.stderr.decode(errors="replace")[-500:])
res=json.loads(result.stdout)
nt=res["body"].encode();tc=json.loads(nt);need(tc["revision"]==prior["revision"]+1 and len(tc["sequences"])==11 and sha(nt)==res["meta"]["content_sha256"],"Ticket replacement identity")
check("scripts/verify_pick_final_release.mjs",{**payload,"card":tc})
print("SSRE140_CT_FULL_PREFLIGHT_PASS 8 races 59 runners 11 tickets",flush=True)
fresh()
for k,old in [(bk,ob),(ok,of),(pk,op),(ck,ot)]:need(get(k)[0]==old,"Concurrent change")
for label,k,old,meta in [("dashboard",bk,ob,bo),("ordered",ok,of,fo),("proof",pk,op,po),("tickets",ck,ot,to)]:archive(f"projections/qa/{D}/ssre-1.4.0/ct-before-{label}-{sha(old)[:16]}.json",old,meta)
# Conditional writes; preflight all outputs before customer mutations.
fresh()
for k,old in [(bk,ob),(ok,of),(pk,op),(ck,ot)]:need(get(k)[0]==old,"Concurrent change before publication")
meta={"engine_version":"1.4.0","uploaded_at":now().isoformat(),"f4_receipt_sha256":sha(f4)}
put(ok,no,{**fo["Metadata"],**meta},fo)
put(bk,nb,{**bo["Metadata"],**meta},bo)
put(pk,np,{"customer_publish_approved":"true","content_sha256":sha(np),"engine_version":"1.4.0"},po)
need(get(bk)[0]==nb and get(ok)[0]==no and get(pk)[0]==np,"Canonical readback")
fresh();need(get(ck)[0]==ot,"Concurrent ticket revision")
check("scripts/verify_pick_final_release.mjs",{**payload,"card":tc})
put(ck,nt,{**res["meta"],"engine_version":"1.4.0"},to)
need(get(ck)[0]==nt and get(bk)[0]==nb and get(ok)[0]==no and get(pk)[0]==np,"Complete release readback")
print("SSRE140_CT_CUSTOMER_RELEASE_PASS",len(tc["sequences"]),res["classes"],"revision",tc["revision"],flush=True)
