"""Nov 30 only: independently verified Radar future catalog queue, no other product or worker deployment."""
import os,json,hashlib,boto3,subprocess,re,urllib.request,urllib.error,uuid
from datetime import datetime,timezone
from botocore.exceptions import ClientError
from pick_private_score_bridge import BUCKET,REPO
D="2026-11-30";DUE=D+"T08:00:00Z";SQLDUE=D+" 08:00:00";EXP="2026-12-01 08:00:00"
SRC="60021a9621fda24a748802c16cad0d55f75070e3d0d5eb0a4edb68ee669050a1"; DIGEST="8922b04f5664b980c4cfa748cb26b1aa2428a6959efe8ae1e142c34995d71419"
PREFIX="intelligence/longshot-radar/staging/"+D+"/"
def sha(b):return hashlib.sha256(b).hexdigest()
def compact(o):return json.dumps(o,separators=(",",":"),ensure_ascii=False,allow_nan=False).encode()
def need(x,msg):
 if not x:raise RuntimeError(msg)
def main():
 need(os.environ["GITHUB_REPOSITORY"]==REPO,"Wrong repository")
 need(datetime.now(timezone.utc)<datetime.fromisoformat(DUE.replace("Z","+00:00")),"Past future-release cutoff")
 token=os.environ.get("CLOUDFLARE_API_TOKEN","").strip()
 need(token,"No existing D1-authorized Cloudflare API token in workflow; private stage remains verified")
 account=os.environ["TRI_CLOUDFLARE_ACCOUNT_ID"].strip()
 db="9109de34-c3f1-4482-af87-02c3461b84f1"
 def query(sql=None,params=[],batch=None):
  data={"batch":batch} if batch is not None else {"sql":sql,"params":params}
  req=urllib.request.Request(f"https://api.cloudflare.com/client/v4/accounts/{account}/d1/database/{db}/query",data=compact(data),headers={"Authorization":"Bearer "+token,"Content-Type":"application/json"})
  try:
   with urllib.request.urlopen(req,timeout=30) as resp:res=json.load(resp)
  except urllib.error.HTTPError as e:raise RuntimeError("D1 scoped API rejected request HTTP "+str(e.code)) from None
  need(res.get("success") is True and all(r.get("success") is True for r in res["result"]),"D1 query failed")
  return res["result"]
 def rows(sql,params=[]):return query(sql,params)[0]["results"]
 s=boto3.client("s3",endpoint_url="https://"+account+".r2.cloudflarestorage.com",region_name="auto",aws_access_key_id=os.environ["TRI_R2_ACCESS_KEY_ID"].strip(),aws_secret_access_key=os.environ["TRI_R2_SECRET_ACCESS_KEY"].strip())
 def get(k):
  try:
   o=s.get_object(Bucket=BUCKET,Key=k);return o["Body"].read(),o.get("Metadata",{})
  except ClientError as e:
   if e.response["Error"]["Code"] in ("404","NoSuchKey","NotFound"):return None,{}
   raise
 def put(k,b,meta):
  old,om=get(k)
  need(old is None or old==b,"Conflicting existing dated object")
  if old is None:s.put_object(Bucket=BUCKET,Key=k,Body=b,ContentType="application/json",CacheControl="private,no-store",Metadata=meta,IfNoneMatch="*")
  rb,rm=get(k);need(rb==b and all(rm.get(x)==v for x,v in meta.items()),"Private readback failed")
 raw,rm=get(PREFIX+"revision-0001.json");proof,pm=get(PREFIX+"qa-0001.json");source,sm=get(PREFIX+"independent-source-0001.json")
 need(raw and proof and source and sha(raw)==DIGEST and rm["sha256"]==DIGEST and rm["independent_tri_f4"]=="true" and rm["release_at"]==DUE and rm["source_sha256"]==SRC,"Stage digest")
 ed=json.loads(raw);p=json.loads(proof);q=json.loads(source)
 need(ed["receipts"]["editorial_qa_sha256"]==sha(proof)==pm["sha256"] and sha(source)==p["independent_source_sha256"]==rm["independent_source_sha256"]==sm["sha256"] and p["mode"]=="INDEPENDENT_TRI_F4" and q["counts"]==[4,35,282,280,2,20,7,13] and q["source_sha256"]==SRC and q["date"]==D,"Independent evidence mismatch")
 node="""import {validateLongshotEdition,verifyRadarAgainstStoredTri} from './src/longshot-radar.js';let s='';for await(const c of process.stdin)s+=c;const {edition,cards}=JSON.parse(s);const e=validateLongshotEdition(edition);const prefix='projections/dashboard/'+e.race_date+'/';const m=new Map(cards.map((c,i)=>[prefix+i+'.json',JSON.stringify(c)]));await verifyRadarAgainstStoredTri(e,{CARDS_BUCKET:{list:async()=>({objects:[...m.keys()].map(key=>({key})),truncated:false}),get:async(key)=>m.has(key)?{text:async()=>m.get(key)}:null}});if(e.candidates.length!==7)throw Error('candidate count');process.stdout.write(JSON.stringify(e));"""
 proc=subprocess.run(["node","--input-type=module","-e",node],input=compact({"edition":ed,"cards":q["cards"]}),capture_output=True);need(proc.returncode==0 and proc.stdout==raw,"Website validation readback mismatch")
 # Use only the existing default, existing product identity and future schedule.
 # Never alter unrelated category/date rows, archived products, prices or memberships.
 existing_sql="SELECT p.id,p.status,p.price_cents,p.pdf_key,p.pdf_expires_at,s.release_at FROM products p LEFT JOIN product_release_schedule s ON s.product_id=p.id WHERE p.category='Longshot Radar' AND p.race_date=? AND LOWER(COALESCE(TRIM(p.track),''))='' AND p.status<>'archived' AND (p.pdf_key IS NULL OR p.pdf_key<>'__rr_bundle__') AND NOT EXISTS(SELECT 1 FROM bundle_only_assets a WHERE a.product_id=p.id)"
 existing=rows(existing_sql,[D])
 need(len(existing)<=1,"Conflicting Radar catalog entries")
 if existing:
  e=existing[0];need(e["status"]=="published" and e["pdf_key"] in (None,"") and e["release_at"]==SQLDUE and e["pdf_expires_at"]==EXP,"Existing catalog schedule conflict");pid=e["id"]
 else:
  prices=rows("SELECT price_cents FROM gpt_product_price_defaults WHERE category='Longshot Radar'")
  need(len(prices)==1 and 50<=prices[0]["price_cents"]<=500000,"Existing Radar price default unavailable")
  b=bytearray(hashlib.sha256(("rr-gpt-product-v1|Longshot Radar|"+D+"|").encode()).digest()[:16]);b[6]=(b[6]&15)|80;b[8]=(b[8]&63)|128;pid=str(uuid.UUID(bytes=bytes(b)))
  need(not rows("SELECT id FROM products WHERE id=?",[pid]),"Deterministic product identity occupied")
 # All validation and D1 preflight passed. Same private review/customer semantics as the established scheduler.
 rkey="intelligence/longshot-radar/review/"+D+".json";ckey="racing-intelligence/product-tabs/longshot-radar/"+D+".json"
 put(rkey,raw,{"review_only":"true","revision":"1","source_sha256":SRC,"staged_release_at":DUE,"content_sha256":DIGEST})
 old,om=get(ckey)
 if old is None:
  put(ckey,raw,{"customer_publish_approved":"true","publication_mode":"owner-approved-gpt","revision":"1","content_sha256":DIGEST,"source_sha256":SRC,"release_status":"PASS","published_at":datetime.now(timezone.utc).isoformat()})
 else:need(old==raw and om.get("customer_publish_approved")=="true" and om.get("content_sha256")==DIGEST,"Conflicting customer copy")
 need(datetime.now(timezone.utc)<datetime.fromisoformat(DUE.replace("Z","+00:00")),"Release cutoff passed")
 if not existing:
  # Atomic pair, no price override, and refuse concurrent duplicates rather than create a second product.
  title="Longshot Radar — "+D;slug="longshot-radar-"+D+"-"+pid[:8]
  desc="Digital access to the published Longshot Radar edition dated "+D+". Open it in the Rail & Rye Racing Intelligence Hub."
  query(batch=[
   {"sql":"INSERT INTO products(id,title,slug,category,race_date,track,description,price_cents,pdf_key,image_url,status,pdf_expires_at) SELECT ?,?,?,'Longshot Radar',?,'',?,price_cents,NULL,NULL,'published',? FROM gpt_product_price_defaults WHERE category='Longshot Radar' AND NOT EXISTS (SELECT 1 FROM products WHERE category='Longshot Radar' AND race_date=? AND COALESCE(TRIM(track),'')='' AND status<>'archived')","params":[pid,title,slug,D,desc,EXP,D]},
   {"sql":"INSERT INTO product_release_schedule(product_id,release_at) SELECT id,? FROM products WHERE id=? AND category='Longshot Radar' AND race_date=? AND status='published' AND pdf_expires_at=?","params":[SQLDUE,pid,D,EXP]}
  ])
 actual=rows(existing_sql,[D]);need(len(actual)==1 and actual[0]["id"]==pid and actual[0]["status"]=="published" and actual[0]["release_at"]==SQLDUE and actual[0]["pdf_expires_at"]==EXP,"Catalog timing readback")
 req=urllib.request.Request("https://railandryeracing.com/api/products?qa=radar-nov30-future",headers={"Cache-Control":"no-cache","User-Agent":"RailRyeReleaseQA/1"})
 with urllib.request.urlopen(req,timeout=25) as resp:products=json.load(resp)["products"]
 all_rows=products+[item for pr in products for item in pr.get("included_products",[])]
 need(not any(pr.get("race_date")==D and pr.get("category")=="Longshot Radar" for pr in all_rows),"Future product unexpectedly public")
 marker={"date":D,"sha256":DIGEST,"prepared_at":datetime.now(timezone.utc).isoformat().replace("+00:00","Z"),"release_at":DUE,"product_id":pid,"candidates":7,"catalog_release_at":SQLDUE}
 old,_=get(PREFIX+"prepared-0001.json")
 if old:
  prev=json.loads(old);need(all(prev.get(k)==v for k,v in marker.items() if k!="prepared_at"),"Existing marker conflict")
 else:put(PREFIX+"prepared-0001.json",compact(marker),{"sha256":sha(compact(marker))})
 print("RADAR_CUSTOMER_CATALOG_QUEUED_VERIFIED 7 selections release_at="+DUE,flush=True)
if __name__=="__main__":
 try:main()
 except Exception as e:raise SystemExit("RADAR_1130_QUEUE_HOLD "+type(e).__name__+": "+str(e)[:160])
