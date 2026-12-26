"""Verify cross-platform replay of the immutable native morning parent.

No receipt substitution: both issued and actually consumed replay receipts are
authenticated, and every original runner's PWIN and F4 probabilities are
independently compared to the issued card. The frozen scorer remains unchanged.
"""
import csv, hashlib, io, json, math, re

POLICY='EXACT_ISSUED_NATIVE_NUMERIC_REPLAY_V1'
COLS=('race_key','program','horse_name','pwin','exact_p1','exact_p2','exact_p3','exact_p4','exact_p5','p6_plus','top2','top3','top4','top5','f4_residual','v2_feature_missing_count','f4_feature_missing_count')
PROBS=COLS[4:14]
def sha(x):return hashlib.sha256(x.encode() if isinstance(x,str) else x).hexdigest()
def compact(x):return json.dumps(x,separators=(',',':'),ensure_ascii=False,allow_nan=False).encode()
def need(ok,msg):
    if not ok:raise ValueError('NATIVE_PARENT_REPLAY_HOLD: '+msg)
def verify(e,old,issued_card_sha,scoring_pdf_sha,actual_parent_sha):
    need(isinstance(e,dict) and set(e)=={'kind','issued_card_sha256','original_tri_receipt_raw','original_f4_receipt_raw','replay_tri_receipt_raw','replay_f4_receipt_raw','runner_positions_raw'} and e['kind']==POLICY and e['issued_card_sha256']==issued_card_sha,'Replay evidence scope')
    need(all(isinstance(e[k],str) and len(e[k].encode())<=1_000_000 for k in e if k.endswith('_raw')),'Replay evidence size')
    ot,of,rt,rf=(json.loads(e[k]) for k in ('original_tri_receipt_raw','original_f4_receipt_raw','replay_tri_receipt_raw','replay_f4_receipt_raw'))
    os,ofs,rs,rfs=(sha(e[k]) for k in ('original_tri_receipt_raw','original_f4_receipt_raw','replay_tri_receipt_raw','replay_f4_receipt_raw'))
    need(os==old['model_receipts']['tri_sha256'] and ofs==old['model_receipts']['f4_sha256'] and rfs==actual_parent_sha,'Exact receipt hashes')
    day=old['race_date'];rows_expected=sum(len(r['entries']) for r in old['races'])
    need(old['projection_status']=='prescratch' and old['source_metadata_kind']=='RR_OWNER_TIMEFORM_PRODUCT_METADATA_V1','Original card scope')
    for t,f,digest in ((ot,of,os),(rt,rf,rs)):
        need(t['status']=='PASS_TRI_TJ_V4_PERMANENT_FORWARD_RUNTIME' and t['scratch_full_active_field_rerun'] is False and t['source_to_consumed_model_score_parity']=='PASS' and t['starters']==rows_expected and t['races']==len(old['races']),'Morning TRI acceptance')
        proof=t['permanent_tj_v4_role_proof'];need(proof['all_roles_complete'] is True and proof['exact_consumed_model_matrix_verified'] is True and proof['trainer_jockey_roles_proven']==2*rows_expected,'Morning connection proof')
        need(f['status']=='PASS' and f['scratch_state']=='PRESCRATCH' and f['expected_date']==day and f['starter_rows']==rows_expected and f['race_count']==len(old['races']) and f['pwin_mutated'] is False and f['pwin_receipt_sha256']==digest and f['pwin_output_sha256']==t['scored_pwin_output_sha256'] and f['consumed_feature_matrix_sha256']==t['scored_79_feature_matrix_sha256'],'Morning F4 acceptance')
        need(scoring_pdf_sha in t['full_source_input_hashes'].values() and scoring_pdf_sha in f['source_pdf_hashes_verified_locally'].values(),'Exact original scoring PDF')
    need(ot['frozen_runtime_archive_sha256']==rt['frozen_runtime_archive_sha256']=='bd8c38de63a4c6d055f654347e7eaabe9c7fdbedfd3ea75885b20b46a163158b' and all(ot['swd_interim_policy'].get(k)==rt['swd_interim_policy'].get(k) for k in ('policy_id','gamma','status','paired_prescratch_verified')) and all(t['swd_interim_policy']['effective_params_sha256']==t['params_sha256'] and t['params_sha256'] in ('b1634e0b524e8a80eb274a743f5cc08192ba5546cefbe6002d18c8821d6925b2','6d3bf7d0044a53e4a2346768228b581dbd321fd6d94fb66656bde9d1b9f4c29e') for t in (ot,rt)) and of['model_hashes']==rf['model_hashes'] and of['model_id']==rf['model_id'] and of['model_version']==rf['model_version'] and of['race_keys']==rf['race_keys'] and of['source_pdf_hashes_verified_locally']==rf['source_pdf_hashes_verified_locally'],'Frozen model and source equality')
    keys=[k for k in rf['output_hashes'] if k.endswith('_RUNNER_POSITIONS.csv')]
    raw=e['runner_positions_raw'];need(len(keys)==1 and sha(raw)==rf['output_hashes'][keys[0]],'Exact consumed runner positions bytes')
    rd=csv.DictReader(io.StringIO(raw,newline=''));need(tuple(rd.fieldnames or [])==COLS,'Runner CSV schema')
    by_race={int(k.rsplit('|',1)[1]):k for k in of['race_keys']}
    need(set(by_race)=={r['race_number'] for r in old['races']} and all(k.startswith(day.replace('-','')+'|') for k in by_race.values()),'Race key scope')
    expected={(by_race[r['race_number']],str(h['program_number'])):h for r in old['races'] for h in r['entries']}
    seen=set();err=0.
    for row in rd:
        key=(row['race_key'],row['program']);need(key in expected and key not in seen and None not in row and all(v is not None for v in row.values()),'Exact replay runner identity')
        h=expected[key];need(h['horse_name']==row['horse_name'],'Horse name identity');seen.add(key)
        for col,want in [('pwin',h['win_probability_exact']/100),('exact_p1',h['win_probability_exact']/100)]+[(k,h['f4_probabilities'][k]) for k in PROBS]:
            got=float(row[col]);need(math.isfinite(got) and math.isfinite(want) and -1e-12<=got<=1+1e-12 and abs(got-want)<=1e-12,'Issued numeric replay parity '+col)
            err=max(err,abs(got-want))
    need(seen==set(expected) and len(seen)==rows_expected,'Complete issued roster')
    return {'status':'VERIFIED_EXACT_ROSTER_AND_ISSUED_NUMERIC_REPLAY','original_f4_receipt_sha256':ofs,'consumed_replay_f4_receipt_sha256':rfs,'runner_positions_sha256':sha(raw),'evidence_sha256':sha(compact(e)),'runners':len(seen),'max_probability_difference':err}
