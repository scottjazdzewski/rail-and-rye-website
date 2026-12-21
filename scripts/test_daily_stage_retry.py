import datetime as dt
import unittest
from daily_stage_retry import eligible,choose,recover,ET

NOW=dt.datetime(2026,12,20,23,30,tzinfo=ET)
CONTROL=dict(schema_version=1,date="2026-12-21",release_at="2026-12-21T08:00:00Z",
    mode="native_timeform_initial_core_v1",release_scope="OWNER_TIMEFORM_NATIVE_CORE_V1",
    source_sha256="a"*64,bundle_sha256="b"*64)
def run(id=1,attempt=1,status="completed",conclusion="failure",head="a"*40):
    return dict(id=id,run_attempt=attempt,status=status,conclusion=conclusion,head_sha=head,head_branch="main",event="push")
class Test(unittest.TestCase):
    def test_window(self):
        self.assertTrue(eligible(CONTROL,NOW))
        self.assertFalse(eligible(CONTROL,dt.datetime(2026,12,21,2,55,tzinfo=ET)))
        self.assertFalse(eligible(CONTROL,dt.datetime(2026,12,21,3,tzinfo=ET)))
        self.assertFalse(eligible(dict(CONTROL,date="2026-12-22"),NOW))
        self.assertFalse(eligible(dict(CONTROL,mode="late_core_recovery_v1"),NOW))
        # DST remains 3am Eastern.
        summer=dict(CONTROL,date="2027-07-01",release_at="2027-07-01T07:00:00Z")
        self.assertTrue(eligible(summer,dt.datetime(2027,7,1,1,tzinfo=ET)))
    def test_bounded(self):
        yes=lambda _: True
        self.assertEqual(choose([run()],yes,NOW)[1],"RETRY_ELIGIBLE")
        self.assertEqual(choose([run(attempt=3)],yes,NOW)[1],"RETRY_LIMIT")
        self.assertEqual(choose([run(1,2),run(2)],yes,NOW)[1],"RETRY_LIMIT")
        self.assertEqual(choose([run(1,conclusion="success"),run(2)],yes,NOW)[1],"ALREADY_SUCCESSFUL")
        self.assertEqual(choose([run(status="in_progress",conclusion=None)],yes,NOW)[1],"RECEIVER_ACTIVE")
        self.assertEqual(choose([run(conclusion="skipped")],yes,NOW)[1],"NONRETRYABLE_CONCLUSION")
        self.assertEqual(choose([run()],lambda _:False,NOW)[1],"NO_MATCHING_RECEIVER_RUN")
    def test_end_to_end_decision(self):
        class Fake:
            def __init__(self):self.posts=[];self.changed=False;self.mismatch=False;self.r=run()
            def head(self):return "b"*40
            def control(self,ref):return "c"*40,CONTROL
            def snapshot(self,ref,c):return {"packet":("e" if self.mismatch and ref=="a"*40 else "d")*40}
            def call(self,path,method="GET"):
                if method=="POST":self.posts.append(path);return 201
                if "/workflows/" in path:return {"workflow_runs":[self.r]}
                return dict(self.r,status="in_progress") if self.changed else self.r
        a=Fake()
        self.assertEqual(recover(a,NOW,lambda:NOW),"RETRY_ACCEPTED 1")
        self.assertEqual(a.posts,["/actions/runs/1/rerun-failed-jobs"])
        a=Fake()
        self.assertEqual(recover(a,NOW,lambda:NOW,check_only=True),"WOULD_RETRY 1");self.assertFalse(a.posts)
        a=Fake();a.mismatch=True
        self.assertEqual(recover(a,NOW,lambda:NOW),"NO_MATCHING_RECEIVER_RUN");self.assertFalse(a.posts)
        a=Fake();a.changed=True
        self.assertEqual(recover(a,NOW,lambda:NOW),"RUN_CHANGED");self.assertFalse(a.posts)
        a=Fake();a.r=run(conclusion="success")
        self.assertEqual(recover(a,NOW,lambda:NOW),"ALREADY_SUCCESSFUL");self.assertFalse(a.posts)
        a=Fake()
        self.assertEqual(recover(a,NOW,lambda:NOW+dt.timedelta(hours=4)),"WINDOW_CLOSED");self.assertFalse(a.posts)
if __name__=="__main__":unittest.main()
