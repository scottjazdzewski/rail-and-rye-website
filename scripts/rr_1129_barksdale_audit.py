import os,json,hashlib,base64,zlib,boto3
from pathlib import Path
from nacl.public import SealedBox
from pick_private_score_bridge import BUCKET,private_key
D="2026-11-29";slug="churchill-downs"
s=boto3.client("s3",endpoint_url="https://"+os.environ["TRI_CLOUDFLARE_ACCOUNT_ID"].strip()+".r2.cloudflarestorage.com",region_name="auto",aws_access_key_id=os.environ["TRI_R2_ACCESS_KEY_ID"].strip(),aws_secret_access_key=os.environ["TRI_R2_SECRET_ACCESS_KEY"].strip())
def get(k):
 o=s.get_object(Bucket=BUCKET,Key=k);return o["Body"].read(),o["Metadata"]
def sha(b):return hashlib.sha256(b).hexdigest()
def race(card):
 r=next(r for r in card["races"] if r["race_number"]==7)
 return {"condition":r.get("track_condition"),"surface":r.get("surface"),"distance":r.get("distance"),"pace":r.get("pace"),"scratches":r.get("scratches"),"entries":[[x["program_number"],x["horse_name"],x["win_probability_exact"],x.get("jockey"),x.get("trainer")] for x in r["entries"]]}
for k in [f"projections/dashboard/{D}/{slug}.json",f"race-day-pulse/prescratch/{D}/{slug}.json"]:
 b,m=get(k);c=json.loads(b);print("RACE_LINEAGE",k,sha(b),c["projection_status"],m.get("uploaded_at"),c.get("model_receipts"),race(c),flush=True)
for page in s.get_paginator("list_objects_v2").paginate(Bucket=BUCKET,Prefix=f"projections/qa/{D}/"):
 for o in page.get("Contents",[]):
  k=o["Key"]
  if slug+"-before-dashboard-" in k:
   b,m=get(k);c=json.loads(b);print("RACE_LINEAGE",k,sha(b),c["projection_status"],m.get("uploaded_at"),c.get("model_receipts"),race(c),flush=True)
for i in ["01","02"]:
 t=json.loads(Path(f"private-ingest/20261129-scratch{i}/cd.json").read_text())
 assert sha(t["ciphertext"].encode())==t["cipher_sha256"]
 b=zlib.decompress(SealedBox(private_key()).decrypt(base64.b64decode(t["ciphertext"],validate=True)));assert sha(b)==t["raw_sha256"]
 v=json.loads(b);p=v["proof"];q=next(r for r in p["races"] if r["race_number"]==7)
 print("SSRE",i,p["ssre"],"ROSTER_R7",q,"TRANSFER_KEYS",sorted(v.keys()),flush=True)
 c=json.loads(get(f"racing-intelligence/product-tabs/target-list/{D}.json")[0])
 for e in c.get("targets",[]):
  if "barksdale" in json.dumps(e).lower():print("TARGET_BARKSDALE",c.get("revision"),c.get("source"),e,flush=True)
