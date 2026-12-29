"""Authenticated main-branch owner intake; enqueue exact sealed notice bytes only."""
import base64, datetime as dt, hashlib, hmac, json, os, re, struct, sys, time
from pathlib import Path
from zoneinfo import ZoneInfo
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric.x25519 import X25519PrivateKey, X25519PublicKey
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.hkdf import HKDF

SCHEMA = "RR_OWNER_MOBILE_SCRATCH_INTAKE_V1"
CONTEXT = b"Rail & Rye owner mobile scratch intake v1"
ROOT = "private/mobile-scratch/v1/"
BUCKET = "rail-and-rye-private-cards"
INBOX = Path("private-ingest/mobile-scratch-intake")
MAX = 25 * 1024 * 1024
MAX_BATCH = 64 * 1024 * 1024
HEX = re.compile(r"[a-f0-9]{64}")
RID = re.compile(r"[a-f0-9]{32}")
NAME = re.compile(r"[^/\\:\x00-\x1f]{1,180}\.(?:png|jpe?g|webp|pdf|txt|json)", re.I)

def need(ok, msg):
    if not ok: raise ValueError(msg)

def canonical(v):
    return json.dumps(v, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode()

def sha(v): return hashlib.sha256(v).hexdigest()
def rawpub(k): return k.public_bytes(serialization.Encoding.Raw, serialization.PublicFormat.Raw)
def private(secret):
    need(len(secret) >= 20, "Existing receiver secret unavailable")
    return X25519PrivateKey.from_private_bytes(hmac.digest(secret.encode(), CONTEXT, "sha256"))
def key(private_key, peer, aad):
    return HKDF(algorithm=hashes.SHA256(), length=32, salt=hashlib.sha256(aad).digest(), info=CONTEXT).derive(private_key.exchange(peer))
def aad(req, index):
    return canonical({k:req[k] for k in ("schema","request_id","date","requested_at")} | {"index":index})
def race_day(now):
    return (now.astimezone(ZoneInfo("America/New_York"))-dt.timedelta(hours=3)).date().isoformat()
def timestamp(s):
    return dt.datetime.fromisoformat(s.replace("Z","+00:00"))

def seal(pub, req, index, name, raw):
    """Sender helper; private server key not needed."""
    meta = canonical({"name":name,"sha256":sha(raw),"bytes":len(raw)})
    ep = X25519PrivateKey.generate()
    nonce = os.urandom(12)
    ad = aad(req,index)
    return rawpub(ep.public_key())+nonce+AESGCM(key(ep,pub,ad)).encrypt(nonce,struct.pack(">I",len(meta))+meta+raw,ad)

def valid_file(name, raw):
    need(isinstance(name,str) and len(name)<=180 and NAME.fullmatch(name), "Invalid notice filename")
    need(0<len(raw)<=MAX, "Invalid notice length")
    ext=name.rsplit(".",1)[1].lower()
    if ext=="png": need(raw.startswith(b"\x89PNG\r\n\x1a\n"), "Invalid PNG")
    elif ext in ("jpg","jpeg"): need(raw.startswith(b"\xff\xd8\xff"), "Invalid JPEG")
    elif ext=="webp": need(raw[:4]==b"RIFF" and raw[8:12]==b"WEBP", "Invalid WebP")
    elif ext=="pdf": need(raw.startswith(b"%PDF-"),"Invalid PDF")
    elif ext=="txt": raw.decode("utf-8-sig")
    elif ext=="json": json.loads(raw.decode("utf-8-sig"))

def unpack(req, root, pk, now):
    need(set(req)=={"schema","date","request_id","requested_at","files"}, "Unexpected request fields")
    need(req["schema"]==SCHEMA and isinstance(req["request_id"],str) and RID.fullmatch(req["request_id"]), "Invalid request identity")
    need(req["date"]==race_day(now), "Not the current Eastern race day")
    age=now-timestamp(req["requested_at"])
    need(dt.timedelta(minutes=-2)<=age<=dt.timedelta(minutes=30), "Expired request")
    entries=req["files"]
    need(isinstance(entries,list) and 1<=len(entries)<=12, "Invalid file count")
    out=[]; total=0
    for i,entry in enumerate(entries,1):
        need(set(entry)=={"cipher_sha256"} and isinstance(entry["cipher_sha256"],str) and HEX.fullmatch(entry["cipher_sha256"]), "Invalid encrypted descriptor")
        p=root/"payloads"/req["request_id"]/f"{i:03}.enc"
        need(p.is_file() and not any(x.is_symlink() for x in (p,p.parent,p.parent.parent,root)), "Missing or unsafe encrypted notice")
        need(60<p.stat().st_size<=MAX+4096, "Encrypted notice length")
        blob=p.read_bytes()
        need(sha(blob)==entry["cipher_sha256"],"Encrypted notice digest")
        ad=aad(req,i)
        raw=AESGCM(key(pk,X25519PublicKey.from_public_bytes(blob[:32]),ad)).decrypt(blob[32:44],blob[44:],ad)
        n=struct.unpack(">I",raw[:4])[0]
        need(0<n<=2048 and 4+n<len(raw),"Invalid notice envelope")
        meta=json.loads(raw[4:4+n]); data=raw[4+n:]
        need(set(meta)=={"name","sha256","bytes"} and meta["bytes"]==len(data) and meta["sha256"]==sha(data),"Notice bytes mismatch")
        valid_file(meta["name"],data)
        total+=len(data); need(total<=MAX_BATCH,"Batch exceeds byte limit")
        out.append((meta,data))
    need(len({m["sha256"] for m,_ in out})==len(out),"Duplicate in the same request")
    return out

def head(client,k):
    try: return client.head_object(Bucket=BUCKET,Key=k)
    except Exception as e:
        if getattr(e,"response",{}).get("Error",{}).get("Code") in ("404","NoSuchKey","NotFound"): return None
        raise

def stored(client,k,meta):
    h=head(client,k)
    if h is None: return False
    need(h["ContentLength"]==meta["bytes"] and h.get("Metadata",{}).get("sha256")==meta["sha256"],"Existing notice metadata mismatch")
    obj=client.get_object(Bucket=BUCKET,Key=k)
    with obj["Body"] as f: data=f.read(MAX+1)
    need(len(data)==meta["bytes"] and sha(data)==meta["sha256"],"Existing notice readback mismatch")
    return True

def state(client,meta):
    h=meta["sha256"]
    if stored(client,ROOT+"received/"+h,meta): return "RECEIVED_BY_DESKTOP"
    if stored(client,ROOT+"pending/"+h,meta): return "QUEUED_FOR_DESKTOP"
    return None

def enqueue(client,meta,raw,now):
    current=state(client,meta)
    if current: return current
    h=meta["sha256"]
    k=ROOT+"pending/"+h
    try:
        client.put_object(Bucket=BUCKET,Key=k,Body=raw,Metadata={"name":meta["name"],"sha256":h,"received_at":now.isoformat().replace("+00:00","Z")},IfNoneMatch="*")
    except Exception as e:
        if getattr(e,"response",{}).get("Error",{}).get("Code") not in ("PreconditionFailed","412","ConditionalRequestConflict","409"): raise
    current=state(client,meta)
    need(current is not None,"Intake readback missing")
    return current

def client_from_env():
    import boto3
    return boto3.client("s3",endpoint_url="https://"+os.environ["TRI_CLOUDFLARE_ACCOUNT_ID"].strip()+".r2.cloudflarestorage.com",region_name="auto",aws_access_key_id=os.environ["TRI_R2_ACCESS_KEY_ID"].strip(),aws_secret_access_key=os.environ["TRI_R2_SECRET_ACCESS_KEY"].strip())

def desktop_fresh(client,now):
    pair=head(client,ROOT+"pairing")
    poll=head(client,ROOT+"desktop-check-in")
    return bool(pair and poll and poll["LastModified"]>=pair["LastModified"] and now-poll["LastModified"]<=dt.timedelta(minutes=2))

def main():
    pk=private(os.environ["TRI_R2_SECRET_ACCESS_KEY"])
    client=client_from_env()
    now=dt.datetime.now(dt.timezone.utc)
    print("RR_OWNER_INTAKE_PUBLIC_KEY",base64.b64encode(rawpub(pk.public_key())).decode(),flush=True)
    print("RR_OWNER_INTAKE_DESKTOP_FRESH",desktop_fresh(client,now),flush=True)
    path=INBOX/"request.json"
    if not path.exists(): return
    need(not path.is_symlink() and path.stat().st_size<=65536,"Unsafe control file")
    req=json.loads(path.read_bytes())
    batch=unpack(req,INBOX,pk,now)  # validate every encrypted object before any write
    for idx,(meta,raw) in enumerate(batch,1):
        print("RR_OWNER_INTAKE_RECEIPT",req["date"],req["request_id"],idx,meta["sha256"],enqueue(client,meta,raw,now),flush=True)
    # One bounded readback; never retry or change the customer's products here.
    if desktop_fresh(client,dt.datetime.now(dt.timezone.utc)):
        for attempt in range(8):
            if attempt: time.sleep(10)
            states=[state(client,m) for m,_ in batch]
            if all(s=="RECEIVED_BY_DESKTOP" for s in states): break
        print("RR_OWNER_INTAKE_FINAL",req["request_id"],json.dumps(states),flush=True)
    else:
        print("RR_OWNER_INTAKE_FINAL",req["request_id"],"DESKTOP_NOT_FRESH",flush=True)

if __name__=="__main__":
    try: main()
    except Exception as exc:
        # No plaintext evidence, credentials, file contents or exception payloads in public logs.
        print("RR_OWNER_INTAKE_HOLD",type(exc).__name__,flush=True)
        sys.exit(1)
