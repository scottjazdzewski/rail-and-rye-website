"""Owner-authorized Tampa Bay SSRE 1.3.2 release with five additional official withdrawals; exact current scores, F4 and five factors."""
import os,io,csv,json,copy,hashlib,zipfile,subprocess,tempfile,math
from pathlib import Path
from datetime import datetime,timezone
from zoneinfo import ZoneInfo
import boto3
from botocore.exceptions import ClientError
from ssre_release_attest import attest
from tri_f4_finish_order import expected_finish_positions,assign_display_ranks
D="2026-11-28";T="TAM";SLUG="tampa-bay-downs";NAME="Tampa Bay Downs"
BUCKET="rail-and-rye-private-cards"
OBSERVED="2026-11-28T16:48:25Z"
STAGE="projections/qa/2026-11-28/ssre-1.3.2/tam-final-62.zip"
PACKAGE_SHA="ba1a6cabe738cf13a595bac2c7f6b50b9c690318ed22d0d5e67291029491a13b"
# Independently checked against original certified PDF, original card JSON
# (semantic equality), byte-identical direct/person evidence, and exact scratch set.
EXPECTED={"card.json":"392801e9dab826878d1747cd27524ef9765fd5abb84cc30ba34187ca7cc4ab44","direct.jsonl":"cc9345b8bdf2da4a7fa16b0257921d982278d6ce8e6311accb5afdb7fc838e66","final.json":"771b21909230714da29d9dd1fa86a3739e1ec146f31e810c1071a94bcd3adfc2","11282026TFUSTAM99.pdf":"f0569826757e69aa9fbd812645e1d891fe018369679f6b7e062754191ef554bb","people.jsonl":"8d0403262a64a172688bd40bd8ffa382b5ff08bc9c922d2f116f6788ade0c6e1","scratches.json":"7975d34650af8c59d4714f858c5c1e1384a3605a6a19954ffb1fcfbb86303299"}
ORIGINAL_PDF=EXPECTED["11282026TFUSTAM99.pdf"]
ALIASES={}
NOTICE={"url":"https://tvg.equibase.com/static/latechanges/html/latechangesTAM-USA.html","report_asof":"2026-11-28T10:37:00-05:00","retrieved_at":"2026-11-28T16:48:25Z","scratches":{"4":["1"],"5":["2","4","5"],"7":["9"],"8":["1","7"],"9":["1","6","11"]},"first_post":"12:15 PM","prior_field_basis":"Previously verified official entries retained; latest changes report adds five withdrawals. All other official dispositions retained."}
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
try:
 url=SealedBox(private_key()).decrypt(base64.b64decode("13QlPLwb4ceAtvwgedW4Vx0AMSrTqA0pJ5WfptHjkg8Bu/4pBT9EE2oczMd+X1qLdqfzVSkdY3PJH0EbQKZYZ6w6z8ZPViU59DhTqhJn+xfuB1e0TxFjzjd40CjpaWHReYwoOnqKhzgP87wO9uBGJ6opkIGk+LllgAxKw/p/rDTEbFv1Mp+WWHfjVcQIku5A7vT6pUhxPCq51ZMMI63I4wShmKsjZQ/7GPda4OfLGx8RFBc32/2/nUPQQvrP5RlchmdT3+5grPvSLazbX+q7Rhl3d/aemJkZoAUXoP2YZqHBbm7wXlbdpU0IEpqOL55KHNvEKKSXhCKfllBUqG/e22Y9Rqu3Wfdto/paUONDOuiADBTdKeHEMGGpHpTxn8CjXU1FXzgdj2bqNOcGaJaaRtnY2NDJoQQ7JIwsPeBJfaddC1ag/lP3MCwmu6Fi9ooUehON7xp6cjpKUlc7rX7iXvuFbGj/Ux3qbBCKJrc8AmbVMM0nc9i6JFMhYVOdyUjEgTYWCTJ3KwUjN90GSeOuPwpPP2XOolPTBxz+JIerFcHaZpj9lRaOLTxBNwNSt0hJsovJRd6MAapVJmVEFBk=",validate=True)).decode()
 with urllib.request.urlopen(url,timeout=45) as response:blob=response.read(400000)
except Exception as e:raise RuntimeError("Private package retrieval failed: "+type(e).__name__) from None
need(sha(blob)==PACKAGE_SHA and len(blob)==328751,"Stage bytes")
existing,_=get(STAGE,True)
if existing is None:s.put_object(Bucket=BUCKET,Key=STAGE,Body=blob,ContentType="application/zip",CacheControl="private,no-store",Metadata={"content_sha256":PACKAGE_SHA,"customer_publish_approved":"false"},IfNoneMatch="*")
need(get(STAGE)[0]==blob,"Private stage readback")
z=zipfile.ZipFile(io.BytesIO(blob));need(z.testzip() is None,"Damaged package")
def readrows(raw):return list(csv.DictReader(io.StringIO(raw.decode("utf-8-sig"))))
prefix=f"out/{T}/";fn="TRI_F4_V2_20261128_SCRATCH_FINAL_"
tri=z.read(prefix+"receipt.json");f4=z.read(prefix+"f4/"+fn+"SCORING_RECEIPT.json")
f=json.loads(f4);tr=json.loads(tri)
need(sha(tri)=="cfcb232588c794f0e1ef1198377e5069980d88d478b614e8d7ed8ed9c2890670" and sha(f4)=="15d19bfd8d22f44a3dc92e7f37733c51663cd13f28ee969c999fb8332c10008a","Stage lineage")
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
need(all(r["source_sha256"]==ORIGINAL_PDF for r in p["races"]),"Prior official source PDF differs")
card=json.loads(z.read(f"inputs/{T}/card.json"))["rows"]; src={(int(x["race"]),x["program"]):x for x in card}
for r in b["races"]:
 for e in r["entries"]:
  q=src[r["race_number"],e["program_number"]]
  need(q["horse"]==e["horse_name"] and ALIASES.get(q["jockey_person"],q["jockey_person"])==e["jockey"] and q["trainer"]==e["trainer"],"Current connection identity differs")
