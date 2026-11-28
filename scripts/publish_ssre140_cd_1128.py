import os,io,csv,json,copy,hashlib,zipfile,subprocess,tempfile,math
from pathlib import Path
from datetime import datetime,timezone
from zoneinfo import ZoneInfo
import boto3
from botocore.exceptions import ClientError
from ssre_release_attest import attest
from tri_f4_finish_order import expected_finish_positions,assign_display_ranks
D="2026-11-28";T="CD";SLUG="churchill-downs";NAME="Churchill Downs"
BUCKET="rail-and-rye-private-cards"
OBSERVED="2026-11-28T17:53:00Z"
STAGE="private Drive archive"
PACKAGE_SHA="f2c16919a626fa2b88850773da0f131d812c86e89bc6767fed5cb8c2bcd1b0f1"
# Independently checked against original certified PDF, original card JSON
# (semantic equality), byte-identical direct/person evidence, and exact scratch set.
EXPECTED={"card.json":"521fc8286392e8cb64f265db9472df507d8d4e6ae8fcb601dc1827c2d9ee75da","direct.jsonl":"bac3a8ce926a43f3b53cd99d0c293590816fd5f95624c9b0211d0400bad41439","final.json":"42b2f8c5c2c94da025084c017efb24380c69b6ab05566475e828b85584f72834","11282026TFUSCD99.pdf":"3a5ebb6d5106a99e11bd75c0af9d5f36bb2af1e3fcc898d82b93a6b1ee19c0c3","people.jsonl":"d4cbc4c01ef3d9cc69d2ec9ec236e0629f98b5f70bc3c879537c7a7a261d133f","scratches.json":"4460c58626422145f2468d563dac5390e8d41ed85ba03616e630e73834a4eb03"}
NOTICE={"url":"https://www.equibase.com/static/latechanges/html/latechangesCD-USA.html","report_asof":"2026-11-28T11:54:00-05:00","received_at":OBSERVED,"source":"Owner supplied full report and three clarifying screenshots; no new external query","screenshots":["f11e023b6ce0d5277f62f490ba66ab04780c7d76bc09257c4558e888a16f17d6","70ddec5871d52bec0807998aceb87b9b3b6e9b7259be860b81e802e2c3648c73","d7f6493f35522c5943cf0ff3febc404b58abacf29de3ffe3e3fa76c51d0f5ffb"],"jockey_changes":[[3,"11","Walter A. Rodriguez"]],"no_super_high_five":[5]}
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
from publish_pick_production import remaining
try:
 url=SealedBox(private_key()).decrypt(base64.b64decode("FJL0QOyvNdYHkfoXryTlqh9nFaFq4J1uaSlFM3rNgnnAAqvd5QmtZkhB4yN/gv3TJJMeDFIDIwDdsR5gAKmdwbex4e1w8yJtUtiQIoqBnwGv50p7MoaKrVE+TjJcvWuxlmipuuTVBtZtst6oHirCIJ6UuxjJgVkQ8KSFvIfKjI+O2iqywUdgrk+o1hVXuNp5pU9MS3dvkkmVSUfSwxzw0eTqDsnMmHtObgXy9wP8OB2sXTtuS8Xqxgj7iVuHstyWXrgIYLq7AF/Gyp7rt3RjjtmClwBJNKV8knvH1k4XEgvL7SYBchEHwwgVdYvVRuFddt4PP0w9JZjmOftpxg3sXGIInqeEe9MficT1p/qz3J1tWgKSkYwVbb4CPsxRhqhM2P7y/nzSkMPqHWa0Ux5yWmAGA3prYD5FAFC612sFxulhTc/eVAvxSxjScpbQuOgS1dIi7iwMyqGDlbNKaDmb2scCuX/mXficHQAtDKbG9dBLbSiTWO1Peu2b08Py5181BSEbrQXC+5ygVckB4cSiBNXzf0HAmd0lS9ATI2F1j+YqANbeV8Nh4JEdriNKATHUuuQJI66+OLtqPPgFDOo=",validate=True)).decode()
 with urllib.request.urlopen(url,timeout=45) as response:blob=response.read(900000)
