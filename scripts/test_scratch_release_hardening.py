import unittest,copy
from scratch_release_inventory import certified_scratch_inventory,live_catalog_has_track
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
if __name__=="__main__":unittest.main()