# Retain prior complete official dispositions; apply precisely the new five scratches.
old_scr={("4","1"),("5","2"),("7","9"),("8","7"),("9","11")}
new_scr={(n,k) for n,ks in NOTICE["scratches"].items() for k in ks}
need({(str(r["race_number"]),x["program"]) for r in p["races"] for x in r["official"] if x["status"]=="SCRATCHED"}==old_scr,"Old scratch set changed")
changed=set()
for r in p["races"]:
 for x in r["official"]:
  k=(str(r["race_number"]),x["program"])
  if k in new_scr-old_scr:
   need(x["status"]=="ACTIVE","New scratch was not active");x["status"]="SCRATCHED";changed.add(k)
need(changed==new_scr-old_scr,"Unmatched new scratches")
for r in b["races"]:
 n=str(r["race_number"]);removed=[x for x in r["entries"] if (n,x["program_number"]) in changed]
 r["entries"]=[x for x in r["entries"] if (n,x["program_number"]) not in changed]
 r["scratches"] += [{"program_number":x["program_number"],"horse_name":x["horse_name"]} for x in removed]
 r["scratch_count"]=len(r["scratches"])
 if "field_size" in r:r["field_size"]=len(r["entries"])
need(sum(len(r["entries"]) for r in b["races"])==62,"Updated active count")
badge=z.read(prefix+"badge_ledger.json");pace=z.read(prefix+"pace.json")
need(sha(badge)=="42bd23cc2ae6c53d05a65cec28a34183e358b938bb79e8e8141f38afc3649287" and sha(pace)=="74ca2b0d1d9a0e1e98bf290796838051f4808a20c142bf60af7c0d6410244d39","Badge lineage")
badges={(int(x["Race"]),str(x["Program"]),x["Horse"].strip().casefold(),x["Factor"]):x["color"].lower() for x in json.loads(badge)}
need(len(badges)==310 and set(badges.values())<= {"green","gray","red"},"Badge coverage")
for r in b["races"]:
 r["pace"]=json.loads(pace)[str(r["race_number"])].title()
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
 need(att["races"]==9 and att["active_runners"]==62,"Attestation scope")
# Same verified current raw field and surface/connection state; existing factor badges describe raw field evidence, not SSRE PWIN. Preserve them independently; compare approved pace decisions.
need(sorted(att["pace_recomputed_races"])==["20261128|TAM|9"],"Unexpected pace change")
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
b.update(model_receipts=line,ssre_version="1.3.2",ssre_migration_source=PACKAGE_SHA,official_snapshot_utc=OBSERVED)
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
def before_post():
 local=now().astimezone(ZoneInfo("America/New_York"));post=datetime.combine(local.date(),datetime.strptime("12:15 PM","%I:%M %p").time(),local.tzinfo)
 need((post-local).total_seconds()>300,"First post cutoff")
before_post()
res=json.loads(check("scripts/build_pick_final_1128.mjs",{**payload,"prior":ot.decode(),"stageCard":sc,"slug":SLUG}))
nt=res["body"].encode();tc=json.loads(nt);need(tc["revision"]==prior["revision"]+1 and len(tc["sequences"])==len(sc["sequences"]) and sha(nt)==res["meta"]["content_sha256"],"Ticket replacement identity")
check("scripts/verify_pick_final_release.mjs",{**payload,"card":tc})
print("SSRE_TAM_FULL_PREFLIGHT_PASS 9 races 62 runners",flush=True)
fresh()
for k,old in [(bk,ob),(ok,of),(pk,op),(ck,ot)]:need(get(k)[0]==old,"Concurrent change")
for label,k,old,meta in [("dashboard",bk,ob,bo),("ordered",ok,of,fo),("proof",pk,op,po),("tickets",ck,ot,to)]:archive(f"projections/qa/{D}/ssre-1.3.2/tam-before-{label}-{sha(old)[:16]}.json",old,meta)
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
fresh();need(get(ck)[0]==ot,"Concurrent ticket revision")
check("scripts/verify_pick_final_release.mjs",{**payload,"card":tc})
put(ck,nt,{**res["meta"],"engine_version":"1.3.2"},to)
need(get(ck)[0]==nt and get(bk)[0]==nb and get(ok)[0]==no and get(pk)[0]==np,"Complete release readback")
print("SSRE_TAM_CUSTOMER_RELEASE_PASS",len(tc["sequences"]),res["classes"],"revision",tc["revision"],flush=True)
