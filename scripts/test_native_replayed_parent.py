"""Synthetic, non-production regression for authenticated cross-platform replay."""
import copy, csv, io, json, unittest
from native_replayed_parent import verify,compact,sha,POLICY,SCOPED_POLICY,COLS
DAY='2030-01-01';KEY='20300101|XX|1'
PDF='a'*64;RUNTIME='bd8c38de63a4c6d055f654347e7eaabe9c7fdbedfd3ea75885b20b46a163158b'
PARAM_LF='b1634e0b524e8a80eb274a743f5cc08192ba5546cefbe6002d18c8821d6925b2'
PARAM_CRLF='6d3bf7d0044a53e4a2346768228b581dbd321fd6d94fb66656bde9d1b9f4c29e'
def tri(param):
 return dict(status='PASS_TRI_TJ_V4_PERMANENT_FORWARD_RUNTIME',scratch_full_active_field_rerun=False,source_to_consumed_model_score_parity='PASS',starters=2,races=1,permanent_tj_v4_role_proof=dict(all_roles_complete=True,exact_consumed_model_matrix_verified=True,trainer_jockey_roles_proven=4),scored_pwin_output_sha256='b'*64,scored_79_feature_matrix_sha256='c'*64,full_source_input_hashes={'source.pdf':PDF},frozen_runtime_archive_sha256=RUNTIME,params_sha256=param,swd_interim_policy=dict(policy_id='TRI_SWD001_INTERIM_025_20261129',gamma=.925,status='PASS',paired_prescratch_verified=False,effective_params_sha256=param))
def f4(t,raw):
 return dict(status='PASS',scratch_state='PRESCRATCH',expected_date=DAY,starter_rows=2,race_count=1,pwin_mutated=False,pwin_receipt_sha256=sha(t),pwin_output_sha256='b'*64,consumed_feature_matrix_sha256='c'*64,source_pdf_hashes_verified_locally={'source.pdf':PDF},model_hashes={'scorer':'d'*64},model_id='test',model_version='test',race_keys=[KEY],output_hashes={'EXAMPLE_RUNNER_POSITIONS.csv':sha(raw)})
def make():
 entries=[];r=[]
 for i,p in enumerate((.6,.4),1):
  v=dict(exact_p1=p,exact_p2=1-p,exact_p3=0,exact_p4=0,exact_p5=0,p6_plus=0,top2=1,top3=1,top4=1,top5=1)
  entries.append(dict(program_number=str(i),horse_name='Synthetic '+str(i),win_probability_exact=100*p,f4_probabilities=v))
  r.append({'race_key':KEY,'program':str(i),'horse_name':'Synthetic '+str(i),'pwin':p,**v,'f4_residual':0,'v2_feature_missing_count':0,'f4_feature_missing_count':0})
 text=io.StringIO(newline='');writer=csv.DictWriter(text,fieldnames=COLS,lineterminator='\n');writer.writeheader();writer.writerows(r);rows=text.getvalue()
 ot=compact(tri(PARAM_CRLF)).decode();rt=compact(tri(PARAM_LF)).decode()
 of=compact(f4(ot,rows.replace('\n','\r\n'))).decode();rf=compact(f4(rt,rows)).decode()
 old=dict(race_date=DAY,projection_status='prescratch',source_metadata_kind='RR_OWNER_TIMEFORM_PRODUCT_METADATA_V1',model_receipts={'tri_sha256':sha(ot),'f4_sha256':sha(of)},races=[dict(race_number=1,entries=entries)])
 h=sha(compact(old));e=dict(kind=POLICY,issued_card_sha256=h,original_tri_receipt_raw=ot,original_f4_receipt_raw=of,replay_tri_receipt_raw=rt,replay_f4_receipt_raw=rf,runner_positions_raw=rows)
 return old,h,e
class NativeReplayTest(unittest.TestCase):
 def test_valid(self):
  old,h,e=make();self.assertEqual(verify(e,old,h,PDF,sha(e['replay_f4_receipt_raw']))['runners'],2)
 def test_invalid(self):
  for mutation in ('changed_horse','changed_probability','duplicate_runner','changed_source','changed_original_receipt','changed_model','changed_swd','changed_consumed_receipt'):
   with self.subTest(mutation=mutation):
    old,h,e=make();bound=sha(e['replay_f4_receipt_raw'])
    if mutation=='changed_source':e['issued_card_sha256']='e'*64
    elif mutation=='changed_original_receipt':e['original_f4_receipt_raw']+=' '
    elif mutation=='changed_consumed_receipt':e['replay_f4_receipt_raw']+=' '
    else:
     f=json.loads(e['replay_f4_receipt_raw'])
     if mutation=='changed_horse':e['runner_positions_raw']=e['runner_positions_raw'].replace('Synthetic 1','Wrong')
     elif mutation=='changed_probability':e['runner_positions_raw']=e['runner_positions_raw'].replace(',0.6,',',0.8,',1)
     elif mutation=='duplicate_runner':e['runner_positions_raw']+=e['runner_positions_raw'].splitlines()[1]+'\n'
     elif mutation=='changed_model':f['model_hashes']['scorer']='e'*64
     elif mutation=='changed_swd':
      t=json.loads(e['replay_tri_receipt_raw']);t['params_sha256']='f'*64;t['swd_interim_policy']['effective_params_sha256']='f'*64;e['replay_tri_receipt_raw']=compact(t).decode();f['pwin_receipt_sha256']=sha(e['replay_tri_receipt_raw'])
     f['output_hashes']['EXAMPLE_RUNNER_POSITIONS.csv']=sha(e['runner_positions_raw']);e['replay_f4_receipt_raw']=compact(f).decode();bound=sha(e['replay_f4_receipt_raw'])
    with self.assertRaises(ValueError):verify(e,old,h,PDF,bound)
