#!/usr/bin/env python3
"""Private immutable replay checkpoint for TRI. Do not store in public GitHub.

Hashes establish input identity, not source truth. A replay compares actual
raw/effective feature and score bytes; a new input is a distinct revision.
"""
from __future__ import annotations
import csv, hashlib, json, os, platform, shutil, sys
from pathlib import Path
import importlib.metadata
from decimal import Decimal, InvalidOperation

def sha(p):
    with Path(p).open("rb") as f:return hashlib.file_digest(f,"sha256").hexdigest()
def canonical(o):
    return (json.dumps(o,sort_keys=True,separators=(",",":"),ensure_ascii=False)+"\n").encode()
def write_once(p,data):
    with Path(p).open("xb") as f:f.write(data)
def package_versions():
    out={}
    for name in ("pymupdf","pandas","numpy","scipy","scikit-learn","lightgbm"):
        try:out[name]=importlib.metadata.version(name)
        except importlib.metadata.PackageNotFoundError:out[name]=None
    return out
def engine_fingerprint(engine,parent):
    engine=Path(engine)
    # Actual effective runtime code, policy/model files, and pinned parent.
    files={}
    for folder in ("CODE","INTL001_PATCH"):
        for f in sorted((engine/folder).rglob("*")):
            if f.is_file() and f.suffix in (".py",".json",".csv",".txt") and "__pycache__" not in f.parts:
                files[f.relative_to(engine).as_posix()]=sha(f)
    if "CODE/run_tri_tj_scoring.py" not in files:raise ValueError("missing effective scorer")
    return dict(parent_sha256=sha(parent),effective_files=files,python=sys.version.split()[0],machine=platform.machine(),packages=package_versions(),threads={k:os.environ.get(k) for k in ("OPENBLAS_NUM_THREADS","OMP_NUM_THREADS","MKL_NUM_THREADS")})
def safe_label(name):
    if not name or Path(name).name!=name or name in (".",".."):raise ValueError("unsafe checkpoint label")
    return name
def copy_files(root,files):
    root=Path(root);root.mkdir(parents=True,exist_ok=False)
    out={}
    for name,source in sorted(files.items()):
        name=safe_label(name);source=Path(source)
        if not source.is_file():raise ValueError("required evidence missing: "+name)
        dest=root/name;shutil.copyfile(source,dest)
        if sha(dest)!=sha(source):raise ValueError("evidence changed during checkpoint: "+name)
        out[name]=dict(sha256=sha(dest),bytes=dest.stat().st_size)
    return out
def verified_files(root,inventory):
    root=Path(root)
    for name,meta in inventory.items():
        p=root/safe_label(name)
        if not p.is_file() or p.stat().st_size!=meta["bytes"] or sha(p)!=meta["sha256"]:
            raise ValueError("checkpoint evidence missing or altered: "+name)
    if set(p.name for p in root.iterdir())!=set(inventory):
        raise ValueError("unexpected checkpoint files")
def capture_inputs(root,*,race_date,track,files,engine):
    root=Path(root);root.mkdir(parents=True,exist_ok=False)
    required={"scoring.pdf","original.pdf","exclusions.json","source-prep-receipt.json","roster.json","card_connections.json","connections.jsonl","person_registry.jsonl"}
    if not required.issubset(files):raise ValueError("missing original, prepared PDF or source evidence")
    inventory=copy_files(root/"inputs",files)
    prep=json.loads((root/"inputs"/"source-prep-receipt.json").read_text())
    if prep.get("status")!="PASS_PREPARED_PDF_SPAN_FIDELITY" or prep.get("original_sha256")!=inventory["original.pdf"]["sha256"] or prep.get("prepared_sha256")!=inventory["scoring.pdf"]["sha256"] or prep.get("exclusion_manifest_sha256")!=inventory["exclusions.json"]["sha256"]:
        raise ValueError("prepared input evidence does not bind checkpoint bytes")
    manifest=dict(schema_version=1,race_date=race_date,track=track,engine=engine,files=inventory)
    write_once(root/"input-manifest.json",canonical(manifest))
    return manifest
def load_inputs(root):
    root=Path(root);m=json.loads((root/"input-manifest.json").read_text())
    verified_files(root/"inputs",m["files"])
    return m
