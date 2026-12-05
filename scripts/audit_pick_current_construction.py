#!/usr/bin/env python3
"""Audit the actual customer delivery path against the approved entire daily menu.
Read-only. No source, pick, or projection writes. Run after rollover and revisions.
"""
import os,sys,json,hashlib,subprocess
from datetime import datetime
from zoneinfo import ZoneInfo
import boto3
from botocore.exceptions import ClientError
D=sys.argv[1] if len(sys.argv)>1 else datetime.now(ZoneInfo("America/New_York")).date().isoformat()
B="rail-and-rye-private-cards"
s=boto3.client("s3",endpoint_url="https://"+os.environ["TRI_CLOUDFLARE_ACCOUNT_ID"].strip()+".r2.cloudflarestorage.com",region_name="auto",aws_access_key_id=os.environ["TRI_R2_ACCESS_KEY_ID"].strip(),aws_secret_access_key=os.environ["TRI_R2_SECRET_ACCESS_KEY"].strip())
objects={}
def get(k):
    try:
        o=s.get_object(Bucket=B,Key=k); raw=o["Body"].read().decode();objects[k]={"raw":raw,"md":o["Metadata"]};return json.loads(raw)
    except ClientError as e:
        if e.response["Error"]["Code"] in ("NoSuchKey","404","NotFound"):return None
        raise
def prefix(p):
    for page in s.get_paginator("list_objects_v2").paginate(Bucket=B,Prefix=p):
        for x in page.get("Contents",[]):
            if x["Key"].endswith(".json"):get(x["Key"])
stage=get("pick-tickets/staging/"+D+"/revision-0001.json")
if stage is None:raise RuntimeError("Missing approved daily stage")
prefix("pick-tickets/staging/"+D+"/supplements/")
for p in ["racing-intelligence/product-tabs/pick-tickets/","pick-tickets/customer-revisions/","pick-tickets/construction-revisions/","pick-tickets/certified-fields/","projections/dashboard/","projections/f4-ordered/","projections/qa/"]:
    prefix(p+D+("/final-fields/" if p=="projections/qa/" else "/"))
# Historical migration scripts archived under the SSRE QA path. They are not
# currently needed by the renderer; original stage is the labeled fallback.
subprocess.run(["node","scripts/audit_pick_current_construction.mjs"],input=json.dumps({"date":D,"objects":objects}).encode(),check=True)

if "--test-continuity" in sys.argv:subprocess.run(["node","scripts/test_pick_continuity_live.mjs"],input=json.dumps({"date":D,"objects":objects}).encode(),check=True)
