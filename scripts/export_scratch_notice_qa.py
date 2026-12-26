import base64, hashlib, io, json, os, re, zipfile
from datetime import datetime
from zoneinfo import ZoneInfo
from pathlib import Path
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import padding, rsa
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
import boto3
BUCKET='rail-and-rye-private-cards'
def main():
    if os.environ["GITHUB_REPOSITORY"]!="scottjazdzewski/rail-and-rye-website" or os.environ["GITHUB_REF"]!="refs/heads/main":raise ValueError("Scope")
    req=json.loads(Path("private-ingest/scratch-notice-qa-request.json").read_bytes())
    day=req["date"]
    if day!=datetime.now(ZoneInfo("America/New_York")).date().isoformat():raise ValueError("Date scope")
    names=set(req["names"])
    if names!={f"IMG_{i}.png" for i in range(6772,6784)}:raise ValueError("Owner source scope")
    pub=serialization.load_pem_public_key(req["public_key"].encode())
    if not isinstance(pub,rsa.RSAPublicKey) or pub.key_size<3072:raise ValueError("Encryption key")
    client=boto3.client("s3",endpoint_url="https://"+os.environ["TRI_CLOUDFLARE_ACCOUNT_ID"].strip()+".r2.cloudflarestorage.com",region_name="auto",aws_access_key_id=os.environ["TRI_R2_ACCESS_KEY_ID"].strip(),aws_secret_access_key=os.environ["TRI_R2_SECRET_ACCESS_KEY"].strip())
    found={}
    for page in client.get_paginator("list_objects_v2").paginate(Bucket=BUCKET,Prefix="private/mobile-scratch/v1/received/"):
        for item in page.get("Contents",[]):
            key=item["Key"]
            if not re.fullmatch(r"private/mobile-scratch/v1/received/[0-9a-f]{64}",key):continue
            md=client.head_object(Bucket=BUCKET,Key=key)["Metadata"]
            name=md.get("name")
            if name not in names:continue
            stamp=datetime.fromisoformat(md["received_at"].replace("Z","+00:00"))
            if stamp.astimezone(ZoneInfo("America/New_York")).date().isoformat()!=day:continue
            if name in found or item["Size"]>20*1024*1024:raise ValueError("Source scope")
            raw=client.get_object(Bucket=BUCKET,Key=key)["Body"].read()
            h=hashlib.sha256(raw).hexdigest()
            if h!=key.rsplit("/",1)[-1] or h!=md["sha256"] or len(raw)!=item["Size"]:raise ValueError("Source integrity")
            found[name]=(raw,h)
    if set(found)!=names:raise ValueError("Missing owner source")
    b=io.BytesIO()
    with zipfile.ZipFile(b,"w",compression=zipfile.ZIP_DEFLATED) as z:
        for name,(raw,h) in sorted(found.items()):z.writestr(name,raw)
        z.writestr("sha256.json",json.dumps({name:h for name,(_,h) in found.items()}))
    aes=AESGCM.generate_key(bit_length=256);nonce=os.urandom(12)
    wrapped=pub.encrypt(aes,padding.OAEP(mgf=padding.MGF1(hashes.SHA256()),algorithm=hashes.SHA256(),label=None))
    payload=wrapped+nonce+AESGCM(aes).encrypt(nonce,b.getvalue(),("scratch-notice-qa:"+day).encode())
    Path("scratch-notices.encrypted").write_bytes(payload)
    print("SCRATCH_NOTICE_QA_ENCRYPTED",len(found),len(payload),hashlib.sha256(payload).hexdigest())
if __name__=="__main__":main()
