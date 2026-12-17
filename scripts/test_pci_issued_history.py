import copy,json,unittest
from pci_card_overlay import compact,sha,overlay
from pci_issued_history import issued_track
class IssuedHistory(unittest.TestCase):
    def setUp(self):
        self.date='2026-12-17';self.slug='example-track';self.src='a'*64
        card={'race_date':self.date,'track_name':'Example Track','projection_status':'prescratch','model_receipts':{'tri_sha256':'b'*64,'f4_sha256':'c'*64},'races':[{'race_number':1,'entries':[{'program_number':'1','horse_name':'Horse One'}]}]}
        raw=compact(card);rated=copy.deepcopy(card);rated['races'][0]['entries'][0]['prediction_confidence']='H'
        self.track={'date':self.date,'slug':self.slug,'track':'Example Track','source_sha256':self.src,'rules_sha256':'d'*64,'morning_card_sha256':sha(raw),'tri_sha256':'b'*64,'f4_sha256':'c'*64,'checkpoint_sha256':'e'*64,'rated_card_sha256':sha(compact(rated)),'rows':[[1,'1','Horse One','H']]}
        self.bundle={'schema_version':1,'date':self.date,'source_sha256':self.src,'rules_sha256':'d'*64,'archive_sha256':'1'*64,'index_sha256':'2'*64,'ledger_sha256':'3'*64,'tracks':{self.slug:self.track}}
        self.manifest={'date':self.date,'source_sha256':self.src,'tracks':1,'runners':1,'raw_sha256':'4'*64,'cipher_sha256':'5'*64}
        self.morning={'raw':raw.decode()};due=self.date+'T08:00:00Z';stage={'schema_version':1,'status':'VERIFIED_STAGED','race_date':self.date,'source_sha256':self.src,'release_at':due,'tracks':[{'slug':self.slug,'name':'Example Track','dashboard_sha256':sha(raw)}]}
        _,pr=overlay(raw,self.track,morning=True)
        r={'schema_version':1,'status':'VERIFIED_PCI_DISPLAY_REVISION','date':self.date,'slug':self.slug,'ledger_sha256':'3'*64,'rules_sha256':'d'*64,'checkpoint_sha256':'e'*64,'tri_sha256':'b'*64,'f4_sha256':'c'*64,**pr};rb=compact(r)
        self.key='production/pci/'+self.date+'/'+self.slug+'/'+pr['rated_sha256']+'.json';self.objects={'projections/qa/'+self.date+'/staged-release.json':{'raw':compact(stage).decode(),'meta':{'customer_publish_approved':'true','release_at':due}},self.key:{'raw':rb.decode(),'meta':{'customer_publish_approved':'true','sha256':sha(rb)}}}
        self.calls=0
    def recover(self,current=None):
        def unseal(*args):self.calls+=1;return self.bundle
        return issued_track(self.date,self.slug,unseal,self.objects.get,self.morning,lambda day:[('f'*40,self.manifest,lambda:b'fixture')],lambda *args:(current if current is not None else {'tracks':{}},{'raw_sha256':'6'*64}))
    def test_current_no_history_or_stage(self):
        self.objects.clear();self.assertEqual(self.recover(self.bundle),self.track);self.assertEqual(self.calls,0)
    def test_exact_issued_history(self):self.assertEqual(self.recover(),self.track);self.assertEqual(self.calls,1)
    def test_missing_approval(self):
        self.objects[self.key]['meta']['customer_publish_approved']='false'
        with self.assertRaisesRegex(ValueError,'no matching approved'):self.recover()
    def test_wrong_ledger_receipt(self):
        self.bundle['ledger_sha256']='9'*64
        with self.assertRaisesRegex(ValueError,'no matching approved'):self.recover()
    def test_wrong_morning(self):
        self.morning['raw']+=' '
        with self.assertRaisesRegex(ValueError,'immutable issued morning'):self.recover()
    def test_wrong_source(self):
        self.manifest['source_sha256']='7'*64
        with self.assertRaisesRegex(ValueError,'No exact previously approved'):self.recover()
        self.assertEqual(self.calls,0)
if __name__=='__main__':unittest.main()
