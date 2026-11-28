"""Owner-authorized Belmont SSRE 1.3.2 model revision with official rider assignments. Preserve already-started ticket sequences in immutable archive and publish remaining sequences only."""
import os,io,csv,json,copy,hashlib,zipfile,subprocess,tempfile,math
from pathlib import Path
from datetime import datetime,timezone
from zoneinfo import ZoneInfo
import boto3
from botocore.exceptions import ClientError
from ssre_release_attest import attest
from tri_f4_finish_order import expected_finish_positions,assign_display_ranks
D="2026-11-28";T="BEL";SLUG="belmont-park";NAME="Belmont Park"
BUCKET="rail-and-rye-private-cards"
OBSERVED="2026-11-28T16:57:00Z"
STAGE="projections/qa/2026-11-28/ssre-1.3.2/bel-final-92.zip"
PACKAGE_SHA="8983e809b11497d12d5a43ecfe940469c3c2da438455e21bb0aec04170fb31c5"
# Independently checked against original certified PDF, original card JSON
# (semantic equality), byte-identical direct/person evidence, and exact scratch set.
EXPECTED={"card.json":"83ab99405023b41c1d4d24e79e608bfc2739c9a5ab166f1cd497f148e82a0e44","direct.jsonl":"58942f9f9b8fd35a7c33e2de8b2852bd79eeab4177c863e3b32c72b92c96034d","state.json":"b8661bc126e026305da2db7810ebd5dbd1f64c689410a154edeca35500ccf36c","11282026TFUSBEL99.pdf":"b4e8b3be7b24d9bec0f2854c5563bca8b7775c97fd9d4ef8c586b21e8639ae87","people.jsonl":"91505ed76bdd3d0a892fef3578891804a1b2198d13f9e4aa931d93ff892d7304","scratches.json":"37ec676833f6f02586e15cf38fb42c91dc0c432f7b6fc8c556d74db1c8f78554"}
ORIGINAL_PDF="73e1353f58c09a32ab15a3fb11a9d6f240c62686fe06c76dd0dfc41911605ed0"
PRIOR_DERIVED="25307674a9ce0dbd038d80751e7e51850e60e698db57d59adc9dec273b9930ad" # Exact archived canonical scratch01 QA proof source hash
NOTICE={"url":"https://tr-cdn.nyra.com/direct/scratches/BELscratch.html","report_asof":"2026-11-28T10:44:41-05:00","retrieved_at":"2026-11-28T16:57:00Z","scratches":{"1":["2","5"],"2":["6"],"3":["2","7"],"4":["5","8"],"6":["2"],"8":["11"],"9":["3","10"]},"jockey_changes":{"2|5":"L. Machado","2|8":"R. Bowen","4|6":"R. Bowen"},"first_post":"11:40 AM","prior_field_basis":"Previously verified official fields retained. Current NYRA report confirms unchanged scratch set and three rider assignments. Original Timeform PDF retained; newly derived scoring copy removes outgoing rider ratings and records exact official replacement identities. Weight notices do not trigger separate scratch rerun."}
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
import base64,urllib.request
from nacl.public import SealedBox
from pick_private_score_bridge import private_key
existing,_=get(STAGE,True)
if existing is not None:
 blob=existing
