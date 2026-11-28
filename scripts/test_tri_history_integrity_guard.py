import sys,unittest
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parent))
from tri_history_integrity_guard import inspect_blocks
def b(n,name,*lines):return {"num":n,"name":name,"lines":list(lines)}
class HistoryIntegrity(unittest.TestCase):
    def test_foreign_winner_false_debut(self):
        a=b("1","Maho Bay (GB)","Unraced Horse")
        z=b("3","Venetian Prince (GB)","Career 10 2 3 1","WINDSOR","48 Days 3YO Turf 1 1/4 M J Watson P 5 1 Maho Bay 2 1/2 2 Venetian Prince 3/4 3 Harmonics neck","112")
        r=inspect_blocks([a,z])
        self.assertEqual(len(r),1)
        self.assertEqual(r[0]["horse"],"Maho Bay (GB)")
        self.assertEqual(r[0]["prior_result_refs"][0]["reporting_horse"],"Venetian Prince (GB)")
    def test_genuine_debut(self):
        self.assertEqual(inspect_blocks([b("1","New Horse","Unraced Horse"),b("2","Other Horse","Owner: New Horse Stable")]),[])
    def test_own_pp_contradiction(self):
        self.assertEqual(len(inspect_blocks([b("1","Test Horse","Unraced Horse","14 Days BEL Turf 1 M J Smith P 2 1 Test Horse neck 2 Other 1 3 Third head")])),1)
    def test_experienced_without_fig_not_false_debut(self):
        self.assertEqual(inspect_blocks([b("1","Test Horse","Career 3 1 0 0","14 Days BEL Turf 1 M J Smith P 2 1 Test Horse neck 2 Other 1 3 Third head","-")]),[])
    def test_comments_not_results(self):
        self.assertEqual(inspect_blocks([b("1","Maho Bay (GB)","Unraced Horse"),b("2","Other","Maho Bay won impressively")]),[])
    def test_duplicate_base_names_not_inferred(self):
        a=b("1","Test Horse (GB)","Unraced Horse")
        d=b("2","Test Horse (IRE)","Career 2 1 0 0")
        z=b("3","Other","48 Days Turf 1 M J Smith P 5 1 Test Horse neck 2 Other 1 3 Third head")
        self.assertEqual(inspect_blocks([a,d,z]),[])
if __name__=="__main__":unittest.main()
