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
    def test_receiver_manifest_readback_and_idempotence(self):
        self.receiver_fixture(False)
    def test_zero_target_radar_replay(self):
        self.receiver_fixture(True)
    def receiver_fixture(self,zero_target):
        # The real receive() previously lost canonical manifest metadata while
        # reading product-stage metadata. Keep their distinct values in fixture.
        import datetime as dt
        import os,tempfile
        from pathlib import Path
        from unittest.mock import patch
        from zoneinfo import ZoneInfo
        import native_editorial_supplement as recv
        p,m,tri=fixture();c=p['card'];now=dt.datetime.now(dt.timezone.utc)
        day=now.astimezone(ZoneInfo('America/New_York')).date()+dt.timedelta(days=1)
        D=day.isoformat();due=dt.datetime.combine(day,dt.time(3),ZoneInfo('America/New_York')).astimezone(dt.timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')
        c['race_date']=m['date']=D;m['release_at']=due
        if zero_target:
            c['races'][0]['entries'][0]['morning_line']='4-1'
            c['races'][0]['entries'][1]['morning_line']='2-1'
        tri.update(frozen_runtime_archive_sha256='bd8c38de63a4c6d055f654347e7eaabe9c7fdbedfd3ea75885b20b46a163158b',swd_interim_policy={'gamma':.925},rating_resolution_gate={'unresolved_fields':0},races=1)
        p['tri_receipt_raw']=json.dumps(tri);c['model_receipts']['tri_sha256']=sha(p['tri_receipt_raw'].encode())
        f4=dict(status='PASS',scratch_state='PRESCRATCH',pwin_output_sha256=tri['scored_pwin_output_sha256'],pwin_receipt_sha256=c['model_receipts']['tri_sha256'],consumed_feature_matrix_sha256=tri['scored_79_feature_matrix_sha256'],pwin_mutated=False)
        p['f4_receipt_raw']=json.dumps(f4);c['model_receipts']['f4_sha256']=sha(p['f4_receipt_raw'].encode())
        p.update(model={},pending={},scoring_pdf_sha256='f'*64,source_metadata_kind='RR_OWNER_TIMEFORM_PRODUCT_METADATA_V1',official_entry_verified=False,release_approval=False)
        t=dict(slug='sample-park',name=c['track_name'],track_code='SP',races=1,runners=4,cipher_sha256='f'*64,raw_sha256='f'*64,original_pdf_sha256=p['original_pdf_sha256'])
        m['tracks']=[t];mt={**t,'dashboard_sha256':sha(compact(c)),'ordered_sha256':sha(compact({}))}
        manifest=dict(race_date=D,release_at=due,source_sha256=m['source_sha256'],status='VERIFIED_STAGED',scope='OWNER_TIMEFORM_NATIVE_CORE_V1',source_scope='OWNER_TIMEFORM_NATIVE_CORE_V1',missing_source_tracks=[],tracks=[mt])
        storage=Storage(True);md={'customer_publish_approved':'true','source_sha256':m['source_sha256'],'release_at':due}
        storage.put('projections/qa/'+D+'/staged-release.json',compact(manifest),md)
        storage.put('projections/dashboard/'+D+'/sample-park.json',compact(c),md)
        storage.put('projections/f4-ordered/'+D+'/sample-park.json',compact({}),md)
        root=Path.cwd();original_product=recv.product
        def product_at_root(*args,**kwargs):
            before=Path.cwd()
            try:
                os.chdir(root);return original_product(*args,**kwargs)
            finally:os.chdir(before)
        with tempfile.TemporaryDirectory() as tmp:
            try:
                os.chdir(tmp);base=Path('private-ingest')/day.strftime('%Y%m%d');base.mkdir(parents=True);(base/'manifest.json').write_bytes(compact(m));(base/'sample-park.txt').write_bytes(b'fixture')
                folder=Path('private-ingest/editorial-supplement')/day.strftime('%Y%m%d')
                # Exercise actual receive, product and immutable Storage. Only
                # the already separately tested decryption/numeric proof is mocked.
                import native_automatic_editorial as gen
                original_build=gen.build_from_verified_receiver
                def build_at_root(*args,**kwargs):
                    before=Path.cwd()
                    try:
                        os.chdir(root);return original_build(*args,**kwargs)
                    finally:os.chdir(before)
                with patch.object(recv,'open_sealed',return_value=p),patch.object(recv,'validate'),patch.object(recv,'product',side_effect=product_at_root),patch.object(gen,'build_from_verified_receiver',side_effect=build_at_root):
                    recv.receive(folder,storage,now,automatic=True)
                    count=storage.writes
                    recv.receive(folder,storage,now,automatic=True)
                    self.assertEqual(storage.writes,count)
                    self.assertIn('intelligence/longshot-radar/staging/'+D+'/revision-0001.json',storage.objects)
                    if zero_target:self.assertNotIn('intelligence/target-list/staging/'+D+'/revision-0001.json',storage.objects)
                    else:self.assertIn('intelligence/target-list/staging/'+D+'/revision-0001.json',storage.objects)
            finally:os.chdir(root)

if __name__=='__main__':unittest.main()
