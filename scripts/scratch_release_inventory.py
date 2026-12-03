"""Exact read set for one scratch release; never enumerate a daily slate."""
import re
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

def publish_verified_updates(updates, original, write, verify, rollback):
    """Register each successful conditional write before its readback.
    Keep final cross-object verification; roll back only owned revisions.
    """
    written = []
    try:
        for key, value in updates.items():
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
