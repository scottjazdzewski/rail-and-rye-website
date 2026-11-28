#!/usr/bin/env python3
"""Prepare immutable, evidence-bound scoring copy for official jockey changes.
The original Timeform PDF is never edited. Only the superseded jockey row and
T/J combination row are removed from the derived scoring input. The frozen
runtime then applies its existing neutral/recovery policy to the missing cell.
"""
import argparse, hashlib, json, re, shutil, subprocess, sys, os
from pathlib import Path
from datetime import datetime
import fitz

def sha(path): return hashlib.sha256(Path(path).read_bytes()).hexdigest()
def norm(v): return re.sub(r"[^a-z0-9]", "", str(v or "").casefold())
def require(ok, msg):
    if not ok: raise ValueError(msg)
def spans(page):
    return [s for b in page.get_text("dict")["blocks"] if "lines" in b for l in b["lines"] for s in l["spans"]]
def key(row): return (str(row["date"]),int(row["race"]),str(row["program"]).upper(),norm(row["horse"]))
def prepare(pdf, card_path, direct_path, people_path, notices_path, out):
    pdf, out = Path(pdf), Path(out)
    require(not out.exists(), "Use a fresh revision directory")
    card=json.loads(Path(card_path).read_text())
    direct=[json.loads(x) for x in Path(direct_path).read_text().splitlines() if x.strip()]
    notices=json.loads(Path(notices_path).read_text())
    require(isinstance(notices,list) and len(notices)>0,"Official change records required")
    digest=sha(pdf); doc=fitz.open(pdf); changes=[]; seen=set()
    rows={key(x):x for x in card["rows"]}
    require(len(rows)==len(card["rows"]),"Duplicate source identity")
    for n in notices:
        k=key(n); require(k not in seen and k in rows,"Missing or repeated exact runner")
        seen.add(k); row=rows[k]
        require(n["source_pdf_sha256"]==digest and n["track_code"]==row["race_track"] and n["date"]==card["asof"],"Wrong source/date/track")
        require(re.fullmatch("[a-f0-9]{64}",n["official_evidence_sha256"]) and n["official_url"].startswith("https://") and str(n["observation"]).strip(),"Official evidence required")
        require(datetime.fromisoformat(n["checked_at"].replace("Z","+00:00")).utcoffset() is not None,"Evidence time requires offset")
        require(n["status"] in ("VERIFIED_REPLACEMENT","VERIFIED_UNASSIGNED"),"Official assignment not verified")
        person=n.get("new_jockey")
        require((n["status"]=="VERIFIED_UNASSIGNED" and person is None) or (n["status"]=="VERIFIED_REPLACEMENT" and bool(norm(person))),"Invalid assignment")
        require(norm(row.get("jockey_person"))==norm(n["old_jockey"]),"Old sidecar identity mismatch")
        page_no=int(n["pdf_page"]); require(page_no==int(row["page"]) and 1<=page_no<=len(doc),"Source page mismatch")
        page=doc[page_no-1]; ss=spans(page)
        anchors=[s for s in ss if s["bbox"][0]<190 and norm(s["text"])==norm(row["horse"])]
        require(len(anchors)==1,"Horse geometry ambiguous"); y=anchors[0]["bbox"][1]
        labels=[s for s in ss if 407<=s["bbox"][0]<=440 and s["text"].strip().startswith("Jockey ") and abs(s["bbox"][1]-y-20)<=12]
        require(len(labels)==1 and norm(labels[0]["text"].strip()[7:])==norm(n["old_jockey"]),"Original jockey geometry mismatch")
        label=labels[0]; yy=label["bbox"][1]
        old_cells=[s for s in ss if s["bbox"][0]>=407 and abs(s["bbox"][1]-yy)<2.5]
        combos=[s for s in ss if 407<=s["bbox"][0]<=440 and s["text"].strip()=="T/J Combo" and 0<s["bbox"][1]-yy<12]
        if len(combos)==1:
            old_cells.extend(s for s in ss if s["bbox"][0]>=407 and abs(s["bbox"][1]-combos[0]["bbox"][1])<2.5)
        for s in old_cells: page.add_redact_annot(fitz.Rect(s["bbox"]),fill=False)
        page.apply_redactions(images=0,graphics=0)
        # A blank scoring rating deliberately routes into the frozen model gate.
        # Official display identity is preserved in the separate exact-card sidecar.
        rating=n.get("verified_rating")
        if rating is not None:
            require(n["status"]=="VERIFIED_REPLACEMENT" and isinstance(rating,(int,float)) and not isinstance(rating,bool) and 0<=rating<=100 and n.get("rating_provider")=="TimeformUS" and str(n.get("rating_evidence","")).strip(),"Unverified rating")
        disp="VERIFIED_UNRATED" if rating is None else "VERIFIED_MATCH"
        evidence=json.dumps(n,ensure_ascii=False,sort_keys=True)
        old_rating=row.get("jockey_rating")
        row.update(jockey_person=person or "",jockey_identity_source=evidence,jockey_rating=None,j_status="MISSING",jockey_rating_model_state=disp,jockey_resolution_disposition=disp,jockey_resolution_evidence=evidence)
        row.pop("jockey_rating_recovered_model_value",None)
        if rating is not None: row["jockey_rating_recovered_model_value"]=rating/100
        dr=[x for x in direct if key(x)==k and x["role"]=="Jockey"]
        require(len(dr)==1,"Exact direct jockey record required")
        dr[0].update(person=person or "",tfus_raw=rating,tfus_status=disp,source_evidence=evidence,external_raw=None,crosswalk=None)
        changes.append(dict(identity=list(k),old_jockey=n["old_jockey"],old_rating=old_rating,new_jockey=person,disposition=disp,official_evidence_sha256=n["official_evidence_sha256"],pdf_page=page_no,removed_cells=[s["text"] for s in old_cells]))
    out.mkdir(parents=True); (out/"pdf").mkdir()
    dest=out/"pdf"/pdf.name; doc.save(dest,garbage=4,deflate=True); doc.close()
    (out/"card.json").write_text(json.dumps(card,ensure_ascii=False))
    (out/"direct.jsonl").write_text("".join(json.dumps(x,ensure_ascii=False)+"\n" for x in direct))
    shutil.copyfile(people_path,out/"people.jsonl")
    shutil.copyfile(notices_path,out/"official-jockey-changes.json")
    (out/"jockey-input-custody.json").write_text(json.dumps(dict(status="SCORING_INPUT_PREPARED_NOT_SCORED",original_sha256=digest,derived_sha256=sha(dest),changes=changes),indent=2))
