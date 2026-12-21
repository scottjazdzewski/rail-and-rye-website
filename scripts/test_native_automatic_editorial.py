"""Synthetic source fixtures exercise the real receiver's existing validators, never R2."""
import copy,json,unittest
from native_automatic_editorial import build_from_verified_receiver,build,qualifying,sha
from daily_release import compact,product,Storage
def fixture():
    def h(i,p,ml,fair):
        return dict(program_number=str(i),horse_name='Runner '+str(i),morning_line=ml,fair_odds=fair,win_probability=p,win_probability_exact=p,f4_probabilities={'exact_p1':p/100})
    horses=[h(1,20,'2-1','4-1'),h(2,40,'8-1','3-2'),h(3,25,'4-1','3-1'),h(4,15,'10-1','6-1')]
    tri=dict(starters=4,scored_pwin_output_sha256='b'*64,scored_79_feature_matrix_sha256='c'*64,trainer_jockey_model_input_audit_sha256='d'*64,status='PASS_TRI_TJ_V4_PERMANENT_FORWARD_RUNTIME',permanent_tj_v4_role_proof={},max_race_probability_mass_error=0)
    tr=json.dumps(tri)
    card=dict(schema_version=1,race_date='2026-12-21',track_name='Sample Park',projection_status='prescratch',model_receipts=dict(tri_sha256=sha(tr.encode()),f4_sha256='e'*64),races=[dict(race_number=1,entries=horses,post_time_et='12:30 PM ET',surface='Dirt',distance='6 F',conditions='Allowance')])
    pkt=dict(card=card,original_pdf_sha256='f'*64,tri_receipt_raw=tr,conditional_roster=[])
    m=dict(date=card['race_date'],source_sha256='a'*64,release_at='2026-12-21T08:00:00Z')
    return pkt,m,tri
class Qualification(unittest.TestCase):
    def test_real_stage_and_retry(self):
        p,m,tri=fixture();e=build_from_verified_receiver([p],m,compact);c=p['card']
        self.assertEqual((len(e['radar']['candidates']),len(e['target']['customer_edition']['targets']),len(e['decisions'])),(2,1,3))
        self.assertEqual(e['target']['editorial_sha256'],sha(compact(e['decisions'])))
        mt=dict(name=c['track_name'],races=1,runners=4)
        manifest=dict(tracks=[mt]);control=dict(date=m['date'],source_sha256=m['source_sha256'],release_at=m['release_at'],counts=dict(decisions=3,radar=2,target=1,tracks=1,races=1,active=4,listed=4))
        proof=[dict(track=mt,track_code='SP',receipt=tri,original_pdf_sha256=p['original_pdf_sha256'],excluded=[])]
        storage=Storage(True)
        for repeat in range(2):
            for mode in ('radar','target'):product(mode,control,manifest,compact(manifest),[c],proof,copy.deepcopy(e),storage)
        self.assertEqual(len(storage.objects),4)
        self.assertEqual(storage.writes,4)
    def test_tampered_model_receipt(self):
        p,m,_=fixture();p['tri_receipt_raw']+=' '
        with self.assertRaisesRegex(ValueError,'receipt differs'):build_from_verified_receiver([p],m,compact)
    def test_qualification_no_false_candidates(self):
        p,m,_=fixture();r=p['card']['races'][0];r['entries'][1]['morning_line']='3-1';r['entries'][3]['morning_line']='4-1'
        self.assertFalse(any(k=='Radar' for k,r,h,f in qualifying(p['card'])))
if __name__=='__main__':unittest.main()
