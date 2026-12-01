"""Independently certified December 2 Radar prescratch stage. No cross-product writes."""
import os,json,hashlib,base64,zlib,boto3,math,re,subprocess
from pathlib import Path
from datetime import datetime,timezone
from nacl.public import SealedBox
from pick_private_score_bridge import private_key,BUCKET,REPO
from botocore.exceptions import ClientError
D="2026-12-02";DUE=D+"T08:00:00Z";SRC="6f93f8031c066ab612d2e08d902f4c202937b283b529fe319999d6fb33f51887"
PREFIX="intelligence/longshot-radar/staging/"+D+"/"
def sha(b):return hashlib.sha256(b).hexdigest()
def compact(x):return json.dumps(x,separators=(",",":"),ensure_ascii=False,allow_nan=False).encode()
def need(ok,msg):
 if not ok:raise RuntimeError(msg)
def fair(v):
 net=1/v-1
 if net>=5:return str(math.ceil(net-1e-12))+"/1"
 return next(f"{a}/{b}" for a,b in [(1,5),(2,5),(1,2),(3,5),(4,5),(1,1),(6,5),(7,5),(3,2),(8,5),(9,5),(2,1),(5,2),(3,1),(7,2),(4,1),(9,2),(5,1)] if a/b>=net-1e-12)
