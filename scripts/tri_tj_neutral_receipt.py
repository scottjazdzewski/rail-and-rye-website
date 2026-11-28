def require_neutral_tj_receipt(r):
    """Mandatory existing V4 policy; never changes any score or rating."""
    g=r.get("rating_resolution_gate") or {}
    p=r.get("permanent_tj_v4_role_proof") or {}
    policy="FROZEN_MODEL_FEATURE_MEANS_UNIVERSAL_V4"
    if not (r.get("permanent_tj_v4_policy_id")=="TRI_TJ_NEUTRAL_MEAN_V4_ALWAYS_ON"
            and p.get("permanent_policy_id")=="TRI_TJ_NEUTRAL_MEAN_V4_ALWAYS_ON"
            and p.get("pre_score_v4_policy")==policy
            and r.get("permanent_v4_both_roles_before_pwin") is True
            and g.get("status")=="PASS" and g.get("unresolved_fields")==0
            and g.get("neutral_fallback_policy")==policy
            and g.get("neutral_fallback_roles")==["trainer","jockey"]
            and g.get("consumed_feature_matrix_captured_in_model_hook") is True
            and p.get("exact_consumed_model_matrix_verified") is True
            and p.get("all_roles_complete") is True):
        raise RuntimeError("TRI_TJ_NEUTRAL_POLICY_PROOF_REQUIRED")
    import math
    means=g.get("frozen_feature_means_by_role") or {}
    counts=p.get("neutral_model_mean_roles") or {}
    changes=g.get("score_input_changes") or {}
    for role in ("trainer","jockey"):
        m=means.get(role,{})
        if set(m)!={"rating","rating_known"} or not all(isinstance(v,(float,int)) and math.isfinite(v) and 0<=v<=1 for v in m.values()):
            raise RuntimeError("TRI_TJ_FROZEN_MEANS_REQUIRED:"+role)
        n=counts.get(role)
        if type(n) is not int or n<0 or n!=changes.get(role+"_availability_neutralized",0):
            raise RuntimeError("TRI_TJ_NEUTRAL_COUNT_MISMATCH:"+role)
    if p.get("trainer_jockey_roles_proven")!=2*r["starters"]:
        raise RuntimeError("TRI_TJ_INCOMPLETE_ROLE_PROOF")
    return True
