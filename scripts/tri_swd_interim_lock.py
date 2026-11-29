"""Owner-authorized temporary SWD-001 coefficient lock. Only use on a verified disposable SSRE 1.4.1 extraction."""
from pathlib import Path
import hashlib
POLICY="TRI_SWD001_INTERIM_025_20261129"
GAMMA=0.925
BASE_WRAPPER="e6bfc06cfcc9000a46e027bf83c19cc952d47967327642e08895eb13e35776b8"
BASE_PARAMS="7f43fe02f903ed9b95b9d5364c835ed3fce246d89d1761bf25694b5998e268d2"
def install(engine):
    p=Path(engine)/"CODE/run_tri_tj_scoring.py"
    raw=p.read_bytes()
    if hashlib.sha256(raw).hexdigest()!=BASE_WRAPPER:
        raise RuntimeError("SWD_INTERIM: wrong verified SSRE source; no fallback")
    s=raw.decode("utf-8")
    def once(old,new):
        nonlocal s
        if s.count(old)!=1:raise RuntimeError("SWD_INTERIM: unexpected source layout")
        s=s.replace(old,new,1)
    once('        runtime_root = matches[0].parent.parent\n',
         '        runtime_root = matches[0].parent.parent\n'
         '        swd_params = runtime_root / "GOVERNANCE/SEVERE_WET_DIRT_CONFIDENCE_V1_PARAMS.json"\n'
         '        if sha(swd_params) != "7f43fe02f903ed9b95b9d5364c835ed3fce246d89d1761bf25694b5998e268d2":\n'
         '            raise RuntimeError("SWD_INTERIM_ORIGINAL_PARAM_HASH_FAIL")\n'
         '        swd = json.loads(swd_params.read_text())\n'
         '        if swd["gamma"] != 0.70 or swd["feature_id"] != "SWD-001":\n'
         '            raise RuntimeError("SWD_INTERIM_ORIGINAL_PARAM_FAIL")\n'
         '        swd["gamma"] = 0.925\n'
         '        swd["owner_interim_policy"] = "TRI_SWD001_INTERIM_025_20261129"\n'
         '        swd_params.write_text(json.dumps(swd, sort_keys=True, indent=2) + "\\n")\n'
         '        swd_effective_sha = sha(swd_params)\n')
    once('            prescratch_rec = json.loads(prescratch_receipt.read_text(encoding="utf-8"))\n',
         '            prescratch_rec = json.loads(prescratch_receipt.read_text(encoding="utf-8"))\n'
         '            if prescratch_rec.get("gamma") != 0.925 or prescratch_rec.get("params_sha256") != swd_effective_sha:\n'
         '                raise RuntimeError("SWD_INTERIM_PRESCRATCH_RECEIPT_FAIL")\n')
    once('        base_rec = json.loads(base_receipt.read_text())\n',
         '        base_rec = json.loads(base_receipt.read_text())\n'
         '        if base_rec.get("gamma") != 0.925 or base_rec.get("params_sha256") != swd_effective_sha:\n'
         '            raise RuntimeError("SWD_INTERIM_ACTIVE_RECEIPT_FAIL")\n'
         '        base_rec["swd_interim_policy"] = {"policy_id":"TRI_SWD001_INTERIM_025_20261129","gamma":0.925,"status":"PASS","effective_params_sha256":swd_effective_sha,"paired_prescratch_verified":bool(scratch_guard_active)}\n')
    compile(s,str(p),"exec")
    p.write_text(s,encoding="utf-8")
def require_receipt(r):
    p=r.get("swd_interim_policy") or {}
    if r.get("gamma")!=GAMMA or p.get("policy_id")!=POLICY or p.get("gamma")!=GAMMA or p.get("status")!="PASS" or p.get("effective_params_sha256")!=r.get("params_sha256") or not isinstance(r.get("params_sha256"),str) or len(r["params_sha256"])!=64:
        raise RuntimeError("SWD_INTERIM: missing or incorrect effective coefficient receipt")
    if r.get("scratch_full_active_field_rerun") and p.get("paired_prescratch_verified") is not True:
        raise RuntimeError("SWD_INTERIM: paired scratch reference not verified")
    return p
