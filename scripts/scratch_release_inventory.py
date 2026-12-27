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

def certified_scratch_inventory(card,proof,notice):
    """Derive counts and exact starter/withdrawal identity from certified evidence.
    Never use manually copied totals or treat an undrawn reserve as an active horse.
    """
    def need(v,m):
        if not v:raise ValueError("Scratch inventory: "+m)
    def identity(r,p,h):
        need(isinstance(r,int) and not isinstance(r,bool) and r>0 and isinstance(p,str) and bool(p) and isinstance(h,str) and bool(h),"invalid runner")
        return (r,p," ".join(h.casefold().split()))
    def index(rows):
        result=list(rows)
        need(len(result)==len(set(result)),"duplicate runner")
        need(len({(r,p) for r,p,h in result})==len(result),"duplicate race/program")
        return set(result)
    races=card["races"];pr=proof["races"]
    rn=[r["race_number"] for r in races];pn=[r["race_number"] for r in pr]
    need(bool(rn) and len(set(rn))==len(rn) and sorted(rn)==sorted(pn),"race identity")
    active=index(identity(r["race_number"],v["program_number"],v["horse_name"]) for r in races for v in r["entries"])
    scratched=index(identity(r["race_number"],v["program_number"],v["horse_name"]) for r in races for v in r.get("scratches",[]))
    official_active=index(identity(r["race_number"],v["program"],v["horse"]) for r in pr for v in r["official"] if v["status"]=="ACTIVE")
    official_scratch=index(identity(r["race_number"],v["program"],v["horse"]) for r in pr for v in r["official"] if v["status"]=="SCRATCHED")
    observed=index(identity(v["race"],v["program"],v["horse"]) for v in notice["scratches"])
    need(not active&scratched and active==official_active,"active roster mismatch")
    need(scratched==official_scratch==observed,"cumulative withdrawal identity")
    need(proof["ssre"]["active_runners"]==len(active) and proof["ssre"]["races"]==len(races),"frozen receipt counts")
    return {"races":len(races),"runners":len(active),"scratches":len(scratched)}

def live_catalog_has_track(items,date,track):
    products=items+[v for x in items for v in x.get("included_products",[])]
    return all(any(v.get("race_date")==date and v.get("category")==cat and v.get("track")==track for v in products) for cat in ("Race Cards","Pick Tickets"))

def prior_excluded_dfs_withdrawals(track,conditional,slate):
    """Only exact, already-scratched morning exclusions absent from frozen DFS.
    Never omit a newly scratched runner or an undrawn reserve merely because
    a current score lacks that horse. The caller separately validates the full
    official roster and the original conditional ledger.
    """
    import unicodedata
    def norm(x):
        return "".join(c for c in unicodedata.normalize("NFKD",x.casefold()) if c.isalnum())
    expected=norm(track)
    races={r["num"]:r for r in slate["races"] if norm(r["track"])==expected}
    result=set()
    for z in (conditional or {}).get("conditional_roster",[]):
        if z.get("status")!="SCRATCHED":continue
        r=z["race"];p=str(z["program"]);h=z["horse"]
        if r not in races:continue
        if not any(str(e["program"])==p for e in races[r]["horses"]):
            result.add((r,p,h.casefold()))
    return result


NATIVE_LANE="OWNER_TIMEFORM_NATIVE_SCRATCH_V1"

def native_intake(m):
    """Immutable owner-publisher manifest registers exact notice and count."""
    import re
    return (m.get("release_lane")==NATIVE_LANE and type(m.get("minimum_scratches")) is int
            and m["minimum_scratches"]>0 and bool(re.fullmatch(r"[a-f0-9]{64}",m.get("notice_sha256","")))
            and bool(m.get("notice_at")))

