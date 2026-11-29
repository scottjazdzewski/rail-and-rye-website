"""Current-day Radar release using exact canonical manifest and privately reviewed decisions."""
import os,json,hashlib,base64,zlib,boto3,math,re,subprocess,time,urllib.request
from pathlib import Path
from datetime import datetime,timezone
from nacl.public import SealedBox
from pick_private_score_bridge import private_key,BUCKET,REPO
from botocore.exceptions import ClientError
D="2026-11-29"; DUE=D+"T08:00:00Z"; SRC="fafd8ca6a1d550ec93cf7659e1e222a6c9bf51454d49ea94c683cabdb3b7bd58"
PREFIX="intelligence/longshot-radar/staging/"+D+"/"
def sha(b):return hashlib.sha256(b).hexdigest()
def compact(x):return json.dumps(x,separators=(",",":"),ensure_ascii=False,allow_nan=False).encode()
def need(x,msg):
 if not x:raise RuntimeError(msg)
def fair(v):
 net=1/v-1
 if net>=5:return str(math.ceil(net-1e-12))+"/1"
 return next(f"{a}/{b}" for a,b in [(1,5),(2,5),(1,2),(3,5),(4,5),(1,1),(6,5),(7,5),(3,2),(8,5),(9,5),(2,1),(5,2),(3,1),(7,2),(4,1),(9,2),(5,1)] if a/b>=net-1e-12)
