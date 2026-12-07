import unittest
from test_pci_card_overlay import PCI
from pci_scratch_guard import verified_scratch_overlay
class ScratchGuard(unittest.TestCase):
    def setUp(self):
        fixture=PCI()
        fixture.setUp()
        self.c=fixture.scratch()
        self.t=fixture.t
    def test_normal_scratch_retains_rating(self):
        self.c['races'][0]['entries'].pop(0)
        self.c['races'][0]['entries'][0]['win_probability_exact']=100
        m,r=verified_scratch_overlay(self.c,self.t,[])
        self.assertEqual(m['pci_levels'],'1/1A=L')
        self.assertEqual(r['held_races'],[])
    def test_unexplained_missing_identity_fails(self):
        self.c['races'][0]['entries'].append({'program_number':'3','horse_name':'Reserve'})
        with self.assertRaises(ValueError):
            verified_scratch_overlay(self.c,self.t,[])
    def test_verified_draw_in_only_holds_its_field(self):
        self.c['races'][0]['entries'].append({'program_number':'3','horse_name':'Reserve'})
        self.c['races'].append({'race_number':2,'entries':[{'program_number':'2','horse_name':'Gamma'}]})
        self.t['rows'].append([2,'2','Gamma','M'])
        m,r=verified_scratch_overlay(self.c,self.t,[{'race':1,'program':'3','horse':'Reserve','status':'NOT_DRAWN'}])
        self.assertEqual(m['pci_levels'],'2/2=M')
        self.assertEqual(r['held_races'],[1])
    def test_changed_survivor_identity_fails(self):
        self.c['races'][0]['entries'][0]['horse_name']='Wrong'
        with self.assertRaises(ValueError):
            verified_scratch_overlay(self.c,self.t,[])
    def test_wrong_parent_fails(self):
        self.c['model_receipts']['prescratch_parent_sha256']='f'*64
        with self.assertRaises(ValueError):
            verified_scratch_overlay(self.c,self.t,[])
if __name__=='__main__':unittest.main()
