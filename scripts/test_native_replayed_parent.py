"""Synthetic, non-production regression for authenticated cross-platform replay."""
import copy, csv, io, json, unittest
from native_replayed_parent import verify,compact,sha,POLICY,COLS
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
if __name__=='__main__':unittest.main()
