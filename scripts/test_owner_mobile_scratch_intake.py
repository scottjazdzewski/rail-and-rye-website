import datetime as dt, io, tempfile, unittest
from pathlib import Path
from owner_mobile_scratch_intake import *

class Missing(Exception):
    def __init__(self,code): self.response={"Error":{"Code":code}}
class Store:
    def __init__(self): self.objects={};self.writes=0
    def head_object(self, Bucket, Key):
        if Key not in self.objects: raise Missing("404")
        data,md=self.objects[Key];return {"ContentLength":len(data),"Metadata":md}
    def get_object(self, Bucket, Key): return {"Body":io.BytesIO(self.objects[Key][0])}
    def put_object(self,Bucket,Key,Body,Metadata,IfNoneMatch):
        assert Bucket=="rail-and-rye-private-cards" and Key.startswith(ROOT+"pending/") and IfNoneMatch=="*"
        if Key in self.objects: raise Missing("412")
        self.writes+=1;self.objects[Key]=(Body,Metadata)

class Test(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory();self.root=Path(self.tmp.name)
        self.pk=private("unit-test-only-not-a-live-secret")
        self.now=dt.datetime(2026,12,29,16,tzinfo=dt.timezone.utc)
        self.req={"schema":SCHEMA,"date":"2026-12-29","request_id":"1"*32,"requested_at":self.now.isoformat(),"files":[]}
        self.raw=b"\x89PNG\r\n\x1a\n"+b"test-notice"
        self.p=self.root/"payloads"/self.req["request_id"]/"001.enc"
        self.p.parent.mkdir(parents=True)
        b=seal(self.pk.public_key(),self.req,1,"notice.png",self.raw)
        self.p.write_bytes(b);self.req["files"]=[{"cipher_sha256":sha(b)}]
    def tearDown(self): self.tmp.cleanup()
    def test_roundtrip_and_idempotence(self):
        (m,r),=unpack(self.req,self.root,self.pk,self.now)
        self.assertEqual(r,self.raw)
        s=Store();self.assertEqual(enqueue(s,m,r,self.now),"QUEUED_FOR_DESKTOP")
        self.assertEqual(enqueue(s,m,r,self.now),"QUEUED_FOR_DESKTOP");self.assertEqual(s.writes,1)
        s.objects[ROOT+"received/"+m["sha256"]]=s.objects.pop(ROOT+"pending/"+m["sha256"])
        self.assertEqual(enqueue(s,m,r,self.now),"RECEIVED_BY_DESKTOP");self.assertEqual(s.writes,1)
    def test_tamper(self):
        b=self.p.read_bytes();self.p.write_bytes(b[:-1]+bytes([b[-1]^1]))
        with self.assertRaises(ValueError): unpack(self.req,self.root,self.pk,self.now)
        self.req["files"][0]["cipher_sha256"]=sha(self.p.read_bytes())
        with self.assertRaises(Exception): unpack(self.req,self.root,self.pk,self.now)
    def test_expired(self):
        with self.assertRaises(ValueError): unpack(self.req,self.root,self.pk,self.now+dt.timedelta(minutes=31))
    def test_wrong_date(self):
        self.req["date"]="2026-12-28"
        with self.assertRaises(ValueError): unpack(self.req,self.root,self.pk,self.now)
    def test_bad_filename(self):
        with self.assertRaises(ValueError): valid_file("../notice.png",self.raw)
    def test_duplicate_batch(self):
        self.req["files"].append({})
        b=seal(self.pk.public_key(),self.req,2,"renamed.png",self.raw)
        self.p.with_name("002.enc").write_bytes(b)
        self.req["files"][1]={"cipher_sha256":sha(b)}
        with self.assertRaises(ValueError): unpack(self.req,self.root,self.pk,self.now)

if __name__=="__main__": unittest.main()
