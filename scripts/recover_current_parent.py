"""Read-only, owner-authorized, date-independent issued-parent export.
No customer content is logged or written outside the encrypted artifact.
"""
import base64
import hashlib
import json
import os
import re
import sys
import zlib
from datetime import datetime, timezone, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo
from cryptography.hazmat.primitives import serialization, hashes
from cryptography.hazmat.primitives.asymmetric import padding, rsa
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

SCHEMA = "RR_CURRENT_PARENT_REQUEST_V1"
OWNER = "scottjazdzewski"
REPO = OWNER + "/rail-and-rye-website"
REQUEST = ".github/rr-parent-recovery-request.json"
FIELDS = {"schema", "request_id", "date", "tracks", "public_key", "requested_at"}
def need(ok, reason):
    if not ok:
        raise ValueError(reason)

def parse_request(raw, now):
    need(len(raw) <= 8192, "Request too large")
    def unique(pairs):
        d = {}
        for k, v in pairs:
            need(k not in d, "Duplicate request field")
            d[k] = v
        return d
    q = json.loads(raw, object_pairs_hook=unique)
    need(isinstance(q, dict) and set(q) == FIELDS and q["schema"] == SCHEMA, "Request schema")
    need(isinstance(q["request_id"], str) and re.fullmatch(r"[0-9a-f]{32}", q["request_id"]), "Request ID")
    need(q["date"] == now.astimezone(ZoneInfo("America/New_York")).date().isoformat(), "Request date not current")
    t = q["tracks"]
    need(isinstance(t, list) and 1 <= len(t) <= 20 and all(isinstance(x,str) and len(x)<=80 and re.fullmatch(r"[a-z0-9]+(?:-[a-z0-9]+)*", x) for x in t) and len(t)==len(set(t)), "Track scope")
    need(isinstance(q["requested_at"], str) and q["requested_at"].endswith("Z"), "UTC request clock required")
    stamp = datetime.fromisoformat(q["requested_at"].replace("Z", "+00:00"))
    need(-timedelta(minutes=1) <= now-stamp <= timedelta(minutes=30), "Request clock expired")
    need(isinstance(q["public_key"], str) and len(q["public_key"])<=1024, "Public key format")
    public = serialization.load_der_public_key(base64.b64decode(q["public_key"], validate=True))
    need(isinstance(public, rsa.RSAPublicKey) and public.key_size==3072 and public.public_numbers().e==65537, "RSA 3072 required")
    return q, public

def collect(storage, date, tracks):
    records = {}
    def add(k, required=False, approved=False):
        raw, meta = storage.get(k)
        if not raw:
            need(not required, "Required issued object missing: "+k)
            return
        need(isinstance(meta,dict), "Metadata missing")
        if approved:
            need(meta.get("customer_publish_approved")=="true", "Issued object not approved: "+k)
        digest=hashlib.sha256(raw).hexdigest()
        if meta.get("sha256"):
            need(meta["sha256"]==digest, "Object metadata hash mismatch: "+k)
        records[k]={"raw_b64":base64.b64encode(raw).decode(),"metadata":meta,"sha256":digest}
    for t in tracks:
        for prefix in ("racing-intelligence/product-tabs/pick-tickets/", "projections/dashboard/", "projections/f4-ordered/", "projections/qa/"+date+"/conditional-roster/", "projections/qa/"+date+"/final-fields/", "race-day-pulse/prescratch/"):
            approved=prefix in ("racing-intelligence/product-tabs/pick-tickets/", "projections/dashboard/")
            add(prefix+(t if date in prefix else date+"/"+t)+".json",required=approved,approved=approved)
    for k in ("pick-tickets/staging/"+date+"/revision-0001.json","projections/qa/"+date+"/staged-release.json"):
        add(k,required=True)
    return records

def seal(records,date,public,run,commit,now):
    data=json.dumps({"date":date,"run_id":run,"commit":commit,"retrieved_at":now.isoformat(),"objects":records},separators=(",",":")).encode()
    key=AESGCM.generate_key(bit_length=256)
    nonce=os.urandom(12)
    wrapped=public.encrypt(key,padding.OAEP(mgf=padding.MGF1(algorithm=hashes.SHA256()),algorithm=hashes.SHA256(),label=None))
    encrypted=AESGCM(key).encrypt(nonce,zlib.compress(data,9),b"RR_CURRENT_PARENT_V1")
    return b"RRP1"+wrapped+nonce+encrypted

def authorize(event, actor, repo, ref, sha, changed, parent):
    need(repo==REPO and ref=="refs/heads/main" and actor==OWNER, "Owner main only")
    need(event.get("sender",{}).get("login")==OWNER and event.get("ref")==ref and event.get("after")==sha and event.get("before")==parent and changed==[REQUEST], "Single owner request commit only")

def main():
    import subprocess
    event=json.loads(Path(os.environ["GITHUB_EVENT_PATH"]).read_text())
    parent=subprocess.check_output(["git","rev-parse","HEAD^"],text=True).strip()
    changed=subprocess.check_output(["git","diff","--name-only",parent,"HEAD"],text=True).splitlines()
    authorize(event,os.environ["GITHUB_ACTOR"],os.environ["GITHUB_REPOSITORY"],os.environ["GITHUB_REF"],os.environ["GITHUB_SHA"],changed,parent)
    now=datetime.now(timezone.utc)
    q,public=parse_request(Path(REQUEST).read_bytes(),now)
    from daily_release import Storage
    storage=Storage(False)
    records=collect(storage,q["date"],q["tracks"])
    payload=seal(records,q["date"],public,os.environ["GITHUB_RUN_ID"],os.environ["GITHUB_SHA"],now)
    output=Path("/tmp/rr-current-parent.sealed")
    with output.open("xb") as f: f.write(payload)
    print("PRIVATE_PARENT_EXPORT_SEALED",len(records),hashlib.sha256(payload).hexdigest(),flush=True)
    print("RR_PARENT_REQUEST_COMPLETE",q["request_id"],"reads",storage.reads,"writes",storage.writes,flush=True)

if __name__=="__main__":
    main()
