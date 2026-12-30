import tempfile
import subprocess
import sys
import unittest
import os,json,types
from unittest.mock import patch
from pathlib import Path
from production_queue_isolation import run_stage
from scratch_queue import isolated_selection, read_queue, isolate_expected
from test_scratch_queue import row,D

class IsolatedQueue(unittest.TestCase):
    def test_bad_track_not_other_tracks(self):
        a=row('parx',D+'T14:00:00Z','a')
        b=row('turfway',D+'T14:01:00Z','b')
        c=row('turfway',D+'T14:02:00Z','c')
        c[1]['cipher_sha256']='invalid'
        bad=[]
        self.assertEqual(isolated_selection([a,b,c],D,bad),[a[0]])
        self.assertEqual(bad,['turfway'])
    def test_corrupt_file_reports_hold_without_discarding_good_input(self):
        with tempfile.TemporaryDirectory() as folder:
            p=Path(folder)/'invalid.json';p.write_text('{')
            good=Path(folder)/'good.json';good.write_text('{"date":"'+D+'","slug":"parx"}')
            bad=[]
            self.assertEqual(read_queue([p,good],bad)[0][0],good)
            self.assertEqual(bad,['UNREADABLE_QUEUE_RECORD:invalid.json'])
    def test_bad_expected_track_does_not_remove_valid_requirement(self):
        bad=[]
        e={'schema_version':1,'date':D,'tracks':{
            'parx':{'notice_at':D+'T14:00:00Z','minimum_scratches':2},
            'turfway':{'notice_at':'invalid','minimum_scratches':4}}}
        self.assertEqual(set(isolate_expected(D,e,bad)['tracks']),{'parx'})
        self.assertEqual(bad,['turfway'])
        with self.assertRaises(ValueError):isolate_expected('wrong-day',e,bad)
    def test_supplement_push_is_scoped_and_dispatch_sweeps(self):
        fake=types.ModuleType('daily_release')
        fake.Storage=fake.compact=fake.sha=fake.need=lambda *a:None
        with patch.dict(sys.modules,{'daily_release':fake}):
            from native_supplement_release import changed_controls
        paths=[Path('private-ingest/native-supplement/2026-12-31/'+s+'/control.json') for s in ('held','ready')]
        with tempfile.TemporaryDirectory() as folder:
            event=Path(folder)/'event.json'
            event.write_text(json.dumps({'before':'a'*40,'after':'b'*40}))
            with patch.dict(os.environ,{'GITHUB_EVENT_NAME':'push','GITHUB_EVENT_PATH':str(event)}), patch('subprocess.check_output',side_effect=['b'*40+'\n',str(paths[1])+'\n']):
                self.assertEqual(changed_controls(paths),[paths[1]])
            with patch.dict(os.environ,{'GITHUB_EVENT_NAME':'workflow_dispatch'}):
                self.assertEqual(changed_controls(paths),paths)

    def test_timeout_then_next_track(self):
        with self.assertRaises(subprocess.TimeoutExpired):
            run_stage([sys.executable,'-c','import time;time.sleep(60)'],timeout=.1)
        self.assertEqual(run_stage([sys.executable,'-c','pass'],timeout=5),0)
        self.assertEqual(run_stage([sys.executable,'-c','raise SystemExit(7)'],timeout=5),7)

if __name__=='__main__':unittest.main()
