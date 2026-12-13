"""Exact read set for one scratch release; never enumerate a daily slate."""
import re,json,hashlib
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

def verified_core_recovery(get,root,packet_hashes,original,keys,date,slug):
    """Reuse only a current core receipt from the authenticated repair lineage."""
    for h in packet_hashes:
        if not isinstance(h,str) or not re.fullmatch('[a-f0-9]{64}',h):
            raise ValueError('Invalid core recovery packet pin')
        saved=get(root+'core-receipts/'+h+'.json')
        if saved is None:continue
        digest=lambda s:hashlib.sha256(s.encode()).hexdigest()
        if saved['meta'].get('customer_publish_approved')!='true' or saved['meta'].get('content_sha256')!=digest(saved['raw']):
            raise ValueError('Unauthenticated core receipt')
        r=json.loads(saved['raw'])
        if (r.get('schema_version')!=1 or r.get('status')!='VERIFIED_SCRATCH_CORE_RELEASE'
            or (r.get('date'),r.get('slug'),r.get('packet_sha256'))!=(date,slug,h)
            or set(r.get('objects',{}))!=keys):
            raise ValueError('Core receipt identity')
        if not all(original.get(k) and original[k]['meta'].get('customer_publish_approved')=='true' and digest(original[k]['raw'])==v for k,v in r['objects'].items()):
            raise ValueError('Core revision superseded')
        return r
    raise ValueError('Canonical parent changed without authenticated core receipt')

def refreshed_core_proof(prior,updated):
    """Only a real same-notice verification time refresh may change a reused proof.
    The caller still runs every official/final-field/SSRE/customer gate.
    """
    a=json.loads(prior);b=json.loads(updated)
    old=a.pop('verified_at',None);new=b.pop('verified_at',None)
    if a!=b or not old or not new:return False
    x=datetime.fromisoformat(old.replace('Z','+00:00'));y=datetime.fromisoformat(new.replace('Z','+00:00'))
    return x.utcoffset() is not None and y.utcoffset() is not None and y>=x
