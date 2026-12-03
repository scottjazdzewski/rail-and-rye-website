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
