"""Native immutable intake, exact object receipt scope; legacy queue tests stay intact."""
import hashlib,json,unittest
from scratch_queue import completion_gaps,receipt_state,select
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
 def test_same_notice_rebase_only_exact_live_parent(self):
  from pathlib import Path
  d='2026-12-22';b={'date':d,'slug':'parx-racing','notice_at':d+'T15:00:00Z','release_lane':NATIVE_LANE,'notice_sha256':'b'*64,'minimum_scratches':3,'cipher_sha256':'d'*64,'path':'private-ingest/a.enc'}
  old=b|{'raw_sha256':'a'*64};new=b|{'raw_sha256':'c'*64,'original_stage_sha256':'e'*64}
  records=[(Path('old.json'),old),(Path('new.json'),new)]
  held=[];self.assertEqual(select(records,d,held,lambda *_:'e'*64),[Path('new.json')]);self.assertEqual(held,[])
  held=[];self.assertEqual(select(records,d,held,lambda *_:'f'*64),[]);self.assertEqual(held,['parx-racing'])
  held=[];self.assertEqual(select([records[0],(Path('new.json'),new|{'notice_sha256':'f'*64})],d,held,lambda *_:'e'*64),[]);self.assertEqual(held,['parx-racing'])
  held=[];self.assertEqual(select(records+[(Path('conflict.json'),new|{'raw_sha256':'f'*64})],d,held,lambda *_:'e'*64),[]);self.assertEqual(held,['parx-racing'])
  later=new|{'notice_at':d+'T16:00:00Z','raw_sha256':'9'*64}
  held=[];self.assertEqual(select(records+[(Path('later.json'),later)],d,held,lambda *_:'e'*64),[Path('later.json')]);self.assertEqual(held,[])
if __name__=='__main__':unittest.main()
