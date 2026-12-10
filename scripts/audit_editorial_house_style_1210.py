"""Audit the exact live Dec10 revision 2; adjust only unnecessarily precise layoff intervals, if present."""
import base64, copy, hashlib, json, os, re, subprocess, zlib
from datetime import datetime, timezone
from zoneinfo import ZoneInfo
from pathlib import Path
import boto3
from botocore.exceptions import ClientError
from nacl.public import SealedBox
from pick_private_score_bridge import private_key, BUCKET, REPO
D="2026-12-10"
SRC="269e5861b503c5208e9ee34e0420c9b2094c5316eaa43a6e6208c67a5c15e530"
RAW="5587934e337ff51225f6b8b89492a3797114adf827c73bc99b68f33c48b3d9b5"
CIPHER="e38dda9cb81561b2b6efbb4b53cdc5d6ab65d70d33b143880dd9e9590313cab4"
PREFIX="racing-intelligence/product-tabs/"
def sha(v):return hashlib.sha256(v).hexdigest()
def compact(v):return json.dumps(v,ensure_ascii=False,separators=(",",":"),allow_nan=False).encode()
def need(ok,msg):
 if not ok:raise RuntimeError(msg)
def main():
 need(os.environ.get("GITHUB_REPOSITORY")==REPO and os.environ.get("GITHUB_REF")=="refs/heads/main" and os.environ.get("GITHUB_ACTOR")=="scottjazdzewski","Unauthorized production correction")
 now=datetime.now(timezone.utc)
 need(now.astimezone(ZoneInfo("America/New_York")).date().isoformat()==D and now.astimezone(ZoneInfo("America/New_York")).hour>=3,"Wrong racing day")
 enc=Path("private-ingest/editorial-copy/2026-12-10.enc.txt").read_bytes().strip()
 need(sha(enc)==CIPHER,"Sealed copy checksum")
 z=zlib.decompressobj();raw=z.decompress(SealedBox(private_key()).decrypt(base64.b64decode(enc,validate=True)),100001)
 need(z.eof and not z.unused_data and len(raw)<=100000 and sha(raw)==RAW,"Private copy integrity")
 packet=json.loads(raw)
 need(packet["date"]==D and packet["schema_version"]==1 and packet["source_archive_sha256"]==SRC and packet["status"]=="OWNER_APPROVED_COPY_ONLY_CORRECTION","Wrong review authority")
 specs={PREFIX+"longshot-radar/"+D+".json":("radar","candidates","betting_case",17),PREFIX+"target-list/"+D+".json":("target","targets","analysis",21)}
 need(len(packet["edits"])==38 and {x["product"] for x in packet["edits"]}=={"radar","target"},"Wrong product scope")
 s=boto3.client("s3",endpoint_url="https://"+os.environ["TRI_CLOUDFLARE_ACCOUNT_ID"].strip()+".r2.cloudflarestorage.com",region_name="auto",aws_access_key_id=os.environ["TRI_R2_ACCESS_KEY_ID"].strip(),aws_secret_access_key=os.environ["TRI_R2_SECRET_ACCESS_KEY"].strip())
 def get(k,optional=False):
  try:
   o=s.get_object(Bucket=BUCKET,Key=k);return {"raw":o["Body"].read(524289),"meta":o["Metadata"],"etag":o["ETag"]}
  except ClientError as e:
   if optional and e.response["Error"]["Code"] in ("NoSuchKey","404","NotFound"):return None
   raise
 def put(k,v,prior=None):
  r=s.put_object(Bucket=BUCKET,Key=k,Body=v["raw"],Metadata=v["meta"],ContentType="application/json; charset=utf-8",CacheControl="private,no-store",**({"IfMatch":prior["etag"]} if prior else {"IfNoneMatch":"*"}))
  return {"etag":r["ETag"]}
 def verify(k,v):
  g=get(k);need(g["raw"]==v["raw"] and g["meta"]==v["meta"],"Copy-only readback failure")
 def archive(k,v):
  old=get(k,True)
  if old:need(old["raw"]==v["raw"] and old["meta"]==v["meta"],"Archive identity differs")
  else:put(k,v)
  verify(k,v)
 # Existing customer-approved morning edition is the immutable factual authority.
 manifest=get("projections/qa/"+D+"/staged-release.json")
 need(json.loads(manifest["raw"])["source_sha256"]==SRC and sha(manifest["raw"])=="a137fb5e9eb1b03c5b7df9c76a304f3cb31253d118977a68a1cea4b1bc2238b1","Morning source differs")
 cards=[]
 for t in json.loads(manifest["raw"])["tracks"]:
  o=get("race-day-pulse/prescratch/"+D+"/"+t["slug"]+".json")
  need(sha(o["raw"])==t["dashboard_sha256"],"Morning card changed")
  cards.append(json.loads(o["raw"]))
 need(len(cards)==10 and sum(len(c["races"]) for c in cards)==81,"Canonical slate")
 originals={};updates={};audit=[]
 for k,(mode,rows,field,count) in specs.items():
  old=get(k);body=json.loads(old["raw"])
  root="intelligence/"+("longshot-radar" if mode=="radar" else "target-list")+"/staging/"+D+"/"
  stage=get(root+"revision-0001.json")
  stage_hash=packet["parent_"+mode+"_stage_sha256"]
  need(sha(stage["raw"])==stage_hash==stage["meta"].get("sha256"),"Audited stage changed "+mode)
  proof=get(root+"editorial-decisions-0001.json")
  need(sha(proof["raw"])==packet["parent_editorial_qa_sha256"],"Editorial decision proof changed")
  need(old["meta"].get("customer_publish_approved")=="true" and old["meta"].get("content_sha256")==sha(old["raw"]),"Customer edition approval/hash differs "+mode)
  need(body["race_date"]==D and body["revision"]==2 and old["meta"].get("revision")=="2" and body["status"]==("prescratch" if mode=="radar" else "editorial_update"),"Not the audited morning edition "+mode)
  staged=json.loads(stage["raw"])
  if mode=="target":staged=staged["customer_edition"]
  def identity(row):
   h=row if mode=="radar" else row["attack"]
   return (row["track"],row["race_number"],h["program_number"],h["horse_name"])
  def editid(x):return (x["track"],x["race_number"],x["program_number"],x["horse_name"])
  edits={editid(x):x for x in packet["edits"] if x["product"]==mode}
  stage_rows={identity(x):x for x in staged[rows]}
  need(len(edits)==len(stage_rows)==len(body[rows])==count and set(edits)==set(stage_rows)=={identity(x) for x in body[rows]},"Copy inventory differs")
  new=copy.deepcopy(body);changed=0
  need(old["meta"].get("editorial_copy_sha256")==RAW,"Live revision does not match prior approved correction")
  for row in new[rows]:
   ident=identity(row);edit=edits[ident]
   need(edit["new"]==row[field] and edit["old"]==stage_rows[ident][field],"Prior copy correction identity changed")
   text=row[field]
   def duration(m):
    days=int(m.group(1))
    if days<60: n=(days+3)//7;unit="week"
    elif days<548: n=(days+15)//30;unit="month"
    else: n=(days+182)//365;unit="year"
    # Compound modifier retains grammatical form, e.g. "eight-month layoff".
    if m.group(2):return str(n)+"-"+unit
    return "about "+str(n)+" "+unit+("s" if n!=1 else "")
   # The only automatic edit is a verified numeric duration in existing prose.
   # Preserve adjacent context and avoid duplicate approximate qualifiers.
   text=re.sub(r"\b(?:about\s+|roughly\s+|approximately\s+)?([3-9]\d|[1-9]\d{2,})(\s*[-–—]\s*)days?\b",duration,text,flags=re.I)
   text=re.sub(r"\b(?:about\s+|roughly\s+|approximately\s+)?([3-9]\d|[1-9]\d{2,})()\s+days?\b",duration,text,flags=re.I)
   if text!=row[field]:changed+=1;row[field]=text
  audit.append({"product":mode,"reviewed":count,"rounded":changed})
  if changed:new["revision"]=3
  else: new["revision"]=body["revision"]
  # Revert exactly the allowed text and administrative fields; compare everything else.
  check=copy.deepcopy(new);check["revision"]=body["revision"];check["status"]=body["status"]
  for a,b in zip(check[rows],body[rows]):a[field]=b[field]
  need(check==body,"Non-editorial content changed")
  payload=compact(new)
  validator="""import fs from 'node:fs';import {validateLongshotEdition,readLongshotRadarEdition} from './src/longshot-radar.js';import {validateGPTReleasedTargetList,readTargetListEdition} from './src/target-list.js';import {requireEditorialVoice} from './src/editorial-voice-gate.js';const e=JSON.parse(fs.readFileSync(0,'utf8'));const mode=process.argv[1];if(mode==='radar')validateLongshotEdition(e);else validateGPTReleasedTargetList(e);requireEditorialVoice(e,mode);const rows=mode==='radar'?e.candidates:e.targets;const field=mode==='radar'?'betting_case':'analysis';const key='racing-intelligence/product-tabs/'+(mode==='radar'?'longshot-radar':'target-list')+'/'+e.race_date+'.json';const raw=JSON.stringify(e);const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(raw))),b=>b.toString(16).padStart(2,'0')).join('');const env={CARDS_BUCKET:{list:async()=>({objects:[],truncated:false}),get:async k=>k===key?{text:async()=>raw,customMetadata:{customer_publish_approved:'true',publication_mode:'owner-approved-gpt',revision:String(e.revision),content_sha256:hash}}:null}};const read=await (mode==='radar'?readLongshotRadarEdition(env,e.race_date):readTargetListEdition(env,e.race_date));if(!read||read.revision!==e.revision||JSON.stringify((mode==='radar'?read.candidates:read.targets).map(x=>x[field]))!==JSON.stringify(rows.map(x=>x[field])))throw Error('Protected reader rejects copy correction');"""
  result=subprocess.run(["node","--input-type=module","-e",validator,mode],input=payload,capture_output=True)
  need(result.returncode==0,"Customer edition or voice validation failed for "+mode+" "+result.stderr.decode(errors="replace")[:500])
  parity=subprocess.run(["node","scripts/verify_daily_editorial.mjs",mode],input=compact({"cards":cards,"edition":new}),capture_output=True)
  need(parity.returncode==0,"Morning source parity/voice failed "+mode+" "+parity.stderr.decode(errors="replace")[:400])
  print("TODAY_EDITORIAL_AUDIT_PASS",mode,count,"rounded",changed,flush=True)
  if not changed:continue
  metadata={**old["meta"],"revision":str(new["revision"]),"content_sha256":sha(payload),"editorial_rounding_policy":"RR-NATURAL-LAYOFF-V1","editorial_copy_at":now.isoformat(),"editorial_parent_sha256":sha(old["raw"])}
  originals[k]=old;updates[k]={"raw":payload,"meta":metadata}
 # Preserve both originals and prepared revisions, independently of live keys.
 for k,v in originals.items():
  mode=specs[k][0];root="intelligence/editorial-copy-revisions/"+D+"/"+mode+"/"
  archive(root+"before-"+sha(v["raw"])+".json",v)
  n=updates[k];archive(root+"prepared-"+sha(n["raw"])+".json",n)
 written=[]
 try:
  for k,v in updates.items():
   rev=put(k,v,originals[k]);written.append((k,rev));verify(k,v)
  for k,v in updates.items():verify(k,v)
 except Exception:
  failures=[]
  for k,rev in reversed(written):
   try:put(k,originals[k],rev);verify(k,originals[k])
   except Exception:failures.append(specs[k][0])
  need(not failures,"Rollback incomplete: "+",".join(failures))
  raise
 print("DEC10_FINAL_HOUSE_STYLE_PASS",json.dumps({"date":D,"audited":audit,"customer_objects_written":len(updates),"selection_probability_odds_unchanged":True}),flush=True)
if __name__=="__main__":main()
