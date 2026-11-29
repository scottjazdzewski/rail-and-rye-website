#!/usr/bin/env python3
"""Ingest output-only encrypted Pick Tickets certification. Never writes Race Cards."""
import argparse,base64,hashlib,json,os,re,subprocess,zlib
from pathlib import Path
from datetime import datetime
from zoneinfo import ZoneInfo
import boto3
from botocore.exceptions import ClientError
from nacl.public import SealedBox
from pick_private_score_bridge import private_key,BUCKET,REPO
def need(v,m):
    if not v:raise RuntimeError(m)
def sha(b):return hashlib.sha256(b).hexdigest()
def compact(v):return json.dumps(v,separators=(",",":"),ensure_ascii=False,allow_nan=False).encode()
def stamp(v):return datetime.fromisoformat(v.replace("Z","+00:00"))
def main():
    a=argparse.ArgumentParser();a.add_argument("file");x=a.parse_args()
    need(os.environ.get("GITHUB_REPOSITORY")==REPO and os.environ.get("GITHUB_REF")=="refs/heads/main","Unauthorized Pick ingestion")
    t=json.loads(Path(x.file).read_text());need(t["schema_version"]==1 and t["scope"]=="PICK_TICKETS_ONLY","Wrong envelope scope")
    cipher=t["ciphertext"].encode();need(len(cipher)<300000 and sha(cipher)==t["cipher_sha256"],"Cipher hash")
    dec=zlib.decompressobj();raw=dec.decompress(SealedBox(private_key()).decrypt(base64.b64decode(cipher,validate=True)),300001)
    need(dec.eof and not dec.unused_data and len(raw)<=300000 and sha(raw)==t["raw_sha256"],"Private bundle integrity")
    v=json.loads(raw);p=v["proof"];d=p["race_date"];slug=re.sub(r"[^a-z0-9]+","-",p["track"].lower()).strip("-")
    need(v["schema_version"]==1 and v["scope"]=="PICK_TICKETS_ONLY" and d==t["date"]==datetime.now(ZoneInfo("America/New_York")).date().isoformat() and slug==t["slug"],"Bundle date/track")
    s=boto3.client("s3",endpoint_url="https://"+os.environ["TRI_CLOUDFLARE_ACCOUNT_ID"].strip()+".r2.cloudflarestorage.com",region_name="auto",aws_access_key_id=os.environ["TRI_R2_ACCESS_KEY_ID"].strip(),aws_secret_access_key=os.environ["TRI_R2_SECRET_ACCESS_KEY"].strip())
    def get(k,optional=False):
        try:
            o=s.get_object(Bucket=BUCKET,Key=k);return o["Body"].read(),o
        except ClientError as e:
            if optional and e.response["Error"]["Code"] in ("NoSuchKey","404","NotFound"):return None,None
            raise
    key=f"pick-tickets/certified-fields/{d}/{slug}.json";notice=f"projections/qa/{d}/final-fields/{slug}.json"
    n,no=get(notice);j=json.loads(n)
    need(p["latest_notice_sha256"]==j["latest_notice_sha256"] and stamp(p["latest_notice_received_at"])==stamp(j["latest_notice_received_at"]),"Official notice superseded")
    subprocess.run(["node","scripts/verify_pick_final_release.mjs"],input=compact(v),check=True)
    old,oo=get(key,True)
    if old!=raw:
        need(old is None or stamp(p["verified_at"])>stamp(json.loads(old)["proof"]["verified_at"]),"Older independent certification")
        if old:
            archive=f"pick-tickets/certified-field-history/{d}/{slug}/{sha(old)}.json"
            prior,_=get(archive,True)
            if prior is None:s.put_object(Bucket=BUCKET,Key=archive,Body=old,Metadata=oo["Metadata"],ContentType="application/json",CacheControl="private,no-store",IfNoneMatch="*")
            else:need(prior==old,"Independent archive collision")
        need(get(notice)[0]==n and get(key,True)[0]==old,"Concurrent notice or bundle change")
        s.put_object(Bucket=BUCKET,Key=key,Body=raw,Metadata={"customer_publish_approved":"true","content_sha256":sha(raw),"scope":"PICK_TICKETS_ONLY"},ContentType="application/json",CacheControl="private,no-store",**({"IfMatch":oo["ETag"]} if oo else {"IfNoneMatch":"*"}))
    b,bo=get(key);need(b==raw and bo["Metadata"].get("content_sha256")==sha(raw) and bo["Metadata"].get("customer_publish_approved")=="true","Independent proof readback")
    need(get(notice)[0]==n,"Notice changed before release")
    print("PICK_INDEPENDENT_CERTIFIED_FIELD_READBACK",d,slug,flush=True)
    subprocess.run(["python","scripts/publish_pick_production.py","--mode","publish","--date",d,"--track",slug],check=True)
    subprocess.run(["python","scripts/audit_pick_customer_menu.py",d],check=True)
if __name__=="__main__":main()