def main():
 need(os.environ["GITHUB_REPOSITORY"]==REPO,"Wrong repository")
 need(datetime.now(timezone.utc)<datetime.fromisoformat(DUE.replace("Z","+00:00")),"Future edition staging window ended")
 enc=Path("private-ingest/20261202/radar-stage.enc").read_bytes()
 need(sha(enc)=="a332d542a0f84e006dc840e748b584d8c0c820abd8f46fced5d275de7129a268","Cipher hash")
 dec=zlib.decompressobj();raw=dec.decompress(SealedBox(private_key()).decrypt(base64.b64decode(enc,validate=True)),100001)
 need(dec.eof and not dec.unused_data and len(raw)<=100000 and sha(raw)=="efb9bcafc0051816908d1408d7cb16ab1335dfbf433d4e5e685a0a3b85392ca9","Packet integrity")
 p=json.loads(raw);need(p["date"]==D and p["release_at"]==DUE and p["source"]==SRC and p["counts"]==[8,65,570,551,19,22,13,9],"Release identity")
 need(p["parent"]=="bd8c38de63a4c6d055f654347e7eaabe9c7fdbedfd3ea75885b20b46a163158b" and p["ssre"]=="8647b43ce4c45f1d7884a53d77d99458d029f9f87cc16a5c9ff5bf1729426d2a" and p["f4_package"]=="b338773ca34bf5f5cb5efc52bc246c3edc040f05a547ceb5ae056ad05ba3182a","Runtime lineage")
 counts={"CT":(8,68,"Charles Town"),"DED":(8,66,"Delta Downs"),"MNR":(8,71,"Mountaineer"),"PRX":(9,72,"Parx Racing"),"RP":(8,61,"Remington Park"),"TAM":(8,67,"Tampa Bay Downs"),"TP":(9,106,"Turfway Park"),"TUP":(7,40,"Turf Paradise")}
 need(set(p["receipts"])==set(counts) and len(p["cards"])==8 and {c["code"] for c in p["cards"]}==set(counts),"Track coverage")
 eligible={};all_keys=set();cards=[];neutral=0
 for c in p["cards"]:
  t=c["code"];nr,nh,name=counts[t];r=p["receipts"][t]
  need(c["track"]==name and r["races"]==nr and r["runners"]==nh and r["roles"]==2*nh and r["gamma"]==0.925 and len(c["races"])==nr,"Track receipt")
  need(all(re.fullmatch(r"[0-9a-f]{64}",r[k]) for k in ("pwin_sha256","matrix_sha256","pwin_receipt_sha256","f4_receipt_sha256","f4_positions_sha256","source_pdf_sha256")),"Receipt hash")
  neutral+=r["neutral"]; n=0;rr=[]
  for race in c["races"]:
   rn=race["race"];need(isinstance(rn,int) and rn in (range(2,9) if t=='TUP' else range(1,nr+1)) and re.fullmatch(r"\d{1,2}:\d{2} [AP]M",race["post"]),"Race identity")
   es=[];ps=[]
   for x in race["entries"]:
    prog,horse,trainer,jockey,ml,v,p1=x
    key=(t,rn,prog);need(key not in all_keys and all(isinstance(y,str) and y.strip() for y in (prog,horse,trainer,jockey,ml)),"Runner identity");all_keys.add(key)
    need(0<v<1 and abs(v-p1)<1e-12,"PWIN/F4 parity");ps.append(v);n+=1
    m=re.fullmatch(r"(\d+)[-/](\d+)",ml);need(m and int(m[2])>0,"Morning line");net=int(m[1])/int(m[2])
    if net>=6 and v>=1/7 and v*(1+net)-1>=.5:eligible[key]=(name,race,x)
    es.append({"program_number":prog,"horse_name":horse,"trainer":trainer,"jockey":jockey,"morning_line":ml,"win_probability_exact":100*v,"win_probability":round(100*v,1),"f4_probabilities":{"exact_p1":p1}})
   need(abs(sum(ps)-1)<1e-10,"PWIN mass");rr.append({"race_number":rn,"post_time_et":race["post"],"entries":es})
  need(n==nh and {r["race_number"] for r in rr}==set(range(2,9) if t=="TUP" else range(1,nr+1)),"Race coverage")
  cards.append({"schema_version":1,"race_date":D,"track_name":name,"projection_status":"prescratch","races":rr})
 need(len(all_keys)==551 and neutral==51,"Active/neutral coverage")
 need(len(p["conditional_exclusions"])==19 and all(tuple(x[:3]) not in all_keys and x[4]=="CONDITIONAL_NOT_IN_BASELINE" for x in p["conditional_exclusions"]),"Conditional roster")
 ds={tuple(x[:3]):x for x in p["decisions"]};need(len(ds)==len(p["decisions"])==len(eligible)==22 and set(ds)==set(eligible),"Every numerical qualifier must have decision")
 candidates=[]
 for k,d in ds.items():
  name,race,x=eligible[k];prog,horse,trainer,jockey,ml,v,p1=x
  if d[3]=="HOLD":need(isinstance(d[4],str) and len(d[4])>10,"Hold explanation");continue
  need(d[3]=="PASS" and isinstance(d[4],list) and len(d[4])==3,"Editorial evidence")
  case,evidence,counter=d[4]
  need(not re.search(r"\b(?:that matters|which matters|compelling value|intriguing opportunity|poised for|cannot be overlooked|significant upside|worth a look|sneaky contender|credible rebound chance)\b",case,re.I),"Forbidden copy")
  candidates.append(dict(track=name,race_number=k[1],program_number=prog,horse_name=horse,original_morning_line=ml,pwin_exact=v,pwin_display=round(v*100,1),fair_odds_display=fair(v),betting_case=case,source_causal_evidence=evidence,counterargument_checked=counter,post_time_et=race["post"],trainer=trainer,jockey=jockey))
 need(len(candidates)==13,"Editorial approval count")
 independent=compact({"schema_version":1,"date":D,"source_sha256":SRC,"release_at":DUE,"counts":p["counts"],"cards":cards,"receipts":p["receipts"],"conditional_exclusions":p["conditional_exclusions"],"decisions":[x[:4] for x in p["decisions"]]})
 proof=compact({"status":"PASS","date":D,"mode":"INDEPENDENT_TRI_F4","source_sha256":SRC,"packet_sha256":sha(raw),"independent_source_sha256":sha(independent),"counts":p["counts"],"receipts":p["receipts"],"decisions":p["decisions"],"parent":p["parent"],"model":p["model"],"ssre":p["ssre"],"f4_package":p["f4_package"]})
 edition={"schema_version":1,"product_type":"longshot_radar","race_date":D,"revision":1,"status":"prescratch","generated_at":p["generated_at"],"receipts":{"release_status":"PASS","model_sha256":p["model"],"source_sha256":SRC,"editorial_qa_sha256":sha(proof)},"candidates":candidates}
 node="""import {validateLongshotEdition,verifyRadarAgainstStoredTri} from './src/longshot-radar.js';let s='';for await(const c of process.stdin)s+=c;let {edition,cards}=JSON.parse(s);const e=validateLongshotEdition(edition);const prefix='projections/dashboard/'+e.race_date+'/';const map=new Map(cards.map((c,i)=>[prefix+i+'.json',JSON.stringify(c)]));await verifyRadarAgainstStoredTri(e,{CARDS_BUCKET:{list:async()=>({objects:[...map.keys()].map(key=>({key})),truncated:false}),get:async(key)=>map.has(key)?{text:async()=>map.get(key)}:null}});process.stdout.write(JSON.stringify(e));"""
 proc=subprocess.run(["node","--input-type=module","-e",node],input=compact({"edition":edition,"cards":cards}),capture_output=True);need(proc.returncode==0,"Website validator or full-field gate rejected edition")
 validated=proc.stdout
 s=boto3.client("s3",endpoint_url="https://"+os.environ["TRI_CLOUDFLARE_ACCOUNT_ID"].strip()+".r2.cloudflarestorage.com",region_name="auto",aws_access_key_id=os.environ["TRI_R2_ACCESS_KEY_ID"].strip(),aws_secret_access_key=os.environ["TRI_R2_SECRET_ACCESS_KEY"].strip())
 def get(k):
  try:
   o=s.get_object(Bucket=BUCKET,Key=k);return o["Body"].read(),o.get("Metadata",{})
  except ClientError as e:
   if e.response["Error"]["Code"] in ("404","NoSuchKey","NotFound"):return None,{}
   raise
 def put(k,b,extra={}):
  meta={"stage_only":"true","sha256":sha(b),"release_at":DUE,"source_sha256":SRC,**extra}
  old,om=get(k)
  need(old is None or (old==b and all(om.get(a)==v for a,v in meta.items())),"Existing private object conflict")
  if old is None:s.put_object(Bucket=BUCKET,Key=k,Body=b,ContentType="application/json",CacheControl="private,no-store",Metadata=meta,IfNoneMatch="*")
  rb,rm=get(k);need(rb==b and all(rm.get(a)==v for a,v in meta.items()),"Private readback failure")
 for k in ("intelligence/longshot-radar/review/"+D+".json","racing-intelligence/product-tabs/longshot-radar/"+D+".json"):
  old,_=get(k);need(old is None or old==validated,"Existing conflicting edition")
 print("RADAR_LOCAL_QA_PASS tracks=8 races=65 active=551 roles=1102 neutral=51 numeric=22 approved=13 pending_owner=9",flush=True)
 put(PREFIX+"independent-source-0001.json",independent)
 put(PREFIX+"qa-0001.json",proof)
 put(PREFIX+"revision-0001.json",validated,{"independent_tri_f4":"true","independent_source_sha256":sha(independent)})
 print("RADAR_PRIVATE_STAGE_READBACK_PASS "+sha(validated)+" release_at="+DUE,flush=True)
if __name__=="__main__":
 try:main()
 except Exception as e:raise SystemExit("RADAR_1202_HOLD "+type(e).__name__+": "+str(e)[:160])
