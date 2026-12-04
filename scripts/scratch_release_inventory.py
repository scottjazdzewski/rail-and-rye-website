"""Exact read set for one scratch release; never enumerate a daily slate."""
import re
from datetime import datetime,timedelta
from zoneinfo import ZoneInfo
from concurrent.futures import ThreadPoolExecutor

def track_inventory_keys(date, slug):
    if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", date) or not re.fullmatch(r"[a-z0-9-]+", slug):
        raise ValueError("Invalid scratch inventory identity")
    suffix = date + "/" + slug + ".json"
    return (
        "projections/dashboard/" + suffix,
        "projections/f4-ordered/" + suffix,
        "projections/qa/" + date + "/final-fields/" + slug + ".json",
        "projections/qa/" + date + "/conditional-roster/" + slug + ".json",
        "projections/qa/" + date + "/staged-release.json",
        "pick-tickets/staging/" + date + "/revision-0001.json",
        "racing-intelligence/product-tabs/pick-tickets/" + suffix,
        "race-day-pulse/same-state/" + suffix,
    )

def load_track_inventory(get, date, slug):
    keys = track_inventory_keys(date, slug)
    with ThreadPoolExecutor(max_workers=4) as pool:
        return dict(zip(keys, pool.map(get, keys)))

def same_object(prior,value):
    return isinstance(prior,dict) and isinstance(value,dict) and prior["raw"] == value["raw"] and all(prior["meta"].get(k) == v for k,v in value["meta"].items())

def owner_notice_valid(date,notice,proof,now):
    try:
        snap=proof["official_snapshot_at"]
        observed=datetime.fromisoformat(snap.replace("Z","+00:00"))
        checked=datetime.fromisoformat(proof["verified_at"].replace("Z","+00:00"))
        local=now.astimezone(ZoneInfo("America/New_York"))
        races=proof["races"]
        return (date == (local-timedelta(hours=3)).date().isoformat()
            and notice["race_date"] == date == proof["race_date"]
            and notice.get("owner_notice_as_of") is True
            and snap == notice["latest_notice_received_at"] == proof["latest_notice_received_at"]
            and observed.tzinfo is not None and checked.tzinfo is not None
            and observed <= checked <= now
            and observed.astimezone(ZoneInfo("America/New_York")).date().isoformat() == date
            and checked.astimezone(ZoneInfo("America/New_York")).date().isoformat() == date
            and bool(races) and re.fullmatch(r"[a-f0-9]{64}",proof["latest_notice_sha256"]) is not None
            and all(r["race_date"] == date and r["track"] == proof["track"]
                and r["official_evidence_origin"] == "OWNER_SUPPLIED_OFFICIAL_SCREENSHOT"
                and r["official_evidence_sha256"] == proof["latest_notice_sha256"]
                and r["official_retrieved_at"] == snap for r in races))
    except (KeyError,TypeError,ValueError,AttributeError):
        return False

def publish_verified_updates(updates, original, write, verify, rollback):
    """Register each successful conditional write before its readback.
    Keep final cross-object verification; roll back only owned revisions.
    """
    written = []
    try:
        for key, value in updates.items():
            if same_object(original[key],value):
                continue
            revision = write(key, value, original[key])
            written.append((key, revision))
            verify(key, value, revision)
        for key, value in updates.items():
            verify(key, value, None)
    except Exception as failure:
        rollback_failures = []
        for key, revision in reversed(written):
            try:
                rollback(key, original[key], revision)
            except Exception as error:
                rollback_failures.append((key, type(error).__name__))
        if rollback_failures:
            raise RuntimeError("Scratch rollback incomplete: " + repr(rollback_failures)) from failure
        raise
