"""Read-only owner mobile queue status. Never print pairing values or notice data."""
import datetime
import hashlib
import re
from pathlib import Path
from zoneinfo import ZoneInfo
from scratch_release_inventory import release_object_keys
import json
import os
import boto3
from botocore.exceptions import ClientError

BUCKET = "rail-and-rye-private-cards"
ROOT = "private/mobile-scratch/v1/"
client = boto3.client(
    "s3", endpoint_url="https://" + os.environ["TRI_CLOUDFLARE_ACCOUNT_ID"].strip() + ".r2.cloudflarestorage.com",
    region_name="auto", aws_access_key_id=os.environ["TRI_R2_ACCESS_KEY_ID"].strip(),
    aws_secret_access_key=os.environ["TRI_R2_SECRET_ACCESS_KEY"].strip(),
)

def objects(kind):
    return [item for page in client.get_paginator("list_objects_v2").paginate(
        Bucket=BUCKET, Prefix=ROOT + kind + "/") for item in page.get("Contents", [])]

def modified(key):
    try:
        return client.head_object(Bucket=BUCKET, Key=ROOT + key)["LastModified"]
    except ClientError as exc:
        if exc.response["Error"]["Code"] in ("404", "NoSuchKey", "NotFound"):
            return None
        raise

def times(items):
    return [item["LastModified"] for item in items]

def iso(value):
    return value.isoformat() if value else None

pending, received = objects("pending"), objects("received")
pair, poll = modified("pairing"), modified("desktop-check-in")
print("MOBILE_QUEUE_STATUS", json.dumps({
    "pending_count": len(pending), "acknowledged_count": len(received),
    "oldest_pending_utc": iso(min(times(pending), default=None)),
    "newest_pending_utc": iso(max(times(pending), default=None)),
    "latest_ack_utc": iso(max(times(received), default=None)),
    "pairing_updated_utc": iso(pair),
    "last_desktop_check_in_utc": iso(poll if pair and poll and poll >= pair else None),
}))

# Report customer delivery for the exact owner-uploaded notice, never for a
# different image just because it is from the same track.
day=(datetime.datetime.now(ZoneInfo("America/New_York"))-datetime.timedelta(hours=3)).date().isoformat()
prefix="production/scratch-release/"+day+"/"

def receipt_object(key, status, hash_field, slug, packet):
    try:
        obj=client.get_object(Bucket=BUCKET,Key=key)
    except ClientError as exc:
        if exc.response["Error"]["Code"] in ("404","NoSuchKey","NotFound"):
            return None
        raise
    with obj["Body"] as body:
        if obj.get("ContentLength",0)>1048576:
            raise ValueError("Receipt too large")
        raw=body.read(1048577)
    digest=hashlib.sha256(raw).hexdigest()
    data=json.loads(raw)
    if (len(raw)>1048576 or obj.get("Metadata",{}).get(hash_field)!=digest
        or obj.get("Metadata",{}).get("customer_publish_approved")!="true"
        or data.get("schema_version")!=1 or data.get("status")!=status
        or (data.get("date"),data.get("slug"),data.get("packet_sha256"))!=(day,slug,packet)):
        raise ValueError("Receipt integrity")
    return data,digest

