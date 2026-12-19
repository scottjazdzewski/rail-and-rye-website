"""Native immutable intake, exact object receipt scope; legacy queue tests stay intact."""
import hashlib,json,unittest
from scratch_queue import completion_gaps,receipt_state
from scratch_release_inventory import release_object_keys,NATIVE_LANE
class Native(unittest.TestCase):
 def test_intake_and_receipts(self):
  d='2026-12-20';t='gulfstream-park';h='a'*64
  m={'date':d,'slug':t,'raw_sha256':h,'notice_at':d+'T15:00:00Z','release_lane':NATIVE_LANE,'notice_sha256':'b'*64,'minimum_scratches':15}
  self.assertEqual(completion_gaps(d,[m],None),[])
  self.assertEqual(completion_gaps(d,[m,{'slug':'legacy'}],None),['EXPECTED_INTAKE_LEDGER'])
  receipt={'schema_version':1,'status':'VERIFIED_SCRATCH_RELEASE','date':d,'slug':t,'packet_sha256':h,'notice_sha256':'b'*64,'scratches':15,'results':{'native_pick_revision':True},'objects':{k:'c'*64 for k in release_object_keys(d,t,True)}}
  def get(k):
   if '/delivery-receipts/' in k:return None
   raw=json.dumps(receipt).encode();return raw,{'content_sha256':hashlib.sha256(raw).hexdigest(),'customer_publish_approved':'true'}
  self.assertEqual(receipt_state(m,get),'PUBLISHED')
  receipt['objects']={k:'c'*64 for k in release_object_keys(d,t,False)}
  with self.assertRaises(ValueError):receipt_state(m,get)
  receipt['objects']={k:'c'*64 for k in release_object_keys(d,t,True)};receipt['scratches']=14
  with self.assertRaises(ValueError):receipt_state(m,get)
if __name__=='__main__':unittest.main()