else:
 try:
  url=SealedBox(private_key()).decrypt(base64.b64decode("TGvA83U/MO9GrGFPfoB7NRG/OrS9aT6Wcjq6eTvUwVusUmY55LY7VOltFQ9eC2YYBZU090HRm8cMhmsUr8qA1F5g8gbdRT88d0RbrFyscUHn2T2e7ajarYevLVnaxKdhomgx4kuCIEtSP8eUneNA99vK8KUBp+6MN8y3b8qTrB5P0F4NRBGY/SwB/924eW2f8g3pNXO/gYxtYNOx+GoAYvzuL/QbxHvQkz5/g9cFQsCrJPZAxHY+2aVtNIYkZ7b6oMMy1V9IdyWBJlz8EmVeo8UlbEy6vLzeXYHrm2zX2JIN3j/POLg391RakEC4FoclSRfX4ZvW79LcJUKgUtYjx+AmRfJK98EUo96KHMtLpZ1EesIT3jPfsZaJ6npvEzr7Kp4vcFowe0sjKDJp7cOkbXTHoSW9KccuPZTEwhxYSu/t0fnBVn2AEGzFvktTngUqnPOPcsSxN3nIk0lB30rdFRMx5cBRGMZ/tnGyNSICyWSyjGrzs7jxC34tgRVCY9N4/0TX6vhILr/ZNBhNsbeJlU16UPNjgh2iuVPH+naCqiOff71vXFbb1BBJWof5PAAmEqVkWqjcHow/qQjAcwM=",validate=True)).decode()
  with urllib.request.urlopen(url,timeout=45) as response:blob=response.read(850000)
 except Exception as e:raise RuntimeError("Private package retrieval failed: "+type(e).__name__) from None
need(sha(blob)==PACKAGE_SHA and len(blob)==782154,"Stage bytes")
existing,_=get(STAGE,True)
if existing is None:s.put_object(Bucket=BUCKET,Key=STAGE,Body=blob,ContentType="application/zip",CacheControl="private,no-store",Metadata={"content_sha256":PACKAGE_SHA,"customer_publish_approved":"false"},IfNoneMatch="*")
need(get(STAGE)[0]==blob,"Private stage readback")
z=zipfile.ZipFile(io.BytesIO(blob));need(z.testzip() is None,"Damaged package")
def readrows(raw):return list(csv.DictReader(io.StringIO(raw.decode("utf-8-sig"))))
prefix=f"out/{T}/";fn="TRI_F4_V2_20261128_SCRATCH_FINAL_"
tri=z.read(prefix+"receipt.json");f4=z.read(prefix+"f4/"+fn+"SCORING_RECEIPT.json")
f=json.loads(f4);tr=json.loads(tri)
need(sha(tri)=="d84dfd032c7be6ab412ab84fc98b4946c815c3cbf1b50d059efe385a0bc4f38a" and sha(f4)=="0922244266e172c561cf16267636adf2b053d1c7b86ecfb1150a1068e94a1e9e","Stage lineage")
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
need(p["latest_notice_sha256"]==snap["latest_notice"],"New notice")
need(all(r["source_sha256"] in (ORIGINAL_PDF,PRIOR_DERIVED) for r in p["races"]),"Prior official source PDF differs")
card=json.loads(z.read(f"inputs/{T}/card.json"))["rows"]; src={(int(x["race"]),x["program"]):x for x in card}
scr={(str(r["race_number"]),x["program"]) for r in p["races"] for x in r["official"] if x["status"]=="SCRATCHED"}
need(scr=={(n,k) for n,ks in NOTICE["scratches"].items() for k in ks},"Official scratch set changed")
changed=set()
for r in b["races"]:
 for e in r["entries"]:
  q=src[r["race_number"],e["program_number"]];key=f'{r["race_number"]}|{e["program_number"]}'
  need(q["horse"]==e["horse_name"] and q["trainer"]==e["trainer"],"Horse/trainer identity differs")
  if key in NOTICE["jockey_changes"]:
   need(q["jockey_person"]==NOTICE["jockey_changes"][key] and e["jockey"] in ("Not assigned","TBA",q["jockey_person"]),"Replacement mismatch");e["jockey"]=q["jockey_person"];changed.add(key)
  else:need(q["jockey_person"]==e["jockey"],"Unexpected jockey change")
