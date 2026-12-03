"""Date-scoped, receipt-bound build of remaining daily products, from verified private prescratch cards."""
import base64,hashlib,json,os,zlib,subprocess,sys
from pathlib import Path
from datetime import datetime,timezone
from nacl.public import SealedBox
from pick_private_score_bridge import private_key,BUCKET,REPO
import boto3
from botocore.exceptions import ClientError
D="2026-12-03"; DUE=D+"T08:00:00Z"; SRC="652b0fa845c45cef7f8cf94db69332e7c158f266f64daf5b3f599aa2fbccf8c5"; P=Path("private-ingest/20261203")
sha=lambda b:hashlib.sha256(b).hexdigest()
compact=lambda x:json.dumps(x,separators=(",",":"),ensure_ascii=False,allow_nan=False).encode()
def need(v,m):
 if not v:raise ValueError(m)
def open_sealed(enc,h,rawh,limit):
 need(sha(enc)==h,"Cipher identity")
 z=zlib.decompressobj(); raw=z.decompress(SealedBox(private_key()).decrypt(base64.b64decode(enc,validate=True)),limit+1)
 need(z.eof and not z.unused_data and len(raw)<=limit and sha(raw)==rawh,"Receipt bundle identity")
 return json.loads(raw)
def main():
 need(os.environ["GITHUB_REPOSITORY"]==REPO and os.environ["GITHUB_REF"]=="refs/heads/main","Unauthorized")
 need(datetime.now(timezone.utc)<datetime.fromisoformat(DUE.replace("Z","+00:00")),"Stage cutoff passed")
 s=boto3.client("s3",endpoint_url="https://"+os.environ["TRI_CLOUDFLARE_ACCOUNT_ID"].strip()+".r2.cloudflarestorage.com",region_name="auto",aws_access_key_id=os.environ["TRI_R2_ACCESS_KEY_ID"].strip(),aws_secret_access_key=os.environ["TRI_R2_SECRET_ACCESS_KEY"].strip())
 def get(k):
  try:
   o=s.get_object(Bucket=BUCKET,Key=k);return o["Body"].read(),o.get("Metadata",{})
  except ClientError as e:
   if e.response["Error"]["Code"] in ("404","NoSuchKey","NotFound"):return None,{}
   raise
 def put(k,b,extra=None):
  md={"stage_only":"true","sha256":sha(b),"release_at":DUE,"source_sha256":SRC,"customer_publish_approved":"false",**(extra or {})}
  old,om=get(k);need(old is None or (old==b and all(om.get(a)==v for a,v in md.items())),"Existing stage conflict "+k)
  if old is None:s.put_object(Bucket=BUCKET,Key=k,Body=b,ContentType="application/json",CacheControl="private,no-store",Metadata=md,IfNoneMatch="*")
  rb,rm=get(k);need(rb==b and all(rm.get(a)==v for a,v in md.items()),"Readback failure "+k)
  print("PRIVATE_STAGE_READBACK_PASS",k,sha(b),flush=True)
 mb,mm=get("projections/qa/"+D+"/staged-release.json"); m=json.loads(mb); need(mm.get("customer_publish_approved")=="true" and m["status"]=="VERIFIED_STAGED" and m["scope"]=="VERIFIED_COMPLETE_SLATE" and m["source_sha256"]==SRC and m["release_at"]==DUE and len(m["tracks"])==10,"Canonical manifest mismatch")
 local=json.loads((P/"manifest.json").read_text()); cards=[]; proofs=[]
 for t in m["tracks"]:
  lt=next(a for a in local["tracks"] if a["slug"]==t["slug"]);d=open_sealed((P/(t["slug"]+".txt")).read_bytes().strip(),lt["cipher_sha256"],lt["raw_sha256"],200000)
  cb,cm=get("projections/dashboard/"+D+"/"+t["slug"]+".json");fb,fm=get("projections/f4-ordered/"+D+"/"+t["slug"]+".json")
  need(cb==compact(d["card"]) and fb==compact(d["model"]) and sha(cb)==t["dashboard_sha256"] and sha(fb)==t["ordered_sha256"] and cm.get("release_at")==DUE and cm.get("source_sha256")==SRC and cm.get("customer_publish_approved")=="true","Canonical bytes changed "+t["slug"])
  c=d["card"];r=json.loads(d["tri_receipt_raw"]);f=json.loads(d["f4_receipt_raw"]);need(sha(d["tri_receipt_raw"].encode())==c["model_receipts"]["tri_sha256"] and sha(d["f4_receipt_raw"].encode())==c["model_receipts"]["f4_sha256"],"Receipt hash")
  need(r["status"]=="PASS_TRI_TJ_V4_PERMANENT_FORWARD_RUNTIME" and r["frozen_runtime_archive_sha256"]=="bd8c38de63a4c6d055f654347e7eaabe9c7fdbedfd3ea75885b20b46a163158b" and r["swd_interim_policy"]["gamma"]==.925 and r["rating_resolution_gate"]["unresolved_fields"]==0 and r["races"]==t["races"] and r["starters"]==t["runners"] and f["status"]=="PASS" and f["scratch_state"]=="PRESCRATCH" and f["pwin_output_sha256"]==r["scored_pwin_output_sha256"] and f["pwin_receipt_sha256"]==c["model_receipts"]["tri_sha256"] and f["consumed_feature_matrix_sha256"]==r["scored_79_feature_matrix_sha256"] and f["pwin_mutated"] is False,"Actual model proof")
  cards.append(c);proofs.append({"track":t,"receipt":r,"f4":f,"scoring_pdf_sha256":d["scoring_pdf_sha256"],"original_pdf_sha256":d["original_pdf_sha256"],"excluded":d["conditional_roster"]})
 need(sum(t["races"] for t in m["tracks"])==82 and sum(t["runners"] for t in m["tracks"])==704 and sum(len(p["excluded"]) for p in proofs)==18,"Slate inventory")
 mode=sys.argv[1]
 if mode=="pick":
  p=subprocess.run(["node","scripts/build_1203_pick_stage.mjs"],input=compact({"manifest":m,"cards":cards,"proofs":proofs}),capture_output=True);need(p.returncode==0,"Ticket constructor/validator failed: "+p.stderr.decode(errors="replace")[-600:])
  batch=json.loads(p.stdout);need(len(batch["tracks"])==10 and sum(len(t["card"]["sequences"]) for t in batch["tracks"])==102,"Sequence inventory")
  put("pick-tickets/staging/"+D+"/revision-0001.json",p.stdout)
  print("PICK_1203_STAGE_PASS tracks=10 sequences=102 races=82 runners=704",flush=True)
  return
 e=open_sealed((P/"editorial-part00.txt").read_bytes().strip()+(P/"editorial-part01.txt").read_bytes().strip(),"3eaff3a35d1ced0ec580f98bfbe2e2c0f805ac458250e34767736d5cac4ffb93","91388c5ff3f825b743f51ce9af9b22181ba0d36a010baaec9f2784ce2fe4ff68",250000)
 need(e["date"]==D and e["source"]==SRC and e["release_at"]==DUE and len(e["decisions"])==44,"Editorial packet identity")
 ed=e["radar"] if mode=="radar" else e["target"]["customer_edition"]
 need(mode in ("radar","target"),"Unknown product")
 proofhash=sha(compact(e["decisions"]));need(proofhash==e["radar"]["receipts"]["editorial_qa_sha256"]==e["target"]["editorial_sha256"],"Editorial decision binding")
 # Validate all qualified rows and editorial dispositions against the complete stored slate.
 rows={ (c["track_name"],r["race_number"],h["program_number"]):h for c in cards for r in c["races"] for h in r["entries"]}
 ml=lambda h:float(h["morning_line"].split("-")[0])/float(h["morning_line"].split("-")[1])
 eligible=set()
 for c in cards:
  for r in c["races"]:
   fav=min(r["entries"],key=ml); unique=sum(ml(h)==ml(fav) for h in r["entries"])==1
   for h in r["entries"]:
    p=h["win_probability_exact"]/100;v=ml(h);k=(c["track_name"],r["race_number"],h["program_number"])
    if v>=6 and p>=1/7 and p*(1+v)-1>=.5:eligible.add(("Radar",*k))
    if unique and h!=fav and v>ml(fav) and h["win_probability_exact"]-fav["win_probability_exact"]>=10 and v>1/p-1:eligible.add(("Target",*k))
 decisions={(d["product"],d["track"],d["race"],d["program"]):d["decision"] for d in e["decisions"]}
 need(len(decisions)==len(e["decisions"]) and set(decisions)==eligible and set(decisions.values())<={"PASS","HOLD"},"Editorial coverage")
 expected={k for k,v in decisions.items() if v=="PASS" and k[0]==("Radar" if mode=="radar" else "Target")}
 actual={("Radar",h["track"],h["race_number"],h["program_number"]) for h in ed["candidates"]} if mode=="radar" else {("Target",h["track"],h["race_number"],h["attack"]["program_number"]) for h in ed["targets"]}
 need(actual==expected and len(actual)==(8 if mode=="radar" else 20),"Editorial selection coverage")
 p=subprocess.run(["node","scripts/verify_1203_editorial.mjs",mode],input=compact({"cards":cards,"edition":ed}),capture_output=True)
 need(p.returncode==0,"Product validator/parity failure: "+p.stderr.decode(errors="replace")[-500:])
 root="intelligence/longshot-radar/staging/"+D+"/" if mode=="radar" else "intelligence/target-list/staging/"+D+"/"
 put(root+"editorial-decisions-0001.json",compact(e["decisions"]))
 if mode=="radar":put(root+"revision-0001.json",p.stdout)
 else:
  target=e["target"];target["source_manifest_sha256"]=sha(mb)
  for receipt in target["source_receipts"]:
   pr=next(v for v in proofs if v["track"]["name"]==receipt["track"]);r=pr["receipt"];need(receipt["receipt_sha256"]==next(c for c in cards if c["track_name"]==receipt["track"])["model_receipts"]["tri_sha256"] and receipt["score_sha256"]==r["scored_pwin_output_sha256"] and receipt["effective_79_sha256"]==r["scored_79_feature_matrix_sha256"] and receipt["audit_sha256"]==r["trainer_jockey_model_input_audit_sha256"] and receipt["pdf_sha256"]==pr["original_pdf_sha256"] and receipt["listed_runners"]==r["starters"]+len(pr["excluded"]),"Target actual source receipt")
  for field in target["selected_race_full_fields"]:
   r=next(r for c in cards if c["track_name"]==field["track"] for r in c["races"] if r["race_number"]==field["race"]);need(r["entries"]==field["runners"],"Target field changed")
  put(root+"revision-0001.json",compact(target),{"editorial_sha256":proofhash})
 print(mode.upper()+"_1203_STAGE_PASS",len(actual),flush=True)
if __name__=="__main__":
 try:main()
 except Exception as e:raise SystemExit("STAGE_HOLD "+type(e).__name__+": "+str(e)[:600])
