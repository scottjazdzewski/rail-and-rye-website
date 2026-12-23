import json,hashlib,tempfile,unittest
from pathlib import Path
import recover_current_parent as r
D='2026-12-23'; SRC='a'*64
def raw(x):return json.dumps(x,separators=(',',':'),ensure_ascii=False,allow_nan=False).encode()
def h(x):return hashlib.sha256(x).hexdigest()
class S:
 def __init__(self):self.rows={}
 def get(self,k):return self.rows.get(k,(None,{}))
 def put(self,k,doc,**meta):self.rows[k]=(raw(doc),meta)
class Readback(unittest.TestCase):
 def setUp(self):
  self.tmp=tempfile.TemporaryDirectory();self.root=Path(self.tmp.name);self.store=S();self.pci={}
  self.make('parx-racing',False);self.make('mahoning-valley',True)
 def tearDown(self):self.tmp.cleanup()
 def make(self,slug,supp):
  path=self.root/'native-supplement'/D/slug if supp else self.root/D.replace('-','');path.mkdir(parents=True)
  name=slug;tri='{"status":"PASS"}';f4='{"status":"PASS","scratch_state":"PRESCRATCH"}'
  card=dict(race_date=D,track_name=name,projection_status='prescratch',model_receipts={'tri_sha256':h(tri.encode()),'f4_sha256':h(f4.encode())})
  packet=dict(card=card,original_pdf_sha256='b'*64,scoring_pdf_sha256='c'*64,conditional_roster=[],tri_receipt_raw=tri,f4_receipt_raw=f4)
  b=raw(packet);ch=h(raw(card));due=D+'T08:00:00Z'
  row=dict(name=name,slug=slug,original_pdf_sha256='b'*64,cipher_sha256=h(b),raw_sha256=h(b))
  (path/'manifest.json').write_bytes(raw(dict(date=D,source_sha256=SRC,release_at=due,tracks=[row])));(path/(slug+'.txt')).write_bytes(b)
  suffix='/'+slug if supp else ''
  self.store.put('projections/qa/'+D+('/supplements/'+slug if supp else '')+'/staged-release.json',dict(status='VERIFIED_STAGED',scope='OWNER_TIMEFORM_NATIVE_CORE_V1',race_date=D,source_sha256=SRC,release_at=due,tracks=[dict(name=name,slug=slug,dashboard_sha256=ch)]),customer_publish_approved='true',release_at=due)
  pick=dict(edition='OWNER_TIMEFORM_COMPETITIVE_PICK_V2',policy='OWNER_DEFAULT_MINIMUM_50_CENTS_V1',date=D,source_sha256=SRC,release_at=due,tracks=[dict(track=name,slug=slug,source_card_sha256=ch)])
  self.store.put('pick-tickets/native-reference-stage/'+D+suffix+'.json',pick,customer_publish_approved='false',stage_only='true',sha256=h(raw(pick)))
  self.store.put('race-day-pulse/prescratch/'+D+'/'+slug+'.json',card,original_source_sha256=ch)
  self.store.put('projections/qa/'+D+'/conditional-roster/'+slug+'.json',dict(race_date=D,track=name,original_pdf_sha256='b'*64,scoring_pdf_sha256='c'*64,conditional_roster=[]),customer_publish_approved='true',source_sha256=SRC)
  self.pci[path]=(dict(tracks={slug:dict(morning_card_sha256=ch,tri_sha256=card['model_receipts']['tri_sha256'],f4_sha256=card['model_receipts']['f4_sha256'])},ledger_sha256='d'*64,rules_sha256='e'*64),dict(source_sha256=SRC))
 def collect(self):
  def opener(b,c,p,limit):assert h(b)==c==p;return json.loads(b)
  return r.collect_native_scratch_parents(self.store,D,['parx-racing','mahoning-valley'],self.root,opener,lambda d,o,folder:self.pci[folder])
 def test_tracks(self):
  x=self.collect();self.assertEqual(set(x),{'parx-racing','mahoning-valley'});self.assertEqual(x['parx-racing']['packet']['original_pdf_sha256'],'b'*64)
 def test_wrong_pulse(self):
  k='race-day-pulse/prescratch/'+D+'/parx-racing.json';b,m=self.store.rows[k];self.store.rows[k]=(b,{**m,'original_source_sha256':'0'*64})
  with self.assertRaisesRegex(ValueError,'Original pulse source mismatch'):self.collect()
 def test_wrong_pci(self):
  p=self.root/'native-supplement'/D/'mahoning-valley';self.pci[p][0]['tracks']['mahoning-valley']['f4_sha256']='0'*64
  with self.assertRaisesRegex(ValueError,'Issued PCI parent mismatch'):self.collect()
if __name__=='__main__':unittest.main()