if __name__=="__main__":
    p=argparse.ArgumentParser()
    for name in ["pdf","card","direct","people","notices","out"]:p.add_argument("--"+name,required=True)
    p.add_argument("--engine-dir")
    p.add_argument("--runtime-zip")
    p.add_argument("--scratches-json")
    p.add_argument("--final-state-json")
    a=p.parse_args()
    require(bool(a.engine_dir)==bool(a.runtime_zip),"Both frozen engine and parent archive are required for execution")
    prepare(a.pdf,a.card,a.direct,a.people,a.notices,a.out)
    if a.engine_dir:
        # Scratch scoring must use the permanently authorized SSRE overlay, never the old V4 standalone scorer.
        scratch_requested = bool(a.scratches_json and any(json.loads(Path(a.scratches_json).read_text()).values()))
        if a.final_state_json:
            scratch_requested = scratch_requested or any(v.get("scratches") for v in json.loads(Path(a.final_state_json).read_text()).values() if isinstance(v,dict))
        if scratch_requested:
            from tri_ssre_authorized import verify_install, validate_receipt
            verify_install(a.engine_dir,a.runtime_zip)
        out=Path(a.out).resolve()
        command=[sys.executable,"CODE/score_current_runtime_v1_3_7.py",str(out/"pdf"),"--runtime-zip",str(Path(a.runtime_zip).resolve()),"--out",str(out/"pwin.csv"),"--receipt",str(out/"receipt.json"),"--audit-out",str(out/"audit.csv"),"--card-connections-json",str(out/"card.json"),"--connections-jsonl",str(out/"direct.jsonl"),"--person-ratings-jsonl",str(out/"people.jsonl")]
        for option,value in [("--scratches-json",a.scratches_json),("--final-state-json",a.final_state_json)]:
            if value:command.extend([option,str(Path(value).resolve())])
        subprocess.run(command,cwd=Path(a.engine_dir).resolve(),check=True,env={**os.environ,"OPENBLAS_NUM_THREADS":"1","OMP_NUM_THREADS":"1","MKL_NUM_THREADS":"1"})
        receipt=json.loads((out/"receipt.json").read_text())
        proof=receipt.get("permanent_tj_v4_role_proof",{})
        require(receipt.get("status")=="PASS_TRI_TJ_V4_PERMANENT_FORWARD_RUNTIME" and receipt.get("source_to_consumed_model_score_parity")=="PASS" and proof.get("permanent_policy_id")=="TRI_TJ_NEUTRAL_MEAN_V4_ALWAYS_ON" and proof.get("all_roles_complete") is True and proof.get("exact_consumed_model_matrix_verified") is True and proof.get("trainer_jockey_roles_proven")==2*receipt["starters"] and receipt.get("max_race_probability_mass_error",1)<1e-9,"Frozen scorer receipt failed")
        if scratch_requested:
            validate_receipt(out/"receipt.json",out/"pwin.csv")
        print("OFFICIAL_JOCKEY_INPUT_FROZEN_SCORER_PASS",receipt["races"],receipt["starters"])

