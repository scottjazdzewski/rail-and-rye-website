"""Synthetic future-date admission integration: immutable source + actual roster verifier.
Not an official notice, independent production approval or customer release.
"""
import json,unittest
from timeform_authority import KIND,digest,validate,pci_pin
from verify_owner_timeform_roster import derive,verify
from verify_reserve_roster import roster_gate
from pci_scratch_guard import verified_draw_in_overlay,verified_scratch_overlay

class OrderedAdmission(unittest.TestCase):
    def setUp(self):
        self.day='2026-12-17';self.track='Example Track';self.stamp=self.day+'T11:00:00-05:00'
        self.m={'race_date':self.day,'track_name':self.track,'races':[{'race_number':1,'surface':'Dirt','entries':[{'program_number':str(i),'horse_name':'Horse '+str(i)} for i in range(1,4)]}]}
        self.c={'race_date':self.day,'track':self.track,'original_pdf_sha256':'a'*64,'conditional_roster':[{'race':1,'program':str(i),'horse':'Horse '+str(i),'status':'NOT_DRAWN','official_designation':'AE','page':i} for i in (4,5)]}
        self.ev={'kind':'OWNER_TIMEFORM_ORDERED_AE_V1','source_pdf_sha256':'a'*64,'notice_image_sha256':'b'*64,'received_at':self.stamp,'basis':'SOURCE_ORDER_CAPACITY_AND_OWNER_OFFICIAL_WITHDRAWALS','independent_entry_table_verified':False}
        self.n={'race_date':self.day,'track':self.track,'owner_notice_as_of':True,'notice_image_sha256':'b'*64,'latest_notice_received_at':self.stamp,'observed_at':self.stamp,'reserve_disposition_evidence':self.ev,'scratches':[self.horse(2)],'draw_ins':[self.horse(4)]}
        self.q={'evidence_policy':'OWNER_SUPPLIED_NOTICE_AS_OF','roster_derivation':self.ev,'ssre':{'exact_official_roster':False,'exact_source_derived_roster':True},'latest_notice_sha256':'b'*64,'official_snapshot_at':self.stamp,'latest_notice_received_at':self.stamp,'races':[{'race_number':1,'source_sha256':'a'*64,'official_evidence_sha256':'b'*64,'official_evidence_origin':'OWNER_SUPPLIED_OFFICIAL_SCREENSHOT','official_retrieved_at':self.stamp,'official':[dict(self.horse(i),status=s) for i,s in enumerate(('ACTIVE','SCRATCHED','ACTIVE','ACTIVE','NOT_DRAWN'),1)]}]}
    def horse(self,i):return {'race':1,'program':str(i),'horse':'Horse '+str(i)}
    def authority(self):return {'kind':KIND,'date':self.day,'track':self.track,'source_pdf_sha256':'a'*64,'notice_image_sha256':'b'*64,'received_at':self.stamp,'morning_sha256':digest(json.dumps(self.m)),'conditional_sha256':digest(json.dumps(self.c))}
    def run_gate(self):
        a=self.authority();validate(json.dumps(self.m),json.dumps(self.c),self.n,a)
        return verify(self.m,self.c,self.q,self.n,a)
    def test_next_date_correct_order(self):self.assertEqual(self.run_gate()[1],[self.horse(4)])
    def test_wrong_reserve(self):
        self.n['draw_ins']=[self.horse(5)]
        with self.assertRaisesRegex(ValueError,'capacity and source order'):self.run_gate()
    def test_unverified_designation(self):
        self.c['conditional_roster'][0].pop('official_designation')
        with self.assertRaisesRegex(ValueError,'unverified reserve'):self.run_gate()
    def test_mto_not_eligible_on_dirt(self):
        self.c['conditional_roster'][0]['official_designation']='MTO';self.n['draw_ins']=[self.horse(5)]
        self.assertEqual(derive(self.m,self.c,self.n,self.authority())[1],[self.horse(5)])
    def test_explicit_withdrawal_skips_first_reserve(self):
        self.n['scratches'].append(self.horse(4));self.n['draw_ins']=[self.horse(5)]
        self.assertEqual(derive(self.m,self.c,self.n,self.authority())[1],[self.horse(5)])
    def test_proof_mismatch(self):
        self.q['races'][0]['official'][4]['status']='ACTIVE'
        with self.assertRaisesRegex(ValueError,'source-derived field differs'):self.run_gate()
    def test_no_authority(self):
        with self.assertRaisesRegex(ValueError,'independent manifest authority required'):verify(self.m,self.c,self.q,self.n)
    def test_mixed_priority_held(self):
        self.m['races'][0]['surface']='Turf';self.c['conditional_roster'][0]['official_designation']='MTO'
        self.n.update(surface_changes=[1],surface_by_race={'1':'Dirt'},scoring_final_state={'EX|1':{'surface_family':'dirt'}})
        with self.assertRaisesRegex(ValueError,'mixed MTO/AE priority unresolved'):self.run_gate()
    def test_independent_pci_pin(self):
        raw='synthetic PCI receipt';h=digest(raw);a={'owner_timeform_roster_authority':self.authority(),'reserve_pci_receipt_sha256':h,'reserve_pci_authority':{'date':self.day,'slug':'example-track','receipt_sha256':h,'draw_count':1,'notice_image_sha256':'b'*64}}
        p={'date':self.day,'track':self.track,'slug':'example-track','proof':self.q,'notice':self.n}
        self.run_gate();self.assertEqual(pci_pin(p,a,raw),(h,1))
        with self.assertRaisesRegex(ValueError,'receipt digest'):pci_pin(p,a,raw+'changed')
    def full_gate(self):
        self.q['verified_at']=self.day+'T11:03:00-05:00'
        self.q['races'][0]['original']=[self.horse(i) for i in range(1,6)]
        entry=lambda i:{'program_number':str(i),'horse_name':'Horse '+str(i)}
        rows=[{'race_number':1,'entries':[entry(i) for i in (1,3,4)],'scratches':[entry(2)]}]
        a=self.authority();validate(json.dumps(self.m),json.dumps(self.c),self.n,a)
        return rows,roster_gate(self.m,self.c,self.q,self.n,rows,a)
    def test_full_receiver_roster(self):
        rows,r=self.full_gate();self.assertEqual(r,{'reserve_races':1,'reserves':2,'admissions':[(1,'4')]})
        rows[0]['entries'][2]['horse_name']='Wrong Horse'
        with self.assertRaisesRegex(ValueError,'active field mismatch'):roster_gate(self.m,self.c,self.q,self.n,rows,self.authority())
    def test_full_receiver_pci(self):
        rows,_=self.full_gate();track={'date':self.day,'track':self.track,'rules_sha256':'c'*64,'morning_card_sha256':'d'*64,'f4_sha256':'e'*64,'rows':[[1,str(i),'Horse '+str(i),'M'] for i in (1,2,3)]}
        r={'status':'VERIFIED_FROZEN_PCI_DRAW_IN_BASELINE','date':self.day,'track':self.track,'all_fields_ready':True,'rules_sha256':'c'*64,'source_sha256':'f'*64,'hashes':{'pwin':'1'*64},'ledger_sha256':'2'*64,'rows':[[1,'4','Horse 4','H']]}
        raw=json.dumps(r);h=digest(raw);a={'owner_timeform_roster_authority':self.authority(),'reserve_pci_receipt_sha256':h,'reserve_pci_authority':{'date':self.day,'slug':'example-track','receipt_sha256':h,'draw_count':1,'notice_image_sha256':'b'*64}}
        p={'date':self.day,'track':self.track,'slug':'example-track','proof':self.q,'notice':self.n,'reserve_pci_receipt_raw':raw,'tri_receipt_raw':json.dumps({'full_source_input_hashes':{'source':'f'*64},'prescratch_reference_output_sha256':'1'*64})}
        expanded=verified_draw_in_overlay(track,self.c['conditional_roster'],p,a)
        self.assertEqual(len(track['rows']),3);self.assertEqual(len(expanded['rows']),4)
        card={'race_date':self.day,'track_name':self.track,'projection_status':'scratch_final','model_receipts':{'prescratch_parent_sha256':'e'*64},'races':rows}
        meta,report=verified_scratch_overlay(card,expanded,self.c['conditional_roster']);self.assertEqual(report['rated'],3);self.assertEqual(report['held_races'],[]);self.assertIn('1/4=H',meta['pci_levels'])
        p['tri_receipt_raw']=json.dumps({'full_source_input_hashes':{'source':'9'*64},'prescratch_reference_output_sha256':'1'*64})
        with self.assertRaisesRegex(ValueError,'Same verified expanded-field baseline'):verified_draw_in_overlay(track,self.c['conditional_roster'],p,a)
if __name__=='__main__':unittest.main()
