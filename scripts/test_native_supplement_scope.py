import json,unittest
from native_supplement_scope import ScopedStorage,primary_keys,keys,select_keys
DAY='2026-12-20'; SLUG='mahoning-valley'
class Memory:
    def __init__(self):self.data={};self.reads=self.writes=0
    def get(self,k):self.reads+=1;return self.data.get(k,(None,{}))
    def put(self,k,raw,meta):
        old=self.data.get(k)
        if old is not None and old!=(raw,meta):raise ValueError('Immutable conflict')
        self.data[k]=(raw,meta);self.writes+=1
def manifest(slug):
    return json.dumps(dict(scope='OWNER_TIMEFORM_NATIVE_CORE_V1',status='VERIFIED_STAGED',race_date=DAY,tracks=[dict(slug=slug)])).encode()
class ScopeTests(unittest.TestCase):
    def setUp(self):
        self.s=Memory();self.m,self.p=primary_keys(DAY)
        self.s.put(self.m,manifest('belmont-park'),{'customer_publish_approved':'true'})
        self.s.put(self.p,b'original pick',{})
    def read(self,k):
        raw,meta=self.s.get(k);return {'raw':raw,'meta':meta} if raw else None
    def test_supplement_and_retry(self):
        existing=dict(self.s.data)
        for _ in range(2):
            v=ScopedStorage(self.s,DAY,SLUG);v.put(self.m,manifest(SLUG),{'customer_publish_approved':'true'});v.put(self.p,b'new pick',{})
        self.assertEqual({k:self.s.data[k] for k in existing},existing)
        self.assertEqual(select_keys(self.read,DAY,SLUG),keys(DAY,SLUG))
        self.assertEqual(select_keys(self.read,DAY,'belmont-park'),primary_keys(DAY))
        with self.assertRaises(ValueError):v.put(self.p,b'other source',{})
    def test_overlap(self):
        with self.assertRaises(ValueError):ScopedStorage(self.s,DAY,'belmont-park')
    def test_without_original(self):
        with self.assertRaises(ValueError):ScopedStorage(Memory(),DAY,SLUG)
    def test_wrong_supplement(self):
        self.s.put(keys(DAY,SLUG)[0],manifest('other-track'),{'customer_publish_approved':'true'})
        with self.assertRaises(ValueError):select_keys(self.read,DAY,SLUG)
if __name__=='__main__':unittest.main()
