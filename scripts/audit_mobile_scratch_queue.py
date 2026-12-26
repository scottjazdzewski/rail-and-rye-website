"""Read-only owner mobile queue status. Never print pairing values or notice data."""
import datetime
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