need(changed==set(NOTICE["jockey_changes"]) and sum(len(r["entries"]) for r in b["races"])==92,"New connection/field count")
badge=z.read(prefix+"factor_ledger.csv");pace=z.read(prefix+"pace.json")
need(sha(badge)=="3074acea7a8bed972e535ec4dc5ee0063d69294cb7a52afb76ebd8a5f38b720b" and sha(pace)=="eee33f3d2825a1ebf6f8a38f832ef47b28a6b46da796df4bf9b417cdded1648b","Factor lineage")
badges={(int(x["Race"]),str(x["Program"]),x["Horse"].strip().casefold(),x["Factor"]):x["color"].lower() for x in readrows(badge)}
need(len(badges)==460 and set(badges.values())<= {"green","gray","red"},"Factor coverage")
for r in b["races"]:
 pm=json.loads(pace)[str(r["race_number"])];r.update(pace=pm["display_pace"].title(),pace_source_shape=pm["pace_shape"],pace_evaluator_evidence=pm)
 for e in r["entries"]:
  e["metrics"]=[{"label":f,"value":badges[(r["race_number"],e["program_number"],e["horse_name"].strip().casefold(),f)]} for f in ("Speed","Form","Class","Pace Fit","Surface / Distance")]
b["badge_source_sha256"]=sha(badge)
o["badge_sha256"]=sha(badge)
# Bind actual SSRE/F4 receipts, exact score and consumed matrix, active roster.
with tempfile.TemporaryDirectory() as td:
 run=Path(td);(run/"f4").mkdir()
 for srcname,dst in [("receipt.json","ssre_receipt.json"),("pwin.csv","pwin.csv"),("pwin.csv.consumed_79.csv","features.csv")]:
  (run/dst).write_bytes(z.read(prefix+srcname))
 for n in f["output_hashes"]:(run/"f4"/n).write_bytes(z.read(prefix+"f4/"+n))
 (run/"f4"/(fn+"SCORING_RECEIPT.json")).write_bytes(f4)
 att=attest(run,EXPECTED,p)
 need(att["races"]==10 and att["active_runners"]==92,"Attestation scope")
# Same verified current raw field and surface/connection state; existing factor badges describe raw field evidence, not SSRE PWIN. Preserve them independently; compare approved pace decisions.
need(att["pace_recomputed_races"]==[],"Unexpected pace change")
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
  others=[x for x in ps if x not in (ps[0],k)];i=others[0];w2[k]=pre[i,k]/pre[i,ps[0]];w3[k]=pre[i,others[1],k]/pre[i,others[1],ps[0]] if len(others)>1 else 1.
 for e in r["entries"]:
  k=e["program_number"];q=rr[k];need(q["horse_name"]==e["horse_name"],"Horse identity")
  win=100*p1[k];fair=1/p1[k]-1
  e.update(win_probability_exact=win,win_probability=round(win,1),fair_odds_net_to_1_exact=fair,fair_odds=f"{fair:.2f}/1",f4_probabilities={a:float(q[a] or 0) for a in keys})
 expected=expected_finish_positions(r["entries"],pre);assign_display_ranks(r["entries"],expected);r["entries"].sort(key=lambda e:e["rank"])
 models.append(dict(race_number=n,programs=ps,pwin=[p1[k] for k in ps],p2_weights=[w2[k] for k in ps],p3_weights=[w3[k] for k in ps]))
