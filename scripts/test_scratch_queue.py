import unittest
from pathlib import Path
from scratch_queue import select, intake_gaps, completion_gaps
D='2026-12-02'
def row(slug,stamp,h):
 return Path(slug+'-'+h+'.json'),{'date':D,'slug':slug,'path':'private-ingest/20261202/'+slug+'.enc','notice_at':stamp,'raw_sha256':h*64,'cipher_sha256':'f'*64}
class Queue(unittest.TestCase):
 def test_latest_per_track_and_independent_tracks(self):
  a=row('charles-town',D+'T14:00:00Z','a');b=row('tampa-bay-downs',D+'T14:10:00Z','b');c=row('charles-town',D+'T15:00:00Z','c')
  self.assertEqual(select([a,b,c],D),[b[0],c[0]])
  self.assertEqual(select([c,b,a],D),[b[0],c[0]])
 def test_conflicting_same_revision(self):
  with self.assertRaises(ValueError):select([row('ct',D+'T15:00:00Z','a'),row('ct',D+'T15:00:00Z','b')],D)
 def test_ignore_other_dates(self):
  self.assertEqual(select([row('ct',D+'T15:00:00Z','a')],'2026-12-03'),[])
 def test_reject_untrusted_path(self):
  p,m=row('ct',D+'T15:00:00Z','a');m['path']='../../bad.enc'
  with self.assertRaises(ValueError):select([(p,m)],D)
 def test_legacy(self):
  _,m=row('ct',D+'T15:00:00Z','a');del m['notice_at'];p=Path('current.json');self.assertEqual(select([(p,m)],D),[p])
 def test_expected_notice_cannot_disappear(self):
  _,m=row('ct',D+'T14:00:00Z','a')
  expected={'schema_version':1,'date':D,'tracks':{'ct':{'notice_at':D+'T15:00:00Z','minimum_scratches':4},'lrl':{'notice_at':D+'T14:00:00Z','minimum_scratches':17}}}
  self.assertEqual(intake_gaps(D,[m],expected),['ct','lrl'])
  _,m2=row('ct',D+'T15:00:00Z','b')
  self.assertEqual(intake_gaps(D,[m2],expected),['lrl'])
 def test_current_intake_ledger_mandatory(self):
  d='2026-12-12';m={'slug':'ct','notice_at':d+'T15:00:00Z'}
  self.assertEqual(completion_gaps(d,[m],None),['EXPECTED_INTAKE_LEDGER'])
  self.assertEqual(completion_gaps(d,[m],{'schema_version':1,'date':d,'tracks':{}}),['EXPECTED_INTAKE_LEDGER'])
  e={'schema_version':1,'date':d,'tracks':{'ct':{'notice_at':d+'T15:00:00Z','minimum_scratches':1},'lrc':{'notice_at':d+'T16:00:00Z','minimum_scratches':8}}}
  self.assertEqual(completion_gaps(d,[m],e),['lrc'])
  self.assertEqual(completion_gaps(d,[m,{'slug':'lrc','notice_at':d+'T16:00:00Z'}],e),[])
  self.assertEqual(completion_gaps(d,[m,{'slug':'lrc','notice_at':d+'T16:00:00Z'},{'slug':'extra','notice_at':d+'T16:00:00Z'}],e),['extra'])
if __name__=='__main__':unittest.main()
