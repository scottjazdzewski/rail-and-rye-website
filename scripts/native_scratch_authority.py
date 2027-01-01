"""Native source roster verification. Only authenticated original native stage,
explicit supplied withdrawal/condition evidence; never claims independent entry
table verification. No reserve inferred from vacancy count.
"""
import hashlib,json,math,re
from scratch_release_inventory import certified_scratch_inventory
POLICY='OWNER_NATIVE_MORNING_NOTICE_ROSTER_V1'
def sha(x):return hashlib.sha256(x.encode() if isinstance(x,str) else x).hexdigest()
def compact(x):return json.dumps(x,separators=(',',':'),ensure_ascii=False,allow_nan=False).encode()
def need(x,m):
    if not x:raise ValueError('NATIVE_SCRATCH_HOLD: '+m)
def approved(o):return o and o['meta'].get('customer_publish_approved')=='true'
def verify(p,morning,conditional,stage,pickstage,tr,fr):
    q=p['proof'];n=p['notice'];s=q['ssre'];a=q['roster_derivation'];D,T,N=p['date'],p['slug'],p['track']
    need(a['kind']==POLICY and a['independent_entry_table_verified'] is False and s['exact_official_roster'] is False and s['exact_source_derived_roster'] is True and q['evidence_policy']=='OWNER_SUPPLIED_NOTICE_AS_OF','Native authority')
    need(morning and approved(conditional) and approved(stage) and pickstage,'Original native stage unavailable')
    old=json.loads(morning['raw']);co=json.loads(conditional['raw']);st=json.loads(stage['raw']);ps=json.loads(pickstage['raw'])
    mt=[x for x in st['tracks'] if x['slug']==T];pt=[x for x in ps['tracks'] if x['slug']==T]
    need(st['scope']=='OWNER_TIMEFORM_NATIVE_CORE_V1' and st['status']=='VERIFIED_STAGED' and st['race_date']==D and len(mt)==len(pt)==1 and mt[0]['name']==pt[0]['track']==N,'Original source scope')
    h=sha(morning['raw']);ph=sha(pickstage['raw'])
    need(h==mt[0]['dashboard_sha256']==pt[0]['source_card_sha256']==a['original_card_sha256']==morning['meta'].get('original_source_sha256') and ph==a['original_stage_sha256']==pickstage['meta'].get('sha256') and pickstage['meta'].get('stage_only')=='true' and pickstage['meta'].get('customer_publish_approved')=='false' and ps['edition']=='OWNER_TIMEFORM_COMPETITIVE_PICK_V2' and ps['date']==D and ps['source_sha256']==st['source_sha256'] and ps['release_at']==st['release_at']==stage['meta'].get('release_at'),'Exact original native publication pins')
    need(co['race_date']==D and co['track']==N and co['original_pdf_sha256']==a['source_pdf_sha256']==p['source_pdf_sha256'] and conditional['meta'].get('source_sha256')==st['source_sha256'] and conditional['meta'].get('release_at')==st['release_at'],'Immutable conditional ledger')
    need(not co['conditional_roster'] and not n['draw_ins'],'Reserve disposition not independently established')
    need(a['notice_image_sha256']==n['notice_image_sha256']==q['latest_notice_sha256'] and a['received_at']==n['latest_notice_received_at']==q['official_snapshot_at'],'Notice provenance')
    need(p['scoring_pdf_sha256']==a['scoring_pdf_sha256'] and a['scoring_pdf_sha256'] in fr['source_pdf_hashes_verified_locally'].values() and a['scoring_pdf_sha256'] in tr['full_source_input_hashes'].values(),'Scoring source lineage')
    state=n['scoring_final_state'];raw=n['scoring_final_state_raw']
    need(json.loads(raw)==state and sha(raw)==n['scoring_final_state_sha256']==tr['condition_receipt']['final_state_json_sha256'] and sha(raw) in tr['full_source_input_hashes'].values(),'Exact scored final state')
    c=p['native_card_candidate'];m=p['native_model_candidate'];rev=p['native_pick_revision']
    need(c['source_metadata_kind']==old['source_metadata_kind']=='RR_OWNER_TIMEFORM_PRODUCT_METADATA_V1' and c['official_entry_verified'] is False and old['official_entry_verified'] is False and c['release_approval'] is False and c['projection_status']=='private_scratch_candidate' and rev['original_stage_sha256']==ph and rev['scratch_card_sha256']==sha(compact(c)),'Native candidate scope')
    need(c['race_date']==old['race_date']==D and c['track_name']==old['track_name']==N,'Native card identity')
    orig={r['race_number']:r for r in old['races']};new={r['race_number']:r for r in c['races']};models={r['race_number']:r for r in m['races']};rows={r['race_number']:r for r in p['races']}
    need(len(orig)==len(old['races'])==len(new)==len(c['races'])==len(models)==len(rows) and set(orig)==set(new)==set(models)==set(rows),'Whole native track inventory')
    scratch={(x['race'],str(x['program'])):x['horse'] for x in n['scratches']};need(len(scratch)==len(n['scratches']),'Duplicate scratch')
    affected={r for r,k in scratch}|{x['race'] for x in n['jockey_changes']}|{int(k.rsplit('|',1)[1]) for k in state}
    need(set(rev['affected_races'])==affected,'Affected race scope')
    allow={'entries','scratches','scratch_count','pace','surface','distance','track_condition'}
    for r,o in orig.items():
        x=new[r];rr=rows[r];pr=next(z for z in q['races'] if z['race_number']==r)
        prior={e['program_number']:e['horse_name'] for e in o['entries']};surv={e['program_number']:e['horse_name'] for e in x['entries']};scr={e['program_number']:e['horse_name'] for e in x['scratches']}
        need(len(prior)==len(o['entries']) and {**surv,**scr}==prior and not surv.keys()&scr.keys() and scr=={k:h for (i,k),h in scratch.items() if i==r},'Exact source field R'+str(r))
        need({v['program']:v['horse'] for v in pr['original']}==prior and {v['program']:v['horse'] for v in pr['official']}==prior and {v['program']:v['status'] for v in pr['official']}=={k:'SCRATCHED' if k in scr else 'ACTIVE' for k in prior},'Source-derived proof R'+str(r))
        need(all(x.get(k)==o.get(k) for k in set(x)|set(o) if k not in allow),'Unverified race facts changed R'+str(r))
        if r not in affected:need(x==o,'Unaffected race changed')
        fs=next((v for k,v in state.items() if int(k.rsplit('|',1)[1])==r),{})
        need(x['surface']==({'synthetic':'All Weather','dirt':'Dirt','turf':'Turf'}[fs['surface_family']] if 'surface_family' in fs else o['surface']),'Surface evidence')
        if 'track_condition' in fs:need(str(x.get('track_condition','')).upper()==fs['track_condition'],'Condition evidence')
        else:need(x.get('track_condition')==o.get('track_condition'),'Unverified track condition change')
        if 'target_dist_f' not in fs:need(x['distance']==o['distance'],'Unverified distance change')
        else:
            import fractions
            d=x['distance'];match=re.fullmatch(r'1 MILE ([0-9]+) YARDS',d)
            if match:fd=8+int(match.group(1))/220
            else:
                match=re.fullmatch(r'(\d+) (\d+/\d+) MILES',d);need(match,'Unexpected distance format');fd=8*(int(match.group(1))+float(fractions.Fraction(match.group(2))))
            need(math.isclose(fd,fs['target_dist_f'],abs_tol=1e-10),'Distance/scoring evidence')
        oldentries={e['program_number']:e for e in o['entries']}
        for e in x['entries']:
            priorentry=oldentries[e['program_number']];changes=[v for v in n['jockey_changes'] if v['race']==r and v['program']==e['program_number']]
            need(e['trainer']==priorentry['trainer'] and len(changes)<=1 and e['jockey']==(changes[0]['new_jockey'] if changes else priorentry['jockey']),'Jockey evidence')
        need(rr['entries']==x['entries'] and rr['scratches']==x['scratches'] and rr['pace']==x['pace'] and rr['model']==models[r],'Wire product differs from validated candidate')
    replay=None
    if fr['parent_prescratch_receipt_sha256']!=old['model_receipts']['f4_sha256']:
        from native_replayed_parent import verify as verify_replay,SCOPED_POLICY
        evidence=p.get('replay_parent_evidence')
        scope={}
        if isinstance(evidence,dict) and evidence.get('kind')==SCOPED_POLICY:
            # The original ordered model is authenticated against the existing issued
            # stage, independent of the candidate's bundled original model.
            scope=dict(affected_races=affected,issued_model_sha=mt[0]['ordered_sha256'],candidate_model=m)
            need(c['field_receipt_basis']=={str(r):('SCRATCH_RECEIPTS' if r in affected else 'UNCHANGED_ACCEPTED_MORNING_RECEIPTS') for r in orig},'Scoped replay field basis')
        replay=verify_replay(evidence,old,h,co['scoring_pdf_sha256'],fr['parent_prescratch_receipt_sha256'],**scope)
        need(a.get('parent_replay_evidence_sha256')==replay['evidence_sha256'],'Replay evidence hash binding')
    else:
        need('replay_parent_evidence' not in p and 'parent_replay_evidence_sha256' not in a,'Unexpected replay evidence')
    need(certified_scratch_inventory(c,q,n)['runners']==s['active_runners'],'Exact roster gate')
    return dict(status='VERIFIED_NATIVE_SOURCE_DERIVED_ROSTER',original_card_sha256=h,original_stage_sha256=ph,independent_entry_table_verified=False,affected_races=sorted(affected),**({'parent_replay':replay} if replay else {}))
