"""Stage independently reviewed editions against an existing, immutable native morning slate.
This is a separate receiver: it never changes the morning or scratch receiver locks.
"""
import copy
from daily_release import (
    Storage, need, h64, sha, compact, open_sealed, product, validate, REPO,
    datetime, date, time, timedelta, timezone, ZoneInfo, Path, json, os, re,
)

POLICY="OWNER_GPT_REVIEWED_HANDICAPPING_V1"
MODEL="chatgpt-independent-review"

def verify_gpt_review(e, packets, control):
    # Independently replay the exact recovered finalizer against accepted canonical packets.
    import tempfile
    import gpt_editorial_finalize as f
    g=e["gpt_review"]
    need(control.get("editorial_policy")==g["policy"]==POLICY and control.get("model")==g["model"]==MODEL,"GPT editorial policy/model")
    need(set(g["evidence"])=={p["card"]["track_name"] for p in packets},"GPT whole slate evidence")
    with tempfile.TemporaryDirectory() as directory:
        root=Path(directory);tracks={}
        for i,p in enumerate(packets):
            name=p["card"]["track_name"];pp=root/(str(i)+"-packet.json");ep=root/(str(i)+"-evidence.json")
            pp.write_bytes(f.compact(p));ep.write_bytes(f.compact(g["evidence"][name]))
            tracks[name]={"packet":f.pin(pp),"evidence":f.pin(ep)}
        rp=root/"review.json"
        rp.write_bytes(f.compact(dict(scope="INDEPENDENT_EDITORIAL_REVIEW_V1",date=e["date"],source_sha256=e["source"],track_inputs=tracks,decisions=g["review"])))
        job=dict(mode="PRIVATE_EDITORIAL_ASSEMBLY_QUALIFICATION",date=e["date"],source_sha256=e["source"],generated_at=e["radar"]["generated_at"],tracks=tracks,independent_review=f.pin(rp))
        actual=f.assemble(job,root/"out",packet_only=True,receiver_replay=True)
        need(actual=={k:v for k,v in e.items() if k!="gpt_review"},"GPT decision/edition replay differs")

