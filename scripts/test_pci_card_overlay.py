import unittest,json,copy
from pci_card_overlay import compact,sha,overlay
class PCI(unittest.TestCase):
 def setUp(self):
  self.c={'race_date':'2026-12-04','track_name':'Test','projection_status':'prescratch','model_receipts':{'tri_sha256':'a'*64,'f4_sha256':'b'*64},'races':[{'race_number':1,'entries':[{'program_number':'1','horse_name':'Alpha','win_probability_exact':40,'rank':2},{'program_number':'1A','horse_name':'Beta','win_probability_exact':60,'rank':1}]}]}
  self.raw=compact(self.c);self.t={'date':'2026-12-04','track':'Test','morning_card_sha256':sha(self.raw),'tri_sha256':'a'*64,'f4_sha256':'b'*64,'rows':[[1,'1','Alpha','H'],[1,'1A','Beta','L']]}
  q=copy.deepcopy(self.c);q['races'][0]['entries'][0]['prediction_confidence']='H';q['races'][0]['entries'][1]['prediction_confidence']='L';self.t['rated_card_sha256']=sha(compact(q))
 def test_morning_idempotent(self):
  a=overlay(self.raw,self.t,morning=True);self.assertEqual(a,overlay(self.raw,self.t,morning=True));self.assertEqual(a[0]['pci_levels'],'1/1=H,1/1A=L')
 def test_bad_identity(self):
  for rows in [self.t['rows'][:1],self.t['rows']+[self.t['rows'][0]],[self.t['rows'][0],[1,'1A','Wrong','L']]]:
   with self.assertRaises(ValueError):overlay(self.raw,dict(self.t,rows=rows),morning=True)
 def scratch(self):
  c=copy.deepcopy(self.c);c['projection_status']='scratch_final';c['model_receipts']={'prescratch_parent_sha256':'b'*64,'tri_sha256':'c'*64,'f4_sha256':'d'*64};return c
 def test_frozen_despite_rank_and_probability_change(self):
  c=self.scratch();e=c['races'][0]['entries'].pop(0);c['races'][0]['entries'][0].update(win_probability_exact=100,rank=1);m,r=overlay(compact(c),self.t);self.assertEqual(m['pci_levels'],'1/1A=L');self.assertEqual(r['rated'],1)
 def test_drawin_and_bad_name_hold_only_field(self):
  c=self.scratch();c['races'][0]['entries'].append({'program_number':'3','horse_name':'Reserve'});m,r=overlay(compact(c),self.t);self.assertEqual(m['pci_levels'],'');self.assertEqual(r['held_races'],[1])
 def test_same_program_other_horse_hold(self):
  c=self.scratch();c['races'][0]['entries'][0]['horse_name']='Other';self.assertEqual(overlay(compact(c),self.t)[1]['held_races'],[1])
 def test_wrong_parent(self):
  c=self.scratch();c['model_receipts']['prescratch_parent_sha256']='e'*64
  with self.assertRaises(ValueError):overlay(compact(c),self.t)
if __name__=='__main__':unittest.main()
