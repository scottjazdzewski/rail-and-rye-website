import pathlib, subprocess, re, sys
def reject(path):
    p=path.lower()
    return bool(re.match(r"^(scripts/(tri_|run_scratch_|run_one_pass_|build_scratch_packet\.py|production_capture/|test_tri_)|tests/test_tri_|docs/(tri_|one_pass_production|production_handoff_current|production_operating_contract|daily_release_free_tier))",p) or re.search(r"\.(sqlite3?|db|pkl|joblib|npz|parquet|onnx|safetensors|pt|ckpt)$",p))
files=subprocess.check_output(["git","ls-files","-z"]).decode().split("\0")
blocked=[p for p in files if p and reject(p)]
if blocked:
    print("PRIVATE_ENGINE_BOUNDARY_HOLD",len(blocked))
    sys.exit(1)
print("PRIVATE_ENGINE_PATH_BOUNDARY_PASS")
