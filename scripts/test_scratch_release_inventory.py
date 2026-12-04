"""Storage-free regression for bounded scratch release reads."""
import unittest
from collections import Counter
from threading import Lock
from scratch_release_inventory import track_inventory_keys, load_track_inventory, publish_verified_updates,owner_notice_valid
from datetime import datetime,timezone

class InventoryTest(unittest.TestCase):
    def test_exact_track_and_shared_stage_only(self):
        d, t = "2026-12-03", "turfway-park"
        expected = {
            "projections/dashboard/2026-12-03/turfway-park.json",
            "projections/f4-ordered/2026-12-03/turfway-park.json",
            "projections/qa/2026-12-03/final-fields/turfway-park.json",
            "projections/qa/2026-12-03/conditional-roster/turfway-park.json",
            "projections/qa/2026-12-03/staged-release.json",
            "pick-tickets/staging/2026-12-03/revision-0001.json",
            "racing-intelligence/product-tabs/pick-tickets/2026-12-03/turfway-park.json",
            "race-day-pulse/same-state/2026-12-03/turfway-park.json",
        }
        count, lock = Counter(), Lock()
        def get(key):
            self.assertIn(key, expected)
            with lock:
                count[key] += 1
            return None if "/final-fields/" in key else {"raw": key, "meta": {}, "etag": key}
        result = load_track_inventory(get, d, t)
        self.assertEqual(set(result), expected)
        self.assertEqual(count, Counter({key: 1 for key in expected}))
        self.assertIsNone(result["projections/qa/2026-12-03/final-fields/turfway-park.json"])
    def test_other_tracks_never_enter_inventory(self):
        first = set(track_inventory_keys("2026-12-03", "turfway-park"))
        second = set(track_inventory_keys("2026-12-03", "aqueduct"))
        self.assertEqual(len(first & second), 2)
    def test_invalid_identity(self):
        for date, slug in [("2026-12-03", "../other"), ("today", "turfway-park")]:
            with self.assertRaises(ValueError):
                track_inventory_keys(date, slug)
    def test_read_error_is_not_silently_skipped(self):
        def get(key):
            raise RuntimeError("storage failure")
        with self.assertRaisesRegex(RuntimeError, "storage failure"):
            load_track_inventory(get, "2026-12-03", "turfway-park")

class PublicationTest(unittest.TestCase):
    def test_readback_failure_includes_just_written_revision(self):
        events = []
        original = {"a": "old-a", "b": "old-b"}
        def write(key, value, prior):
            events.append(("write", key, prior))
            return "etag-" + key
        def verify(key, value, revision):
            events.append(("verify", key, revision))
            if key == "b":
                raise RuntimeError("readback failed")
        def rollback(key, prior, revision):
            events.append(("rollback", key, prior, revision))
        with self.assertRaisesRegex(RuntimeError, "readback failed"):
            publish_verified_updates({"a": "new-a", "b": "new-b"}, original, write, verify, rollback)
        self.assertEqual(events[-2:], [("rollback", "b", "old-b", "etag-b"), ("rollback", "a", "old-a", "etag-a")])
    def test_failed_rollback_does_not_skip_remaining_revisions(self):
        attempted = []
        def verify(key, value, revision):
            if revision is None:
                raise RuntimeError("final readback failed")
        def rollback(key, prior, revision):
            attempted.append(key)
            if key == "b":
                raise RuntimeError("conditional conflict")
        with self.assertRaisesRegex(RuntimeError, "Scratch rollback incomplete"):
            publish_verified_updates({"a": 1, "b": 2}, {"a": 0, "b": 0}, lambda k,v,p:k, verify, rollback)
        self.assertEqual(attempted, ["b", "a"])
    def test_success_requires_both_verification_passes(self):
        checks = []
        publish_verified_updates({"a": 1, "b": 2}, {"a": 0, "b": 0}, lambda k,v,p:k,
                                 lambda k,v,r:checks.append((k,r)), lambda *args:self.fail("unexpected rollback"))
        self.assertEqual(checks, [("a", "a"), ("b", "b"), ("a", None), ("b", None)])


class DateAndNoopTest(unittest.TestCase):
    def test_date_independent_and_tamper_resistant(self):
        date="2026-12-04"; snap=date+"T15:00:00Z"; checked=date+"T15:10:00Z"
        notice={"race_date":date,"owner_notice_as_of":True,"latest_notice_received_at":snap}
        proof={"race_date":date,"track":"Test Track","official_snapshot_at":snap,"latest_notice_received_at":snap,"verified_at":checked,"latest_notice_sha256":"a"*64,"races":[{"race_date":date,"track":"Test Track","official_evidence_origin":"OWNER_SUPPLIED_OFFICIAL_SCREENSHOT","official_evidence_sha256":"a"*64,"official_retrieved_at":snap}]}
        now=datetime(2026,12,4,15,12,tzinfo=timezone.utc)
        self.assertTrue(owner_notice_valid(date,notice,proof,now))
        self.assertFalse(owner_notice_valid("2026-12-03",notice,proof,now))
        self.assertFalse(owner_notice_valid(date,notice,proof,datetime(2026,12,4,15,5,tzinfo=timezone.utc)))
        self.assertFalse(owner_notice_valid(date,notice,dict(proof,races=[]),now))
        proof["races"][0]["official_evidence_sha256"]="b"*64
        self.assertFalse(owner_notice_valid(date,notice,proof,now))
    def test_identical_write_skipped_but_verified(self):
        old={"raw":"abc","meta":{"approved":"true"},"etag":"old"}
        new={"raw":"abc","meta":{"approved":"true"}}
        events=[]
        publish_verified_updates({"a":new},{"a":old},lambda *a:self.fail("redundant write"),lambda k,v,r:events.append((k,r)),lambda *a:self.fail("unexpected rollback"))
        self.assertEqual(events,[("a",None)])
    def test_changed_metadata_is_written(self):
        old={"raw":"abc","meta":{"approved":"false"},"etag":"old"}
        new={"raw":"abc","meta":{"approved":"true"}}
        events=[]
        publish_verified_updates({"a":new},{"a":old},lambda k,v,p:events.append(k) or "new",lambda *a:None,lambda *a:self.fail("unexpected rollback"))
        self.assertEqual(events,["a"])

if __name__ == "__main__":
    unittest.main()