def require_same_inputs(prior,current):
    a,b=load_inputs(prior),load_inputs(current)
    if (a["race_date"],a["track"])!=(b["race_date"],b["track"]):raise ValueError("different racing date/track")
    for k in ("files","engine"):
        if a[k]!=b[k]:raise ValueError("NOT_IDENTICAL_INPUT_REPLAY: "+k+" differs")
    return a
def capture_outputs(root,files):
    root=Path(root);m=load_inputs(root)
    required={"raw-79.csv","effective-79.csv","model-scores.csv","pwin.csv","tri-receipt.json"}
    if not required.issubset(files):raise ValueError("complete actual model consumption evidence required")
    inventory=copy_files(root/"outputs",files)
    r=json.loads((root/"outputs"/"tri-receipt.json").read_text())
    if r.get("status")!="PASS_TRI_TJ_V4_PERMANENT_FORWARD_RUNTIME" or r.get("source_to_consumed_model_score_parity")!="PASS":
        raise ValueError("scoring receipt failed")
    bindings={"raw-79.csv":"original_unmodified_79_feature_matrix_sha256","effective-79.csv":"scored_79_feature_matrix_sha256","model-scores.csv":"model_consumed_v131_scores_sha256","pwin.csv":"scored_pwin_output_sha256"}
    if any(inventory[k]["sha256"]!=r.get(v) for k,v in bindings.items()):
        raise ValueError("actual scorer output does not match receipt")
    q=dict(schema_version=1,input_manifest_sha256=sha(root/"input-manifest.json"),files=inventory,status="CAPTURED_NOT_REPLAY_CERTIFIED")
    write_once(root/"output-manifest.json",canonical(q))
    return q
def load_outputs(root):
    root=Path(root);load_inputs(root);q=json.loads((root/"output-manifest.json").read_text())
    if q["input_manifest_sha256"]!=sha(root/"input-manifest.json"):raise ValueError("output evidence belongs to different inputs")
    verified_files(root/"outputs",q["files"]);return q
def first_difference(a,b):
    """Exact semantic CSV comparison after identity alignment; no rounding."""
    def read(p):
        with Path(p).open(newline="",encoding="utf-8-sig") as f:
            reader=csv.DictReader(f);headers=reader.fieldnames
            if not headers or not all(k in headers for k in ("race_key","program","horse_name")):raise ValueError("CSV has no complete runner identity")
            rows={}
            for x in reader:
                k=tuple(x[h] for h in ("race_key","program","horse_name"))
                if k in rows:raise ValueError("duplicate runner in evidence")
                rows[k]=x
            return headers,rows
    ah,ar=read(a);bh,br=read(b)
    if ah!=bh:return {"kind":"column_order_or_schema"}
    if ar.keys()!=br.keys():return {"kind":"roster","missing":len(ar.keys()-br.keys()),"extra":len(br.keys()-ar.keys())}
    for k in sorted(ar):
        for c in ah:
            x,y=ar[k][c],br[k][c]
            if x==y:continue
            # Exact decimal equivalence permits differences in CSV number notation only.
            try:
                if Decimal(x).is_finite() and Decimal(y).is_finite() and Decimal(x)==Decimal(y):continue
            except (InvalidOperation,TypeError):pass
            return {"kind":"value","race":k[0],"program":k[1],"column":c}
    return None
def compare(prior,current):
    require_same_inputs(prior,current)
    a,b=load_outputs(prior),load_outputs(current)
    for name in ("raw-79.csv","effective-79.csv","model-scores.csv","pwin.csv"):
        if a["files"][name]["sha256"]==b["files"][name]["sha256"]:continue
        difference=first_difference(Path(prior)/"outputs"/name,Path(current)/"outputs"/name)
        if difference:return dict(status="HOLD_REPLAY_DIVERGENCE",stage=name,first_difference=difference)
    return dict(status="PASS_IDENTICAL_INPUT_TRI_REPLAY",scope="TRI consumed matrix and score reproduction; F4 and independent source accuracy require separate receipts",prior_output_manifest_sha256=sha(Path(prior)/"output-manifest.json"),current_output_manifest_sha256=sha(Path(current)/"output-manifest.json"))
