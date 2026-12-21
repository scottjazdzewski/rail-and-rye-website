"""Bounded recovery of a failed native morning receiver run.
No racing-data API, no R2 writes, no change to any sealed submission or receiver.
"""
import argparse
import base64
import datetime as dt
import json
import os
import re
import urllib.error
import urllib.parse
import urllib.request
from zoneinfo import ZoneInfo

REPO = "scottjazdzewski/rail-and-rye-website"
WORKFLOW = "daily-production-release.yml"
CONTROL = "private-ingest/daily-release/current.json"
ET = ZoneInfo("America/New_York")
SHA = re.compile(r"[a-f0-9]{40}")
DIGEST = re.compile(r"[a-f0-9]{64}")
RETRYABLE = {"failure", "cancelled", "timed_out", "startup_failure"}
MAX_ATTEMPTS = 3

def eligible(control, now):
    try:
        day = dt.date.fromisoformat(control["date"])
        due = dt.datetime.combine(day, dt.time(3), ET).astimezone(dt.timezone.utc)
        return (control["schema_version"] == 1
                and control["mode"] == "native_timeform_initial_core_v1"
                and control["release_scope"] == "OWNER_TIMEFORM_NATIVE_CORE_V1"
                and DIGEST.fullmatch(control["source_sha256"]) is not None
                and DIGEST.fullmatch(control["bundle_sha256"]) is not None
                and control["release_at"] == due.strftime("%Y-%m-%dT%H:%M:%SZ")
                and day in (now.astimezone(ET).date(), now.astimezone(ET).date()+dt.timedelta(days=1))
                and now + dt.timedelta(minutes=10) < due)
    except (KeyError, ValueError, TypeError):
        return False

def choose(runs, same, now):
    """Only retry the latest matching edition, never a successful/running one."""
    matches = []
    for r in runs:
        if r.get("head_branch") != "main" or r.get("event") not in ("push", "workflow_dispatch"):
            continue
        if not SHA.fullmatch(r.get("head_sha", "")):
            continue
        if same(r["head_sha"]):
            matches.append(r)
    if not matches: return None, "NO_MATCHING_RECEIVER_RUN"
    if any(r.get("conclusion") == "success" for r in matches):
        return None, "ALREADY_SUCCESSFUL"
    if any(r.get("status") != "completed" for r in matches):
        return None, "RECEIVER_ACTIVE"
    if any(type(r.get("run_attempt")) is not int or r["run_attempt"] < 1 for r in matches):
        return None, "ATTEMPT_COUNT_UNVERIFIED"
    if sum(r["run_attempt"] for r in matches) >= MAX_ATTEMPTS:
        return None, "RETRY_LIMIT"
    r = max(matches, key=lambda x: x["id"])
    if r.get("conclusion") not in RETRYABLE:
        return None, "NONRETRYABLE_CONCLUSION"
    if type(r.get("id")) is not int or r["id"] <= 0:
        return None, "INVALID_RUN_ID"
    return r, "RETRY_ELIGIBLE"

class API:
    def __init__(self, token):
        self.token = token
    def call(self, path, method="GET"):
        req = urllib.request.Request("https://api.github.com/repos/"+REPO+path,
            method=method, data=b"" if method=="POST" else None,
            headers={"Authorization":"Bearer "+self.token,"Accept":"application/vnd.github+json",
                     "X-GitHub-Api-Version":"2022-11-28","User-Agent":"rr-daily-stage-recovery"})
        with urllib.request.urlopen(req, timeout=30) as response:
            return json.loads(response.read()) if method=="GET" else response.status
    def head(self):
        h=self.call("/git/ref/heads/main")["object"]["sha"]
        if not SHA.fullmatch(h): raise ValueError("Invalid main SHA")
        return h
    def contents(self, path, ref):
        return self.call("/contents/"+path+"?"+urllib.parse.urlencode({"ref":ref}))
    def control(self, ref):
        f=self.contents(CONTROL,ref)
        if f["type"]!="file" or f["encoding"]!="base64" or not SHA.fullmatch(f["sha"]):
            raise ValueError("Invalid control identity")
        return f["sha"],json.loads(base64.b64decode(f["content"]))
    def snapshot(self, ref, control):
        files=self.contents("private-ingest/"+control["date"].replace("-",""),ref)
        if not isinstance(files,list) or not files: raise ValueError("Missing source inventory")
        out={}
        for f in files:
            if f["type"]!="file" or not SHA.fullmatch(f["sha"]) or f["path"] in out:
                raise ValueError("Unverified source inventory")
            out[f["path"]]=f["sha"]
        return out

def recover(api, now, clock=lambda: dt.datetime.now(dt.timezone.utc), *, check_only=False):
    head=api.head()
    try: control_sha,control=api.control(head)
    except urllib.error.HTTPError as exc:
        if exc.code==404: return "NO_CURRENT_CONTROL"
        raise
    if not eligible(control,now): return "OUTSIDE_NATIVE_STAGE_WINDOW"
    original=api.snapshot(head,control)
    cache={}
    def same(ref):
        if ref in cache: return cache[ref]
        try:
            found,c=api.control(ref)
            result=found==control_sha and c==control and api.snapshot(ref,c)==original
        except urllib.error.HTTPError as exc:
            if exc.code!=404: raise
            result=False
        cache[ref]=result
        return result
    runs=api.call("/actions/workflows/"+WORKFLOW+"/runs?branch=main&per_page=30")["workflow_runs"]
    run,reason=choose(runs,same,now)
    if run is None:return reason
    # Re-check race against another worker and a newly submitted edition.
    if api.head()!=head:return "HEAD_CHANGED"
    latest=api.call("/actions/runs/"+str(run["id"]))
    if any(latest.get(k)!=run.get(k) for k in ("id","head_sha","status","conclusion","run_attempt")):
        return "RUN_CHANGED"
    if not eligible(control,clock()):return "WINDOW_CLOSED"
    if check_only:return "WOULD_RETRY "+str(run["id"])
    if api.call("/actions/runs/"+str(run["id"])+"/rerun-failed-jobs",method="POST")!=201:
        raise RuntimeError("Receiver retry not accepted")
    return "RETRY_ACCEPTED "+str(run["id"])

if __name__=="__main__":
    if os.environ.get("GITHUB_REPOSITORY")!=REPO or os.environ.get("GITHUB_REF")!="refs/heads/main":
        raise SystemExit("Unauthorized recovery environment")
    parser=argparse.ArgumentParser();parser.add_argument("--check-only",action="store_true");args=parser.parse_args()
    print(recover(API(os.environ["GH_TOKEN"]),dt.datetime.now(dt.timezone.utc),check_only=args.check_only),flush=True)
