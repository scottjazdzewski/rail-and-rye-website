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
NATIVE_SCHEMA = "RR_NATIVE_PICK_READBACK_V1"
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
    need(isinstance(q, dict) and set(q) == FIELDS and q["schema"] in (SCHEMA,NATIVE_SCHEMA), "Request schema")
    need(isinstance(q["request_id"], str) and re.fullmatch(r"[0-9a-f]{32}", q["request_id"]), "Request ID")
    local=now.astimezone(ZoneInfo("America/New_York")).date()
    allowed={local.isoformat()}
    if q["schema"]==NATIVE_SCHEMA:allowed.add((local+timedelta(days=1)).isoformat())
    need(q["date"] in allowed,"Request date not current or next-day native stage")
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


def collect_native_pick(storage, date, tracks):
    """Owner read-only replay. Match native stage and immutable scratch receipt; export only exact probabilities and ticket rows."""
    def read(k, approved=None):
        raw, meta=storage.get(k)
        need(raw and isinstance(meta,dict), "Native object missing: "+k)
        if approved is not None:
            need(meta.get("customer_publish_approved")==approved,"Native object approval: "+k)
        return raw,meta,json.loads(raw),hashlib.sha256(raw).hexdigest()
    out={}
    sk="pick-tickets/native-reference-stage/"+date+".json"
    sr,sm,s,sh=read(sk,"false")
    need(sm.get("stage_only")=="true" and sm.get("sha256")==sh and s.get("date")==date and s.get("edition")==sm.get("edition")=="OWNER_TIMEFORM_COMPETITIVE_PICK_V2" and s.get("policy")==sm.get("reference_policy")=="OWNER_DEFAULT_MINIMUM_50_CENTS_V1" and s.get("source_sha256")==sm.get("source_sha256") and s.get("release_at")==sm.get("release_at"),"Native morning stage binding")
    _,mm,m,_=read("projections/qa/"+date+"/staged-release.json","true")
    need(m.get("scope")=="OWNER_TIMEFORM_NATIVE_CORE_V1" and m.get("status")=="VERIFIED_STAGED" and m.get("race_date")==date and m.get("release_at")==s["release_at"]==mm.get("release_at") and m.get("source_sha256")==s["source_sha256"],"Native manifest binding")
    for slug in tracks:
        orig=[x for x in s["tracks"] if x["slug"]==slug]
        mt=[x for x in m["tracks"] if x["slug"]==slug]
        need(len(orig)==len(mt)==1 and mt[0]["name"]==orig[0]["track"] and mt[0]["dashboard_sha256"]==orig[0]["source_card_sha256"],"Native original track binding")
        orig=orig[0]
        ck="projections/dashboard/"+date+"/"+slug+".json"
        official,_=storage.get("racing-intelligence/product-tabs/pick-tickets/"+date+"/"+slug+".json")
        need(not official,"Official edition has priority; native replay blocked")
        cr,cm,c,ch=read(ck,"true")
        need(c["race_date"]==date and c["track_name"]==orig["track"],"Native card identity")
        rows=orig["rows"]; receipt=None
        if ch!=orig["source_card_sha256"]:
            need(cm.get("stage")=="SCRATCH_FINAL","Native scratch card stage")
            root="production/scratch-release/"+date+"/"+slug+"/"
            rr,rm,receipt,rh=read(root+"latest.json","true")
            need(rm.get("content_sha256")==rh and receipt.get("status")=="VERIFIED_SCRATCH_RELEASE" and receipt.get("date")==date and receipt.get("slug")==slug and receipt.get("track")==orig["track"] and re.fullmatch(r"[a-f0-9]{64}",receipt.get("packet_sha256","")) and receipt["objects"][ck]==ch,"Native scratch receipt binding")
            ir,im,_,ih=read(root+"receipts/"+receipt["packet_sha256"]+".json","true")
            need(ir==rr and im.get("content_sha256")==ih==rh,"Native immutable receipt binding")
            rk="pick-tickets/native-scratch-stage/"+date+"/"+slug+".json"
            _,vm,v,vh=read(rk,"true")
            need(vm.get("content_sha256")==vh==receipt["objects"][rk] and v.get("policy")=="OWNER_TIMEFORM_NATIVE_SCRATCH_PICK_V1" and v.get("date")==date and v.get("original_stage_sha256")==sh and v.get("original_card_sha256")==orig["source_card_sha256"] and v["track"]["slug"]==slug and v["track"]["track"]==orig["track"] and v["track"]["source_card_sha256"]==ch,"Native scratch ticket binding")
            rows=v["track"]["rows"]
            def key(r):return tuple(str(r[k]) for k in ("name","races","unit_cents","unit_basis","minimum_total_cents","minimum_verified"))
            need(list(map(key,rows))==list(map(key,orig["rows"])),"Native scratch pool closure")
        else:
            need(cm.get("release_at")==s["release_at"],"Native morning release binding")
        from decimal import Decimal
        exact=json.loads(cr,parse_float=Decimal)
        fields={str(r["race_number"]):{e["program_number"]:str(e["win_probability_exact"]) for e in r["entries"]} for r in exact["races"]}
        need(all(abs(sum(map(Decimal,f.values()))-Decimal(100))<Decimal("0.0000001") for f in fields.values()),"Native exact field mass")
        out[slug]={"card_sha256":ch,"morning_stage_sha256":sh,"receipt":receipt,"raw_fields":fields,"current_rows":rows,"morning_rows":orig["rows"],"source_sha256":s["source_sha256"],"release_at":s["release_at"],"track":orig["track"],"wager_headers":{str(r["race_number"]):r.get("timeform_wagers","") for r in c["races"]},"post_times":{str(r["race_number"]):r.get("post_time_et","") for r in c["races"]}}
    return out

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
    records=(collect_native_pick if q["schema"]==NATIVE_SCHEMA else collect)(storage,q["date"],q["tracks"])
    payload=seal(records,q["date"],public,os.environ["GITHUB_RUN_ID"],os.environ["GITHUB_SHA"],now)
    output=Path("/tmp/rr-current-parent.sealed")
    with output.open("xb") as f: f.write(payload)
    print("PRIVATE_PARENT_EXPORT_SEALED",len(records),hashlib.sha256(payload).hexdigest(),flush=True)
    if q["schema"]==NATIVE_SCHEMA:
        # Only RSA/AES sealed ciphertext, never cleartext, for owner readback.
        # The temporary artifact remains the primary transport.
        encoded=base64.b64encode(payload).decode()
        for i in range(0,len(encoded),2000):print("RR_NATIVE_CIPHERTEXT",i//2000,encoded[i:i+2000],flush=True)
    print("RR_PARENT_REQUEST_COMPLETE",q["request_id"],"reads",storage.reads,"writes",storage.writes,flush=True)

if __name__=="__main__":
    main()