def release_object_keys(date,slug,native=False):
    suffix=date+"/"+slug+".json"
    keys={"projections/dashboard/"+suffix,"projections/f4-ordered/"+suffix,
          "projections/qa/"+date+"/final-fields/"+slug+".json","race-day-pulse/same-state/"+suffix}
    if native:keys.add("pick-tickets/native-scratch-stage/"+suffix)
    else:keys.update(("racing-intelligence/product-tabs/pick-tickets/"+suffix,
                      "production/supplements/"+date+"/"+slug+"/pick-menu.json"))
    return keys

def dfs_supplement_excluded(track,slate,supplement):
    """Late-added track is not a frozen fantasy contest participant.
    Never classify an original or ambiguous partly present track as excluded.
    """
    if not supplement:return False
    def norm(x):return ''.join(c for c in x.casefold() if c.isalnum())
    def aliases(x):
        v=norm(x);a={v,v.removesuffix('downs'),v.removesuffix('racecourse')}
        if v.startswith('mountaineer'):a.add('mountaineer')
        return a
    return slate.get('complete') is True and bool(slate.get('races')) and not any(aliases(track)&aliases(r['track']) for r in slate['races'])



def frozen_dfs_slate(date, native, root=None):
    """Missing optional native DFS input must not block independent core products.
    Existing invalid slates are never treated as missing.
    """
    import json
    from pathlib import Path
    if not re.fullmatch(r"\d{4}-\d{2}-\d{2}",date):
        raise ValueError("Invalid DFS date")
    path=(Path(root) if root is not None else Path("public/fantasy"))/("slate-"+date+".json")
    try:
        slate=json.loads(path.read_text(encoding="utf-8"))
    except FileNotFoundError:
        if native:return None
        raise
    if not isinstance(slate,dict) or slate.get("date")!=date or not slate.get("complete") or not slate.get("races"):
        raise ValueError("Invalid frozen DFS slate")
    return slate

# Source-pinned, owner-approved morning-line metadata. This is not scoring input.
# The PDF digest binds the same Dec 27 source correction already approved in
# src/production-parity.js; only repair a missing value on the exact runner.
def apply_approved_native_ml_metadata(card, source_pdf_sha256):
    corrections = {
        ('2026-12-27', 'Belmont Park', '4fa1680840b5cc949a903e5e54dd593e7c9135f7dfaa1b34278f45351c8cac08', 9, '6', 'Great Mates (GB)'): '15-1',
    }
    count = 0
    if card.get('projection_status') != 'scratch_final':
        return count
    for race in card['races']:
        for horse in race['entries']:
            key = (card.get('race_date'), card.get('track_name'), source_pdf_sha256, race.get('race_number'), str(horse.get('program_number')), horse.get('horse_name'))
            if key in corrections and horse.get('morning_line') in (None, '', '-', '—'):
                horse['morning_line'] = corrections[key]
                count += 1
    return count



def partition_dfs_notices(slate, notices):
    """Partition independently authenticated core withdrawals for frozen DFS only."""
    import unicodedata,re
    def norm(x):
        return re.sub(r"[^a-z0-9]", "", unicodedata.normalize("NFD", str(x)).lower())
    def tr(x):
        t=norm(x)
        return {"tampabaydowns":"tampabay","mountaineerpark":"mountaineer","mountaineercasinoracetrackresort":"mountaineer","mahoningvalleyracecourse":"mahoningvalley"}.get(t,t)
    ready=[];held=[]
    for n in notices:
        races=[r for r in slate["races"] if tr(r["track"])==tr(n["track"]) and r["num"]==n["race"]]
        runners=[h for h in races[0]["horses"] if str(h["program"]).strip().upper()==str(n["program"]).strip().upper()] if len(races)==1 else []
        exact=[h for h in runners if norm(h["name"])==norm(n["horse"])]
        if len(races)==1 and len(exact)==1 and len(runners)==1:
            ready.append(n)
        else:
            held.append({"race":n["race"],"program":n["program"],"reason":"NOT_IN_FROZEN_DFS_ROSTER" if len(races)==1 and not runners else "DFS_IDENTITY_UNRESOLVED"})
    return ready,held
