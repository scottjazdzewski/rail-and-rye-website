import base64
import hashlib
import json
import unittest
import zlib
from datetime import datetime, timezone, timedelta
from cryptography.hazmat.primitives import serialization, hashes
from cryptography.hazmat.primitives.asymmetric import rsa, padding
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
import recover_current_parent as p

class Storage:
    def __init__(self, date, tracks):
        self.reads=[]
        self.data={}
        for t in tracks:
            for k in ("racing-intelligence/product-tabs/pick-tickets/"+date+"/"+t+".json","projections/dashboard/"+date+"/"+t+".json"):
                raw=json.dumps({"track":t,"date":date}).encode()
                self.data[k]=(raw,{"customer_publish_approved":"true","sha256":hashlib.sha256(raw).hexdigest()})
        for k in ("pick-tickets/staging/"+date+"/revision-0001.json","projections/qa/"+date+"/staged-release.json"):
            self.data[k]=(b'{}',{})
    def get(self,k):
        self.reads.append(k)
        return self.data.get(k,(None,{}))

class RecoveryTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.key=rsa.generate_private_key(public_exponent=65537,key_size=3072)
        cls.pub=base64.b64encode(cls.key.public_key().public_bytes(serialization.Encoding.DER,serialization.PublicFormat.SubjectPublicKeyInfo)).decode()
        cls.now=datetime(2029,5,8,14,0,tzinfo=timezone.utc)
    def request(self,**kwargs):
        return json.dumps(dict(schema=p.SCHEMA,request_id="a"*32,date="2029-05-08",tracks=["test-track"],public_key=self.pub,requested_at="2029-05-08T14:00:00Z",**kwargs)).encode()
    def q(self,**kwargs):
        v=json.loads(self.request())
        v.update(kwargs)
        return json.dumps(v).encode()
    def test_single_and_multi_other_dates(self):
        for now,tracks in [(self.now,["test-track"]),(datetime(2030,1,1,15,0,tzinfo=timezone.utc),["test-track","test-canada","other-track"])]:
            date=now.date().isoformat()
            q,pub=p.parse_request(self.q(date=date,tracks=tracks,requested_at=now.isoformat().replace("+00:00","Z")),now)
            st=Storage(date,tracks)
            r=p.collect(st,date,tracks)
            self.assertEqual(len(r),len(tracks)*2+2)
            self.assertEqual(len(st.reads),len(tracks)*6+2)
            sealed=p.seal(r,date,pub,"123","abc",now)
            self.assertEqual(sealed[:4],b"RRP1")
            key=self.key.decrypt(sealed[4:388],padding.OAEP(mgf=padding.MGF1(algorithm=hashes.SHA256()),algorithm=hashes.SHA256(),label=None))
            data=json.loads(zlib.decompress(AESGCM(key).decrypt(sealed[388:400],sealed[400:],b"RR_CURRENT_PARENT_V1")))
            self.assertEqual(data["objects"],r)
            self.assertEqual(data["date"],date)
    def test_date_scope(self):
        for v in ("2029-05-07","2029-05-09"):
            with self.assertRaises(ValueError):p.parse_request(self.q(date=v),self.now)
    def test_clock(self):
        for v in ("2029-05-08T13:29:00Z","2029-05-08T14:02:00Z"):
            with self.assertRaises(ValueError):p.parse_request(self.q(requested_at=v),self.now)
    def test_scope(self):
        for t in ([],["../oops"],["same","same"],["x"]*21,["A"],"test-track"):
            with self.assertRaises(ValueError):p.parse_request(self.q(tracks=t),self.now)
    def test_schema(self):
        with self.assertRaises(ValueError):p.parse_request(self.q(extra="not allowed"),self.now)
        with self.assertRaises(ValueError):p.parse_request(self.request().replace(b'"schema":',b'"schema":"duplicate","schema":'),self.now)
    def test_invalid_key(self):
        with self.assertRaises(ValueError):p.parse_request(self.q(public_key="bad"),self.now)
    def test_missing_or_unapproved(self):
        for mutation in ("missing","unapproved","bad-hash"):
            st=Storage("2029-05-08",["test-track"])
            k=next(iter(st.data))
            raw,meta=st.data[k]
            if mutation=="missing":del st.data[k]
            elif mutation=="unapproved":meta["customer_publish_approved"]="false"
            else:meta["sha256"]="0"*64
            with self.assertRaises(ValueError):p.collect(st,"2029-05-08",["test-track"])
    def test_authorization(self):
        ev={"sender":{"login":p.OWNER},"ref":"refs/heads/main","after":"a","before":"b"}
        p.authorize(ev,p.OWNER,p.REPO,"refs/heads/main","a",[p.REQUEST],"b")
        for actor,repo,ref,changed,parent in (("other",p.REPO,"refs/heads/main",[p.REQUEST],"b"),(p.OWNER,"fork","refs/heads/main",[p.REQUEST],"b"),(p.OWNER,p.REPO,"refs/heads/other",[p.REQUEST],"b"),(p.OWNER,p.REPO,"refs/heads/main",[p.REQUEST,"scripts/other.py"],"b"),(p.OWNER,p.REPO,"refs/heads/main",[p.REQUEST],"c")):
            with self.assertRaises(ValueError):p.authorize(ev,actor,repo,ref,"a",changed,parent)
        with self.assertRaises(ValueError):p.authorize({**ev,"sender":{"login":"other"}},p.OWNER,p.REPO,"refs/heads/main","a",[p.REQUEST],"b")

if __name__=="__main__":
    unittest.main()
