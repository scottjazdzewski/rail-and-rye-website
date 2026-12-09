"""Owner-authorized copy-only revision of the verified December 9 prescratch edition."""
import copy,json,os,subprocess
from pathlib import Path
from datetime import datetime,timezone
from botocore.exceptions import ClientError
from daily_release import Storage,open_sealed,compact,sha
D="2026-12-09";DUE=D+"T08:00:00Z";SRC="5d7f34c2984d9711a2fde12da796ce35b3209ae6ccf1d179f8119d22221b982d"
RAW="c5c3c9f3c34e61bb9f406d651838fb75182ac15496a9468a9251a05e2a1adbf3";CIPHER="5f0553c92dbd8b3665f1637de28a0f108c5add21642db7a9b57f9907015dac3d"
def need(v,m):
 if not v:raise ValueError(m)
need(os.environ["GITHUB_REPOSITORY"]=="scottjazdzewski/rail-and-rye-website" and os.environ["GITHUB_REF"]=="refs/heads/main","Unauthorized")
need(datetime.now(timezone.utc)<datetime.fromisoformat(DUE.replace("Z","+00:00")),"Rollover has occurred; stop before changing morning staging")
p=open_sealed(Path("private-ingest/editorial-copy/2026-12-09.enc.txt").read_bytes().strip(),CIPHER,RAW,100000)
need(p["date"]==D and p["source_archive_sha256"]==SRC and p["status"]=="OWNER_APPROVED_COPY_ONLY_CORRECTION" and len(p["edits"])==26,"Copy identity")
s=Storage(False);b="rail-and-rye-private-cards"
def get(k):
 try:
  o=s.client.get_object(Bucket=b,Key=k);return {"raw":o["Body"].read(),"meta":o["Metadata"],"etag":o["ETag"]}
 except ClientError as e:
  if e.response["Error"]["Code"] in ("NoSuchKey","404","NotFound"):return None
  raise
def put(k,v,old=None):
 return s.client.put_object(Bucket=b,Key=k,Body=v["raw"],Metadata=v["meta"],ContentType="application/json; charset=utf-8",CacheControl="private,no-store",**({"IfMatch":old["etag"]} if old else {"IfNoneMatch":"*"}))
def readback(k,v):
 q=get(k);need(q and q["raw"]==v["raw"] and q["meta"]==v["meta"],"Readback "+k)
def archive(k,v):
 q=get(k)
 if q:need(q["raw"]==v["raw"] and q["meta"]==v["meta"],"Conflicting archive "+k)
 else:put(k,v)
 readback(k,v)
m=get("projections/qa/"+D+"/staged-release.json")
need(m and sha(m["raw"])=="6dd3df8bb37e5cbfbb8b9e4287aef0fd0f59294558a18733be52a828fde36fcd","Canonical manifest changed")
manifest=json.loads(m["raw"]);need(manifest["source_sha256"]==SRC and manifest["release_at"]==DUE,"Canonical source")
cards=[]
for t in manifest["tracks"]:
 o=get("projections/dashboard/"+D+"/"+t["slug"]+".json");need(o and sha(o["raw"])==t["dashboard_sha256"],"Card changed");cards.append(json.loads(o["raw"]))
