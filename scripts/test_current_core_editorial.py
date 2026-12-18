import ast,unittest,copy
from pathlib import Path
ns={};m=ast.parse(Path(__file__).with_name('daily_release.py').read_text());exec(compile(ast.Module(body=[x for x in m.body if isinstance(x,ast.FunctionDef) and x.name in ('need','merge_core_pci_holds','core_editorial_manifest')],type_ignores=[]),'<receiver>','exec'),ns)
f=ns['core_editorial_manifest']
A=dict(schema_version=1,status='VERIFIED_STAGED',scope='VERIFIED_COMPLETE_SLATE',missing_source_tracks=[],race_date='2026-12-18',release_at='2026-12-18T08:00:00Z',source_sha256='a'*64,tracks=[dict(name='A',slug='a',races=9,runners=72)])
P=dict(A,scope='VERIFIED_PARTIAL_SLATE',missing_source_tracks=['B'],pci_status='PARTIAL_CONFIDENCE_HELD',pci_held_fields=[dict(track='A',races=[3],runners=7)])
class Core(unittest.TestCase):
 def test_complete(self):self.assertTrue(f(A,A))
 def test_partial(self):self.assertTrue(f(P,A))
 def test_omitted_track(self):self.assertFalse(f(P,dict(A,tracks=[])))
 def test_source_differ(self):self.assertFalse(f(P,dict(A,source_sha256='b'*64)))
 def test_overlap(self):self.assertFalse(f(dict(P,missing_source_tracks=['A']),A))
 def test_false_complete(self):self.assertFalse(f(dict(P,scope='VERIFIED_COMPLETE_SLATE'),A))
 def test_invalid_hold(self):self.assertFalse(f(dict(P,pci_held_fields=[dict(track='B',races=[3],runners=7)]),A))
 def test_mutated_track(self):self.assertFalse(f(P,dict(A,tracks=[dict(A['tracks'][0],runners=71)])))
if __name__=='__main__':unittest.main()
