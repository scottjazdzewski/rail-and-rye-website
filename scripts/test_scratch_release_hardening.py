import unittest,copy
from scratch_release_inventory import certified_scratch_inventory,live_catalog_has_track,prior_excluded_dfs_withdrawals
class HardeningTest(unittest.TestCase):
 def setUp(self):
  self.card={"races":[{"race_number":1,"entries":[{"program_number":"1A","horse_name":"Survivor"},{"program_number":"2","horse_name":"Other"}],"scratches":[{"program_number":"1","horse_name":"Withdrawn"}]}]}
  self.proof={"ssre":{"active_runners":2,"races":1},"races":[{"race_number":1,"official":[{"program":"1A","horse":"Survivor","status":"ACTIVE"},{"program":"2","horse":"Other","status":"ACTIVE"},{"program":"1","horse":"Withdrawn","status":"SCRATCHED"},{"program":"3","horse":"Reserve","status":"NOT_DRAWN"}]}]}
  self.notice={"scratches":[{"race":1,"program":"1","horse":"Withdrawn"}]}
 def test_uncoupled_survivor_dynamic_counts(self):
  self.assertEqual(certified_scratch_inventory(self.card,self.proof,self.notice),{"races":1,"runners":2,"scratches":1})
  r=self.card["races"][0];r["scratches"].append(r["entries"].pop());self.proof["races"][0]["official"][1]["status"]="SCRATCHED";self.proof["ssre"]["active_runners"]=1;self.notice["scratches"].append({"race":1,"program":"2","horse":"Other"})
  self.assertEqual(certified_scratch_inventory(self.card,self.proof,self.notice),{"races":1,"runners":1,"scratches":2})
 def test_wrong_runner_count(self):
  self.proof["ssre"]["active_runners"]=3
  with self.assertRaisesRegex(ValueError,"receipt counts"):certified_scratch_inventory(self.card,self.proof,self.notice)
 def test_wrong_program_same_count(self):
  self.notice["scratches"][0]["program"]="1A"
  with self.assertRaisesRegex(ValueError,"withdrawal identity"):certified_scratch_inventory(self.card,self.proof,self.notice)
 def test_duplicate_notice(self):
  self.notice["scratches"]*=2
  with self.assertRaisesRegex(ValueError,"duplicate runner"):certified_scratch_inventory(self.card,self.proof,self.notice)
 def test_catalog_requires_both_current_products(self):
  d="2026-12-11";t="Oaklawn Park";c={"race_date":d,"track":t,"category":"Race Cards"};p=dict(c,category="Pick Tickets")
  self.assertFalse(live_catalog_has_track([c],d,t));self.assertFalse(live_catalog_has_track([c,dict(p,race_date="2026-12-10")],d,t))
  self.assertTrue(live_catalog_has_track([c,{"included_products":[p]}],d,t))
 def test_preexisting_exclusion_only_if_absent_from_frozen_dfs(self):
  slate={"races":[{"track":"Test Track","num":1,"horses":[{"program":"1","name":"Previously scratched but priced"},{"program":"2","name":"Still active"}]}]}
  conditional={"conditional_roster":[{"race":1,"program":"1","horse":"Previously scratched but priced","status":"SCRATCHED"},{"race":1,"program":"3","horse":"Absent prior","status":"SCRATCHED"},{"race":1,"program":"4","horse":"Reserve","status":"NOT_DRAWN"}]}
  self.assertEqual(prior_excluded_dfs_withdrawals("Test Track",conditional,slate),{(1,"3","absent prior")})
class DfsIsolationTest(unittest.TestCase):
 def test_missing_native_slate_is_independent_but_legacy_remains_strict(self):
  from tempfile import TemporaryDirectory
  from scratch_release_inventory import frozen_dfs_slate
  with TemporaryDirectory() as root:
   self.assertIsNone(frozen_dfs_slate("2026-12-23",True,root))
   with self.assertRaises(FileNotFoundError):frozen_dfs_slate("2026-12-23",False,root)
 def test_existing_corrupt_slate_not_treated_as_absent(self):
  from tempfile import TemporaryDirectory
  from pathlib import Path
  from scratch_release_inventory import frozen_dfs_slate
  with TemporaryDirectory() as root:
   p=Path(root)/"slate-2026-12-23.json"
   p.write_text("not JSON")
   with self.assertRaises(ValueError):frozen_dfs_slate("2026-12-23",True,root)
   p.write_text('{"date":"2026-12-23","complete":true,"races":[{}]}')
   self.assertTrue(frozen_dfs_slate("2026-12-23",True,root)["complete"])

class ApprovedMissingMorningLineTest(unittest.TestCase):
 def test_exact_approved_source_and_identity_only(self):
  from copy import deepcopy
  from scratch_release_inventory import apply_approved_native_ml_metadata
  source='4fa1680840b5cc949a903e5e54dd593e7c9135f7dfaa1b34278f45351c8cac08'
  card={'race_date':'2026-12-27','track_name':'Belmont Park','projection_status':'scratch_final','races':[{'race_number':9,'entries':[{'program_number':'6','horse_name':'Great Mates (GB)','morning_line':'—','win_probability_exact':10.5},{'program_number':'7','horse_name':'Other','morning_line':'—'}]}]}
  wrong=deepcopy(card);self.assertEqual(apply_approved_native_ml_metadata(wrong,'0'*64),0);self.assertEqual(wrong,card)
  original=deepcopy(card);self.assertEqual(apply_approved_native_ml_metadata(card,source),1);original['races'][0]['entries'][0]['morning_line']='15-1';self.assertEqual(card,original)
  self.assertEqual(apply_approved_native_ml_metadata(card,source),0)
  wrong=deepcopy(card);wrong['race_date']='2026-12-28';wrong['races'][0]['entries'][0]['morning_line']='—';self.assertEqual(apply_approved_native_ml_metadata(wrong,source),0)
  wrong=deepcopy(card);wrong['races'][0]['entries'][0]['horse_name']='Different Horse';wrong['races'][0]['entries'][0]['morning_line']='—';self.assertEqual(apply_approved_native_ml_metadata(wrong,source),0)






class DfsPartitionTest(unittest.TestCase):
 def test_isolated_missing_and_mismatch(self):
  from scratch_release_inventory import partition_dfs_notices
  slate={"races":[{"track":"Test Track","num":1,"horses":[{"program":"1","name":"Exact"},{"program":"2","name":"Different"}]}]}
  notices=[{"track":"Test Track","race":1,"program":p,"horse":h} for p,h in [("1","Exact"),("2","Wrong"),("3","Absent")]]
  ready,held=partition_dfs_notices(slate,notices)
  self.assertEqual(ready,notices[:1])
  self.assertEqual([h["reason"] for h in held],["DFS_IDENTITY_UNRESOLVED","NOT_IN_FROZEN_DFS_ROSTER"])

if __name__=="__main__":unittest.main()
