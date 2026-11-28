import unittest, tempfile, json, csv, hashlib, sys
from pathlib import Path
from unittest.mock import patch
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/"scripts"))
import tri_tj_neutral_lock as lock
class NeutralLockTests(unittest.TestCase):
    def check(self, trainer="0.63", trainer_known="0.98", jockey="0.64", jockey_known="0.96", trainer_state="VERIFIED_UNRATED", jockey_state="VERIFIED_UNRATED"):
        means={"trainer":{"rating":.63,"rating_known":.98},"jockey":{"rating":.64,"rating_known":.96}}
        digest=hashlib.sha256(json.dumps(means,sort_keys=True,separators=(",",":")).encode()).hexdigest()
        counts={"trainer":int(trainer_state in lock.NEUTRAL_STATES),"jockey":int(jockey_state in lock.NEUTRAL_STATES)}
        r={"starters":1,"rating_resolution_gate":{"status":"PASS","unresolved_fields":0,"neutral_fallback_policy":lock.NEUTRAL,"neutral_fallback_roles":list(lock.ROLES),"frozen_feature_means_by_role":means},"permanent_tj_v4_role_proof":{"permanent_policy_id":lock.POLICY,"pre_score_v4_policy":lock.NEUTRAL,"exact_consumed_model_matrix_verified":True,"all_roles_complete":True,"trainer_jockey_roles_proven":2,"neutral_model_mean_roles":counts}}
        with tempfile.TemporaryDirectory() as tmp:
            f=Path(tmp)/"features.csv";c=Path(tmp)/"card.json"
            row={"race_key":"20261128|RP|1","program":"1","horse_name":"Horse","w1_conn_trainer_rating_v1":trainer,"w1_conn_trainer_rating_known_v1":trainer_known,"w1_conn_jockey_rating_v1":jockey,"w1_conn_jockey_rating_known_v1":jockey_known}
            with f.open("w",newline="") as out:
                writer=csv.DictWriter(out,fieldnames=row.keys());writer.writeheader();writer.writerow(row)
            c.write_text(json.dumps({"rows":[{"date":"2026-11-28","race_track":"RP","race":1,"program":"1","horse":"Horse","trainer_resolution_disposition":trainer_state,"jockey_resolution_disposition":jockey_state,"trainer_rating":0,"jockey_rating":0}]}))
            r["scored_79_feature_matrix_sha256"]=hashlib.sha256(f.read_bytes()).hexdigest()
            with patch.object(lock,"MEANS_SHA",digest):return lock.verify_matrix(r,f,c)
    def test_both_missing_neutral(self):self.assertEqual(self.check(),{"trainer":1,"jockey":1})
    def test_zero_fallback_rejected(self):
        with self.assertRaises(RuntimeError):self.check(trainer="0")
        with self.assertRaises(RuntimeError):self.check(jockey="0")
    def test_missing_indicator_penalty_rejected(self):
        with self.assertRaises(RuntimeError):self.check(trainer_known="0")
        with self.assertRaises(RuntimeError):self.check(jockey_known="0")
    def test_arbitrary_fifty_rejected(self):
        with self.assertRaises(RuntimeError):self.check(jockey=".5")
    def test_genuine_zero_preserved(self):self.assertEqual(self.check(trainer="0",trainer_known="1",trainer_state="VERIFIED_ZERO"),{"trainer":0,"jockey":1})
    def test_foreign_and_coverage_neutral(self):self.assertEqual(self.check(trainer_state="FOREIGN_NATIVE_ONLY",jockey_state="COVERAGE_UNSUPPORTED_ZERO"),{"trainer":1,"jockey":1})
if __name__=="__main__":unittest.main()
