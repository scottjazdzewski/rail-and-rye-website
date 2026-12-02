#!/usr/bin/env python3
"""Mandatory daily TimeformUS -> verified sidecar -> frozen TRI V4.1 launcher.

Never uses guessed names/ratings or edits original PDFs/frozen model.
Only a fully source-PASS track can execute a full-track frozen scoring run;
held race numbers remain in the gate receipt for optional separately sourced reruns.
Does not publish, stage, or alter customer data by itself.
"""
from __future__ import annotations
import argparse
import hashlib
import json
import os
import subprocess
import sys
import shutil
from pathlib import Path
from tri_timeform_tj_reconcile import repair
from tri_timeform_tj_reconcile_gate import reconcile
from tri_independent_source_roster import verify_scoring_roster
from tri_pdf_prep_fidelity import check as verify_prepared_pdf
from tri_replay_checkpoint import capture_inputs,capture_outputs,compare,require_same_inputs,engine_fingerprint,sha

REQUIRED_STATUS = "PASS_TRI_TJ_V4_PERMANENT_FORWARD_RUNTIME"
REQUIRED_POLICY = "TRI_TJ_NEUTRAL_MEAN_V4_ALWAYS_ON"


def run(args):
    result_root=args.out_dir.resolve();result_root.mkdir(parents=True, exist_ok=False)
    verified=result_root/"verified_source"
    independent=verify_scoring_roster(args.roster,args.source_dir,args.race_date)
    (result_root/"independent_printed_roster_receipt.json").write_text(json.dumps(independent,indent=2)+"\n",encoding="utf-8")
    repair(args.roster,args.source_dir,args.sidecars_dir,verified,args.race_date)
    audit=reconcile(verified/"source_roster_reconciled.json",args.source_dir,verified/"sidecars",args.race_date)
    (result_root/"tri_tj_lock_receipt.json").write_text(json.dumps(audit,indent=2)+"\n",encoding="utf-8")
    if audit['neutral_policy']!=REQUIRED_POLICY:raise RuntimeError('Wrong locked neutral policy')
    engine=args.engine_dir.resolve()
    runtime=args.runtime_zip.resolve()
    if not (engine/'CODE/score_current_runtime_v1_3_7.py').is_file() or not runtime.is_file():
        raise RuntimeError('Canonical promoted TRI source/runtime missing')
    authority=json.loads((Path(__file__).resolve().parents[1]/"docs/TRI_SSRE_SCRATCH_ENGINE_AUTHORITY.json").read_text())
    if sha(runtime)!=authority["parent_sha256"]:raise RuntimeError("Wrong frozen parent runtime")
    # Deterministic math process settings, also recorded in the checkpoint.
    for key in ("OPENBLAS_NUM_THREADS","OMP_NUM_THREADS","MKL_NUM_THREADS"):
        os.environ[key]="1"
    effective_engine=engine_fingerprint(engine,runtime)
    accepted=[];held=[];scorer_results={}
    for code,track in sorted(audit['tracks'].items()):
        original=independent["tracks"].get(code,{})
        if original.get("status")!="PASS_PRINTED_ROSTER_IDENTITY" or original.get("runners")!=track["runners"] or original.get("source_pdf_sha256")!=track["source_pdf_sha256"]:
            held.append({"track":code,"reason":"Independent printed scoring-PDF roster gate failed; no new score authorized."})
            continue
        if track['status']!='PASS':
            held.append({'track':code,'held_races':track['held_races'],'reason':'T/J roles not fully source-verified in complete track. Do not use earlier scores.'})
            continue
        pdfs=sorted(args.source_dir.glob(f'*TFUS{code}99.pdf'))
        if len(pdfs)!=1:raise RuntimeError(f'Missing/ambiguous TimeformUS PDF for {code}')
        isolated=result_root/'source_by_track'/code
        isolated.mkdir(parents=True,exist_ok=True)
        sidecar=verified/'sidecars'/code
        checkpoint=result_root/"replay-checkpoints"/code
        try:
            original_pdf=args.original_source_dir/pdfs[0].name
            excluded_file=args.exclusions_dir/(code+".json")
            excluded=json.loads(excluded_file.read_text())
            if excluded.get("original_pdf_sha256")!=sha(original_pdf):raise ValueError("Original PDF hash mismatch")
            rows=excluded.get("conditional_roster")
            if not isinstance(rows,list) or any(x.get("status") not in ("NOT_DRAWN","SCRATCHED") for x in rows):raise ValueError("Missing exact exclusion declaration")
            keys=[(int(x["race"]),str(x["program"]).upper(),x["horse"]) for x in rows]
            if len(keys)!=len(set(keys)):raise ValueError("Duplicate exclusion")
            prep=verify_prepared_pdf(original_pdf,pdfs[0],keys)
            if prep["surviving"]!=track["runners"]:raise ValueError("Prepared roster vs scoring gate mismatch")
            prep["exclusion_manifest_sha256"]=sha(excluded_file)
            prep_path=verified/(code+"-source-prep-receipt.json")
            prep_path.write_text(json.dumps(prep,sort_keys=True,indent=2)+"\n")
            reconciled=json.loads((verified/"source_roster_reconciled.json").read_text())
            roster_path=verified/(code+"-roster.json")
            roster_path.write_text(json.dumps([x for x in reconciled if x["filename"]==pdfs[0].name],sort_keys=True,ensure_ascii=False)+"\n")
            capture_inputs(checkpoint,race_date=args.race_date,track=code,files={
                "original.pdf":original_pdf,"scoring.pdf":pdfs[0],"exclusions.json":excluded_file,
                "source-prep-receipt.json":prep_path,"roster.json":roster_path,
                "card_connections.json":sidecar/"card_connections.json","connections.jsonl":sidecar/"connections.jsonl",
                "person_registry.jsonl":sidecar/"person_registry.jsonl"},engine=effective_engine)
            if args.replay_from:require_same_inputs(args.replay_from/code,checkpoint)
            # Score the captured input bytes, not a mutable original path.
            link=isolated/pdfs[0].name
            shutil.copyfile(checkpoint/"inputs"/"scoring.pdf",link)
            if sha(link)!=prep["prepared_sha256"]:raise ValueError("Captured scoring source mismatch")
            sidecar=checkpoint/"inputs"
        except (ValueError,OSError,KeyError) as exc:
            held.append({"track":code,"reason":"SOURCE_PREPARATION_OR_REPLAY_HOLD: "+str(exc)})
            continue
        prefix=result_root/'scores'/code
        prefix.parent.mkdir(parents=True,exist_ok=True)
        cmd=[sys.executable,'CODE/score_current_runtime_v1_3_7.py',str(isolated),
             '--runtime-zip',str(runtime),
             '--card-connections-json',str(sidecar/'card_connections.json'),
             '--connections-jsonl',str(sidecar/'connections.jsonl'),
             '--person-ratings-jsonl',str(sidecar/'person_registry.jsonl'),
             '--out',str(prefix)+'-pwin.csv',
             '--receipt',str(prefix)+'-receipt.json',
             '--audit-out',str(prefix)+'-audit.csv',
             '--features-out',str(prefix)+'-features.csv',
             '--raw-features-out',str(prefix)+'-raw.csv',
             '--model-scores-out',str(prefix)+'-scores.csv']
        completed=subprocess.run(cmd,cwd=engine,text=True,capture_output=True,timeout=args.timeout)
        (result_root/'scores'/f'{code}-score.log').write_text(completed.stdout+'\n'+completed.stderr)
        if completed.returncode:
            held.append({'track':code,'reason':'Canonical frozen scoring failed; see local log.'})
            continue
        receipt=json.loads(Path(str(prefix)+'-receipt.json').read_text())
        proof=receipt.get('permanent_tj_v4_role_proof') or {}
        if receipt.get('status')!=REQUIRED_STATUS or proof.get('permanent_policy_id')!=REQUIRED_POLICY or \
           proof.get('all_roles_complete') is not True or proof.get('exact_consumed_model_matrix_verified') is not True or \
           proof.get('trainer_jockey_roles_proven')!=2*track['runners'] or receipt.get('starters')!=track['runners'] or \
           receipt.get('source_to_consumed_model_score_parity')!='PASS':
            held.append({'track':code,'reason':'Frozen scoring receipt did not reconcile full 79-feature trainer/jockey input.'})
            continue
        from tri_tj_neutral_receipt import require_neutral_tj_receipt
        from tri_swd_interim_lock import require_receipt as require_swd_receipt
        try:
            require_neutral_tj_receipt(receipt)
            require_swd_receipt(receipt)
        except RuntimeError as exc:
            held.append({"track":code,"reason":"LOCKED_POLICY_HOLD: "+str(exc)})
            continue
        from tri_tj_neutral_lock import verify_matrix
        try:
            neutral=verify_matrix(receipt,Path(str(prefix)+'-pwin.csv.consumed_79.csv'),sidecar/'card_connections.json')
        except (RuntimeError,ValueError,KeyError,OSError) as exc:
            held.append({'track':code,'reason':'TJ_NEUTRAL_LOCK: '+str(exc)})
            continue
        try:
            if engine_fingerprint(engine,runtime)!=effective_engine:raise ValueError("Effective runtime changed during scoring")
            capture_outputs(checkpoint,{
                "raw-79.csv":Path(str(prefix)+"-raw.csv"),
                "effective-79.csv":Path(str(prefix)+"-features.csv"),
                "model-scores.csv":Path(str(prefix)+"-scores.csv"),
                "pwin.csv":Path(str(prefix)+"-pwin.csv"),
                "tri-receipt.json":Path(str(prefix)+"-receipt.json")})
            replay=compare(args.replay_from/code,checkpoint) if args.replay_from else {"status":"CAPTURED_NOT_REPLAY_CERTIFIED"}
            (checkpoint/"replay-result.json").write_text(json.dumps(replay,indent=2)+"\n")
            if args.replay_from and replay["status"]!="PASS_IDENTICAL_INPUT_TRI_REPLAY":raise ValueError("First divergent stage: "+str(replay))
        except (ValueError,OSError,KeyError) as exc:
            held.append({"track":code,"reason":"CALCULATION_REPLAY_HOLD: "+str(exc)})
            continue
        print("TJ_NEUTRAL_LOCK_PASS",code,json.dumps(neutral),flush=True)
        accepted.append(code)
        scorer_results[code]={'runners':track['runners'],'roles':proof['trainer_jockey_roles_proven'],
             'pwin_sha256':hashlib.sha256(Path(str(prefix)+'-pwin.csv').read_bytes()).hexdigest(),
             'source_pdf_sha256':track['source_pdf_sha256'],'input_manifest_sha256':sha(checkpoint/'input-manifest.json'),'output_manifest_sha256':sha(checkpoint/'output-manifest.json'),'replay_status':replay['status']}
        print(f'VERIFIED_TRI_PASS {code} {track["runners"]} runners',flush=True)
    report={'race_date':args.race_date,'source_gate_id':audit['lock_id'],
            'tracks_scored':accepted,'held':held,'results':scorer_results,
            'independent_printed_roster_receipt_sha256':hashlib.sha256((result_root/'independent_printed_roster_receipt.json').read_bytes()).hexdigest(),
            'model_coefficients_unchanged':True,'publishing_enabled':False}
    (result_root/'source_to_tri_scoring_run_receipt.json').write_text(json.dumps(report,indent=2)+"\n",encoding='utf-8')
    print(f'VERIFIED_TRI_FINAL: {len(accepted)} scored tracks, {len(held)} held, not published.',flush=True)
    return 0 if not held else 2


def main():
    p=argparse.ArgumentParser()
    p.add_argument('--roster',type=Path,required=True)
    p.add_argument('--source-dir',type=Path,required=True)
    p.add_argument('--sidecars-dir',type=Path,required=True)
    p.add_argument('--engine-dir',type=Path,required=True)
    p.add_argument('--runtime-zip',type=Path,required=True)
    p.add_argument('--race-date',required=True)
    p.add_argument('--out-dir',type=Path,required=True)
    p.add_argument('--original-source-dir',type=Path,required=True)
    p.add_argument('--exclusions-dir',type=Path,required=True,help='One source-bound conditional-roster JSON per track, even for zero exclusions')
    p.add_argument('--replay-from',type=Path,help='Prior replay-checkpoints directory; exact inputs and outputs must reproduce')
    p.add_argument('--timeout',type=int,default=420)
    args=p.parse_args()
    return run(args)

if __name__=='__main__':raise SystemExit(main())