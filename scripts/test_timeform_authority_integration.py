"""Synthetic future-date admission integration: immutable source + actual roster verifier.
Not an official notice, independent production approval or customer release.
"""
import json,unittest
from timeform_authority import KIND,digest,validate,pci_pin
from verify_owner_timeform_roster import derive,verify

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
if __name__=='__main__':unittest.main()
