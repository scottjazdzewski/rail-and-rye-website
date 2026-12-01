"""Add only the newly supplied Mahoning Valley card to the certified Dec 1 Radar."""
import os,json,hashlib,base64,zlib,boto3,subprocess,math,re,urllib.request
from pathlib import Path
from datetime import datetime,timezone
from zoneinfo import ZoneInfo
from nacl.public import SealedBox
from botocore.exceptions import ClientError
from pick_private_score_bridge import private_key,BUCKET,REPO
D="2026-12-01";DUE=D+"T08:00:00Z";P="intelligence/longshot-radar/staging/"+D+"/"
BASE="63a1493fd79741c2ef84cfa4ff5b6fbaf454b7c53c946cba76f226314b36b7e4"
PDF="d77d7e3a46fb745e50493a15a16ff420466b875688c96bfebaf6d32813d6335f"
OLD_SRC="e17fd42726e7b159a18edcc49376e316e0d3a7ba5d2dfdae6acdecef1a70dbf4"
def sha(x):return hashlib.sha256(x).hexdigest()
def compact(x):return json.dumps(x,separators=(",",":"),ensure_ascii=False,allow_nan=False).encode()
def need(ok,msg):
 if not ok:raise RuntimeError(msg)
def main():
 need(os.environ["GITHUB_REPOSITORY"]==REPO,"Wrong repository")
 now=datetime.now(timezone.utc)
 need(datetime.fromisoformat(DUE.replace("Z","+00:00"))<=now<datetime.fromisoformat("2026-12-01T17:15:00+00:00"),"Outside authorized pre-first-post supplement window")
 enc=Path("private-ingest/20261201/radar-mvr.enc").read_bytes()
 need(sha(enc)=="8fe96f891bcfcce2fbe841fa5e818a6bf65d1111fe2bfebdd41ad717cc739ee2","Cipher integrity")
 dec=zlib.decompressobj();raw=dec.decompress(SealedBox(private_key()).decrypt(base64.b64decode(enc,validate=True)),100001)
 need(dec.eof and not dec.unused_data and len(raw)<=100000 and sha(raw)=="7e30b2829d9394f31e630a6b405bb90180eb8ee934161130fdbb5b07db1b5405","Packet integrity")
 p=json.loads(raw);need(p["date"]==D and p["base_digest"]==BASE and p["original_source"]==OLD_SRC and p["new_source"]==PDF and p["counts"]==[8,54,1,1,0],"Supplement identity")
 need(p["source_manifest"]=={"original_timeform_zip_sha256":OLD_SRC,"supplement_mvr_pdf_sha256":PDF},"Combined source binding")
 need(p["model"]=="2aebbefbb8d568c5f5d8fbf5f4be7e1712217d320266fe07200d6c61b1b30d84" and p["parent"]=="bd8c38de63a4c6d055f654347e7eaabe9c7fdbedfd3ea75885b20b46a163158b" and p["ssre"]=="8647b43ce4c45f1d7884a53d77d99458d029f9f87cc16a5c9ff5bf1729426d2a" and p["f4_package"]=="b338773ca34bf5f5cb5efc52bc246c3edc040f05a547ceb5ae056ad05ba3182a","Frozen authority")
 r=p["receipt"];need(r["races"]==8 and r["runners"]==54 and r["roles"]==108 and r["neutral"]==2 and r["gamma"]==.925 and r["source_pdf_sha256"]==PDF and r["swd_effective_params_sha256"]=="b1634e0b524e8a80eb274a743f5cc08192ba5546cefbe6002d18c8821d6925b2","Model receipt")
 need(all(re.fullmatch(r"[0-9a-f]{64}",r[k]) for k in ("pwin_sha256","matrix_sha256","pwin_receipt_sha256","f4_receipt_sha256","f4_positions_sha256")),"Receipt hash")
 c=p["card"];need(c["code"]=="MVR" and c["track"]=="Mahoning Valley" and len(c["races"])==8,"Track identity")
 eligible={};seen=set();rr=[]
 for i,race in enumerate(c["races"],1):
  need(race["race"]==i and len(race["entries"])==[6,6,6,6,8,7,6,9][i-1] and re.fullmatch(r"\d{1,2}:\d{2} [AP]M",race["post"]),"Official entries count/time")
  es=[];mass=0
  for x in race["entries"]:
   prog,horse,trainer,jockey,ml,v,p1=x;k=(i,prog)
   need(k not in seen and all(isinstance(z,str) and z.strip() for z in (prog,horse,trainer,jockey,ml)),"Runner identity")
   seen.add(k);need(0<v<1 and abs(v-p1)<1e-12,"PWIN/F4 parity");mass+=v
   m=re.fullmatch(r"(\d+)[-/](\d+)",ml);need(m and int(m[2])>0,"ML");net=int(m[1])/int(m[2])
   if net>=6 and v>=1/7 and v*(1+net)-1>=.5:eligible[k]=(x,race["post"])
   es.append(dict(program_number=prog,horse_name=horse,trainer=trainer,jockey=jockey,morning_line=ml,win_probability_exact=100*v,win_probability=round(100*v,1),f4_probabilities={"exact_p1":p1}))
  need(abs(mass-1)<1e-10,"Whole field mass");rr.append(dict(race_number=i,post_time_et=race["post"],entries=es))
 need(len(seen)==54 and set(eligible)=={(3,"4")} and p["decision"][:3]==[3,"4","PASS"],"Complete editorial coverage")
 x,post=eligible[(3,"4")];prog,horse,trainer,jockey,ml,v,p1=x;need(horse=="Game Maker (IRE)" and ml=="10-1","Selection identity")
 case,evidence,counter=p["decision"][3]
 candidate=dict(track=c["track"],race_number=3,program_number=prog,horse_name=horse,original_morning_line=ml,pwin_exact=v,pwin_display=round(100*v,1),fair_odds_display=str(math.ceil(1/v-1))+"/1",betting_case=case,source_causal_evidence=evidence,counterargument_checked=counter,post_time_et=post,trainer=trainer,jockey=jockey)
 s=boto3.client("s3",endpoint_url="https://"+os.environ["TRI_CLOUDFLARE_ACCOUNT_ID"].strip()+".r2.cloudflarestorage.com",region_name="auto",aws_access_key_id=os.environ["TRI_R2_ACCESS_KEY_ID"].strip(),aws_secret_access_key=os.environ["TRI_R2_SECRET_ACCESS_KEY"].strip())
 def get(k):
  try:
   o=s.get_object(Bucket=BUCKET,Key=k);return o["Body"].read(),o.get("Metadata",{}),o["ETag"]
  except ClientError as e:
   if e.response["Error"]["Code"] in ("404","NoSuchKey","NotFound"):return None,{},None
   raise
 def immutable(k,b,meta):
  old,om,_=get(k)
  if old is None:s.put_object(Bucket=BUCKET,Key=k,Body=b,ContentType="application/json",CacheControl="private,no-store",Metadata=meta,IfNoneMatch="*")
  old,om,_=get(k);need(old==b and all(om.get(a)==v for a,v in meta.items()),"Immutable supplement mismatch")
 files={}
 for k in ("revision-0001.json","independent-source-0001.json","qa-0001.json"):
  b,m,_=get(P+k);need(b is not None,"Original staging proof absent");files[P+k]={"raw":b.decode(),"meta":m}
 stage=files[P+"revision-0001.json"];old=stage["raw"].encode();need(sha(old)==BASE and stage["meta"]["sha256"]==BASE,"Original edition changed")
 ed=json.loads(old);need(ed["revision"]==1 and ed["status"]=="prescratch" and len(ed["candidates"])==4,"Original selection count")
 marker,_,_=get(P+"prepared-0001.json");need(marker,"Original customer catalog receipt missing")
 m=json.loads(marker);need(m["date"]==D and m["sha256"]==BASE and m["candidates"]==4 and m["product_id"] and m["release_at"]==DUE,"Original catalog receipt changed")
 # Protect original exact data and candidate rows; supplement source is independently verified.
 combined_source=sha(compact(p["source_manifest"]))
 qa=compact({"status":"PASS","date":D,"mode":"SUPPLEMENTAL_PRESCRATCH","prior_edition_sha256":BASE,"prior_editorial_qa_sha256":ed["receipts"]["editorial_qa_sha256"],"supplement_packet_sha256":sha(raw),"source_manifest":p["source_manifest"],"source_sha256":combined_source,"counts":[5,41,303,300,3,16,5,11],"receipt":p["receipt"],"decision":p["decision"],"roster_status":p["roster_status"]})
 edition={**ed,"revision":2,"generated_at":p["generated_at"],"receipts":{**ed["receipts"],"source_sha256":combined_source,"editorial_qa_sha256":sha(qa)},"candidates":ed["candidates"]+[candidate]}
 supplemental={"schema_version":1,"race_date":D,"track_name":"Mahoning Valley","projection_status":"prescratch","races":rr}
 js="""import {verifyIndependentDecember1Radar} from './src/longshot-radar-staging.js';import {validateLongshotEdition,verifyRadarAgainstStoredTri,publishGPTLongshotRadarTab,readLongshotRadarEdition} from './src/longshot-radar.js';import {createHash} from 'node:crypto';let s='';for await(const c of process.stdin)s+=c;const {files,p,edition,supplemental}=JSON.parse(s);const st=files[p+'revision-0001.json'],prior=validateLongshotEdition(JSON.parse(st.raw)),digest=createHash('sha256').update(st.raw).digest('hex');await verifyIndependentDecember1Radar(prior,{CARDS_BUCKET:{get:async k=>files[k]?{text:async()=>files[k].raw,customMetadata:files[k].meta}:null}},st.meta,digest);const e=validateLongshotEdition(edition);if(JSON.stringify(e.candidates.slice(0,4))!==JSON.stringify(prior.candidates)||e.candidates.length!==5)throw Error('Original candidates changed');const cards=[...JSON.parse(files[p+'independent-source-0001.json'].raw).cards,supplemental],prefix='projections/dashboard/'+e.race_date+'/',dest='racing-intelligence/product-tabs/longshot-radar/'+e.race_date+'.json',review='intelligence/longshot-radar/review/'+e.race_date+'.json';const mem=new Map(cards.map((c,i)=>[prefix+i+'.json',{text:async()=>JSON.stringify(c),json:async()=>c,customMetadata:{}}]));const raw=JSON.stringify(e);mem.set(review,{text:async()=>raw,customMetadata:{review_only:'true'}});mem.set(dest,{text:async()=>st.raw,customMetadata:{revision:'1',customer_publish_approved:'true'}});const env={CARDS_BUCKET:{list:async({prefix})=>({objects:[...mem.keys()].filter(k=>k.startsWith(prefix)).map(key=>({key})),truncated:false}),get:async k=>mem.get(k)||null,put:async(k,v,o)=>mem.set(k,{text:async()=>v,json:async()=>JSON.parse(v),raw:v,customMetadata:o.customMetadata})}};await verifyRadarAgainstStoredTri(e,env);const pub=await publishGPTLongshotRadarTab(env,e.race_date),read=await readLongshotRadarEdition(env,e.race_date);if(pub.revision!==2||pub.candidates!==5||read?.candidates?.length!==5)throw Error('Protected reader mismatch');const out=mem.get(dest);process.stdout.write(JSON.stringify({raw:out.raw,meta:out.customMetadata}));"""
 v=subprocess.run(["node","--input-type=module","-e",js],input=compact(dict(files=files,p=P,edition=edition,supplemental=supplemental)),capture_output=True)
 need(v.returncode==0,"Actual website verifier or customer reader rejected combined edition")
 result=json.loads(v.stdout);new=result["raw"].encode();digest=sha(new);need(result["meta"]["content_sha256"]==digest,"Combined serialization")
 review="intelligence/longshot-radar/review/"+D+".json";customer="racing-intelligence/product-tabs/longshot-radar/"+D+".json"
 # Require current objects to still be original or the exact idempotent revision.
 for k,approval in ((review,"review_only"),(customer,"customer_publish_approved")):
  b,md,etag=get(k);need(b in (old,new) and md.get(approval)=="true" and md.get("revision")==("1" if b==old else "2"),"Conflicting current edition; do not overwrite")
 immutable(P+"mvr-supplement-source-0002.json",raw,{"sha256":sha(raw),"source_sha256":PDF,"release_at":DUE})
 immutable(P+"qa-0002.json",qa,{"sha256":sha(qa),"source_sha256":combined_source,"release_at":DUE})
 immutable(P+"revision-0002.json",new,{"sha256":digest,"source_sha256":combined_source,"release_at":DUE})
 print("RADAR_MVR_QA_PASS tracks=5 races=41 active=300 qualifiers=16 selections=5 original_preserved=4",flush=True)
 def replace(k,meta,approval):
  b,md,etag=get(k);need(b in (old,new) and md.get(approval)=="true","Concurrent revision change")
  if b==old:
   need(datetime.now(timezone.utc)<datetime.fromisoformat("2026-12-01T17:15:00+00:00"),"First post passed")
   s.put_object(Bucket=BUCKET,Key=k,Body=new,ContentType="application/json; charset=utf-8",CacheControl="private,no-store",Metadata=meta,IfMatch=etag)
  rb,rm,_=get(k);need(rb==new and rm.get(approval)=="true" and rm.get("revision")=="2" and rm.get("content_sha256")==digest,"Revision readback failure")
 replace(review,{"review_only":"true","revision":"2","source_sha256":combined_source,"staged_release_at":DUE,"content_sha256":digest},"review_only")
 replace(customer,result["meta"],"customer_publish_approved")
 receipt=compact({"date":D,"revision":2,"status":"VERIFIED_CUSTOMER_PROMOTION","sha256":digest,"prior_sha256":BASE,"release_at":DUE,"product_id":m["product_id"],"candidates":5,"original_candidates_preserved":4,"supplement_source_sha256":PDF,"qa_sha256":sha(qa)})
 immutable(P+"published-0002.json",receipt,{"sha256":sha(receipt)})
 print("RADAR_MVR_CUSTOMER_R2_READBACK_PASS revision=2 candidates=5 sha="+digest,flush=True)
 req=urllib.request.Request("https://railandryeracing.com/api/products?qa=radar-mvr-supplement",headers={"Cache-Control":"no-cache","User-Agent":"RailRyeReleaseQA/1"})
 with urllib.request.urlopen(req,timeout=20) as resp:products=json.load(resp)["products"]
 rows=products+[x for pr in products for x in pr.get("included_products",[])]
 need(any(pr.get("race_date")==D and pr.get("category")=="Longshot Radar" and pr.get("id")==m["product_id"] for pr in rows),"Revised customer object verified, catalog visibility not confirmed")
 print("RADAR_MVR_LIVE_CATALOG_PASS existing_product_preserved=1",flush=True)
if __name__=="__main__":
 try:main()
 except Exception as e:raise SystemExit("RADAR_MVR_HOLD "+type(e).__name__+": "+str(e)[:160])
