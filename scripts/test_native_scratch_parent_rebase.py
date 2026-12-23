import unittest,json,copy
from native_scratch_parent_rebase import rebase,sha
class Rebase(unittest.TestCase):
 def fixture(self):
  day='2026-12-22';slug='parx-racing';card='a'*64;src='b'*64;due=day+'T08:00:00Z';oldpin='c'*64
  row=lambda race:{'name':'Pick 3','races':[race,race+1,race+2],'unit_cents':50,'ticket':{'combinations':2}}
  a,b=row(1),row(2);track={'slug':slug,'track':'Parx Racing','source_card_sha256':card,'rows':[a,b]};old={'date':day,'release_at':due,'source_sha256':src,'policy':'OWNER_DEFAULT_MINIMUM_50_CENTS_V1','edition':'OWNER_TIMEFORM_COMPETITIVE_PICK_V2','tracks':[track]}
  stage=copy.deepcopy(old);stage['tracks'][0]['rows']=[a];raw=json.dumps(stage);current={'raw':raw,'meta':{'sha256':sha(raw),'stage_only':'true','customer_publish_approved':'false','release_at':due}};manifest={'raw':json.dumps({'scope':'OWNER_TIMEFORM_NATIVE_CORE_V1','status':'VERIFIED_STAGED','race_date':day,'source_sha256':src,'release_at':due,'tracks':[{'slug':slug,'name':'Parx Racing','dashboard_sha256':card}]}),'meta':{'customer_publish_approved':'true'}}
  p={'date':day,'slug':slug,'proof':{'roster_derivation':{'original_stage_sha256':oldpin,'original_card_sha256':card}},'native_pick_revision':{'original_stage_sha256':oldpin,'original_card_sha256':card,'affected_races':[1],'track':copy.deepcopy(track)}};p['native_pick_revision']['track']['rows'][0]['ticket']={'combinations':1}
  return p,manifest,current,old
 def test_exact_subset_rebases(self):
  p,m,c,o=self.fixture();r=rebase(p,m,c,lambda _:None,lambda *_:o);self.assertEqual(r['native_pick_revision']['original_stage_sha256'],sha(c['raw']));self.assertEqual(len(r['native_pick_revision']['track']['rows']),1);self.assertEqual(r['native_pick_revision']['track']['rows'][0]['ticket']['combinations'],1);self.assertNotEqual(p,r)
 def test_changed_issued_ticket_does_not_rebase(self):
  p,m,c,o=self.fixture();o['tracks'][0]['rows'][0]['ticket']['combinations']=99
  with self.assertRaisesRegex(ValueError,'issued ticket changed'):rebase(p,m,c,lambda _:None,lambda *_:o)
 def test_changed_original_card_does_not_rebase(self):
  p,m,c,o=self.fixture();p['proof']['roster_derivation']['original_card_sha256']='d'*64
  with self.assertRaisesRegex(ValueError,'Original canonical card changed'):rebase(p,m,c,lambda _:None,lambda *_:o)
 def test_current_parent_no_mutation(self):
  p,m,c,o=self.fixture();p['proof']['roster_derivation']['original_stage_sha256']=p['native_pick_revision']['original_stage_sha256']=sha(c['raw']);self.assertIs(rebase(p,m,c,lambda _:None),p)
if __name__=='__main__':unittest.main()
