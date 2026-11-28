import copy, unittest
from tri_tj_neutral_receipt import require_neutral_tj_receipt
def receipt():
    policy="FROZEN_MODEL_FEATURE_MEANS_UNIVERSAL_V4"
    pid="TRI_TJ_NEUTRAL_MEAN_V4_ALWAYS_ON"
    return {"starters":2,"permanent_tj_v4_policy_id":pid,"permanent_v4_both_roles_before_pwin":True,
        "permanent_tj_v4_role_proof":{"permanent_policy_id":pid,"pre_score_v4_policy":policy,"exact_consumed_model_matrix_verified":True,"all_roles_complete":True,"trainer_jockey_roles_proven":4,"neutral_model_mean_roles":{"trainer":1,"jockey":1}},
        "rating_resolution_gate":{"status":"PASS","unresolved_fields":0,"neutral_fallback_policy":policy,"neutral_fallback_roles":["trainer","jockey"],"consumed_feature_matrix_captured_in_model_hook":True,"frozen_feature_means_by_role":{"trainer":{"rating":.52,"rating_known":.85},"jockey":{"rating":.55,"rating_known":.81}},"score_input_changes":{"trainer_availability_neutralized":1,"jockey_availability_neutralized":1}}}
class TestNeutralPolicy(unittest.TestCase):
    def test_valid(self): self.assertTrue(require_neutral_tj_receipt(receipt()))
    def test_reject_missingness_penalty_policy(self):
        r=receipt();r["rating_resolution_gate"]["neutral_fallback_policy"]="ZERO_OR_PENALTY"
        with self.assertRaises(RuntimeError):require_neutral_tj_receipt(r)
    def test_reject_missing_role(self):
        r=receipt();r["rating_resolution_gate"]["neutral_fallback_roles"]=["trainer"]
        with self.assertRaises(RuntimeError):require_neutral_tj_receipt(r)
    def test_reject_missing_availability_mean(self):
        r=receipt();del r["rating_resolution_gate"]["frozen_feature_means_by_role"]["jockey"]["rating_known"]
        with self.assertRaises(RuntimeError):require_neutral_tj_receipt(r)
    def test_reject_unproven_consumed_features(self):
        r=receipt();r["permanent_tj_v4_role_proof"]["exact_consumed_model_matrix_verified"]=False
        with self.assertRaises(RuntimeError):require_neutral_tj_receipt(r)
    def test_reject_neutral_count_disagreement(self):
        r=receipt();r["rating_resolution_gate"]["score_input_changes"]["jockey_availability_neutralized"]=0
        with self.assertRaises(RuntimeError):require_neutral_tj_receipt(r)
    def test_valid_no_missing_roles(self):
        r=receipt();r["permanent_tj_v4_role_proof"]["neutral_model_mean_roles"]={"trainer":0,"jockey":0};r["rating_resolution_gate"]["score_input_changes"]={}
        self.assertTrue(require_neutral_tj_receipt(r))
if __name__=="__main__": unittest.main()
