import os,json,hashlib,urllib.request,boto3
from collections import Counter
from pick_private_score_bridge import BUCKET
D="2026-11-29"
s=boto3.client("s3",endpoint_url="https://"+os.environ["TRI_CLOUDFLARE_ACCOUNT_ID"].strip()+".r2.cloudflarestorage.com",region_name="auto",aws_access_key_id=os.environ["TRI_R2_ACCESS_KEY_ID"].strip(),aws_secret_access_key=os.environ["TRI_R2_SECRET_ACCESS_KEY"].strip())
def get(k):
 o=s.get_object(Bucket=BUCKET,Key=k);raw=o["Body"].read();return json.loads(raw),o["Metadata"],hashlib.sha256(raw).hexdigest()
for slug in ["belmont-park","churchill-downs","gulfstream-park","laurel-park","mahoning-valley","woodbine","del-mar","mountaineer"]:
 b,m,bh=get(f"projections/dashboard/{D}/{slug}.json"); f,fm,fh=get(f"projections/f4-ordered/{D}/{slug}.json")
 print("CANONICAL",slug,b.get("projection_status"),len(b["races"]),sum(len(r["entries"]) for r in b["races"]),m.get("customer_publish_approved"),m.get("stage"),flush=True)
 try:
  p,pm,ph=get(f"projections/qa/{D}/final-fields/{slug}.json");print("FIELD_RECEIPT",slug,p["status"],p.get("dashboard_sha256")==bh,p.get("ordered_sha256")==fh,flush=True)
 except Exception as e: print("NO_RECEIPT",slug,type(e).__name__,flush=True)
 if slug not in ("del-mar","mountaineer"):continue
 v,vm,vh=get(f"pick-tickets/certified-fields/{D}/{slug}.json");d=json.loads(v["dashboard"]);o=json.loads(v["ordered"]);p=v["proof"]
 print("REUSABLE_FIELDS",slug,{"scope":v["scope"],"status":d["projection_status"],"card_keys":sorted(d.keys()),"race_keys":sorted(d["races"][0].keys()),"entry_keys":sorted(d["races"][0]["entries"][0].keys()),"prior_race_keys":sorted(b["races"][0].keys()),"prior_entry_keys":sorted(b["races"][0]["entries"][0].keys()),"proof_keys":sorted(p.keys()),"ssre_keys":sorted(p["ssre"].keys()),"ordered_keys":sorted(o.keys()),"runner_count":sum(len(r["entries"]) for r in d["races"]),"metric_count":Counter(len(e.get("metrics",[])) for r in d["races"] for e in r["entries"]),"pace_count":sum(bool(r.get("pace_meta")) for r in d["races"]),"badge_source_sha256":d.get("badge_source_sha256"),"ordered_badge_sha256":o.get("badge_sha256"),"official_at":p["races"][0]["official_retrieved_at"],"notice":p["latest_notice_sha256"],"scratches":{r["race_number"]:[e["program_number"] for e in r["scratches"]] for r in d["races"]}},flush=True)
try:
 req=urllib.request.Request("https://railandryeracing.com/api/products",headers={"User-Agent":"RailRyeReleaseQA/1","Cache-Control":"no-cache"});v=json.load(urllib.request.urlopen(req,timeout=20))
 print("CATALOG",sorted({p.get("track") for p in v.get("products",[]) if p.get("category")=="Race Cards" and p.get("race_date")==D and p.get("track")}),flush=True)
except Exception as e: print("CATALOG_PROBE_ERROR",str(e)[:180],flush=True)