proofs={}
for page in client.get_paginator("list_objects_v2").paginate(Bucket=BUCKET,Prefix=prefix):
    for item in page.get("Contents",[]):
        match=re.fullmatch(re.escape(prefix)+r"([a-z0-9-]+)/receipts/([a-f0-9]{64})\.json",item["Key"])
        if not match:
            continue
        slug,packet=match.groups()
        released=receipt_object(item["Key"],"VERIFIED_SCRATCH_RELEASE","content_sha256",slug,packet)
        if released is None:
            continue
        release,digest=released
        notice=release.get("notice_sha256","")
        if not re.fullmatch(r"[a-f0-9]{64}",notice) or release.get("results",{}).get("native_pick_revision") is not True:
            continue
        if set(release.get("objects",{}))!=release_object_keys(day,slug,True) or not all(re.fullmatch(r"[a-f0-9]{64}",v) for v in release["objects"].values()):
            raise ValueError("Incomplete release")
        delivery=receipt_object(prefix+slug+"/delivery-receipts/"+packet+".json","VERIFIED_CUSTOMER_DELIVERY","sha256",slug,packet)
        if delivery and delivery[0].get("release_receipt_sha256")!=digest:
            raise ValueError("Delivery receipt mismatch")
        proofs[packet]={"notice_sha256":notice,"slug":slug,"delivered":bool(delivery)}
aliases={}
for p in Path("private-ingest/scratch-reconciliation",day).glob("*.json"):
    record=json.loads(p.read_text())
    if record.get("date")!=day or record.get("schema")!=1:
        continue
    for link in record.get("receipt_links",[]):
        rid=link.get("receipt_id")
        proof=proofs.get(link.get("raw_sha256"))
        if not isinstance(rid,str) or not proof or proof["slug"]!=link.get("slug") or proof["notice_sha256"]!=link.get("notice_sha256"):
            continue
        aliases[rid]=proof if rid not in aliases or aliases[rid]==proof else None
queued={}
for p in Path("private-ingest/scratch-release/queue",day).glob("*.json"):
    item=json.loads(p.read_text())
    if item.get("date")==day and item.get("release_lane")=="OWNER_TIMEFORM_NATIVE_SCRATCH_V1":
        queued[item.get("notice_sha256")]=item.get("slug")

states=[]
for kind,items in (("QUEUED_FOR_DESKTOP",pending),("RECEIVED_BY_DESKTOP",received)):
    for item in items:
        # Recent acknowledgements only; the source's timestamp determines the racing date.
        if item["LastModified"].date()<datetime.date.fromisoformat(day):
            continue
        md=client.head_object(Bucket=BUCKET,Key=item["Key"]).get("Metadata",{})
        stamp=md.get("received_at","")
        if not stamp:
            continue
        when=datetime.datetime.fromisoformat(stamp.replace("Z","+00:00"))
        if when.astimezone(ZoneInfo("America/New_York")).date().isoformat()!=day:
            continue
        name=md.get("name","")
        raw_hash=item["Key"].rsplit("/",1)[-1]
        if md.get("sha256")!=raw_hash or not re.fullmatch(r"[a-f0-9]{64}",raw_hash):
            raise ValueError("Notice identity mismatch")
        rid=hashlib.sha256(json.dumps([name,when.astimezone(datetime.timezone.utc).isoformat()],ensure_ascii=False,separators=(",",":")).encode()).hexdigest()
        exact=[v for v in proofs.values() if v["notice_sha256"]==raw_hash]
        alias=aliases.get(rid)
        if alias:exact.append(alias)
        proof=next((v for v in exact if v["delivered"]),None)
        state="PUBLISHED_VERIFIED" if proof else "RELEASED_DELIVERY_PENDING" if exact else "SUBMITTED_AWAITING_RECEIPT" if raw_hash in queued else kind
        states.append({"filename":name,"status":state,"track":proof["slug"] if proof else queued.get(raw_hash),"receipt_id":rid,"notice_sha256":raw_hash})
print("MOBILE_NOTICE_PUBLICATION",json.dumps({"date":day,"notices":states},sort_keys=True))


# Private owner status index, never a publication authority. Written only by the
# authenticated production audit after validating exact receipts.
if os.environ.get("RR_WRITE_MOBILE_STATUS") == "1":
    data=json.dumps({"date":day,"notices":states},sort_keys=True,separators=(",",":")).encode()
    client.put_object(Bucket=BUCKET,Key=ROOT+"publication-status/"+day+".json",Body=data,ContentType="application/json",CacheControl="no-store")
