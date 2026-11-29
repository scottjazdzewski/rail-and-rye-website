#!/usr/bin/env python3
"""Canonical scratch scorer: immutable, hash-pinned SSRE 1.4.1 plus receipt gate.
Run only on a fresh revision with verified current-card inputs. Does not publish.
Production F4 must consume the resulting PWIN and exact consumed matrix.
"""
import argparse,csv,hashlib,json,math,os,re,subprocess,sys,tempfile,zipfile
from pathlib import Path
AUTH=Path(__file__).resolve().parents[1]/"docs/TRI_SSRE_SCRATCH_ENGINE_AUTHORITY.json"
def require(ok,msg):
    if not ok: raise RuntimeError(msg)
def digest(p): return hashlib.sha256(Path(p).read_bytes()).hexdigest()
def authority(): 
    a=json.loads(AUTH.read_text())
    require(a["canonical_scratch_version"]=="1.4.1","Unauthorized scratch version")
    return a
def verify_install(engine,parent):
    a=authority(); engine=Path(engine); parent=Path(parent)
    manifest=engine/"SHA256_FILE_MANIFEST.json"
    require(digest(manifest)==a["overlay_manifest_sha256"],"Wrong SSRE overlay manifest")
    require(digest(parent)==a["parent_sha256"],"Wrong frozen parent")
    m=json.loads(manifest.read_text())
    require(m["parent_sha256"]==a["parent_sha256"],"Parent manifest mismatch")
    for name,expected in m["files"].items():
        require(digest(engine/name)==expected,"SSRE package file changed: "+name)
    root=engine.parent
    require(digest(root/"RELEASE_MANIFEST.json")==a["release_manifest_sha256"],"Release manifest changed")
    release=json.loads((root/"RELEASE_MANIFEST.json").read_text())
    require(release["engine_version"]==a["canonical_scratch_version"],"Release manifest version mismatch")
    for row in release["files"]:
        require(digest(root/row["path"])==row["sha256"] and (root/row["path"]).stat().st_size==row["size_bytes"],"Release file changed: "+row["path"])
    require(digest(engine.parent/"scratch_final_utility.py")==a["scratch_final_utility_sha256"],"Final utility module changed")
def validate_receipt(receipt,pwin,features=None):
    a=authority(); r=json.loads(Path(receipt).read_text()); g=r.get("scratch_feature_guard_receipt") or {}; e=r.get("scratch_recalculation_engine") or {}; proof=r.get("permanent_tj_v4_role_proof") or {}
    require(r["status"]=="PASS_TRI_TJ_V4_PERMANENT_FORWARD_RUNTIME" and r.get("source_to_consumed_model_score_parity")=="PASS","PWIN receipt failed")
    require(e.get("version")==a["canonical_scratch_version"] and e.get("active_on_this_run") is True and g.get("status")=="PASS","SSRE receipt absent or wrong version")
    u=r.get("scratch_final_utility_receipt") or {}
    require(u.get("status")=="PASS_SCRATCH_FINAL_UTILITY_REBUILD" and u.get("survivor_probability_drops_without_pace_change")==0 and set(u.get("race_receipts",{}))==set(g.get("scratched",{})),"Final utility receipt failed")
    require(r.get("frozen_runtime_archive_sha256")==a["parent_sha256"] and r.get("scratch_feature_guard_code_sha256")==a["scratch_feature_guard_sha256"],"SSRE identity mismatch")
    require(proof.get("all_roles_complete") is True and proof.get("exact_consumed_model_matrix_verified") is True and proof.get("trainer_jockey_roles_proven")==2*r["starters"],"T/J proof failed")
    require(digest(pwin)==r["scored_pwin_output_sha256"],"PWIN hash mismatch")
    features=features or str(pwin)+".consumed_79.csv"
    require(digest(features)==r["scored_79_feature_matrix_sha256"],"Consumed matrix hash mismatch")
    def read(p):
        with open(p,newline="",encoding="utf-8") as f:return list(csv.DictReader(f))
    def keys(rows):
        k={(x["race_key"],x["program"],re.sub(r"[^a-z0-9]","",x["horse_name"].lower())) for x in rows}
        require(len(k)==len(rows),"Duplicate identity")
        require(len({(a,b) for a,b,_ in k})==len(rows),"Duplicate program")
        return k
    rows=read(pwin); require(keys(rows)==keys(read(features)),"Feature roster mismatch")
    mass={}
    for x in rows:
        k=x["race_key"]; v=float(x["tri_v137_pwin"]); require(math.isfinite(v) and 0<=v<=1,"Invalid PWIN"); require(x["program"] not in g["scratched"].get(k,[]),"Scratched runner scored")
        mass[k]=mass.get(k,0)+v
    require(len(rows)==r["starters"] and len(mass)==r["races"] and all(abs(v-1)<1e-9 for v in mass.values()),"Race mass or count failed")
    from tri_swd_interim_lock import require_receipt as require_swd_receipt
    require_swd_receipt(r)
    from tri_tj_neutral_receipt import require_neutral_tj_receipt
    require_neutral_tj_receipt(r)
    return r
