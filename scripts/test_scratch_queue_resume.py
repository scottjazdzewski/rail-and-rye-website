import unittest,json,hashlib
from scratch_queue import receipt_state
from pathlib import Path
from scratch_queue import select

class ResumeTest(unittest.TestCase):
    def setUp(self):
        self.m={'date':'2026-12-04','slug':'test-track','raw_sha256':'a'*64,'cipher_sha256':'b'*64,'path':'private-ingest/test.enc','notice_at':'2026-12-04T15:00:00Z'}
        self.objects={};self.reads=[]
    def get(self,key):
        self.reads.append(key);return self.objects.get(key)
    def save(self,kind,**fields):
        d,t,h=(self.m[k] for k in ('date','slug','raw_sha256'))
        data={'schema_version':1,'date':d,'slug':t,'packet_sha256':h,**fields}
        raw=json.dumps(data).encode()
        key='production/scratch-release/'+d+'/'+t+'/'+kind+'/'+h+'.json'
        self.objects[key]=(raw,{'customer_publish_approved':'true',('sha256' if kind.endswith('delivery-receipts') else 'content_sha256'):hashlib.sha256(raw).hexdigest()})
        return key
    def release(self):
        d,t=self.m['date'],self.m['slug'];suffix=d+'/'+t+'.json'
        return self.save('receipts',status='VERIFIED_SCRATCH_RELEASE',objects={k:'c'*64 for k in ['projections/dashboard/'+suffix,'projections/f4-ordered/'+suffix,'projections/qa/'+d+'/final-fields/'+t+'.json','race-day-pulse/same-state/'+suffix,'racing-intelligence/product-tabs/pick-tickets/'+suffix,'production/supplements/'+d+'/'+t+'/pick-menu.json']})
    def test_pending(self):
        self.assertEqual(receipt_state(self.m,self.get),'PENDING')
    def test_published_resume(self):
        self.release()
        self.assertEqual(receipt_state(self.m,self.get),'PUBLISHED')
        self.assertEqual(len(self.reads),2)
    def test_delivery_skips_work_after_exact_receipt_pair(self):
        key=self.release()
        self.save('delivery-receipts',status='VERIFIED_CUSTOMER_DELIVERY',release_receipt_sha256=hashlib.sha256(self.objects[key][0]).hexdigest())
        self.assertEqual(receipt_state(self.m,self.get),'DELIVERED')
        self.assertEqual(len(self.reads),2)
    def test_orphan_delivery_held(self):
        self.save('delivery-receipts',status='VERIFIED_CUSTOMER_DELIVERY',release_receipt_sha256='d'*64)
        with self.assertRaisesRegex(ValueError,'without publication'):receipt_state(self.m,self.get)
    def test_wrong_publication_hash_held(self):
        self.release()
        self.save('delivery-receipts',status='VERIFIED_CUSTOMER_DELIVERY',release_receipt_sha256='d'*64)
        with self.assertRaisesRegex(ValueError,'hash mismatch'):receipt_state(self.m,self.get)
    def test_expected_count_not_satisfied_by_old_publication(self):
        self.release()
        with self.assertRaisesRegex(ValueError,'withdrawal count'):receipt_state(self.m,self.get,9)
    def test_missing_objects_held(self):
        self.save('receipts',status='VERIFIED_SCRATCH_RELEASE',objects={})
        with self.assertRaises(ValueError):receipt_state(self.m,self.get)
    def test_tamper_held(self):
        k=self.release();raw,meta=self.objects[k];self.objects[k]=(raw+b' ',meta)
        with self.assertRaises(ValueError):receipt_state(self.m,self.get)
    def test_new_notice_not_suppressed(self):
        self.release()
        self.assertEqual(receipt_state(dict(self.m,raw_sha256='e'*64),self.get),'PENDING')
    def test_select_only_latest_revision(self):
        new=dict(self.m,raw_sha256='e'*64,notice_at='2026-12-04T15:05:00Z')
        self.assertEqual(select([(Path('old.json'),self.m),(Path('new.json'),new)],self.m['date']),[Path('new.json')])
    def test_core_receipt_never_completes_pick(self):
        self.m['release_lane']='SCRATCH_CORE_ONLY_V1'
        d,t=self.m['date'],self.m['slug'];suffix=d+'/'+t+'.json'
        k=self.save('core-receipts',status='VERIFIED_SCRATCH_CORE_RELEASE',scratches=3,objects={x:'c'*64 for x in ['projections/dashboard/'+suffix,'projections/f4-ordered/'+suffix,'projections/qa/'+d+'/final-fields/'+t+'.json','race-day-pulse/same-state/'+suffix]})
        self.assertEqual(receipt_state(self.m,self.get,3),'CORE_PUBLISHED')
        self.save('core-delivery-receipts',status='VERIFIED_CORE_CUSTOMER_DELIVERY',release_receipt_sha256=hashlib.sha256(self.objects[k][0]).hexdigest())
        self.assertEqual(receipt_state(self.m,self.get,3),'CORE_DELIVERED')
        full={k:v for k,v in self.m.items() if k!='release_lane'}
        self.assertEqual(receipt_state(full,self.get,3),'PENDING')
        with self.assertRaisesRegex(ValueError,'withdrawals'):receipt_state(self.m,self.get,4)
    def test_core_receipt_extra_pick_key_rejected(self):
        self.m['release_lane']='SCRATCH_CORE_ONLY_V1'
        self.save('core-receipts',status='VERIFIED_SCRATCH_CORE_RELEASE',objects={'racing-intelligence/product-tabs/pick-tickets/x.json':'c'*64})
        with self.assertRaisesRegex(ValueError,'scope|incomplete'):receipt_state(self.m,self.get)
if __name__=='__main__':unittest.main()
