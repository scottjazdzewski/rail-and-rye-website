"""Read-only, exact hash scoped encrypted retrieval of owner-provided scratch notices."""
import base64, datetime as dt, hashlib, json, os, re, zipfile, io
from pathlib import Path
from zoneinfo import ZoneInfo
import boto3
from botocore.exceptions import ClientError
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import rsa,padding
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
ROOT="private/mobile-scratch/v1/"
BUCKET="rail-and-rye-private-cards"
def need(ok,msg):
    if not ok: raise ValueError(msg)
def sha(x):return hashlib.sha256(x).hexdigest()
def canonical(x):return json.dumps(x,sort_keys=True,separators=(",",":"),ensure_ascii=False).encode()
def race_day(d):return (d.astimezone(ZoneInfo("America/New_York"))-dt.timedelta(hours=3)).date().isoformat()
def parse(s):return dt.datetime.fromisoformat(s.replace("Z","+00:00"))
def export(req,client,now):
    need(req.get("schema")=="RR_OWNER_SCRATCH_NOTICE_EXPORT_V1","Request schema")
    rid=req["request_id"]; day=req["date"]; ids=req["sha256"]
    need(re.fullmatch("[a-f0-9]{32}",rid) and day==race_day(now),"Request date or ID")
    age=now-parse(req["requested_at"])
    need(dt.timedelta(minutes=-2)<=age<=dt.timedelta(minutes=30),"Expired request")
    need(isinstance(ids,list) and 1<=len(ids)<=24 and len(set(ids))==len(ids) and all(re.fullmatch("[a-f0-9]{64}",h) for h in ids),"Requested hash scope")
    pub=serialization.load_pem_public_key(req["public_key"].encode())
    need(isinstance(pub,rsa.RSAPublicKey) and 2048<=pub.key_size<=4096,"RSA key")
    manifest=[]; temp=io.BytesIO();total=0
    with zipfile.ZipFile(temp,"w",compression=zipfile.ZIP_DEFLATED) as z:
        for h in ids:
            obj=None
            for kind in ("received","pending"):
                try: obj=client.get_object(Bucket=BUCKET,Key=ROOT+kind+"/"+h);break
                except ClientError as exc:
                    if exc.response["Error"]["Code"] not in ("404","NoSuchKey","NotFound"):raise
            if obj is None: continue
            with obj["Body"] as stream:
                need(0<obj["ContentLength"]<=10*1024*1024,"Notice size")
                raw=stream.read(10*1024*1024+1)
            md=obj.get("Metadata",{});stamp=md.get("received_at","");name=md.get("name","")
            need(len(raw)==obj["ContentLength"] and sha(raw)==h==md.get("sha256"),"Notice digest")
            need(race_day(parse(stamp))==day and len(name)<=255 and name and "/" not in name and "\\" not in name,"Notice scope")
            total+=len(raw);need(total<=64*1024*1024,"Export byte limit")
            receipt=sha(json.dumps([name,parse(stamp).astimezone(dt.timezone.utc).isoformat()],ensure_ascii=False,separators=(",",":")).encode())
            manifest.append({"sha256":h,"filename":name,"received_at":stamp,"receipt_id":receipt,"member":h})
            z.writestr(h,raw)
        z.writestr("manifest.json",canonical({"request_id":rid,"date":day,"notices":manifest,"missing":sorted(set(ids)-{x["sha256"] for x in manifest})}))
    aes=AESGCM.generate_key(bit_length=256);nonce=os.urandom(12);wrapped=pub.encrypt(aes,padding.OAEP(mgf=padding.MGF1(hashes.SHA256()),algorithm=hashes.SHA256(),label=None))
    aad=canonical({"schema":req["schema"],"request_id":rid,"date":day,"request_sha256":sha(canonical(req))})
    sealed=AESGCM(aes).encrypt(nonce,temp.getvalue(),aad)
    return {"aad":base64.b64encode(aad).decode(),"wrapped_key":base64.b64encode(wrapped).decode(),"nonce":base64.b64encode(nonce).decode(),"ciphertext":base64.b64encode(sealed).decode()},len(manifest)
def main():
    req=json.loads(Path("private-ingest/scratch-notice-export-request.json").read_text())
    client=boto3.client("s3",endpoint_url="https://"+os.environ["TRI_CLOUDFLARE_ACCOUNT_ID"].strip()+".r2.cloudflarestorage.com",region_name="auto",aws_access_key_id=os.environ["TRI_R2_ACCESS_KEY_ID"].strip(),aws_secret_access_key=os.environ["TRI_R2_SECRET_ACCESS_KEY"].strip())
    packet,count=export(req,client,dt.datetime.now(dt.timezone.utc))
    Path("scratch-notice-export.enc.json").write_bytes(canonical(packet))
    print("ENCRYPTED_NOTICE_EXPORT_PASS",req["date"],req["request_id"],count,sha(canonical(packet)),flush=True)
if __name__=="__main__":main()
