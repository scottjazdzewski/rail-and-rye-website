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
 def test_explicit_verified_monotone_completion(self):
  from pathlib import Path
  from scratch_queue import complete_partial
  d='2026-12-26';slug='turf-paradise';stamp=d+'T21:13:23.362Z'
  b={'date':d,'slug':slug,'notice_at':stamp,'release_lane':NATIVE_LANE,'notice_sha256':'b'*64,'minimum_scratches':1,'cipher_sha256':'d'*64,'path':'private-ingest/a.enc'}
  old=b|{'raw_sha256':'a'*64}
  new=b|{'raw_sha256':'c'*64,'minimum_scratches':3,'completes_partial_raw_sha256':'a'*64,'notice_at':d+'T21:13:23.362000+00:00'}
  records=[(Path('old.json'),old),(Path('new.json'),new)]
  r={'schema_version':1,'status':'VERIFIED_SCRATCH_RELEASE','date':d,'slug':slug,'packet_sha256':'a'*64,'notice_sha256':'b'*64,'scratches':1,'results':{'native_pick_revision':True},'objects':{k:'c'*64 for k in release_object_keys(d,slug,True)}}
  raw=json.dumps(r).encode();digest=hashlib.sha256(raw).hexdigest()
  delivery=json.dumps({'schema_version':1,'status':'VERIFIED_CUSTOMER_DELIVERY','date':d,'slug':slug,'packet_sha256':'a'*64,'release_receipt_sha256':digest}).encode()
  def get(k):
   if '/delivery-receipts/' in k:return delivery,{'sha256':hashlib.sha256(delivery).hexdigest(),'customer_publish_approved':'true'}
   return raw,{'content_sha256':digest,'customer_publish_approved':'true'}
  scratches=[{'race':7,'program':'5','horse':'Cozmic Brownie'},{'race':2,'program':'4','horse':'Majestic Lace'},{'race':4,'program':'9','horse':'Treasured Means'}]
  def packet(m):
   return {'native_pick_revision':{'original_stage_sha256':'e'*64},'notice':{'scratches':scratches[:m['minimum_scratches']]}}
  pin=lambda *_:'e'*64
  resolve=lambda c:complete_partial(c,get,packet,pin)
  held=[];self.assertEqual(select(records,d,held,pin,complete=resolve),[Path('new.json')]);self.assertEqual(held,[])
  held=[];self.assertEqual(select(records,d,held,pin,complete=lambda c:complete_partial(c,lambda k:None,packet,pin)),[]);self.assertEqual(held,[slug])
  held=[];self.assertEqual(select(records+[(Path('conflict.json'),new|{'raw_sha256':'f'*64})],d,held,pin,complete=resolve),[]);self.assertEqual(held,[slug])
  def wrong(m):
   v=packet(m)
   if m is new:v['notice']['scratches']=scratches[1:]+[{'race':7,'program':'5','horse':'Other'}]
   return v
  self.assertIsNone(complete_partial(records,get,wrong,pin))
 def test_legacy_sealed_parent_recovery(self):
  import base64,zlib,tempfile,os
  from pathlib import Path
  from scratch_queue import sealed_packet_pin
  d='2026-12-22';slug='parx-racing';stamp=d+'T15:00:00Z';notice='a'*64
  with tempfile.TemporaryDirectory() as tmp:
   here=os.getcwd()
   try:
    os.chdir(tmp);Path('private-ingest').mkdir()
    def make(i,parent):
     p={'date':d,'slug':slug,'notice':{'race_date':d,'latest_notice_received_at':stamp,'notice_image_sha256':notice,'scratches':[1]},'proof':{'race_date':d,'latest_notice_sha256':notice},'native_pick_revision':{'original_stage_sha256':parent},'revision':i}
     raw=json.dumps(p).encode();enc=base64.b64encode(zlib.compress(raw));path=f'private-ingest/{i}.enc';Path(path).write_bytes(enc)
     return {'date':d,'slug':slug,'notice_at':stamp,'notice_sha256':notice,'minimum_scratches':1,'release_lane':NATIVE_LANE,'path':path,'raw_sha256':hashlib.sha256(raw).hexdigest(),'cipher_sha256':hashlib.sha256(enc).hexdigest()}
    pin=lambda m:sealed_packet_pin(m,lambda b:b)
    old,new=make(1,'b'*64),make(2,'c'*64);records=[(Path('old.json'),old),(Path('new.json'),new)]
    held=[];self.assertEqual(select(records,d,held,lambda *_:'c'*64,pin),[Path('new.json')]);self.assertEqual(held,[])
    held=[];self.assertEqual(select(records,d,held,lambda *_:'d'*64,pin),[]);self.assertEqual(held,[slug])
    held=[];self.assertEqual(select(records+[(Path('tie.json'),make(3,'c'*64))],d,held,lambda *_:'c'*64,pin),[]);self.assertEqual(held,[slug])
    for m in (new|{'cipher_sha256':'f'*64},new|{'original_stage_sha256':'f'*64},new|{'notice_sha256':'f'*64}):
     with self.assertRaises(ValueError):pin(m)
   finally:os.chdir(here)
if __name__=='__main__':unittest.main()

