import unittest,copy,json,hashlib
from scratch_release_inventory import certified_scratch_inventory,live_catalog_has_track,prior_excluded_dfs_withdrawals,verified_core_recovery,refreshed_core_proof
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
class CoreRecoveryTest(unittest.TestCase):
 def setUp(self):
  self.date='2026-12-13';self.slug='test-track';self.root='production/scratch-release/'+self.date+'/'+self.slug+'/'
  suffix=self.date+'/'+self.slug+'.json'
  self.keys={'projections/dashboard/'+suffix,'projections/f4-ordered/'+suffix,'projections/qa/'+self.date+'/final-fields/'+self.slug+'.json','race-day-pulse/same-state/'+suffix}
  self.current={k:{'raw':json.dumps({'key':k}),'meta':{'customer_publish_approved':'true'}} for k in self.keys}
  self.h='a'*64
  self.receipt={'schema_version':1,'status':'VERIFIED_SCRATCH_CORE_RELEASE','date':self.date,'slug':self.slug,'packet_sha256':self.h,'objects':{k:self.sha(v['raw']) for k,v in self.current.items()}}
  self.objects={};self.save()
 def sha(self,x):return hashlib.sha256(x.encode()).hexdigest()
 def save(self):
  raw=json.dumps(self.receipt);self.objects[self.root+'core-receipts/'+self.h+'.json']={'raw':raw,'meta':{'customer_publish_approved':'true','content_sha256':self.sha(raw)}}
 def recover(self,pins):
  return verified_core_recovery(self.objects.get,self.root,pins,self.current,self.keys,self.date,self.slug)
 def test_recover_earlier_ancestor_after_two_failed_repairs(self):
  self.assertEqual(self.recover(['c'*64,'b'*64,self.h]),self.receipt)
 def test_unlinked_receipt_not_reused(self):
  with self.assertRaisesRegex(ValueError,'without authenticated'):self.recover(['b'*64])
 def test_superseded_core_not_reused(self):
  self.current[next(iter(self.keys))]['raw']='newer official revision'
  with self.assertRaisesRegex(ValueError,'superseded'):self.recover([self.h])
 def test_tampered_receipt_not_reused(self):
  self.objects[self.root+'core-receipts/'+self.h+'.json']['meta']['content_sha256']='0'*64
  with self.assertRaisesRegex(ValueError,'Unauthenticated'):self.recover([self.h])
 def test_scope_must_match(self):
  self.receipt['objects'].pop(next(iter(self.keys)));self.save()
  with self.assertRaisesRegex(ValueError,'identity'):self.recover([self.h])
 def test_refresh_preserves_all_evidence(self):
  a={'verified_at':'2026-12-13T15:00:00Z','races':[{'official_retrieved_at':'2026-12-13T14:59:00Z','official':['1','2']}],'official_changes_sha256':'a'*64}
  b=dict(a,verified_at='2026-12-13T15:20:00Z')
  self.assertTrue(refreshed_core_proof(json.dumps(a),json.dumps(b)))
  self.assertFalse(refreshed_core_proof(json.dumps(b),json.dumps(a)))
  c=copy.deepcopy(b);c['races'][0]['official'].pop()
  self.assertFalse(refreshed_core_proof(json.dumps(a),json.dumps(c)))
  c=copy.deepcopy(b);c['races'][0]['official_retrieved_at']='2026-12-13T15:10:00Z'
  self.assertFalse(refreshed_core_proof(json.dumps(a),json.dumps(c)))
if __name__=="__main__":unittest.main()
