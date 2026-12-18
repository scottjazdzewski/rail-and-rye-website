import ast, unittest
from pathlib import Path
src=Path(__file__).with_name("daily_release.py").read_text()
m=ast.parse(src); ns={};exec(compile(ast.Module(body=[n for n in m.body if isinstance(n,ast.FunctionDef) and n.name in ('need','merge_core_pci_holds')],type_ignores=[]),'<receiver>','exec'),ns)
merge=ns['merge_core_pci_holds']
A={'a':{'name':'A','races':9,'runners':72}};B={'b':{'name':'B','races':9,'runners':72}}
h={'track':'A','races':[3],'runners':7};j={'track':'B','races':[3],'runners':7}
P={'pci_status':'PARTIAL_CONFIDENCE_HELD','pci_held_fields':[h]}
class Holds(unittest.TestCase):
 def test_first(self): self.assertEqual(merge({}, {},[h],A),[h])
 def test_append(self): self.assertEqual(merge(P,A,[j],B),[h,j])
 def test_complete_append(self): self.assertEqual(merge(P,A,[],B),[h])
 def test_exact_retry(self): self.assertEqual(merge(P,A,[h],A),[h])
 def test_dropped_hold(self): self.assertRaises(ValueError,merge,P,A,[],A)
 def test_added_hold_on_retry(self): self.assertRaises(ValueError,merge,{},A,[h],A)
 def test_changed_hold(self): self.assertRaises(ValueError,merge,P,A,[dict(h,runners=8)],A)
 def test_wrong_track(self): self.assertRaises(ValueError,merge,{}, {},[j],A)
 def test_duplicate_race(self): self.assertRaises(ValueError,merge,{}, {},[dict(h,races=[3,3])],A)
 def test_invalid_count(self): self.assertRaises(ValueError,merge,{}, {},[dict(h,runners=73)],A)
 def test_status(self): self.assertRaises(ValueError,merge,{'pci_held_fields':[h]},A,[],B)
 def test_no_hold(self): self.assertEqual(merge({},A,[],B),[])
if __name__=='__main__':unittest.main()
