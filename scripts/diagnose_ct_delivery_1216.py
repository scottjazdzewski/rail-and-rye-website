"""Read-only customer catalog diagnosis for the exact Dec16 Charles Town issued revision."""
import os,json,subprocess,urllib.request,hashlib
import boto3
D="2026-12-16";T="charles-town";N="Charles Town"; B="rail-and-rye-private-cards"
s=boto3.client("s3",endpoint_url="https://"+os.environ["TRI_CLOUDFLARE_ACCOUNT_ID"].strip()+".r2.cloudflarestorage.com",region_name="auto",aws_access_key_id=os.environ["TRI_R2_ACCESS_KEY_ID"].strip(),aws_secret_access_key=os.environ["TRI_R2_SECRET_ACCESS_KEY"].strip())
keys=[f"projections/dashboard/{D}/{T}.json",f"projections/f4-ordered/{D}/{T}.json",f"projections/qa/{D}/final-fields/{T}.json",f"racing-intelligence/product-tabs/pick-tickets/{D}/{T}.json",f"pick-tickets/staging/{D}/revision-0001.json",f"pick-tickets/staging/{D}/prepared-0001.json",f"projections/qa/{D}/staged-release.json",f"projections/qa/{D}/staged-catalog-receipt.json"]
objects={}
for k in keys:
 o=s.get_object(Bucket=B,Key=k);raw=o["Body"].read().decode();objects[k]={"raw":raw,"md":o["Metadata"]}
subprocess.run(["node","scripts/diagnose_ct_delivery_1216.mjs"],input=json.dumps({"date":D,"objects":objects}).encode(),check=True)
for path in ("/api/products","/api/race-day-pulse"):
 req=urllib.request.Request("https://railandryeracing.com"+path+"?qa=ct1216-delivery",headers={"Cache-Control":"no-cache","User-Agent":"RailRyeReleaseQA/1"})
 with urllib.request.urlopen(req,timeout=20) as res: v=json.load(res)
 if path.endswith("products"):
  rows=v.get("products",[]);rows=rows+[z for x in rows for z in x.get("included_products",[])]
  print("LIVE_CT_CATALOG",json.dumps([{"category":x.get("category"),"track":x.get("track"),"date":x.get("race_date")} for x in rows if x.get("track")==N and x.get("race_date")==D]),flush=True)
 else:print("LIVE_CT_PULSE",v.get("date"),v.get("status"),sum(x.get("track")==N for x in v.get("items",[])),flush=True)