notice_hash=sha(compact(NOTICE))
line={**b["model_receipts"],"official_changes_sha256":notice_hash,"tri_sha256":sha(tri),"f4_sha256":sha(f4),"prescratch_parent_sha256":f["parent_prescratch_receipt_sha256"]}
b.update(model_receipts=line,ssre_version="1.3.2",ssre_migration_source=PACKAGE_SHA,official_snapshot_utc=OBSERVED,model_revision_after_first_post=True,prior_dashboard_sha256=sha(ob),official_jockey_changes=NOTICE["jockey_changes"])
o.update(f4_receipt_sha256=sha(f4),prefix_file_sha256=f["output_hashes"][fn+"ORDERED_PREFIXES.csv"],dashboard_receipts=line,races=models,ssre_version="1.3.2")
nb,no=compact(b),compact(o)
p.update(latest_notice_sha256=notice_hash,latest_notice_received_at=OBSERVED,official_changes_sha256=notice_hash,dashboard_sha256=sha(nb),ordered_sha256=sha(no),verified_at=now().isoformat(),ssre=att,official_recheck=NOTICE,prior_official_field_proof_sha256=sha(op))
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
def remaining(c):
 local=now().astimezone(ZoneInfo("America/New_York"));out=[]
 for seq in c["sequences"]:
  text=c["post_times_by_race"][str(seq["start_race"])].strip().upper().removesuffix(" ET")
  try:t=datetime.strptime(text,"%I:%M %p").time()
  except ValueError:t=datetime.strptime(text,"%H:%M").time()
  post=datetime.combine(local.date(),t,local.tzinfo)
  if (post-local).total_seconds()>300:out.append(seq)
 return out
orig_seq=len(prior["sequences"]);prior_next={**prior,"sequences":remaining(prior)};sc={**sc,"sequences":remaining(sc)}
need(len(prior_next["sequences"])>0,"No future sequences")
def before_post():need(len(remaining(prior_next))==len(prior_next["sequences"]),"A sequence reached cutoff")
before_post()
res=json.loads(check("scripts/build_pick_final_1128.mjs",{**payload,"prior":compact(prior_next).decode(),"stageCard":sc,"slug":SLUG}))
nt=res["body"].encode();tc=json.loads(nt);need(tc["revision"]==prior["revision"]+1 and len(tc["sequences"])==len(sc["sequences"]) and sha(nt)==res["meta"]["content_sha256"],"Ticket replacement identity")
check("scripts/verify_pick_final_release.mjs",{**payload,"card":tc})
print("SSRE_BEL_FULL_PREFLIGHT_PASS 10 races 92 runners",len(tc["sequences"]),"upcoming; archived started",orig_seq-len(tc["sequences"]),flush=True)
fresh()
for k,old in [(bk,ob),(ok,of),(pk,op),(ck,ot)]:need(get(k)[0]==old,"Concurrent change")
for label,k,old,meta in [("dashboard",bk,ob,bo),("ordered",ok,of,fo),("proof",pk,op,po),("tickets",ck,ot,to)]:archive(f"projections/qa/{D}/ssre-1.3.2/bel-before-{label}-{sha(old)[:16]}.json",old,meta)
# Conditional writes; preflight all outputs before customer mutations.
fresh();before_post()
for k,old in [(bk,ob),(ok,of),(pk,op),(ck,ot)]:need(get(k)[0]==old,"Concurrent change before publication")
subprocess.run(["python","scripts/pick_final_field_receipt_bridge.py","pending",D,SLUG,notice_hash,OBSERVED],check=True)
pend,po=get(pk);need(json.loads(pend)["latest_notice_sha256"]==notice_hash,"Pending notice differs")
meta={"engine_version":"1.3.2","uploaded_at":now().isoformat(),"f4_receipt_sha256":sha(f4)}
put(ok,no,{**fo["Metadata"],**meta},fo)
put(bk,nb,{**bo["Metadata"],**meta},bo)
put(pk,np,{"customer_publish_approved":"true","content_sha256":sha(np),"engine_version":"1.3.2"},po)
need(get(bk)[0]==nb and get(ok)[0]==no and get(pk)[0]==np,"Canonical readback")
fresh();before_post();need(get(ck)[0]==ot,"Concurrent ticket revision")
check("scripts/verify_pick_final_release.mjs",{**payload,"card":tc})
put(ck,nt,{**res["meta"],"engine_version":"1.3.2"},to)
need(get(ck)[0]==nt and get(bk)[0]==nb and get(ok)[0]==no and get(pk)[0]==np,"Complete release readback")
print("SSRE_BEL_CUSTOMER_RELEASE_PASS",len(tc["sequences"]),res["classes"],"revision",tc["revision"],flush=True)
