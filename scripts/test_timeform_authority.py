import copy,json,unittest
from timeform_authority import KIND,digest,validate,pci_pin
class Tests(unittest.TestCase):
 def setUp(self):
  self.m={'race_date':'2026-12-17','track_name':'Charles Town'};self.c={'race_date':'2026-12-17','track':'Charles Town','original_pdf_sha256':'a'*64,'conditional_roster':[]};self.n={'race_date':'2026-12-17','track':'Charles Town','notice_image_sha256':'b'*64,'latest_notice_received_at':'2026-12-17T11:20:00-05:00','observed_at':'2026-12-17T11:20:00-05:00','owner_notice_as_of':True,'draw_ins':[{'race':1,'program':'11','horse':'Test'}]};self.mr=json.dumps(self.m);self.cr=json.dumps(self.c);self.a={'kind':KIND,'date':'2026-12-17','track':'Charles Town','source_pdf_sha256':'a'*64,'notice_image_sha256':'b'*64,'received_at':self.n['observed_at'],'morning_sha256':digest(self.mr),'conditional_sha256':digest(self.cr)}
 def test_new_date(self):self.assertEqual(validate(self.mr,self.cr,self.n,self.a),('a'*64,'b'*64,self.n['observed_at']))
 def test_missing_pin(self):
  with self.assertRaises(ValueError):validate(self.mr,self.cr,self.n,None)
 def test_altered_parent(self):
  with self.assertRaises(ValueError):validate(self.mr+' ',self.cr,self.n,self.a)
 def test_altered_ledger(self):
  with self.assertRaises(ValueError):validate(self.mr,self.cr+' ',self.n,self.a)
 def test_wrong_source(self):
  with self.assertRaises(ValueError):validate(self.mr,self.cr,self.n,dict(self.a,source_pdf_sha256='c'*64))
 def test_wrong_notice(self):
  with self.assertRaises(ValueError):validate(self.mr,self.cr,self.n,dict(self.a,notice_image_sha256='c'*64))
 def test_wrong_track(self):
  with self.assertRaises(ValueError):validate(self.mr,self.cr,self.n,dict(self.a,track='Turfway Park'))
 def test_stale_date(self):
  n=dict(self.n,latest_notice_received_at='2026-12-16T11:20:00-05:00',observed_at='2026-12-16T11:20:00-05:00')
  with self.assertRaises(ValueError):validate(self.mr,self.cr,n,dict(self.a,received_at=n['observed_at']))
 def test_pci(self):
  raw='test receipt';h=digest(raw);ev={'kind':'OWNER_TIMEFORM_ORDERED_AE_V1','source_pdf_sha256':'a'*64,'notice_image_sha256':'b'*64,'received_at':self.n['observed_at']};p={'date':'2026-12-17','track':'Charles Town','slug':'charles-town','notice':self.n,'proof':{'roster_derivation':ev,'ssre':{'exact_source_derived_roster':True,'exact_official_roster':False}}};a={'owner_timeform_roster_authority':self.a,'reserve_pci_receipt_sha256':h,'reserve_pci_authority':{'date':p['date'],'slug':p['slug'],'receipt_sha256':h,'draw_count':1,'notice_image_sha256':'b'*64}};self.assertEqual(pci_pin(p,a,raw),(h,1))
  for field,val in [('draw_count',2),('receipt_sha256','c'*64),('notice_image_sha256','c'*64),('date','2026-12-16')]:
   bad=copy.deepcopy(a);bad['reserve_pci_authority'][field]=val
   with self.assertRaises(ValueError):pci_pin(p,bad,raw)
  with self.assertRaises(ValueError):pci_pin(p,{},raw)
if __name__=='__main__':unittest.main()
