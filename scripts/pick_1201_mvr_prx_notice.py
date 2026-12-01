#!/usr/bin/env python3
"""Pick Tickets only: validate exact already-scored official field and refresh full daily MVR menu.
Do not alter Race Cards, F4 data, original daily stages, or Parx's unchanged tickets."""
import os,json,hashlib,base64,zlib,subprocess,math,tempfile
from pathlib import Path
from datetime import datetime,timezone
import boto3
from botocore.exceptions import ClientError
from nacl.public import SealedBox
from pick_private_score_bridge import private_key,BUCKET,REPO
D="2026-12-01"
def need(ok,msg):
 if not ok:raise RuntimeError(msg)
def sha(x):return hashlib.sha256(x).hexdigest()
def compact(x):return json.dumps(x,separators=(",",":"),ensure_ascii=False,allow_nan=False).encode()
def stamp(x):return datetime.fromisoformat(x.replace("Z","+00:00"))
def main():
 need(os.environ["GITHUB_REPOSITORY"]==REPO and os.environ["GITHUB_REF"]=="refs/heads/main","Unauthorized repository")
 bundle_bytes=Path("private-ingest/20261201/mvr-prx-scratch.json").read_bytes()
 need(sha(bundle_bytes)=="758ba52c1ae5656f462343f65d0c77bc3a60d59f3bc488a7988acc6346ea0e2a","Verified canonical source hash changed")
 bundle=json.loads(bundle_bytes);need(bundle["manifest"]["date"]==D,"Wrong race date")
 s=boto3.client("s3",endpoint_url="https://"+os.environ["TRI_CLOUDFLARE_ACCOUNT_ID"].strip()+".r2.cloudflarestorage.com",region_name="auto",aws_access_key_id=os.environ["TRI_R2_ACCESS_KEY_ID"].strip(),aws_secret_access_key=os.environ["TRI_R2_SECRET_ACCESS_KEY"].strip())
 def get(k,optional=False):
  try:
   o=s.get_object(Bucket=BUCKET,Key=k);return o["Body"].read(),o
  except ClientError as e:
   if optional and e.response["Error"]["Code"] in ("NoSuchKey","404","NotFound"):return None,None
   raise
 def run(*args):subprocess.run(args,check=True)
 for slug,track,code,nr,nh,seqs,cond,source_hash in [
  ("mahoning-valley","Mahoning Valley","MVR",8,53,10,"Muddy","d77d7e3a46fb745e50493a15a16ff420466b875688c96bfebaf6d32813d6335f"),
  ("parx-racing","Parx Racing","PRX",9,58,12,"Good","973e16bcac74a21bd0ec47a9ceef1422cef35184201776767077d925d16c419c")]:
  t=next(t for t in bundle["manifest"]["tracks"] if t["slug"]==slug)
  enc=bundle["encrypted"][slug].encode();need(sha(enc)==t["cipher_sha256"],"Cipher hash")
  dec=zlib.decompressobj();raw=dec.decompress(SealedBox(private_key()).decrypt(base64.b64decode(enc,validate=True)),300001);need(dec.eof and not dec.unused_data and len(raw)<=300000 and sha(raw)==t["raw_sha256"],"Canonical payload hash")
  d=json.loads(raw);c,f,n,tr,fr=(d[k] for k in ["card","model","notice","tri_receipt","f4_receipt"]);line=c["model_receipts"]
  need(c["race_date"]==n["race_date"]==D and c["track_name"]==n["track"]==track and c["track_condition"]==n["condition"]==cond,"Notice scope mismatch")
  need(sha(compact(n))==line["official_changes_sha256"]==t["notice_sha256"],"Notice receipt mismatch")
  observed=stamp(n["observed_at"]);now=datetime.now(timezone.utc)
  need(observed<=now and (now-observed).total_seconds()<1800,"Official screenshot evidence expired")
  need(tr["status"]=="PASS_TRI_TJ_V4_PERMANENT_FORWARD_RUNTIME" and tr["source_to_consumed_model_score_parity"]=="PASS" and tr["starters"]==nh and tr["races"]==nr and tr["frozen_runtime_archive_sha256"]=="bd8c38de63a4c6d055f654347e7eaabe9c7fdbedfd3ea75885b20b46a163158b" and tr["scratch_recalculation_engine"]["version"]=="1.4.1" and tr["swd_interim_policy"]["gamma"]==0.925 and tr["swd_interim_policy"]["status"]=="PASS","Scoring proof mismatch")
  need(source_hash in tr["full_source_input_hashes"].values(),"Original PDF hash mismatch")
  role=tr["permanent_tj_v4_role_proof"];need(role["all_roles_complete"] and role["exact_consumed_model_matrix_verified"] and role["trainer_jockey_roles_proven"]==2*nh,"Incomplete connection proof")
  need(fr["status"]=="PASS" and fr["scratch_state"]=="SCRATCH_FINAL" and fr["official_scratches_verified"] is True and fr["pwin_receipt_sha256"]==line["tri_sha256"] and fr["pwin_output_sha256"]==tr["scored_pwin_output_sha256"] and fr["consumed_feature_matrix_sha256"]==tr["scored_79_feature_matrix_sha256"] and fr["race_count"]==nr and fr["starter_rows"]==nh and fr["parent_prescratch_receipt_sha256"]==line["prescratch_parent_sha256"] and f["f4_receipt_sha256"]==line["f4_sha256"],"F4 receipt lineage")
  bk=f"projections/dashboard/{D}/{slug}.json";fk=f"projections/f4-ordered/{D}/{slug}.json";pk=f"projections/qa/{D}/final-fields/{slug}.json";ck=f"racing-intelligence/product-tabs/pick-tickets/{D}/{slug}.json"
  b,bo=get(bk);o,oo=get(fk);need(b==compact(c) and o==compact(f) and bo["Metadata"].get("customer_publish_approved")=="true" and oo["Metadata"].get("customer_publish_approved")=="true","Canonical source not current")
  old,_=get(f"projections/qa/{D}/race-card-revisions/{slug}/before-dashboard-{t['parent_dashboard_sha256'][:16]}.json")
  need(sha(old)==t["parent_dashboard_sha256"],"Original roster changed");original=json.loads(old)
  cb,cm=get(ck);card=json.loads(cb);need(cm["Metadata"].get("content_sha256")==sha(cb) and len(card["sequences"])==seqs,"Existing customer edition")
  fields={};rosters=[];err=0.0
  for r in c["races"]:
   num=r["race_number"];prior=next(q for q in original["races"] if q["race_number"]==num);orig={str(e["program_number"]):e["horse_name"] for e in prior["entries"]};active={str(e["program_number"]):e["horse_name"] for e in r["entries"]};scr={str(e["program_number"]):e["horse_name"] for e in r["scratches"]}
   expected={"6":"Gunn's Roar"} if code=="MVR" and num==3 else {}
   need(scr==expected and set(active).isdisjoint(scr) and {**active,**scr}==orig and r["scratch_count"]==len(scr),"Official roster mismatch")
   p={str(e["program_number"]):e["win_probability_exact"] for e in r["entries"]};fields[str(num)]=p
   err=max(err,abs(sum(p.values())/100-1));need(all(abs(e["f4_probabilities"]["exact_p1"]-e["win_probability_exact"]/100)<=1e-12 for e in r["entries"]),"PWIN/F4 mismatch")
   rosters.append({"race_number":num,"race_date":D,"track":track,"source_sha256":source_hash,"official_url":"https://www.equibase.com/static/latechanges/html/latechanges"+code+"-USA.html","official_retrieved_at":n["observed_at"],"official_evidence_sha256":"65c6b96762fdf6765e89fefbfcbceb68e6a8adfb5e18cb9ff674ad88acbb7a97" if code=="MVR" else "10bd2c51e7af1b5fdd3f33287371a6ff76fff1f0ae7ddf75d41f953324980bbc","original":[{"program":k,"horse":v} for k,v in orig.items()],"official":[{"program":k,"horse":v,"status":"SCRATCHED" if k in scr else "ACTIVE"} for k,v in orig.items()]})
  need(len(rosters)==nr and sum(len(p) for p in fields.values())==nh and err<=1e-8,"Mass or inventory")
  if code=="PRX":
   need(not tr["scratch_full_active_field_rerun"] and tr["swd001_active_races"]==0 and n["gelding_notices"][0]["horse"]=="Psalmist","Parx no-op notice")
   for q in card["sequences"]:
    for rn,probs in q["review_probabilities"].items():
     need(set(probs)==set(fields[rn]) and all(abs(probs[k]-fields[rn][k])<1e-7 for k in probs),"Parx customer probabilities changed")
   print("PICK_PRX_NO_CHANGE_VERIFIED",nr,nh,seqs,flush=True);continue
  g=tr["scratch_feature_guard_receipt"];u=tr["scratch_final_utility_receipt"]
  need(tr["scratch_full_active_field_rerun"] and tr["scratch_recalculation_engine"]["active_on_this_run"] and g["status"]=="PASS" and g["engine_version"]=="1.4.1" and g["scratched"]=={"20261201|MVR|3":["6"]} and u["status"]=="PASS_SCRATCH_FINAL_UTILITY_REBUILD" and u["survivor_probability_drops_without_pace_change"]==0 and tr["swd001_active_races"]==8 and tr["swd_interim_policy"]["paired_prescratch_verified"],"SSRE paired active field gate")
  need(tr["scratch_feature_guard_code_sha256"]=="2452c8e45dd67538a12c95e49f5ecc612410cfad818e1f63fc3a1b1949b590d8" and tr["frozen_runtime_modified"] is False and tr["pre_post_source_immutability"]=="PASS","Frozen runtime or source integrity")
  pos=[v for k,v in fr["output_hashes"].items() if k.endswith("RUNNER_POSITIONS.csv")];need(len(pos)==1,"Missing F4 position hash")
  receipt={"version":"1.4.1","parent_sha256":tr["frozen_runtime_archive_sha256"],"release_sha256":"8647b43ce4c45f1d7884a53d77d99458d029f9f87cc16a5c9ff5bf1729426d2a","guard_code_sha256":tr["scratch_feature_guard_code_sha256"],"status":"PASS","source_identity":"EXACT_VERIFIED_CURRENT_SOURCE","full_active_field_rerun":True,"guard_status":g["status"],"final_utility_status":u["status"],"no_pace_survivor_drops":u["survivor_probability_drops_without_pace_change"],"no_pace_survivors_checked":u["survivors_checked_without_pace_change"],"f4_status":fr["status"],"trainer_jockey_status":"PASS","tri_receipt_sha256":line["tri_sha256"],"f4_receipt_sha256":line["f4_sha256"],"pwin_sha256":tr["scored_pwin_output_sha256"],"feature_sha256":tr["scored_79_feature_matrix_sha256"],"active_roster_sha256":g["active_roster_sha256"],"f4_positions_sha256":pos[0],"f4_pwin_sha256":fr["pwin_output_sha256"],"f4_consumed_feature_sha256":fr["consumed_feature_matrix_sha256"],"f4_pwin_receipt_sha256":fr["pwin_receipt_sha256"],"races":nr,"active_runners":nh,"exact_f4_roster":True,"exact_official_roster":True,"max_pwin_mass_error":err,"pace_recomputed_races":g["pace_recomputed_races"],"anchored_recomputed_feature_cells":g["anchored_recomputed_feature_cells"],"swd_interim_policy":tr["swd_interim_policy"]}
  priorproof,_=get(pk,True)
  notice_sha=sha(compact(n));notice_at=n["observed_at"]
  if priorproof:
   previous=json.loads(priorproof);need(stamp(previous["latest_notice_received_at"])<=observed,"Newer official notice exists; do not override")
   if stamp(previous["latest_notice_received_at"])==observed:
    need(previous["latest_notice_sha256"]==notice_sha,"Conflicting notice at same instant")
  proof={"schema_version":1,"status":"VERIFIED_FINAL_FIELD","race_date":D,"track":track,"unresolved_fields":0,"dashboard_sha256":sha(b),"ordered_sha256":sha(o),"latest_notice_sha256":notice_sha,"latest_notice_received_at":notice_at,"official_changes_sha256":line["official_changes_sha256"],"verified_at":now.isoformat(),"races":rosters,"official_evidence":{"conditions":{"dirt":cond},"source":"Owner supplied official Equibase screenshot"},"ssre":receipt}
  subprocess.run(["node","scripts/verify_pick_final_release.mjs"],input=compact({"proof":proof,"dashboard":b.decode(),"ordered":o.decode()}),check=True)
  if priorproof and json.loads(priorproof).get("status")=="VERIFIED_FINAL_FIELD" and json.loads(priorproof).get("dashboard_sha256")==sha(b) and json.loads(priorproof).get("ordered_sha256")==sha(o):
   run("python","scripts/publish_pick_production.py","--mode","publish","--date",D,"--track",slug)
  else:
   run("python","scripts/pick_final_field_receipt_bridge.py","pending",D,slug,notice_sha,notice_at)
   with tempfile.TemporaryDirectory() as temp:
    p=Path(temp)/"proof.json";p.write_bytes(compact(proof));run("python","scripts/pick_final_field_receipt_bridge.py","verify",str(p))
  revised,meta=get(ck);v=json.loads(revised);need(v["status"]=="scratch_updated" and v["source_input_sha256"]==sha(b) and len(v["sequences"])==seqs and v["scratches_by_race"]=={"3":["6"]} and meta["Metadata"]["content_sha256"]==sha(revised),"Scratch publication readback")
  for q in v["sequences"]:
   for rn,probs in q["review_probabilities"].items():need(set(probs)==set(fields[rn]) and all(abs(probs[k]-fields[rn][k])<1e-7 for k in probs),"Customer probability mismatch")
  print("PICK_MVR_53_RUNNERS_10_TICKETS_READBACK_PASS",v["revision"],flush=True)
 run("python","scripts/audit_pick_customer_menu.py",D)
if __name__=="__main__":main()
