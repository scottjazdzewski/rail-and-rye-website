import unittest
from pathlib import Path
from scratch_queue import select, intake_gaps, completion_gaps, plan_queue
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
 def test_plan_quarantines_conflict_and_keeps_other_track(self):
  a=row('ct',D+'T15:00:00Z','a');b=row('ct',D+'T15:00:00Z','b');c=row('lrl',D+'T15:00:00Z','c')
  jobs,issues=plan_queue([a,b,c],D,None)
  self.assertEqual(jobs,[c[0]]);self.assertIn('ct',issues)
 def test_plan_never_dispatches_stale_or_unregistered(self):
  d='2026-12-13'
  def item(slug,t,h):
   p,m=row(slug,d+'T'+t+'Z',h);return p,dict(m,date=d)
  a=item('ct','15:00:00','a');b=item('lrl','16:00:00','b');c=item('extra','16:00:00','c')
  e={'schema_version':1,'date':d,'tracks':{'ct':{'notice_at':d+'T16:00:00Z','minimum_scratches':2},'lrl':{'notice_at':d+'T16:00:00Z','minimum_scratches':1}}}
  jobs,issues=plan_queue([a,b,c],d,e)
  self.assertEqual(jobs,[b[0]]);self.assertEqual(set(issues),{'ct','extra'})
  self.assertEqual(plan_queue([a,b,c],d,None)[0],[])
 def test_invalid_packet_path_quarantines_only_own_track(self):
  a=row('ct',D+'T15:00:00Z','a');a[1]['path']='../../bad.enc';b=row('lrl',D+'T15:00:00Z','b')
  jobs,issues=plan_queue([a,b],D,None)
  self.assertEqual(jobs,[b[0]]);self.assertIn('ct',issues)
 def test_invalid_global_authority_blocks_every_track(self):
  a=row('ct',D+'T15:00:00Z','a');jobs,issues=plan_queue([a],D,{'schema_version':1,'date':'wrong','tracks':{}})
  self.assertEqual(jobs,[]);self.assertIn('EXPECTED_INTAKE_LEDGER',issues)
 def test_same_notice_core_and_full_are_distinct_lanes(self):
  a=row('ct',D+'T15:00:00Z','a');b=row('ct',D+'T15:00:00Z','b');b[1]['release_lane']='SCRATCH_CORE_ONLY_V1'
  self.assertEqual(plan_queue([b,a],D,None),([a[0],b[0]],{}))
  c=row('ct',D+'T15:01:00Z','c');c[1]['release_lane']='SCRATCH_CORE_ONLY_V1'
  self.assertEqual(plan_queue([a,b,c],D,None),([c[0]],{}))
 def test_conflicted_full_lane_does_not_block_current_core(self):
  a=row('ct',D+'T15:00:00Z','a');b=row('ct',D+'T15:00:00Z','b');c=row('ct',D+'T15:00:00Z','c');c[1]['release_lane']='SCRATCH_CORE_ONLY_V1'
  jobs,issues=plan_queue([a,b,c],D,None)
  self.assertEqual(jobs,[c[0]]);self.assertIn('ct:full',issues)
  c[1]['notice_at']=D+'T14:00:00Z'
  jobs,issues=plan_queue([a,b,c],D,None)
  self.assertEqual(jobs,[]);self.assertIn('ct',issues)
 def test_same_notice_explicit_repair_chain(self):
  a=row('ct',D+'T15:00:00Z','a');b=row('ct',D+'T15:00:00Z','b');c=row('ct',D+'T15:00:00Z','c')
  b[1]['supersedes_raw_sha256']='a'*64;c[1]['supersedes_raw_sha256']='b'*64
  self.assertEqual(plan_queue([c,a,b],D,None),([c[0]],{}))
 def test_same_notice_fork_is_held(self):
  a=row('ct',D+'T15:00:00Z','a');b=row('ct',D+'T15:00:00Z','b');c=row('ct',D+'T15:00:00Z','c');z=row('lrl',D+'T15:00:00Z','d')
  b[1]['supersedes_raw_sha256']='a'*64;c[1]['supersedes_raw_sha256']='a'*64
  jobs,issues=plan_queue([a,b,c,z],D,None)
  self.assertEqual(jobs,[z[0]]);self.assertIn('ct',issues)
 def test_orphan_replacement_never_reverts_to_old_notice(self):
  a=row('ct',D+'T14:00:00Z','a');b=row('ct',D+'T15:00:00Z','b');b[1]['supersedes_raw_sha256']='a'*64
  self.assertEqual(plan_queue([a,b],D,None)[0],[])
 def test_replacement_cycle_held(self):
  a=row('ct',D+'T15:00:00Z','a');b=row('ct',D+'T15:00:00Z','b')
  a[1]['supersedes_raw_sha256']='b'*64;b[1]['supersedes_raw_sha256']='a'*64
  self.assertEqual(plan_queue([a,b],D,None)[0],[])
 def test_new_notice_beats_valid_replacement_chain(self):
  a=row('ct',D+'T15:00:00Z','a');b=row('ct',D+'T15:00:00Z','b');c=row('ct',D+'T15:01:00Z','c')
  b[1]['supersedes_raw_sha256']='a'*64
  self.assertEqual(plan_queue([a,b,c],D,None),([c[0]],{}))
if __name__=='__main__':unittest.main()