def receive(folder, storage, now, automatic=False):
    need(not automatic or storage.dry,"Automatic price-only editorial disabled in production")
    if automatic:
        day_id=datetime.strptime(folder.name,"%Y%m%d").date().isoformat()
        local=json.loads((Path("private-ingest")/folder.name/"manifest.json").read_text())
        control={"date":day_id,"source_sha256":local["source_sha256"],"release_at":local["release_at"],"counts":{}}
    else:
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
    accepted={key:(mb,md)};paths={t["slug"]:base for t in local["tracks"]}
    if not automatic:
        for sp in sorted((Path("private-ingest/native-supplement")/D).glob("*/manifest.json")):
            slug=sp.parent.name
            need(re.fullmatch("[a-z0-9-]+",slug) and slug not in tracks,"Supplement scope")
            q=json.loads(sp.read_bytes());sk="projections/qa/"+D+"/supplements/"+slug+"/staged-release.json"
            sb,sm=storage.get(sk);need(sb and sm.get("customer_publish_approved")=="true" and sm.get("release_at")==due,"Supplement canonical stage missing")
            sv=json.loads(sb)
            need(sv["race_date"]==q["date"]==D and sv["release_at"]==q["release_at"]==due and sv["source_sha256"]==q["source_sha256"]==SRC and sv["status"]=="VERIFIED_STAGED" and sv["scope"]==sv["source_scope"]=="OWNER_TIMEFORM_NATIVE_CORE_V1" and sv["missing_source_tracks"]==[] and [t["slug"] for t in sv["tracks"]]==[slug] and [t["slug"] for t in q["tracks"]]==[slug],"Supplement canonical identity")
            accepted[sk]=(sb,sm);paths[slug]=sp.parent;tracks[slug]=sv["tracks"][0];local["tracks"].extend(q["tracks"])
    combined=len(accepted)>1
    if combined:
        m={**m,"tracks":list(tracks.values())};mb=compact(m)
    # An existing manual/automatic edition is immutable and morning-only.
    existing=[]
    for mode in ("longshot-radar","target-list"):
        b,stage_md=storage.get("intelligence/"+mode+"/staging/"+D+"/revision-0001.json")
        if b is not None:
            need(stage_md.get("stage_only")=="true" and stage_md.get("sha256")==sha(b) and stage_md.get("source_sha256")==SRC and stage_md.get("release_at")==due,"Existing editorial stage identity")
            existing.append(mode)
    gpt=control.get("editorial_policy")==POLICY
    # Morning-only reviewed editions are immutable. Verify their exact accepted
    # sealed decision ledger before requiring live fields still be prescratch.
    # Later scratches do not invalidate an already approved morning edition.
    if gpt:
        ledger,ld=storage.get("intelligence/native-gpt-editorial-receipts/"+D+"/"+SRC+".json")
        if ledger and ld.get("sha256")==sha(ledger) and ld.get("source_sha256")==SRC and ld.get("release_at")==due and ld.get("editorial_policy")==POLICY:
            prior=open_sealed((folder/"editorial.enc.txt").read_bytes().strip(),control["cipher_sha256"],control["raw_sha256"],8000000)
            need(ledger==compact(prior["decisions"]),"Existing GPT decision ledger differs")
            verified=True
            for mode,label,product_name in (("longshot-radar","radar","Radar"),("target-list","target","Target")):
                root="intelligence/"+mode+"/staging/"+D+"/"
                edition,em=storage.get(root+"gpt-reviewed-0001.json")
                decisions,dm=storage.get(root+"gpt-reviewed-decisions.json")
                count=control["counts"][label]
                if count:
                    verified=verified and bool(edition and decisions==ledger and em.get("sha256")==sha(edition) and dm.get("sha256")==sha(ledger) and em.get("source_sha256")==SRC and em.get("release_at")==due and em.get("editorial_policy")==POLICY and len(json.loads(edition)["candidates" if label=="radar" else "targets"])==count)
                else:
                    verified=verified and not edition and not any(x["product"]==product_name and x["decision"]=="PASS" for x in prior["decisions"])
            if combined:
                for sk,(sb,sm) in accepted.items():
                    if sk==key:continue
                    t=json.loads(sb)["tracks"][0]
                    ab,am=storage.get("projections/qa/"+D+"/supplemental-release/"+t["slug"]+".json")
                    verified=verified and bool(ab and am.get("sha256")==sha(ab) and am.get("customer_publish_approved")=="true" and json.loads(ab).get("native_supplement_manifest_sha256")==sha(sb) and json.loads(ab).get("original_manifest_sha256")==sha(accepted[key][0]) and json.loads(ab).get("track")==t)
            if verified:
                print("VERIFIED_EXISTING_GPT_EDITORIAL_STAGE",D,control["counts"]["radar"],control["counts"]["target"],flush=True);return
    if len(existing)==2 and not gpt:
        print("VERIFIED_EXISTING_EDITORIAL_STAGE",D,flush=True);return
    plan_key="intelligence/native-editorial-accepted-plan/"+D+"/"+SRC+".json"
    if automatic and existing==["longshot-radar"]:
        # A real zero-target outcome does not get sold as an empty paid edition.
        # Reconcile it even after scratches, without regenerating morning output.
        b,bm=storage.get(plan_key)
        if b is not None:
            need(bm.get("sha256")==sha(b) and bm.get("source_sha256")==SRC and bm.get("release_at")==due,"Automatic plan integrity")
            prior=json.loads(b)
            if not prior["target"]["customer_edition"]["targets"]:
                need(prior["date"]==D and prior["source"]==SRC and not any(x["product"]=="Target" and x["decision"]=="PASS" for x in prior["decisions"]),"Zero-target plan mismatch")
                decision,dm=storage.get("intelligence/longshot-radar/staging/"+D+"/editorial-decisions-0001.json")
                need(decision==compact(prior["decisions"]) and dm.get("sha256")==sha(decision),"Zero-target decision readback mismatch")
                print("VERIFIED_EXISTING_RADAR_NO_TARGET_ROWS",D,flush=True);return
    cards=[];proofs=[];packets=[];earliest=None
    for t in local["tracks"]:
        slug=t["slug"];need(re.fullmatch("[a-z0-9-]+",slug),"Track slug")
        mt=tracks[slug]
        d=open_sealed((paths[slug]/(slug+".txt")).read_bytes().strip(),t["cipher_sha256"],t["raw_sha256"],2000000)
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
        packets.append(d);cards.append(c);proofs.append(dict(track=mt,track_code=t["track_code"],receipt=r,f4=fr,scoring_pdf_sha256=d["scoring_pdf_sha256"],original_pdf_sha256=d["original_pdf_sha256"],excluded=d["conditional_roster"]))
    control["counts"].update(tracks=len(cards),races=sum(t["races"] for t in tracks.values()),active=sum(t["runners"] for t in tracks.values()))
    control["counts"]["listed"]=control["counts"]["active"]+sum(len(p["excluded"]) for p in proofs)
    saved=None
    if automatic:
        need(earliest-now.astimezone(tz)>=timedelta(minutes=2),"Initial editorial safe post window closed")
        saved,saved_md=storage.get(plan_key)
        if saved is not None:
            need(saved_md.get("sha256")==sha(saved) and saved_md.get("source_sha256")==SRC and saved_md.get("release_at")==due,"Automatic plan integrity")
            e=json.loads(saved)
        else:
            need(not existing,"Existing partial editorial stage requires its original plan")
            from native_automatic_editorial import build_from_verified_receiver
            e=build_from_verified_receiver(packets,local,compact)
        control["counts"].update(decisions=len(e["decisions"]),radar=len(e["radar"]["candidates"]),target=len(e["target"]["customer_edition"]["targets"]))
    else:
        e=open_sealed((folder/"editorial.enc.txt").read_bytes().strip(),control["cipher_sha256"],control["raw_sha256"],8000000 if gpt else 1000000)
        if gpt:verify_gpt_review(e,packets,control)
    # Both products must pass the existing validators before any remote write.
    dry=Storage(True)
    modes=tuple(mode for mode in ("radar","target") if (not gpt and not automatic) or control["counts"][mode] or (automatic and mode=="radar"))
    if gpt:
        for mode,product_name in (("radar","Radar"),("target","Target")):
            if not control["counts"][mode]:
                need(not any(d["product"]==product_name and d["decision"]=="PASS" for d in e["decisions"]),"Zero selection disposition mismatch")
                print("GPT_NO_QUALIFYING_ROWS",D,mode,flush=True)
    for mode in modes:product(mode,control,m,mb,cards,proofs,copy.deepcopy(e),dry)
    if automatic and not control["counts"]["target"]:
        need(not any(x["product"]=="Target" and x["decision"]=="PASS" for x in e["decisions"]),"Zero-target disposition mismatch")
        print("TARGET_NO_PUBLISHABLE_ROWS",D,flush=True)
    if gpt:
        # The original stage remains immutable. A new, independently reviewed
        # stage supersedes only an exact automatically generated, unreleased edition.
        revised=Storage(True)
        prior,pm=storage.get(plan_key)
        old_plan=None
        if existing:
            need(now<datetime.fromisoformat(due.replace("Z","+00:00")),"Existing edition is already due; no automatic replacement")
            need(prior and pm.get("sha256")==sha(prior) and pm.get("source_sha256")==SRC and pm.get("release_at")==due,"Existing edition is not a verified automatic plan")
            old_plan=json.loads(prior)
            old_control=copy.deepcopy(control)
            old_control["counts"].update(decisions=len(old_plan["decisions"]),radar=len(old_plan["radar"]["candidates"]),target=len(old_plan["target"]["customer_edition"]["targets"]))
            old_dry=Storage(True)
            for mode in ("radar","target"):
                if old_control["counts"][mode] or mode=="radar":product(mode,old_control,m,mb,cards,proofs,copy.deepcopy(old_plan),old_dry)
            for mode in existing:
                oldkey="intelligence/"+mode+"/staging/"+D+"/revision-0001.json"
                old,om=storage.get(oldkey)
                expected,em=old_dry.objects[oldkey]
                need(old==expected and all(om.get(a)==v for a,v in em.items()),"Existing automatic stage does not match accepted plan")
                need(("radar" if mode=="longshot-radar" else "target") in modes,"Existing product has no independently approved rows; explicit withdrawal required")
        for k,(b,metadata) in dry.objects.items():
            mode=k.split("/")[1]
            meta={**metadata,"editorial_policy":POLICY,"editorial_model":MODEL}
            if mode in existing:
                old,_=storage.get("intelligence/"+mode+"/staging/"+D+"/revision-0001.json")
                meta["supersedes_sha256"]=sha(old)
                meta["supersedes_editorial_sha256"]=sha(compact(old_plan["decisions"]))
            name=k.replace("/revision-0001.json","/gpt-reviewed-0001.json").replace("/editorial-decisions-0001.json","/gpt-reviewed-decisions.json")
            revised.put(name,b,meta)
        ledger=compact(e["decisions"]);revised.put("intelligence/native-gpt-editorial-receipts/"+D+"/"+SRC+".json",ledger,{"stage_only":"true","sha256":sha(ledger),"source_sha256":SRC,"release_at":due,"editorial_policy":POLICY,"editorial_model":MODEL})
        dry=revised
    for k,(b,metadata) in dry.objects.items():
        old,om=storage.get(k)
        need(old is None or (old==b and all(om.get(a)==v for a,v in metadata.items())),"Immutable editorial conflict "+k)
    # Canonical parity also consumes the historical supplemental-release index.
    # Derive that index only from a fully validated native supplement, preserving
    # both immutable stage manifests and every exact dashboard/F4 checksum.
    already=all(storage.get(k)[0]==b for k,(b,_) in dry.objects.items())
    if not already:
        need(earliest-datetime.now(tz)>=timedelta(minutes=2),"Initial editorial safe post window closed")
    need(all(storage.get(k)==v for k,v in accepted.items()),"Concurrent canonical manifest change")
    if gpt and combined:
        primary_sha=sha(accepted[key][0])
        for sk,(sb,sm) in accepted.items():
            if sk==key:continue
            sv=json.loads(sb);t=sv["tracks"][0];slug=t["slug"]
            alias=compact({"race_date":D,"status":"VERIFIED_SUPPLEMENT","original_manifest_sha256":primary_sha,"source_sha256":SRC,"native_supplement_manifest_sha256":sha(sb),"track":t})
            ak="projections/qa/"+D+"/supplemental-release/"+slug+".json"
            storage.put(ak,alias,{"customer_publish_approved":"true","sha256":sha(alias),"source_sha256":SRC,"release_at":due,"native_editorial_parity":"true"})
    if already:
        print("VERIFIED_EXISTING_EDITORIAL_STAGE",D,flush=True);return
    if combined:
        storage.put("projections/qa/"+D+"/editorial-source-manifest.json",mb,{"customer_publish_approved":"true","sha256":sha(mb),"release_at":due,"source_sha256":SRC,"editorial_combined_scope":"true"})
    if automatic and saved is None:
        plan=compact(e)
        storage.put(plan_key,plan,{"stage_only":"true","sha256":sha(plan),"source_sha256":SRC,"release_at":due,"customer_publish_approved":"false"})
    for k,(b,metadata) in dry.objects.items():storage.put(k,b,metadata)
    print("NATIVE_EDITORIAL_SUPPLEMENT_STAGE_VERIFIED",D,control["counts"]["radar"],control["counts"]["target"],flush=True)

