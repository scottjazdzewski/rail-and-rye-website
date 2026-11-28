"""Independent production assertion of frozen TRI V4.1 neutral T/J values."""
import csv, hashlib, json, math, re
from pathlib import Path
POLICY="TRI_TJ_NEUTRAL_MEAN_V4_ALWAYS_ON"
NEUTRAL="FROZEN_MODEL_FEATURE_MEANS_UNIVERSAL_V4"
# Fingerprint of the four scaler means in the authenticated promoted model.
MEANS_SHA="bf7b79995ae527f7d16f941e914163abab38c19ab8af87302512f1584fce2592"
NEUTRAL_STATES={"VERIFIED_UNRATED","FOREIGN_NATIVE_ONLY","COVERAGE_UNSUPPORTED_ZERO"}
ROLES=("trainer","jockey")
def need(ok,msg):
    if not ok: raise RuntimeError("TJ_NEUTRAL_LOCK: "+msg)
def close(a,b):
    return math.isfinite(float(a)) and abs(float(a)-float(b))<=1e-12
def verify_receipt(r):
    g=r.get("rating_resolution_gate") or {};p=r.get("permanent_tj_v4_role_proof") or {}
    m=g.get("frozen_feature_means_by_role") or {}
    need(hashlib.sha256(json.dumps(m,sort_keys=True,separators=(",",":")).encode()).hexdigest()==MEANS_SHA,"Frozen means fingerprint")
    need(g.get("status")=="PASS" and g.get("unresolved_fields")==0 and g.get("neutral_fallback_policy")==NEUTRAL and g.get("neutral_fallback_roles")==list(ROLES),"Both role policies must pass")
    need(p.get("permanent_policy_id")==POLICY and p.get("pre_score_v4_policy")==NEUTRAL and p.get("exact_consumed_model_matrix_verified") is True and p.get("all_roles_complete") is True and p.get("trainer_jockey_roles_proven")==2*r["starters"],"Actual matrix/role proof absent")
    return m
def verify_matrix(r,feature_path,card_path):
    m=verify_receipt(r)
    raw=Path(feature_path).read_bytes()
    need(hashlib.sha256(raw).hexdigest()==r["scored_79_feature_matrix_sha256"],"Matrix hash")
    card=json.loads(Path(card_path).read_text())["rows"]
    def norm(s):return re.sub(r"\s+"," ",str(s)).strip().casefold()
    def key(x):
        return (str(x["date"]).replace("-","")+"|"+x["race_track"]+"|"+str(x["race"]),str(x["program"]),norm(x["horse"]))
    by={key(x):x for x in card}
    need(len(by)==len(card),"Duplicate source runner")
    seen=set();counts=dict.fromkeys(ROLES,0)
    with Path(feature_path).open(newline="",encoding="utf-8") as f:
        for row in csv.DictReader(f):
            k=(row["race_key"],row["program"],norm(row["horse_name"]))
            need(k in by and k not in seen,"Exact runner identity")
            seen.add(k);source=by[k]
            for role in ROLES:
                s=source.get(role+"_resolution_disposition")
                rating=row["w1_conn_"+role+"_rating_v1"];known=row["w1_conn_"+role+"_rating_known_v1"]
                if s in NEUTRAL_STATES:
                    need(close(rating,m[role]["rating"]) and close(known,m[role]["rating_known"]),"Missing rating not neutral: "+str(k)+" "+role)
                    counts[role]+=1
                elif s=="VERIFIED_ZERO":
                    need(close(rating,0) and close(known,1),"Genuine zero not preserved")
                elif s=="VERIFIED_MATCH":
                    need(close(rating,source[role+"_rating_recovered_model_value"]) and close(known,1),"Recovered value changed")
                elif s=="NOT_FLAGGED_TFUS_VALUE_PRESENT":
                    need(close(rating,float(source[role+"_rating"])/100) and close(known,1),"Verified rating changed")
                else:raise RuntimeError("TJ_NEUTRAL_LOCK: Unresolved role "+str(k)+" "+role)
    need(len(seen)==r["starters"],"Missing runner in matrix")
    need(counts==r["permanent_tj_v4_role_proof"]["neutral_model_mean_roles"],"Neutral count mismatch")
    return counts
