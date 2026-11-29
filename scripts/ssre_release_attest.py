"""Private SSRE output attestation. Never include raw sources/features in Git or R2.
Usage: python scripts/ssre_release_attest.py RUN_DIR APPROVED_INPUT_HASHES_JSON OFFICIAL_PROOF_JSON
Input hash manifest keys must exactly equal basenames of all SSRE receipt input files.
This verifies receipt/byte/roster consistency, not authenticity of the independent official proof.
The existing official-source and freshness checks remain mandatory.
"""
import csv, hashlib, json, math, sys
from pathlib import Path
PARENT="bd8c38de63a4c6d055f654347e7eaabe9c7fdbedfd3ea75885b20b46a163158b"
RELEASE="8647b43ce4c45f1d7884a53d77d99458d029f9f87cc16a5c9ff5bf1729426d2a"
GUARD="2452c8e45dd67538a12c95e49f5ecc612410cfad818e1f63fc3a1b1949b590d8"
def need(ok,m):
    if not ok: raise ValueError("SSRE_ATTEST_HOLD: "+m)
def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()
def read(p):return json.loads(p.read_text())
def table(p):
    out={}
    with p.open(newline="",encoding="utf-8") as f:
        for r in csv.DictReader(f):
            k=(r["race_key"],r["program"],r["horse_name"])
            need(k not in out,"Duplicate runner")
            out[k]=r
    return out
def attest(run,expected,proof):
    tpath=run/"ssre_receipt.json";t=read(tpath);g=t["scratch_feature_guard_receipt"]
    fpaths=list((run/"f4").glob("*SCRATCH_FINAL_SCORING_RECEIPT.json"));need(len(fpaths)==1,"F4 receipt count")
    fpath=fpaths[0];f=read(fpath)
    need(t["status"].startswith("PASS") and t["scratch_recalculation_engine"]["version"]=="1.4.1" and t["scratch_recalculation_engine"]["active_on_this_run"] and t["scratch_full_active_field_rerun"] and g["status"]=="PASS" and g["engine_version"]=="1.4.1","Wrong or failed SSRE run")
    u=t["scratch_final_utility_receipt"]
    need(u["status"]=="PASS_SCRATCH_FINAL_UTILITY_REBUILD" and u["survivor_probability_drops_without_pace_change"]==0 and set(u["race_receipts"])==set(g["scratched"]),"Final utility receipt failed")
    need({k for k,v in u["race_receipts"].items() if v["pace_delta_applied"]}==set(g["pace_recomputed_races"]),"Pace approval differs")
    need(t["frozen_runtime_archive_sha256"]==PARENT and t["scratch_feature_guard_code_sha256"]==GUARD and t["frozen_runtime_modified"] is False and t["pre_post_source_immutability"]=="PASS","Pinned parent or source integrity")
    actual={Path(k).name:v for k,v in t["full_source_input_hashes"].items()}
    need(len(actual)==len(t["full_source_input_hashes"]) and actual==expected,"Input hash manifest differs")
    from tri_tj_neutral_lock import verify_receipt
    verify_receipt(t)
    role=t["permanent_tj_v4_role_proof"]
    need(role["all_roles_complete"] and role["exact_consumed_model_matrix_verified"] and role["trainer_jockey_roles_proven"]==2*t["starters"],"Incomplete T/J proof")
    p=run/"pwin.csv";ft=run/"features.csv";ph=sha(p);fh=sha(ft);th=sha(tpath)
    need(ph==t["scored_pwin_output_sha256"] and fh==t["scored_79_feature_matrix_sha256"],"SSRE output bytes differ")
    need(f["status"]=="PASS" and f["scratch_state"]=="SCRATCH_FINAL" and f["pwin_mutated"] is False and f["pwin_output_sha256"]==ph and f["pwin_receipt_sha256"]==th and f["consumed_feature_matrix_sha256"]==fh and f["official_scratches_verified"] is True,"F4 receipt lineage differs")
    for name,h in f["output_hashes"].items():need(Path(name).name==name and sha(run/"f4"/name)==h,"F4 output bytes differ")
    fp=next((run/"f4").glob("*RUNNER_POSITIONS.csv"));a=table(p);b=table(fp)
    need(a.keys()==b.keys() and len(a)==t["starters"]==f["starter_rows"],"F4 roster differs")
    mass={}
    for k,r in a.items():
        v=float(r["tri_v137_pwin"]);q=float(b[k]["exact_p1"])
        need(math.isfinite(v) and 0<=v<=1 and abs(v-q)<=1e-12 and abs(v-float(b[k]["pwin"]))<=1e-12,"F4 PWIN differs")
        mass[k[0]]=mass.get(k[0],0)+v
    err=max(abs(v-1) for v in mass.values())
    need(err<=1e-8 and len(mass)==t["races"]==f["race_count"],"PWIN mass or race count")
    need(proof["status"]=="VERIFIED_FINAL_FIELD" and proof["unresolved_fields"]==0 and len(proof["races"])==len(mass),"Official proof incomplete")
    need(proof["race_date"]==f["expected_date"],"Official date differs")
    racekeys={int(k.split("|")[-1]):k for k in mass}
    need(len(racekeys)==len(mass),"Mixed tracks")
    off=set()
    for race in proof["races"]:
        k=racekeys[race["race_number"]]
        for row in race["official"]:
            need(row["status"] in ("ACTIVE","SCRATCHED","NOT_DRAWN"),"Unresolved official runner")
            if row["status"]=="ACTIVE":
                ident=(k,row["program"],row["horse"]);need(ident not in off,"Duplicate official runner");off.add(ident)
    need(off==set(a),"Official active roster differs")
    from tri_swd_interim_lock import require_receipt as require_swd_receipt
    swd=require_swd_receipt(t)
    return dict(swd_interim_policy=swd,version="1.4.1",parent_sha256=PARENT,release_sha256=RELEASE,guard_code_sha256=GUARD,status="PASS",source_identity="EXACT_VERIFIED_CURRENT_SOURCE",full_active_field_rerun=True,guard_status="PASS",final_utility_status=u["status"],no_pace_survivor_drops=u["survivor_probability_drops_without_pace_change"],no_pace_survivors_checked=u["survivors_checked_without_pace_change"],f4_status="PASS",trainer_jockey_status="PASS",tri_receipt_sha256=th,f4_receipt_sha256=sha(fpath),pwin_sha256=ph,feature_sha256=fh,active_roster_sha256=g["active_roster_sha256"],f4_positions_sha256=sha(fp),f4_pwin_sha256=f["pwin_output_sha256"],f4_consumed_feature_sha256=f["consumed_feature_matrix_sha256"],f4_pwin_receipt_sha256=f["pwin_receipt_sha256"],races=len(mass),active_runners=len(a),exact_f4_roster=True,exact_official_roster=True,max_pwin_mass_error=err,pace_recomputed_races=g["pace_recomputed_races"],anchored_recomputed_feature_cells=g["anchored_recomputed_feature_cells"])
if __name__=="__main__":
    if len(sys.argv)!=4:raise SystemExit(__doc__)
    print(json.dumps(attest(Path(sys.argv[1]),read(Path(sys.argv[2])),read(Path(sys.argv[3]))),allow_nan=False,indent=2))