def main():
 need(os.environ["GITHUB_REPOSITORY"]==REPO,"Wrong repository")
 now=datetime.now(timezone.utc)
 need(datetime.fromisoformat(DUE.replace("Z","+00:00"))<=now<datetime.fromisoformat("2026-11-30T08:00:00+00:00"),"Outside authorized racing date")
 enc=Path("private-ingest/20261129/radar-live.enc").read_bytes()
 need(sha(enc)=="e7f7ad5e87a5018d1f15886458f1cb6fd76766f673ebec288924525c322605f9","Cipher hash")
 dec=zlib.decompressobj();raw=dec.decompress(SealedBox(private_key()).decrypt(base64.b64decode(enc,validate=True)),100001)
 need(dec.eof and not dec.unused_data and len(raw)<=100000 and sha(raw)=="4e06393220fa5d33aa647ec552cf0a2e88bf5f45e1947ffb6ff664e40c999727","Packet integrity")
 p=json.loads(raw);need(p["date"]==D and p["source"]==SRC and p["counts"]==[8,76,697,663,34,22,5,17],"Release identity")
 s=boto3.client("s3",endpoint_url="https://"+os.environ["TRI_CLOUDFLARE_ACCOUNT_ID"].strip()+".r2.cloudflarestorage.com",region_name="auto",aws_access_key_id=os.environ["TRI_R2_ACCESS_KEY_ID"].strip(),aws_secret_access_key=os.environ["TRI_R2_SECRET_ACCESS_KEY"].strip())
 def get(k):
  try:
   o=s.get_object(Bucket=BUCKET,Key=k);return o["Body"].read(),o.get("Metadata",{})
  except ClientError as e:
   if e.response["Error"]["Code"] in ("404","NoSuchKey","NotFound"):return None,{}
   raise
 def put(k,b,meta):
  prior,pm=get(k)
  need(prior is None or (prior==b and pm.get("sha256")==sha(b) and pm.get("release_at")==DUE),"Existing private object conflict")
  if prior is None:s.put_object(Bucket=BUCKET,Key=k,Body=b,ContentType="application/json",CacheControl="private,no-store",Metadata=meta,IfNoneMatch="*")
  rb,rm=get(k);need(rb==b and rm.get("sha256")==sha(b) and rm.get("release_at")==DUE,"Private readback failure")
 mb,mm=get("projections/qa/"+D+"/staged-release.json");need(mb and sha(mb)==p["manifest"],"Canonical manifest changed")
 m=json.loads(mb);need(m["scope"]=="VERIFIED_COMPLETE_SLATE" and m["status"]=="VERIFIED_STAGED" and m["source_sha256"]==SRC and m["release_at"]==DUE and mm["customer_publish_approved"]=="true" and len(m["tracks"])==8,"Manifest identity")
 report={"manifest":m,"manifest_sha256":sha(mb),"fields":{},"rosters":{}}
 elig={};names={t["slug"]:t["name"] for t in m["tracks"]}
 for t in m["tracks"]:
  slug=t["slug"];a,am=get("projections/dashboard/"+D+"/"+slug+".json");b,bm=get("projections/f4-ordered/"+D+"/"+slug+".json");c,cm=get("projections/qa/"+D+"/conditional-roster/"+slug+".json")
  need(a and b and c and sha(a)==t["dashboard_sha256"] and sha(b)==t["ordered_sha256"] and am["source_sha256"]==bm["source_sha256"]==cm["source_sha256"]==SRC,"Source checksums")
  card=json.loads(a);f=json.loads(b);need(card["race_date"]==D and card["projection_status"]=="prescratch" and f["f4_receipt_sha256"]==card["model_receipts"]["f4_sha256"],"F4 receipt")
  need(len(card["races"])==t["races"] and sum(len(r["entries"]) for r in card["races"])==t["runners"],"Coverage")
  report["rosters"][slug]=json.loads(c)
  for r in card["races"]:
   need(abs(sum(x["win_probability_exact"] for x in r["entries"])-100)<1e-6,"PWIN mass")
   need(all(abs(x["win_probability_exact"]/100-x["f4_probabilities"]["exact_p1"])<1e-8 for x in r["entries"]),"Exact F4 parity")
   report["fields"][slug+"|"+str(r["race_number"])]=dict(post=r["post_time_et"],entries=[[x["program_number"],x["horse_name"],x["trainer"],x["jockey"],x["morning_line"],x["win_probability_exact"]] for x in r["entries"]])
   for x in r["entries"]:
    v=x["win_probability_exact"]/100;ml=re.fullmatch(r"(\d+)[-/](\d+)",x["morning_line"]);net=int(ml[1])/int(ml[2]) if ml else -1
    if net>=6 and v>=1/7 and v*(1+net)-1>=.5:elig[(slug,r["race_number"],str(x["program_number"]))]=(x,r)
 need(len(report["fields"])==76 and sum(len(x["entries"]) for x in report["fields"].values())==663 and sum(len(x["conditional_roster"]) for x in report["rosters"].values())==34,"Full-slate coverage")
 need(sha(compact(report))==p["report"],"Exact reviewed field report changed")
 decisions={(x[0],x[1],str(x[2])):x for x in p["decisions"]}
 need(len(decisions)==len(elig)==22 and set(decisions)==set(elig),"All numerical qualifiers must be reviewed")
 candidates=[]
 for k,d in decisions.items():
  x,r=elig[k];need(d[3]==x["horse_name"] and d[4]==x["morning_line"] and d[5]==x["win_probability_exact"] and d[6] in ("P","H"),"Exact decision mismatch")
  if d[6]=="H":need(isinstance(d[7],str) and len(d[7])>10,"Editorial hold reason missing");continue
  from zoneinfo import ZoneInfo
  post=datetime.strptime(D+" "+r["post_time_et"],"%Y-%m-%d %I:%M %p").replace(tzinfo=ZoneInfo("America/New_York"))
  need(now<post,"Selected race already started")
  v=x["win_probability_exact"]/100;case,evidence,counter=d[7]
  candidates.append(dict(track=names[k[0]],race_number=k[1],program_number=k[2],horse_name=x["horse_name"],original_morning_line=x["morning_line"],pwin_exact=v,pwin_display=round(v*100,1),fair_odds_display=fair(v),betting_case=case,source_causal_evidence=evidence,counterargument_checked=counter,post_time_et=r["post_time_et"],trainer=x["trainer"],jockey=x["jockey"]))
 need(len(candidates)==5,"Editorial approval count")
 proof=compact({"status":"PASS","date":D,"packet_sha256":sha(raw),"canonical_report_sha256":p["report"],"canonical_manifest_sha256":p["manifest"],"source_sha256":SRC,"counts":p["counts"],"reconciliation":p["reconciliation"],"decisions":p["decisions"],"independent_qa_sha256":p["independent_qa"],"frozen_parent_sha256":p["parent"]})
 existing,em=get(PREFIX+"revision-0001.json")
 generated=json.loads(existing)["generated_at"] if existing else now.isoformat().replace("+00:00","Z")
 edition={"schema_version":1,"product_type":"longshot_radar","race_date":D,"revision":1,"status":"prescratch","generated_at":generated,"receipts":{"release_status":"PASS","model_sha256":p["model"],"source_sha256":SRC,"editorial_qa_sha256":sha(proof)},"candidates":candidates}
 node="import {validateLongshotEdition} from './src/longshot-radar.js';let s='';for await(const c of process.stdin)s+=c;process.stdout.write(JSON.stringify(validateLongshotEdition(JSON.parse(s))));"
 proc=subprocess.run(["node","--input-type=module","-e",node],input=compact(edition),capture_output=True);need(proc.returncode==0,"Actual website validator rejected edition")
 validated=proc.stdout;digest=sha(validated)
 for k in ("intelligence/longshot-radar/review/"+D+".json","racing-intelligence/product-tabs/longshot-radar/"+D+".json"):
  prior,_=get(k);need(prior is None or prior==validated,"Conflicting existing customer or review edition")
 mb2,_=get("projections/qa/"+D+"/staged-release.json");need(mb2==mb,"Concurrent upstream release")
 print("RADAR_LOCAL_QA_PASS tracks=8 races=76 active=663 numeric=22 approved=5 held=17",flush=True)
 for k,v in (("qa-0001.json",proof),("revision-0001.json",validated)):
  put(PREFIX+k,v,{"stage_only":"true","sha256":sha(v),"release_at":DUE,"source_sha256":SRC})
 print("RADAR_PRIVATE_STAGE_READBACK_PASS "+digest,flush=True)
 for i in range(120):
  marker,_=get(PREFIX+"prepared-0001.json")
  if marker:
   r=json.loads(marker)
   review,rm=get("intelligence/longshot-radar/review/"+D+".json")
   customer,cm=get("racing-intelligence/product-tabs/longshot-radar/"+D+".json")
   need(r["sha256"]==digest and r["date"]==D and r["release_at"]==DUE and r["product_id"] and r["candidates"]==5 and r.get("catalog_release_at") in (None,"2026-11-29 08:00:00") and review==validated and customer==validated and rm["review_only"]=="true" and cm["customer_publish_approved"]=="true" and cm["content_sha256"]==digest,"Customer readback mismatch")
   req=urllib.request.Request("https://railandryeracing.com/api/products?qa=radar-nov29-live",headers={"Cache-Control":"no-cache","User-Agent":"RailRyeReleaseQA/1"})
   with urllib.request.urlopen(req,timeout=25) as resp:products=json.load(resp)["products"]
   rows=products+[item for pr in products for item in pr.get("included_products",[])]
   if any(pr.get("race_date")==D and pr.get("category")=="Longshot Radar" for pr in rows):
    print("RADAR_CUSTOMER_LIVE_VERIFIED 5 selections "+r["prepared_at"],flush=True);return
  time.sleep(5)
 raise RuntimeError("Private stage verified; customer marker/catalog not yet confirmed")
if __name__=="__main__":
 try:main()
 except Exception as e:raise SystemExit("RADAR_1129_HOLD "+type(e).__name__+": "+str(e)[:160])