def main():
    p=argparse.ArgumentParser()
    p.add_argument("--release-zip",required=True,type=Path);p.add_argument("--runtime-zip",required=True,type=Path)
    p.add_argument("--input-dir",required=True,type=Path);p.add_argument("--card-connections-json",required=True,type=Path);p.add_argument("--connections-jsonl",required=True,type=Path);p.add_argument("--person-ratings-jsonl",required=True,type=Path);p.add_argument("--scratches-json",required=True,type=Path);p.add_argument("--final-state-json",type=Path);p.add_argument("--out-dir",required=True,type=Path)
    x=p.parse_args();a=authority();
    # Read-only exception queue before scoring, including profiles with blank ML.
    from tri_supplemental_history_queue import scan as scan_supplemental_history
    source_notices=json.loads(x.scratches_json.read_text())
    final_notices=json.loads(x.final_state_json.read_text()) if x.final_state_json else {}
    supplemental=[]
    for pdf in sorted(x.input_dir.glob("*.pdf")):
        _,_,items=scan_supplemental_history(pdf)
        for item in items:
            race_key=pdf.name[4:8]+pdf.name[:4]+"|"+item["track"]+"|"+str(item["race"])
            excluded=set(map(str,source_notices.get(race_key,[])))|set(map(str,final_notices.get(race_key,{}).get("scratches") or []))
            item["official_scratch"]=item["program"] in excluded
            supplemental.append(item)
    if supplemental:print("TRI_SUPPLEMENTAL_HISTORY_REQUESTS",json.dumps(supplemental,ensure_ascii=False),flush=True)
    from tri_blank_ml_roster_guard import guard_inputs
    blank_ml=guard_inputs(x.input_dir,x.runtime_zip,json.loads(x.card_connections_json.read_text())["rows"])
    if blank_ml:print("BLANK_ML_PROFILES_RETAIN_REQUIRED",len(blank_ml),flush=True)
    from tri_history_integrity_guard import enforce
    history_issues=enforce(x.input_dir,x.runtime_zip,json.loads(x.scratches_json.read_text()),json.loads(x.final_state_json.read_text()) if x.final_state_json else {})
    if history_issues:print("HISTORY_CONTRADICTIONS_SCRATCHED_ONLY",len(history_issues),flush=True)
    require(digest(x.release_zip)==a["release_sha256"],"Wrong release archive");require(not x.out_dir.exists(),"Fresh revision directory required")
    with tempfile.TemporaryDirectory() as work:
        root=Path(work)
        with zipfile.ZipFile(x.release_zip) as z:z.extractall(root)
        engine=root/"tri_scratch_challenger/production_overlay";verify_install(engine,x.runtime_zip)
        from tri_swd_interim_lock import install
        install(engine)
        out=x.out_dir.resolve();out.mkdir(parents=True)
        cmd=[sys.executable,"CODE/score_current_runtime_v1_3_7.py",str(x.input_dir.resolve()),"--runtime-zip",str(x.runtime_zip.resolve()),"--out",str(out/"pwin.csv"),"--receipt",str(out/"receipt.json"),"--audit-out",str(out/"audit.csv")]
        for name in ("card_connections_json","connections_jsonl","person_ratings_jsonl","scratches_json","final_state_json"):
            value=getattr(x,name)
            if value:cmd+=["--"+name.replace("_","-"),str(value.resolve())]
        subprocess.run(cmd,cwd=engine,check=True,env={**os.environ,"OPENBLAS_NUM_THREADS":"1","OMP_NUM_THREADS":"1","MKL_NUM_THREADS":"1","TRI_INTL_CONNECTION_CARD_DATA":str(x.card_connections_json.resolve()),"TRI_INTL_CONNECTION_EVIDENCE":str(x.connections_jsonl.resolve()),"TRI_INTL_PERSON_RATINGS":str(x.person_ratings_jsonl.resolve())})
        r=validate_receipt(out/"receipt.json",out/"pwin.csv")
        from tri_tj_neutral_lock import verify_matrix
        neutral=verify_matrix(r,out/"pwin.csv.consumed_79.csv",x.card_connections_json)
        print("TJ_NEUTRAL_LOCK_PASS",json.dumps(neutral),flush=True)
        card=json.loads(x.card_connections_json.read_text())["rows"]; scratches=json.loads(x.scratches_json.read_text()); final=json.loads(x.final_state_json.read_text()) if x.final_state_json else {}
        for k,v in final.items():
            if v.get("scratches"):scratches[k]=list(set(scratches.get(k,[]))|set(v["scratches"]))
        def norm(v):return re.sub(r"[^a-z0-9]","",str(v).lower())
        expected={(str(c["date"]).replace("-","")+"|"+c["race_track"]+"|"+str(c["race"]),str(c["program"]),norm(c["horse"])) for c in card if str(c["program"]) not in scratches.get(str(c["date"]).replace("-","")+"|"+c["race_track"]+"|"+str(c["race"]),[])}
        with (out/"pwin.csv").open(newline="") as f: actual={(c["race_key"],c["program"],norm(c["horse_name"])) for c in csv.DictReader(f)}
        require(actual==expected,"Exact source surviving roster mismatch")
        from tri_history_integrity_guard import verify_consumed_history
        count=verify_consumed_history(x.input_dir,x.runtime_zip,out/"pwin.csv.consumed_79.csv")
        require(count==r["starters"],"Incomplete source history reconciliation")
        print("TRI_CONSUMED_HISTORY_PASS",count,flush=True)
        print("CANONICAL_SSRE_1_4_1_PASS",r["races"],r["starters"])
if __name__=="__main__":main()
