import pathlib, subprocess, re, sys
def reject(path):
    p=path.lower()
    if p in ["src/pick-market-aware-v1.js","src/pick-market-aware-v2.js","src/pick-tickets-v32-sensitivity.js","test-pick-market-aware-v2.mjs","test-pick-tickets-v32-sensitivity.mjs","scripts/construct_pick_stage.mjs","test-pick-production-workflow.mjs","scripts/race_day_pulse_pace_research.py",".github/workflows/verify-pulse-pace-research.yml"]: return True
    if p in ["scripts/audit_pick_csf.mjs","scripts/audit_pick_csf_v11.mjs","scripts/build_pick_csf_same_day.mjs","scripts/pick_v33_audit_export.py","scripts/pick_v33_encrypted_audit.mjs","scripts/publish_pick_csf_same_day.py","scripts/research_pick_balance_1129.py","scripts/verify_pick_v35_private.mjs"]: return True
    if re.match(r'^docs/(race_day_pulse_(handoff|acquisition_staging)|pick-(cross-sequence-fidelity|specialty-and-balance-review|independent-scratch-certification)|qa/|website_racecard_production_lock|fantasy-career-and-salary-research)|^research/',p): return True
    if re.match(r'^docs/(pick_tickets_(v[0-9]|sqr_|tj_)|race_day_pulse_(calibration|pace_research)|pick-market-aware)',p): return True
    return bool(re.match(r"^(scripts/(tri_|run_scratch_|run_one_pass_|build_scratch_packet\.py|production_capture/|test_tri_)|tests/test_tri_|docs/(tri_|one_pass_production|production_handoff_current|production_operating_contract|daily_release_free_tier))",p) or re.search(r"\.(sqlite3?|db|pkl|joblib|npz|parquet|onnx|safetensors|pt|ckpt)$",p))
files=subprocess.check_output(["git","ls-files","-z"]).decode().split("\0")
blocked=[p for p in files if p and reject(p)]
if blocked:
    print("PRIVATE_ENGINE_BOUNDARY_HOLD",len(blocked))
    sys.exit(1)
print("PRIVATE_ENGINE_PATH_BOUNDARY_PASS")
