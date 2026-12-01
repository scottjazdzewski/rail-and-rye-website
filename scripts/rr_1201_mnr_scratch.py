"""Publish only Dec 1 verified MVR and PRX Race Card/F4 revisions. CAS, exact readback, fail closed."""
import os,json,hashlib,base64,zlib,subprocess,math
from pathlib import Path
from datetime import datetime,timezone
import boto3
from botocore.exceptions import ClientError
from nacl.public import SealedBox
from pick_private_score_bridge import private_key,BUCKET,REPO
D="2026-12-01"; P=Path("private-ingest/20261201/mnr-scratch.json")
def sha(b):return hashlib.sha256(b).hexdigest()
def compact(v):return json.dumps(v,separators=(",",":"),ensure_ascii=False,allow_nan=False).encode()
def need(ok,msg):
 if not ok:raise RuntimeError(msg)
def get(s,k,optional=False):
 try:
  o=s.get_object(Bucket=BUCKET,Key=k);return o["Body"].read(),o
 except ClientError as e:
  if optional and e.response["Error"]["Code"] in ("404","NoSuchKey","NotFound"):return None,None
  raise
def put(s,k,b,m,prior=None):
 s.put_object(Bucket=BUCKET,Key=k,Body=b,ContentType="application/json",CacheControl="private,no-store",Metadata=m,**({"IfMatch":prior["ETag"]} if prior else {"IfNoneMatch":"*"}))
 a,o=get(s,k);need(a==b and all(o["Metadata"].get(x)==y for x,y in m.items()),"Readback mismatch "+k)
def archive(s,k,b,meta):
 old,_=get(s,k,True)
 if old is None:put(s,k,b,meta)
 else:need(old==b,"Archive mismatch "+k)
