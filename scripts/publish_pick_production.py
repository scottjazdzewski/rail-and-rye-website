#!/usr/bin/env python3
"""Permanent Pick Tickets release coordinator. No per-track or per-date code.
Consumes the authenticated initial stage and independently certified canonical
SSRE/F4 scratch-final snapshots. Never edits projections or source evidence.
Audit is read-only. Publish refreshes every daily display sequence on verified tracks.
Original issued copies stay immutable in private archives; display revisions are not historical picks.
"""
import argparse,hashlib,json,os,re,subprocess,sys
from datetime import datetime
from zoneinfo import ZoneInfo
import boto3
from botocore.exceptions import ClientError
B="rail-and-rye-private-cards"
def need(v,msg):
    if not v:raise RuntimeError(msg)
def sha(b):return hashlib.sha256(b).hexdigest()
def compact(o):return json.dumps(o,separators=(",",":"),ensure_ascii=False,allow_nan=False).encode()
def now():return datetime.now(ZoneInfo("America/New_York"))
def slug(v):return re.sub(r"[^a-z0-9]+","-",v.lower()).strip("-")
def identity(q):return (q["name"],q["start_race"],q["end_race"])
def remaining(c):
    local=now();out=[]
    for q in c["sequences"]:
        t=c["post_times_by_race"][str(q["start_race"])].strip().upper().removesuffix(" ET")
        try:v=datetime.strptime(t,"%I:%M %p").time()
        except ValueError:v=datetime.strptime(t,"%H:%M").time()
        if (datetime.combine(local.date(),v,local.tzinfo)-local).total_seconds()>300:out.append(q)
    return out
def node(path,payload,*args):
    r=subprocess.run(["node",path,*args],input=compact(payload),capture_output=True)
    if r.returncode:raise RuntimeError(r.stderr.decode(errors="replace")[-550:])
    return r.stdout
