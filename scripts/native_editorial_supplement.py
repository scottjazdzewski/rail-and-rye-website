"""Stage independently reviewed editions against an existing, immutable native morning slate.
This is a separate receiver: it never changes the morning or scratch receiver locks.
"""
import copy
from daily_release import (
    Storage, need, h64, sha, compact, open_sealed, product, validate, REPO,
    datetime, date, time, timedelta, timezone, ZoneInfo, Path, json, os, re,
)

def receive(folder, storage, now):
    control=json.loads((folder/"control.json").read_text())
    D=control["date"]; day=date.fromisoformat(D); tz=ZoneInfo("America/New_York")
    due=datetime.combine(day,time(3),tz).astimezone(timezone.utc).isoformat().replace("+00:00","Z")
    SRC=control["source_sha256"]
    need(folder.name==D.replace("-","") and control["release_at"]==due and h64(SRC),"Supplement date/source")
    need(day in (now.astimezone(tz).date(),now.astimezone(tz).date()+timedelta(days=1)),"Supplement outside current/next day")
    base=Path("private-ingest")/folder.name
    local=json.loads((base/"manifest.json").read_text())
    need((local["date"],local["release_at"],local["source_sha256"])==(D,due,SRC),"Source manifest identity")
    key="projections/qa/"+D+"/staged-release.json"
    mb,md=storage.get(key);need(mb and md.get("customer_publish_approved")=="true" and md.get("release_at")==due,"Accepted morning manifest missing")
    m=json.loads(mb)
    need(m["race_date"]==D and m["release_at"]==due and m["source_sha256"]==SRC and m["status"]=="VERIFIED_STAGED" and m["scope"]=="OWNER_TIMEFORM_NATIVE_CORE_V1" and m["source_scope"]=="OWNER_TIMEFORM_NATIVE_CORE_V1" and m["missing_source_tracks"]==[],"Complete native morning scope required")
    tracks={t["slug"]:t for t in m["tracks"]}
    need(len(tracks)==len(m["tracks"])==len(local["tracks"]) and set(tracks)=={t["slug"] for t in local["tracks"]},"Whole-slate coverage")
    cards=[];proofs=[];earliest=None
    for t in local["tracks"]:
        slug=t["slug"];need(re.fullmatch("[a-z0-9-]+",slug),"Track slug")
        mt=tracks[slug]
        d=open_sealed((base/(slug+".txt")).read_bytes().strip(),t["cipher_sha256"],t["raw_sha256"],2000000)
        c,f,pending=d["card"],d["model"],d["pending"]
        validate(c,f,pending,t,local,native_timeform=True)
        need(d["original_pdf_sha256"]==t["original_pdf_sha256"] and h64(d["scoring_pdf_sha256"]) and d.get("source_metadata_kind")=="RR_OWNER_TIMEFORM_PRODUCT_METADATA_V1" and d.get("official_entry_verified") is False and d.get("release_approval") is False,"Native source proof")
        r=json.loads(d["tri_receipt_raw"]);fr=json.loads(d["f4_receipt_raw"])
        need(sha(d["tri_receipt_raw"].encode())==c["model_receipts"]["tri_sha256"] and sha(d["f4_receipt_raw"].encode())==c["model_receipts"]["f4_sha256"],"TRI/F4 receipt identity")
        need(r["status"]=="PASS_TRI_TJ_V4_PERMANENT_FORWARD_RUNTIME" and r["frozen_runtime_archive_sha256"]=="bd8c38de63a4c6d055f654347e7eaabe9c7fdbedfd3ea75885b20b46a163158b" and r["swd_interim_policy"]["gamma"]==.925 and r["rating_resolution_gate"]["unresolved_fields"]==0 and r["races"]==t["races"] and r["starters"]==t["runners"] and fr["status"]=="PASS" and fr["scratch_state"]=="PRESCRATCH" and fr["pwin_output_sha256"]==r["scored_pwin_output_sha256"] and fr["pwin_receipt_sha256"]==c["model_receipts"]["tri_sha256"] and fr["consumed_feature_matrix_sha256"]==r["scored_79_feature_matrix_sha256"] and fr["pwin_mutated"] is False,"Actual model proof")
        for kind,obj,digest in [("dashboard",c,mt["dashboard_sha256"]),("f4-ordered",f,mt["ordered_sha256"])]:
            b,bm=storage.get("projections/"+kind+"/"+D+"/"+slug+".json")
            need(b==compact(obj) and sha(b)==digest and bm.get("source_sha256")==SRC and bm.get("release_at")==due and bm.get("customer_publish_approved")=="true","Canonical source differs "+slug)
        need(mt["name"]==t["name"] and mt["races"]==t["races"] and mt["runners"]==t["runners"],"Track inventory")
        need(not storage.get("projections/qa/"+D+"/final-fields/"+slug+".json")[0],"Final field exists; initial supplement not applicable")
        first=min(datetime.combine(day,datetime.strptime(x["post_time_et"].replace(" ET",""),"%I:%M %p").time(),tz) for x in c["races"])
        earliest=first if earliest is None else min(earliest,first)
        cards.append(c);proofs.append(dict(track=mt,track_code=t["track_code"],receipt=r,f4=fr,scoring_pdf_sha256=d["scoring_pdf_sha256"],original_pdf_sha256=d["original_pdf_sha256"],excluded=d["conditional_roster"]))
    control["counts"].update(tracks=len(cards),races=sum(t["races"] for t in tracks.values()),active=sum(t["runners"] for t in tracks.values()))
    control["counts"]["listed"]=control["counts"]["active"]+sum(len(p["excluded"]) for p in proofs)
    e=open_sealed((folder/"editorial.enc.txt").read_bytes().strip(),control["cipher_sha256"],control["raw_sha256"],1000000)
    # Both products must pass the existing validators before any remote write.
    dry=Storage(True)
    for mode in ("radar","target"):product(mode,control,m,mb,cards,proofs,copy.deepcopy(e),dry)
    for k,(b,metadata) in dry.objects.items():
        old,om=storage.get(k)
        need(old is None or (old==b and all(om.get(a)==v for a,v in metadata.items())),"Immutable editorial conflict "+k)
    if all(storage.get(k)[0]==b for k,(b,_) in dry.objects.items()):
        print("VERIFIED_EXISTING_EDITORIAL_STAGE",D,flush=True);return
    need(earliest-datetime.now(tz)>=timedelta(minutes=2),"Initial editorial safe post window closed")
    need(storage.get(key)==(mb,md),"Concurrent canonical manifest change")
    for k,(b,metadata) in dry.objects.items():storage.put(k,b,metadata)
    print("NATIVE_EDITORIAL_SUPPLEMENT_STAGE_VERIFIED",D,control["counts"]["radar"],control["counts"]["target"],flush=True)

def main():
    need(os.environ["GITHUB_REPOSITORY"]==REPO and os.environ["GITHUB_REF"]=="refs/heads/main","Unauthorized")
    now=datetime.now(timezone.utc);today=now.astimezone(ZoneInfo("America/New_York")).date()
    storage=Storage(False)
    for d in (today,today+timedelta(days=1)):
        folder=Path("private-ingest/editorial-supplement")/d.strftime("%Y%m%d")
        if (folder/"control.json").is_file():receive(folder,storage,now)
if __name__=="__main__":main()