def main():
 need(os.environ["GITHUB_REPOSITORY"]==REPO and os.environ["GITHUB_REF"]=="refs/heads/main","Unauthorized repository")
 now=datetime.now(timezone.utc)
 need(datetime.fromisoformat(D+"T17:22:00+00:00")<=now<datetime.fromisoformat(D+"T23:59:00+00:00"),"Pre-race release window expired")
 bundle_raw=P.read_bytes();need(sha(bundle_raw)=="82e54389e3485f2ba67ddf2a19f3fe7abca1260e011b9a55178ec4ca9392d7b8","Encrypted source hash")
 bundle=json.loads(bundle_raw);m=bundle["manifest"];need(m["date"]==D and len(m["tracks"])==1,"Scope")
 specs={"mountaineer":("Mountaineer",8,62,"Unknown",0,"MNR")}
 need(set(bundle["encrypted"])==set(specs),"Track scope")
 s=boto3.client("s3",endpoint_url="https://"+os.environ["TRI_CLOUDFLARE_ACCOUNT_ID"].strip()+".r2.cloudflarestorage.com",region_name="auto",aws_access_key_id=os.environ["TRI_R2_ACCESS_KEY_ID"].strip(),aws_secret_access_key=os.environ["TRI_R2_SECRET_ACCESS_KEY"].strip())
 prepared=[]
 for t in m["tracks"]:
  slug=t["slug"];name,nr,nh,cond,wet,code=specs[slug]
  need((t["track"],t["races"],t["runners"])==(name,nr,nh),"Track totals")
  enc=bundle["encrypted"][slug].encode();need(sha(enc)==t["cipher_sha256"],"Cipher hash")
  dec=zlib.decompressobj();raw=dec.decompress(SealedBox(private_key()).decrypt(base64.b64decode(enc,validate=True)),300001);need(dec.eof and not dec.unused_data and len(raw)<=300000 and sha(raw)==t["raw_sha256"],"Payload hash")
  d=json.loads(raw);c,f,n,fr=d["card"],d["model"],d["notice"],d["f4_receipt"];line=c["model_receipts"]
  raw_tri=base64.b64decode(d["tri_receipt_raw_b64"],validate=True);need(sha(raw_tri)==line["tri_sha256"],"Exact unmodified TRI audit receipt");tr=json.loads(raw_tri)
  need(math.isinf(tr["scratch_feature_guard_receipt"]["max_abs_pace_feature_delta"]) and tr["scratch_feature_guard_receipt"]["pace_recomputed_races"]==["20261201|MNR|4"],"Expected missing-baseline pace diagnostic; no non-finite model output permitted")
  need(c["track_name"]==f["track_name"]==n["track"]==name and c["race_date"]==f["date"]==n["race_date"]==D and c["projection_status"]=="scratch_final" and c["factor_basis"]=="verified_scratch_final" and f["scratch_state"]=="SCRATCH_FINAL" and c["track_condition"]==n["condition"]==cond,"Track identity")
  need(sha(compact(n))==t["notice_sha256"]==line["official_changes_sha256"] and f["dashboard_receipts"]==line and line["f4_sha256"]==f["f4_receipt_sha256"] and line["prescratch_parent_sha256"]==fr["parent_prescratch_receipt_sha256"],"Receipt linkage")
  need(tr["status"]=="PASS_TRI_TJ_V4_PERMANENT_FORWARD_RUNTIME" and tr["source_to_consumed_model_score_parity"]=="PASS" and tr["frozen_runtime_archive_sha256"]=="bd8c38de63a4c6d055f654347e7eaabe9c7fdbedfd3ea75885b20b46a163158b" and tr["scratch_recalculation_engine"]["version"]=="1.4.1" and tr["starters"]==nh and tr["races"]==nr,"TRI receipt")
  need(tr["swd_interim_policy"]==c["swd_interim_policy"]==f["swd_interim_policy"] and tr["gamma"]==0.925 and tr["params_sha256"]=="b1634e0b524e8a80eb274a743f5cc08192ba5546cefbe6002d18c8821d6925b2" and tr["swd001_active_races"]==wet and tr["condition_receipt"]["condition_counts"]=={cond.upper():nr},"Track condition gate")
  roles=tr["permanent_tj_v4_role_proof"];need(roles["all_roles_complete"] and roles["exact_consumed_model_matrix_verified"] and roles["trainer_jockey_roles_proven"]==2*nh,"Connection proof")
  need(fr["status"]=="PASS" and fr["scratch_state"]=="SCRATCH_FINAL" and fr["official_scratches_verified"] is True and fr["pwin_receipt_sha256"]==line["tri_sha256"] and fr["pwin_output_sha256"]==tr["scored_pwin_output_sha256"] and fr["consumed_feature_matrix_sha256"]==tr["scored_79_feature_matrix_sha256"] and fr["race_count"]==nr and fr["starter_rows"]==nh,"F4 binding")
  expected={1:{"1":"Fregon","5":"Misterchilliwilli","8":"Some R Blessed"},2:{"6":"Goldcrest"},4:{"1":"The Jeweler","7":"Bien Charlie"},5:{"5":"Scat","10":"Morgan's Bluff"},6:{"6":"Sound Doctrine"},8:{"1":"Passionate Anger","10":"House Music"}}
  drawins={"11":("Irish Daisy","A. Stephen","A. Crispin","5-2"),"12":("Empress Cookie","E. Clouston","L. Negron","10-1")}
  need(n["drawins"]==[{"race":8,"program":"11","horse":"Irish Daisy"},{"race":8,"program":"12","horse":"Empress Cookie"}] and n["unconfirmed_reserve"]["program"]=="13" and n["unconfirmed_reserve"]["status"]=="NOT_DRAWN" and n["drawin_basis"].startswith("Rule-derived provisional roster:"),"Rule-derived draw-in evidence and explicit limitation")
  need(n["gelding_notices"][0]["horse"]=="Fashion King" and "check official draw-in confirmation" in c["races"][-1]["summary"],"Gelding notice or provisional field disclosure")
  if code=="MNR":
   g=tr["scratch_feature_guard_receipt"];u=tr["scratch_final_utility_receipt"];need(g["status"]=="PASS" and g["scratched"]=={"20261201|MNR|1":["1","5","8"],"20261201|MNR|2":["6"],"20261201|MNR|4":["1","7"],"20261201|MNR|5":["10","5"],"20261201|MNR|6":["6"],"20261201|MNR|8":["1","10","13"]} and u["status"]=="PASS_SCRATCH_FINAL_UTILITY_REBUILD" and u["survivor_probability_drops_without_pace_change"]==0 and tr["swd_interim_policy"]["paired_prescratch_verified"],"SSRE guard")
  need(all(math.isfinite(v) for rr in u["race_receipts"].values() for v in rr["centered_core_logit_delta_by_program"].values()),"Non-finite utility delta")
  need(len(c["races"])==len(f["races"])==nr and sum(len(r["entries"]) for r in c["races"])==nh,"Full field")
  bk="projections/dashboard/"+D+"/"+slug+".json";fk="projections/f4-ordered/"+D+"/"+slug+".json";pk="projections/qa/"+D+"/final-fields/"+slug+".json"
  oldb,bo=get(s,bk);oldf,fo=get(s,fk);prior=json.loads(oldb);priorf=json.loads(oldf)
  cb,fb=compact(c),compact(f)
  if oldb==cb and oldf==fb:
   print("SCRATCH_ALREADY_PUBLISHED",slug,flush=True);continue
  need(sha(oldb)==t["parent_dashboard_sha256"]==d["parent_dashboard_sha256"] and sha(oldf)==t["parent_ordered_sha256"]==d["parent_ordered_sha256"],"Concurrent or different live field; refusing overwrite "+slug)
  need(prior["projection_status"]=="prescratch" and prior["model_receipts"]["f4_sha256"]==line["prescratch_parent_sha256"] and priorf["f4_receipt_sha256"]==line["prescratch_parent_sha256"] and bo["Metadata"].get("customer_publish_approved")=="true","Parent authority")
  for r in c["races"]:
   num=r["race_number"];old=next(x for x in prior["races"] if x["race_number"]==num);oldmap={e["program_number"]:e for e in old["entries"]};scr={x["program_number"]:x["horse_name"] for x in r["scratches"]};es=r["entries"];need(scr==expected.get(num,{}) and r["scratch_count"]==len(scr) and (set(oldmap)|(set(drawins) if num==8 else set()))=={x["program_number"] for x in es}|set(scr),"Scratch roster")
   need(all(oldmap[k]["horse_name"]==v for k,v in scr.items()),"Scratch name")
   need(all(r[k]==old[k] for k in ("purse","conditions","race_name","post_time_et","timeform_wagers","distance","surface")),"Race metadata drift")
   need(abs(sum(e["win_probability_exact"] for e in es)-100)<1e-6 and len(es)==len({e["program_number"] for e in es}) and all(e["rank"]==i+1 for i,e in enumerate(es)) and es[0]["win_probability_exact"]==max(e["win_probability_exact"] for e in es),"Probability/order")
   for e in es:
    p=e["f4_probabilities"];prev=oldmap.get(e["program_number"]);need(((prev is not None and all(e[k]==prev[k] for k in ("horse_name","trainer","jockey","morning_line"))) or (prev is None and num==8 and tuple(e[k] for k in ("horse_name","trainer","jockey","morning_line"))==drawins.get(e["program_number"]))) and len(e["metrics"])==5 and {x["label"] for x in e["metrics"]}=={"Speed","Form","Class","Pace Fit","Surface / Distance"},"Identity or badge mismatch")
    need(abs(p["exact_p1"]*100-e["win_probability_exact"])<1e-6 and abs(sum(p[k] for k in ("exact_p1","exact_p2","exact_p3","exact_p4","exact_p5","p6_plus"))-1)<1e-8,"F4 mass")
    if num in (3,7):need(abs(e["win_probability_exact"]-prev["win_probability_exact"])<1e-8 and e["metrics"]==prev["metrics"] and all(abs(p[k]-prev["f4_probabilities"][k])<1e-10 for k in p),"Unaffected race changed")
    need(all(math.isfinite(v) for v in p.values()) and math.isfinite(e["win_probability_exact"]),"Non-finite published score")
  need(c["daily_double_pools"]==prior["daily_double_pools"],"Wager menu changed")
  # Read-side parity with the actual website, no access or catalog modification.
  js="""import {verifyCertifiedScratchFinalTrack} from './src/f4-exotics.js';import {readMemberProjectionCards} from './src/projections.js';import {requireProductionPurses,requireProductionStakesNames} from './src/projection-race-information.js';let s='';for await(const c of process.stdin)s+=c;const {card,model}=JSON.parse(s);requireProductionPurses(card);requireProductionStakesNames(card);if(!verifyCertifiedScratchFinalTrack(card,model))throw Error('F4 gate');const k='projections/dashboard/'+card.race_date+'/check.json';const env={CARDS_BUCKET:{list:async()=>({objects:[{key:k}]}),get:async key=>key===k?{text:async()=>JSON.stringify(card),customMetadata:{}}:null}};const rows=await readMemberProjectionCards(env,[{id:'qa',category:'Race Cards',race_date:card.race_date,track:card.track_name}]);if(rows.length!==1||rows[0].card.races.length!==card.races.length||rows[0].card.races.some((r,i)=>r.entries.length!==card.races[i].entries.length||r.scratches.length!==card.races[i].scratches.length))throw Error('Customer reader held');"""
  subprocess.run(["node","--input-type=module","-e",js],input=compact({"card":c,"model":f}),check=True)
  # Check for newer official notice supplied by another product window; do not change their publication.
  priorproof,po=get(s,pk,True)
  if priorproof:
   j=json.loads(priorproof);received=j.get("latest_notice_received_at")
   if received:need(datetime.fromisoformat(received.replace("Z","+00:00"))<=datetime.fromisoformat(n["observed_at"]),"Newer official notice present "+slug)
  # The canonical customer card and F4 are the only revised product objects.
  meta={"customer_publish_approved":"true","stage":"SCRATCH_FINAL","source_sha256":f["source_sha256"],"badge_sha256":f["badge_sha256"],"f4_receipt_sha256":f["f4_receipt_sha256"],"official_changes_sha256":line["official_changes_sha256"],"engine_version":"1.4.1","uploaded_at":now.isoformat()}
  prepared.append((slug,bk,fk,oldb,oldf,bo,fo,cb,fb,meta,d,priorproof,po,pk))
  print("DEC01_MNR_SCRATCH_PREFLIGHT_PASS",slug,nr,nh,flush=True)
 for slug,bk,fk,oldb,oldf,bo,fo,cb,fb,meta,d,priorproof,po,pk in prepared:
  need(get(s,bk)[0]==oldb and get(s,fk)[0]==oldf and get(s,pk,True)[0]==priorproof,"Concurrent update "+slug)
  root="projections/qa/"+D+"/race-card-revisions/"+slug+"/"
  archive(s,root+"before-dashboard-"+sha(oldb)[:16]+".json",oldb,bo["Metadata"]);archive(s,root+"before-ordered-"+sha(oldf)[:16]+".json",oldf,fo["Metadata"])
  put(s,fk,fb,{**fo["Metadata"],**meta},fo);put(s,bk,cb,{**bo["Metadata"],**meta},bo)
  need(get(s,bk)[0]==cb and get(s,fk)[0]==fb,"Final live readback "+slug)
  receipt=compact({"status":"VERIFIED_RACE_CARD_REVISION","race_date":D,"track":d["card"]["track_name"],"dashboard_sha256":sha(cb),"ordered_sha256":sha(fb),"notice":d["notice"],"model_receipts":d["card"]["model_receipts"],"races":len(d["card"]["races"]),"runners":sum(len(r["entries"]) for r in d["card"]["races"]),"source_scope":"Owner-supplied Equibase scratch evidence; Race 8 replacement order derived under WV CSR 178-1-39, actual draw-in confirmation outstanding; no shared final-field certification issued","verified_at":datetime.now(timezone.utc).isoformat()})
  archive(s,root+"verified-"+meta["official_changes_sha256"][:16]+".json",receipt,{"customer_publish_approved":"true","content_sha256":sha(receipt)})
  print("DEC01_MNR_SCRATCH_CUSTOMER_READBACK_PASS",slug,flush=True)
 print("DEC01_MNR_SCRATCH_RELEASE_PASS tracks=1 races=8 projected_runners=62",flush=True)
if __name__=="__main__":main()