def main():
    need(os.environ["GITHUB_REPOSITORY"]==REPO and os.environ["GITHUB_REF"]=="refs/heads/main","Unauthorized")
    now=datetime.now(timezone.utc);today=now.astimezone(ZoneInfo("America/New_York")).date()
    storage=Storage(False)
    # A stale or scratched current day cannot block the next day's independent edition.
    event=json.loads(Path(os.environ["GITHUB_EVENT_PATH"]).read_text()) if os.environ.get("GITHUB_EVENT_PATH") else {}
    if os.environ.get("GITHUB_EVENT_NAME")=="workflow_run":
        run=event.get("workflow_run",{})
        need(run.get("conclusion")=="success" and run.get("head_branch")=="main","Unauthenticated upstream stage")
    errors=[]
    for d in (today,today+timedelta(days=1)):
        folder=Path("private-ingest/editorial-supplement")/d.strftime("%Y%m%d")
        if not (Path("private-ingest")/folder.name/"manifest.json").is_file():continue
        try:
            if (folder/"control.json").is_file():
                control=json.loads((folder/"control.json").read_text())
                receive(folder,storage,now)
            else:
                print("WAITING_FOR_GPT_EDITORIAL_EVIDENCE",d.isoformat(),flush=True)
        except Exception as exc:
            print("EDITORIAL_DAY_HOLD",d.isoformat(),str(exc),flush=True)
            errors.append(d.isoformat())
    # A genuine active date failure is visible, even if another edition completed.
    need(not errors,"Editorial holds: "+",".join(errors))
if __name__=="__main__":main()




