import os,json,hashlib,boto3
s=boto3.client("s3",endpoint_url="https://"+os.environ["TRI_CLOUDFLARE_ACCOUNT_ID"].strip()+".r2.cloudflarestorage.com",region_name="auto",aws_access_key_id=os.environ["TRI_R2_ACCESS_KEY_ID"].strip(),aws_secret_access_key=os.environ["TRI_R2_SECRET_ACCESS_KEY"].strip())
def read(key):
 b=s.get_object(Bucket="rail-and-rye-private-cards",Key=key)["Body"].read()
 return json.loads(b),hashlib.sha256(b).hexdigest()
b,bh=read("projections/dashboard/2026-11-29/laurel-park.json");f,fh=read("projections/f4-ordered/2026-11-29/laurel-park.json")
assert b["race_date"]=="2026-11-29" and b["track_name"]=="Laurel Park" and b["projection_status"]=="prescratch" and f["scratch_state"]=="PRESCRATCH"
print("LRL_BASELINE_IDENTIFIERS",json.dumps({"dashboard_sha256":bh,"ordered_sha256":fh,"model_receipts":b["model_receipts"],"f4_receipt_sha256":f["f4_receipt_sha256"],"source_sha256":f["source_sha256"],"programs":{str(r["race_number"]):sorted(str(e["program_number"]) for e in r["entries"]) for r in b["races"]}}),flush=True)