except Exception as e:raise RuntimeError("Private transfer failed: "+type(e).__name__) from None
need(len(blob)==856131 and sha(blob)==PACKAGE_SHA,"Private archive identity")
z=zipfile.ZipFile(io.BytesIO(blob));need(z.testzip() is None,"Archive damaged")
fn="TRI_F4_V2_20261128_SCRATCH_FINAL_";tri=z.read("receipt.json");f4=z.read("f4/"+fn+"SCORING_RECEIPT.json");tr=json.loads(tri);f=json.loads(f4)
for n in ("card.json","scratches.json","final.json"):need(sha(z.read("inputs/"+n))==EXPECTED[n],"Sidecar identity")
source="ffc938bd519bbd6aa296dc0bd5efd71b5c213ea3dcc6e3c8c24b33a1e11b8541"
card=json.loads(z.read("inputs/card.json"))["rows"];scr=json.loads(z.read("inputs/scratches.json"));NOTICE["scratches"]=scr;nh=sha(compact(NOTICE))
src={(int(x["race"]),x["program"]):x for x in card};need(len(src)==len(card) and all(x["source_sha256"]==source for x in card),"Original source identity")
need(sum(map(len,scr.values()))==35,"Scratch count")
bk=f"projections/dashboard/{D}/{SLUG}.json";ok=f"projections/f4-ordered/{D}/{SLUG}.json";pk=f"projections/qa/{D}/final-fields/{SLUG}.json";ck=f"racing-intelligence/product-tabs/pick-tickets/{D}/{SLUG}.json"
ob,bo=get(bk);of,fo=get(ok);op,po=get(pk,True);ot,to=get(ck)
b=json.loads(ob);o=json.loads(of);prior=json.loads(ot)
print("CD_SOURCE_READBACK",json.dumps({"projection_status":b.get("projection_status"),"race_date":b.get("race_date"),"track":b.get("track_name"),"ordered_source":o.get("source_sha256"),"dashboard_source":b.get("source_sha256"),"metadata_source":bo["Metadata"].get("source_sha256"),"proof_status":json.loads(op).get("status") if op else None,"notice":json.loads(op).get("latest_notice_received_at") if op else None}),flush=True)
need(b["projection_status"]=="prescratch" and b["race_date"]==D and b["track_name"]==NAME and o["source_sha256"]==bo["Metadata"].get("source_sha256")=="d8d4fed7fe0c4dc7ed90687e8c5d11a5419c057c4717f5e064bb61a25e217780","Current initial card or source archive differs")
if op:need(stamp(json.loads(op)["latest_notice_received_at"])<=stamp(OBSERVED),"Newer official notice")
def readrows(raw):return list(csv.DictReader(io.StringIO(raw.decode("utf-8-sig"))))
pos=readrows(z.read("f4/"+fn+"RUNNER_POSITIONS.csv"));prs=readrows(z.read("f4/"+fn+"ORDERED_PREFIXES.csv"))
ledger=z.read("badge_ledger.json");pace=json.loads(z.read("pace.json"));need(sha(ledger)=="6af6bc049a8fe2c4fce7eb60085e59baba44414d954bf61c8b9a2659a4b67f36","Factor bytes")
badges={(int(x["Race"]),str(x["Program"]),x["Horse"].strip().casefold(),x["Factor"]):x["color"].lower() for x in json.loads(ledger)}
need(len(badges)==530 and set(badges.values())<={"green","gray","red"},"Factor coverage")
p={"schema_version":1,"status":"VERIFIED_FINAL_FIELD","unresolved_fields":0,"race_date":D,"track":NAME,"latest_notice_sha256":nh,"latest_notice_received_at":OBSERVED,"official_changes_sha256":nh,"verified_at":now().isoformat(),"races":[]}
keys=["exact_p1","exact_p2","exact_p3","exact_p4","exact_p5","p6_plus","top2","top3","top4","top5"];models=[]
for r in b["races"]:
 n=r["race_number"];key=f"20261128|CD|{n}";sc=set(scr.get(key,[]));ro={k:v for (rn,k),v in src.items() if rn==n}
 rr={q["program"]:q for q in pos if q["race_key"]==key};ps=list(rr);pre={tuple(q["programs"].split("-")):float(q["probability"]) for q in prs if q["race_key"]==key}
 need(set(ro)==set(ps)|sc and not set(ps)&sc,"Exact surviving field")
 old={str(e["program_number"]):e for e in r["entries"]}
 need(set(ps)<=set(old)<=set(ro) and all(e["horse_name"]==ro[k]["horse"] for k,e in old.items()),"Prior field mismatch or unverified draw-in")
 p1={k:float(v["exact_p1"]) for k,v in rr.items()};w2={ps[0]:1.};w3={ps[0]:1.}
 for k in ps[1:]:
  i,j=[x for x in ps if x not in (ps[0],k)][:2];w2[k]=pre[i,k]/pre[i,ps[0]];w3[k]=pre[i,j,k]/pre[i,j,ps[0]]
 r["entries"]=[old[k] for k in ps];r["scratches"]=[{"program_number":k,"horse_name":ro[k]["horse"]} for k in sorted(sc)];r["scratch_count"]=len(sc);r["pace"]=pace[str(n)].title();r["track_condition"]="Firm" if n in (4,8) else "Fast"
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
need(att["races"]==12 and att["active_runners"]==106 and att["no_pace_survivor_drops"]==0 and att["pace_recomputed_races"]==["20261128|CD|5"],"Receipt scope")
need(att["pwin_sha256"]=="e1059ec14195b769e5b11e501f0d90bca3ff28e9188ec95b46dc5f4f6f6cb0e7" and att["f4_positions_sha256"]=="56ca84f29afc110968616cf8070a82edfe8418442942dd0c59a6c6b7b6c54da9","Independent replay parity")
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
print("SSRE140_CD_PREFLIGHT_PASS",12,106,len(future),flush=True)
fresh()
for k,v in [(bk,ob),(ok,of),(ck,ot)]:need(get(k)[0]==v,"Concurrent update")
need(get(pk,True)[0]==op,"Concurrent notice")
for label,k,v,meta in [("dashboard",bk,ob,bo),("ordered",ok,of,fo),("tickets",ck,ot,to)]:archive(f"projections/qa/{D}/ssre-1.4.0/cd-before-{label}-{sha(v)[:16]}.json",v,meta)
if op:archive(f"projections/qa/{D}/ssre-1.4.0/cd-before-proof-{sha(op)[:16]}.json",op,po)
need(len(remaining(sc))==len(future),"Upcoming sequence reached cutoff")
subprocess.run(["python","scripts/pick_final_field_receipt_bridge.py","pending",D,SLUG,nh,OBSERVED],check=True)
pending,po=get(pk);need(json.loads(pending)["latest_notice_sha256"]==nh,"Pending mismatch")
meta={"engine_version":"1.4.0","uploaded_at":now().isoformat(),"f4_receipt_sha256":sha(f4),"badge_sha256":sha(ledger),"stage":"SCRATCH_FINAL"}
put(ok,no,{**fo["Metadata"],**meta},fo);put(bk,nb,{**bo["Metadata"],**meta},bo)
put(pk,np,{"customer_publish_approved":"true","content_sha256":sha(np),"engine_version":"1.4.0"},po)
need(get(bk)[0]==nb and get(ok)[0]==no and get(pk)[0]==np,"Canonical readback")
check("scripts/verify_pick_final_release.mjs",{**payload,"card":tc})
put(ck,nt,{**res["meta"],"engine_version":"1.4.0"},to)
print("SSRE140_CD_CUSTOMER_RELEASE_PASS",12,106,len(future),flush=True)