def scoped_case():
 old,h,e=make()
 second=copy.deepcopy(old['races'][0]);second['race_number']=2;old['races'].append(second)
 key2=KEY.rsplit('|',1)[0]+'|2'
 original=e['runner_positions_raw'];rows=original+original.split('\n',1)[1].replace(KEY,key2)
 for side in ('original','replay'):
  t=json.loads(e[side+'_tri_receipt_raw']);t.update(starters=4,races=2);t['permanent_tj_v4_role_proof']['trainer_jockey_roles_proven']=8
  tr=compact(t).decode();e[side+'_tri_receipt_raw']=tr
  f=json.loads(e[side+'_f4_receipt_raw']);f.update(starter_rows=4,race_count=2,race_keys=[KEY,key2],pwin_receipt_sha256=sha(tr));f['output_hashes']['EXAMPLE_RUNNER_POSITIONS.csv']=sha(rows)
  e[side+'_f4_receipt_raw']=compact(f).decode()
 old['model_receipts']={'tri_sha256':sha(e['original_tri_receipt_raw']),'f4_sha256':sha(e['original_f4_receipt_raw'])}
 h=sha(compact(old));e.update(kind=SCOPED_POLICY,issued_card_sha256=h,runner_positions_raw=rows)
 model=dict(date=DAY,track_name='Synthetic',model_id='test',source_sha256=PDF,schema_version=1,races=[{'race_number':i,'pwin':[.6,.4],'p2_weights':[.4,.6]} for i in (1,2)])
 e['original_ordered_model_raw']=compact(model).decode()
 return old,h,e,model
def change_probability(e,race,col,value):
 reader=csv.DictReader(io.StringIO(e['runner_positions_raw']));rows=list(reader)
 next(x for x in rows if x['race_key'].endswith('|'+str(race)))[col]=value
 out=io.StringIO(newline='');writer=csv.DictWriter(out,fieldnames=COLS,lineterminator='\n');writer.writeheader();writer.writerows(rows);e['runner_positions_raw']=out.getvalue()
 f=json.loads(e['replay_f4_receipt_raw']);f['output_hashes']['EXAMPLE_RUNNER_POSITIONS.csv']=sha(e['runner_positions_raw']);e['replay_f4_receipt_raw']=compact(f).decode()
class ScopedNativeReplayTest(unittest.TestCase):
 def test_scope_accepts_only_preserved_unaffected_f4(self):
  old,h,e,model=scoped_case();change_probability(e,2,'exact_p2',.4004)
  candidate=copy.deepcopy(model);candidate['races'][0]['p2_weights']=[.2,.8]
  scope=dict(affected_races={1},issued_model_sha=sha(compact(model)),candidate_model=candidate)
  result=verify(e,old,h,PDF,sha(e['replay_f4_receipt_raw']),**scope)
  self.assertEqual(result['status'],'VERIFIED_EXACT_ROSTER_AND_AFFECTED_RACE_REPLAY')
  self.assertEqual(set(result['untouched_f4_replay_drift_by_race']),{'2'})
  self.assertLess(result['max_affected_probability_difference'],1e-12)
  # Full strict replay still rejects a numerical mismatch.
  strict={k:v for k,v in e.items() if k!='original_ordered_model_raw'};strict['kind']=POLICY
  with self.assertRaises(ValueError):verify(strict,old,h,PDF,sha(strict['replay_f4_receipt_raw']))
 def test_rejects_unverified_scope_and_changed_data(self):
  for mutation in ('affected_f4','untouched_pwin','untouched_exact_p1','untouched_model','model_hash','missing_scope','scope_unknown'):
   with self.subTest(mutation=mutation):
    old,h,e,model=scoped_case();change_probability(e,2,'exact_p2',.4004);candidate=copy.deepcopy(model);scope=dict(affected_races={1},issued_model_sha=sha(compact(model)),candidate_model=candidate)
    if mutation=='affected_f4':change_probability(e,1,'exact_p2',.41)
    if mutation=='untouched_pwin':change_probability(e,2,'pwin',.61)
    if mutation=='untouched_exact_p1':change_probability(e,2,'exact_p1',.61)
    if mutation=='untouched_model':candidate['races'][1]['p2_weights']=[.2,.8]
    if mutation=='model_hash':scope['issued_model_sha']='f'*64
    if mutation=='missing_scope':scope['affected_races']=None
    if mutation=='scope_unknown':scope['affected_races']={3}
    with self.assertRaises(ValueError):verify(e,old,h,PDF,sha(e['replay_f4_receipt_raw']),**scope)
if __name__=='__main__':unittest.main()
