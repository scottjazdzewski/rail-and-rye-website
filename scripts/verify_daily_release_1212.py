"""Read-only December 12 customer release audit. No private content logged."""
import boto3,hashlib,json,os,re,urllib.request
from botocore.exceptions import ClientError
D="2026-12-12"; S="a07b41377da72626d5e7bd46639fa6652a0b7aeac3a4621b172f50898401899d"
T={"Belmont Park":15,"Charles Town":11,"Delta Downs":11,"Fair Grounds":14,"Gulfstream Park":17,"Los Alamitos Race Course":12,"Laurel Park":13,"Oaklawn Park":15,"Remington Park":8,"Tampa Bay Downs":13,"Turfway Park":14,"Turf Paradise":7,"Woodbine":14}
s=boto3.client("s3",endpoint_url="https://"+os.environ["TRI_CLOUDFLARE_ACCOUNT_ID"].strip()+".r2.cloudflarestorage.com",region_name="auto",aws_access_key_id=os.environ["TRI_R2_ACCESS_KEY_ID"].strip(),aws_secret_access_key=os.environ["TRI_R2_SECRET_ACCESS_KEY"].strip())
def get(k):
 try:
  o=s.get_object(Bucket="rail-and-rye-private-cards",Key=k);return o["Body"].read(),o.get("Metadata",{})
 except ClientError as e:
  if e.response["Error"]["Code"] in ("404","NoSuchKey","NotFound"):return None,{}
  raise
def sha(b):return hashlib.sha256(b).hexdigest()
def slug(x):return re.sub("[^a-z0-9]+","-",x.lower()).strip("-")
for kind,prefix,n,field in [("RADAR","intelligence/longshot-radar/staging/",16,"candidates"),("TARGET","intelligence/target-list/staging/",25,"targets")]:
 stage,sm=get(prefix+D+"/revision-0001.json"); prep,_=get(prefix+D+"/prepared-0001.json")
 raw,md=get("racing-intelligence/product-tabs/"+("longshot-radar" if kind=="RADAR" else "target-list")+"/"+D+".json")
 p=json.loads(prep) if prep else {}; q=json.loads(raw) if raw else {}
 print(kind+"_READBACK",json.dumps({"stage":bool(stage),"receipt":bool(prep),"receipt_matches":bool(stage and p.get("sha256")==sha(stage)),"customer_approved":md.get("customer_publish_approved")=="true","customer_hash":bool(raw and sha(raw)==md.get("content_sha256")),"customer_count":len(q.get(field,[])),"product_id_present":bool(p.get("product_id")),"expected":n}),flush=True)
stage,sm=get("pick-tickets/staging/"+D+"/revision-0001.json");prep,_=get("pick-tickets/staging/"+D+"/prepared-0001.json")
p=json.loads(prep) if prep else {}; verified={}
for name,count in T.items():
 raw,m=get("racing-intelligence/product-tabs/pick-tickets/"+D+"/"+slug(name)+".json")
 if raw and m.get("customer_publish_approved")=="true" and sha(raw)==m.get("content_sha256"):
  q=json.loads(raw)
  if q.get("track")==name and q.get("date")==D and len(q.get("sequences",[]))==count:verified[name]=count
print("PICK_READBACK",json.dumps({"stage":bool(stage),"receipt":bool(prep),"receipt_matches":bool(stage and p.get("sha256")==sha(stage)),"verified_tracks":len(verified),"sequences":sum(verified.values()),"missing":sorted(set(T)-set(verified))}),flush=True)
try:
 req=urllib.request.Request("https://railandryeracing.com/api/products?qa=20261212-release",headers={"Cache-Control":"no-cache","User-Agent":"RailRyeReleaseQA/1"})
 with urllib.request.urlopen(req,timeout=20) as response: products=json.load(response)["products"]
 rows=products+[x for p in products for x in p.get("included_products",[])]
 cats={}
 for p in rows:
  if p.get("race_date")==D:cats.setdefault(p.get("category"),set()).add(p.get("track") or "all")
 print("PUBLIC_CATALOG",json.dumps({k:sorted(v) for k,v in cats.items()}),flush=True)
except Exception as e:print("PUBLIC_CATALOG_UNAVAILABLE",type(e).__name__,flush=True)