def main():
    a=argparse.ArgumentParser()
    a.add_argument("--date",default=now().date().isoformat())
    a.add_argument("--mode",choices=["audit","publish"],default="audit")
    a.add_argument("--track",action="append",default=[],help="Optional exact track slug; default all staged tracks")
    x=a.parse_args();d=x.date
    need(re.fullmatch(r"\d{4}-\d{2}-\d{2}",d),"Invalid date")
    need(os.environ["GITHUB_REPOSITORY"]=="scottjazdzewski/rail-and-rye-website" and os.environ["GITHUB_REF"]=="refs/heads/main","Unauthorized repository/branch")
    if x.mode=="publish":need(d==now().date().isoformat(),"Only current race day may be revised")
    s=boto3.client("s3",endpoint_url="https://"+os.environ["TRI_CLOUDFLARE_ACCOUNT_ID"].strip()+".r2.cloudflarestorage.com",region_name="auto",aws_access_key_id=os.environ["TRI_R2_ACCESS_KEY_ID"].strip(),aws_secret_access_key=os.environ["TRI_R2_SECRET_ACCESS_KEY"].strip())
    def get(k,optional=False):
        try:
            o=s.get_object(Bucket=B,Key=k);return o["Body"].read(),o
        except ClientError as e:
            if optional and e.response["Error"]["Code"] in ("404","NoSuchKey","NotFound"):return None,None
            raise
    def archive(k,b,m):
        try:s.put_object(Bucket=B,Key=k,Body=b,Metadata=m,ContentType="application/json",CacheControl="private,no-store",IfNoneMatch="*")
        except ClientError as e:
            if e.response["Error"]["Code"] not in ("PreconditionFailed","412"):raise
        need(get(k)[0]==b,"Immutable archive conflict")
    stkey=f"pick-tickets/staging/{d}/revision-0001.json"
    stage,st=get(stkey)
    need(st["Metadata"].get("stage_only")=="true" and st["Metadata"].get("sha256")==sha(stage),"Initial stage binding")
    batch=json.loads(stage);need(batch["date"]==d and batch["revision"]==1 and batch["prescratch"] is True,"Initial stage identity")
    node("scripts/verify_pick_production.mjs",{"mode":"stage","batch":batch})
    menus={slug(r["card"]["track"]):r["card"] for r in batch["tracks"]}
    need(len(menus)==len(batch["tracks"]),"Invalid stage track inventory")
    stage_bindings={k:(stkey,stage) for k in menus}
    for page in s.get_paginator("list_objects_v2").paginate(Bucket=B,Prefix=f"pick-tickets/staging/{d}/supplements/"):
        for obj in page.get("Contents",[]):
            ek=obj["Key"]; extra,eo=get(ek);eb=json.loads(extra)
            need(eo["Metadata"].get("stage_only")=="true" and eo["Metadata"].get("source_kind")=="OWNER_APPROVED_LATE_TRACK_V1" and eo["Metadata"].get("sha256")==sha(extra) and eb["date"]==d and eb["release_at"]==batch["release_at"] and len(eb["tracks"])==1,"Supplemental stage identity")
            node("scripts/verify_pick_production.mjs",{"mode":"stage","batch":eb})
            card=eb["tracks"][0]["card"];k=slug(card["track"]);need(k not in menus and ek==f"pick-tickets/staging/{d}/supplements/{k}.json","Duplicate supplemental stage")
            menus[k]=card;stage_bindings[k]=(ek,extra)
    need(set(x.track)<=set(menus),"Unknown requested track")
    keys=[k for k in menus if not x.track or k in x.track]
    print("PICK_PRODUCTION_STAGE_PASS",d,len(menus),sum(len(c["sequences"]) for c in menus.values()),flush=True)
    results=[];holds=[]
    for k in keys:
        name=menus[k]["track"];ck=f"racing-intelligence/product-tabs/pick-tickets/{d}/{k}.json"
        bk=f"projections/dashboard/{d}/{k}.json";ok=f"projections/f4-ordered/{d}/{k}.json";pk=f"projections/qa/{d}/final-fields/{k}.json"
        try:
            old,co=get(ck,True)
            if old is None:
                if x.mode=="publish":raise RuntimeError("Initial edition not released; normal 3 AM rollover owns initial creation")
                print("PICK_PRODUCTION_INITIAL_STAGE_ONLY",name,flush=True);continue
            need(co["Metadata"].get("customer_publish_approved")=="true" and co["Metadata"].get("content_sha256")==sha(old),"Customer approval/hash")
            prior=json.loads(old);need(prior["track"]==name and prior["date"]==d,"Customer identity")
            # The reference delivery is independently audited even while a
            # new source is pending. It never certifies a stale field as fresh.
            view=json.loads(node("scripts/verify_pick_production.mjs",{"mode":"reference","card":prior}))
            print("PICK_PRODUCTION_REFERENCE",name,json.dumps(view),flush=True)
            b,bo=get(bk,True);o,oo=get(ok,True);p,po=get(pk,True)
            ik=f"pick-tickets/certified-fields/{d}/{k}.json";ib,io=get(ik,True); independent=False
            shared_notice=p
            if ib is not None:
                v=json.loads(ib); ip=v["proof"]; notice=json.loads(p) if p else {}
                if ip.get("latest_notice_sha256")==notice.get("latest_notice_sha256") and ip.get("latest_notice_received_at")==notice.get("latest_notice_received_at") and (notice.get("status")!="VERIFIED_FINAL_FIELD" or prior.get("source_scope")=="pick-certified-field-v1"):
                    need(io["Metadata"].get("customer_publish_approved")=="true" and io["Metadata"].get("content_sha256")==sha(ib) and v["schema_version"]==1 and v["scope"]=="PICK_TICKETS_ONLY","Independent field approval/hash")
                    b=v["dashboard"].encode();o=v["ordered"].encode();p=compact(ip);po=io;independent=True
            if p is None or json.loads(p).get("status")!="VERIFIED_FINAL_FIELD":
                if p is not None or (b is not None and json.loads(b).get("projection_status")=="scratch_final"):raise RuntimeError("Official scratch-final proof pending")
                print("PICK_PRODUCTION_INITIAL_CURRENT",name,flush=True);continue
            proof=json.loads(p)
            need(b is not None and o is not None and po["Metadata"].get("customer_publish_approved")=="true","Canonical approved proof missing")
            need(sha(b)==proof["dashboard_sha256"] and sha(o)==proof["ordered_sha256"],"Canonical source changed")
            if x.mode=="audit":
                results.append(name);print("PICK_PRODUCTION_CANONICAL_BOUND",name,flush=True);continue
            menu=menus[k];future=menu["sequences"]
            old_by={identity(q):q for q in prior["sequences"]}
            need(len(old_by)==len(prior["sequences"]),"Duplicate prior sequence")
            same=prior.get("status")=="scratch_updated" and prior.get("source_input_sha256")==sha(b)
            correction=same and all(identity(q) in old_by for q in future)
            # A display-only completion of the already approved exact field is not a new
            # official field release. Reuse its certified field-release clock, recording
            # the actual display write separately; fresh fields still need fresh proof.
            same_scope=(prior.get("source_scope")=="pick-certified-field-v1")==independent
            complete_display=same and same_scope and len(prior["sequences"])<len(future)
            field_release_at=co["Metadata"].get("published_at") if complete_display else None
            if complete_display:need(field_release_at and co["Metadata"].get("source_sha256")==sha(b),"Prior exact certified field publication required")
            chosen=[old_by[identity(q)] for q in future] if correction else future
            current={**prior,"sequences":chosen,"post_times_by_race":menu["post_times_by_race"]}
            m={**menu,"sequences":future}
            payload={"proof":proof,"dashboard":b.decode(),"ordered":o.decode(),"independent":independent,**({"field_release_at":field_release_at} if field_release_at else {})}
            out=json.loads(node("scripts/build_pick_production.mjs",{**payload,"prior":compact(current).decode(),"stageCard":m,"slug":k},"correction" if correction else "fresh"))
            if correction and not out["changes"] and not complete_display:
                print("PICK_PRODUCTION_ALREADY_CURRENT",name,len(future),flush=True);results.append(name);continue
            body=out["body"].encode();card=json.loads(body);meta={**out["meta"],"engine_version":proof["ssre"]["version"],"construction_standard":"BALANCED_40_ALL_LABELS_V1"}
            need(card["revision"]==prior["revision"]+1 and [identity(q) for q in card["sequences"]]==[identity(q) for q in future] and sha(body)==meta["content_sha256"],"Candidate identity/menu")
            node("scripts/verify_pick_final_release.mjs",{**payload,"card":card})
            archive(f"pick-tickets/customer-revisions/{d}/{k}/r{prior['revision']:05d}-{sha(old)[:16]}.json",old,co["Metadata"])
            bindings=[(ik,ib),(pk,shared_notice)] if independent else [(bk,b),(ok,o),(pk,p)]
            for key,v in [stage_bindings[k],(ck,old),*bindings]:need(get(key)[0]==v,"Concurrent source/notice change")
            need(len(card["sequences"])==len(menu["sequences"]),"Full scratch-adjusted display menu required")
            s.put_object(Bucket=B,Key=ck,Body=body,Metadata=meta,ContentType="application/json",CacheControl="private,no-store",IfMatch=co["ETag"])
            saved,so=get(ck);need(saved==body and all(so["Metadata"].get(a)==v for a,v in meta.items()),"Customer readback")
            print("PICK_PRODUCTION_PUBLISHED",name,len(future),out["classes"],flush=True);results.append(name)
        except Exception as e:
            holds.append(name);print("PICK_PRODUCTION_HOLD",name,str(e)[:600],flush=True)
    print("PICK_PRODUCTION_SUMMARY",json.dumps({"date":d,"mode":x.mode,"tracks":len(keys),"verified_or_published":results,"holds":holds}),flush=True)
    need(not holds,"Unresolved source or release holds")
if __name__=="__main__":main()