need(len(cards)==9 and sum(len(c["races"]) for c in cards)==74,"Slate inventory")
specs=[("radar","longshot-radar","candidates","betting_case",14),("target","target-list","targets","analysis",12)]
updates=[]
for mode,slug,rows,field,count in specs:
 root="intelligence/"+slug+"/staging/"+D+"/";sk=root+"revision-0001.json";mk=root+"prepared-0001.json";ck="racing-intelligence/product-tabs/"+slug+"/"+D+".json"
 stage=get(sk);need(stage and sha(stage["raw"])==stage["meta"]["sha256"]==p["parent_"+mode+"_stage_sha256"] and stage["meta"]["release_at"]==DUE and stage["meta"]["source_sha256"]==SRC,"Stage identity "+mode)
 proof=get(root+"editorial-decisions-0001.json");need(proof and sha(proof["raw"])==p["parent_editorial_qa_sha256"],"Editorial parent "+mode)
 original=json.loads(stage["raw"]);edition=original if mode=="radar" else original["customer_edition"]
 def identity(x):
  h=x if mode=="radar" else x["attack"]
  return (x["track"],x["race_number"],h["program_number"],h["horse_name"])
 edits={(x["track"],x["race_number"],x["program_number"],x["horse_name"]):x for x in p["edits"] if x["product"]==mode}
 need(len(edits)==len(edition[rows])==count and set(edits)=={identity(x) for x in edition[rows]},"Selection inventory "+mode)
 def replace(body):
  revised=copy.deepcopy(body)
  need(len(revised[rows])==count and set(edits)=={identity(x) for x in revised[rows]},"Copy selection mismatch "+mode)
  for row in revised[rows]:
   e=edits[identity(row)];need(e["old"]==row[field] and e["new"]!=row[field] and e["new"].endswith("."),"Unexpected original copy "+mode);row[field]=e["new"]
  reverted=copy.deepcopy(revised)
  for a,old in zip(reverted[rows],body[rows]):a[field]=old[field]
  need(reverted==body,"Non-copy mutation "+mode)
  return revised
 # Validate against the exact canonical cards and current production editorial voice gate.
 newedition=replace(edition)
 result=subprocess.run(["node","scripts/verify_daily_editorial.mjs",mode],input=compact({"cards":cards,"edition":newedition}),capture_output=True)
 need(result.returncode==0,"Editorial/source gate "+mode+": "+result.stderr.decode(errors="replace")[:400])
 marker=get(mk);customer=get(ck)
 if marker:
  mr=json.loads(marker["raw"]);need(mr["sha256"]==sha(stage["raw"]) and mr["release_at"]==DUE and mr["catalog_release_at"]=="2026-12-09 08:00:00","Prepared schedule differs "+mode)
  need(customer and customer["meta"]["customer_publish_approved"]=="true" and sha(customer["raw"])==customer["meta"]["content_sha256"],"Prepared customer missing "+mode)
  body=json.loads(customer["raw"]);need(body["race_date"]==D and body["revision"]==1,"Customer revision differs "+mode)
  revised=replace(body);revised["revision"]=2
  if mode=="target":revised["status"]="editorial_update"
  result=subprocess.run(["node","scripts/verify_daily_editorial.mjs",mode],input=compact({"cards":cards,"edition":revised}),capture_output=True)
  need(result.returncode==0,"Customer copy gate "+mode+": "+result.stderr.decode(errors="replace")[:400])
  raw=compact(revised);meta={**customer["meta"],"revision":"2","content_sha256":sha(raw),"editorial_copy_sha256":RAW,"editorial_parent_sha256":sha(customer["raw"])}
  updates.append((mode,"prepared_customer",ck,customer,{"raw":raw,"meta":meta},mk,marker))
 else:
  need(not customer,"Unfinished customer preparation; no unsafe write "+mode)
  if mode=="radar":need(not get("intelligence/longshot-radar/review/"+D+".json"),"Unfinished Radar review; no unsafe write")
  if mode=="radar":revised=newedition
  else:
   revised=copy.deepcopy(original);need(original["targets"]==edition["targets"],"Target copies differ")
   revised["customer_edition"]=newedition;revised["targets"]=newedition["targets"]
  raw=compact(revised);meta={**stage["meta"],"sha256":sha(raw),"editorial_copy_sha256":RAW,"editorial_parent_sha256":sha(stage["raw"])}
  updates.append((mode,"private_stage",sk,stage,{"raw":raw,"meta":meta},mk,None))
 print("EDITORIAL_SOURCE_AND_VOICE_PASS",mode,count,updates[-1][1],flush=True)
# Keep the original editorial decisions intact: the new, separately hash-bound copy receipt
# authenticates only wording, while selection, numerical inputs and all original QA stay frozen.
for mode,phase,k,old,new,mk,marker in updates:
 root="intelligence/editorial-copy-revisions/"+D+"/"+mode+"/"
 archive(root+"before-"+sha(old["raw"])+".json",old)
 archive(root+"prepared-"+sha(new["raw"])+".json",new)
 ed=[x for x in p["edits"] if x["product"]==mode];raw=compact({"date":D,"mode":mode,"phase":phase,"parent_sha256":sha(old["raw"]),"revised_sha256":sha(new["raw"]),"original_editorial_qa_sha256":p["parent_editorial_qa_sha256"],"copy_packet_sha256":RAW,"edits":ed})
 archive(root+"copy-proof-"+RAW+".json",{"raw":raw,"meta":{"sha256":sha(raw),"customer_publish_approved":"false"}})
written=[]
try:
 for mode,phase,k,old,new,mk,marker in updates:
  fresh=get(mk)
  need((not fresh and not marker) or (fresh and marker and fresh["raw"]==marker["raw"]),"Rollover preparation changed; stop")
  q=put(k,new,old);written.append((k,old,q["ETag"]));readback(k,new)
 for mode,phase,k,old,new,mk,marker in updates:
  readback(k,new)
  print("EDITORIAL_COPY_READBACK_PASS",mode,phase,sha(new["raw"]),flush=True)
except Exception:
 for k,old,etag in reversed(written):
  put(k,old,{"etag":etag});readback(k,old)
 raise
print("DEC09_FINAL_COPY_PASS radar=14 target=12 selection/PWIN/odds unchanged release_at="+DUE,flush=True)
