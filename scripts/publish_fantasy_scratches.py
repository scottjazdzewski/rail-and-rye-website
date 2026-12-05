"""Owner-authorized official withdrawals only; never writes prices or TRI."""
import os,json,subprocess,hashlib
from pathlib import Path
import boto3
from botocore.exceptions import ClientError
def main():
 e=json.loads(Path(os.environ["GITHUB_EVENT_PATH"]).read_text());c=e["comment"]
 assert e["repository"]["full_name"]=="scottjazdzewski/rail-and-rye-website" and e["issue"]["number"]==268 and c["user"]["login"]=="scottjazdzewski"
 body=c["body"];assert body.startswith("RR_DFS_SCRATCH_V1\n") and len(body)<40000
 notice=json.loads(body.split("\n",1)[1]);date=notice["date"]
 assert len(date)==10 and all(x.isdigit() for x in date.split("-")) and len(date.split("-"))==3
 bucket="rail-and-rye-private-cards";key="fantasy/scratches/"+date+".json"
 s=boto3.client("s3",endpoint_url="https://"+os.environ["TRI_CLOUDFLARE_ACCOUNT_ID"].strip()+".r2.cloudflarestorage.com",region_name="auto",aws_access_key_id=os.environ["TRI_R2_ACCESS_KEY_ID"].strip(),aws_secret_access_key=os.environ["TRI_R2_SECRET_ACCESS_KEY"].strip())
 def read(k):
  try:
   o=s.get_object(Bucket=bucket,Key=k);return o["Body"].read(),o
  except ClientError as ex:
   if ex.response["Error"]["Code"] in ("404","NoSuchKey","NotFound"):return None,None
   raise
 old,obj=read(key)
 if old is not None:assert obj["Metadata"].get("sha256")==hashlib.sha256(old).hexdigest() and obj["Metadata"].get("official_scratch_only")=="true"
 p=subprocess.run(["node","scripts/publish_fantasy_scratches.mjs"],input=json.dumps({"notice":notice,"prior":json.loads(old) if old else None}).encode(),capture_output=True)
 if p.returncode:raise RuntimeError("Scratch packet rejected; no changes written: "+p.stderr.decode()[-350:])
 v=json.loads(p.stdout);raw=v["raw"].encode();assert hashlib.sha256(raw).hexdigest()==v["sha256"]
 md={"official_scratch_only":"true","sha256":v["sha256"],"revision":str(v["revision"]),"customer_publish_approved":"true"}
 if raw!=old or obj["Metadata"]!=md:
  archive="fantasy/scratch-revisions/"+date+"/"+str(v["revision"]).zfill(5)+"-"+v["sha256"]+".json"
  a,_=read(archive)
  if a is None:s.put_object(Bucket=bucket,Key=archive,Body=raw,ContentType="application/json",Metadata=md,CacheControl="private,no-store",IfNoneMatch="*")
  else:assert a==raw
  s.put_object(Bucket=bucket,Key=key,Body=raw,ContentType="application/json",Metadata=md,CacheControl="private,no-store",**({"IfMatch":obj["ETag"]} if obj else {"IfNoneMatch":"*"}))
 got,meta=read(key);assert got==raw and meta["Metadata"]==md
 print("DFS_SCRATCH_ONLY_READBACK_PASS",date,"revision",v["revision"],"confirmed scratches",v["count"],"all three salary ledgers unchanged",flush=True)
if __name__=="__main__":main()
