import sys,types,unittest,json,hashlib,tempfile,datetime as dt,re
from pathlib import Path
def compact(x):return json.dumps(x,separators=(',',':'),ensure_ascii=False).encode()
def sha(x):return hashlib.sha256(x).hexdigest()
def need(x,m):
 if not x:raise ValueError(m)
m=types.ModuleType('daily_release');m.Storage=None;m.need=need;m.sha=sha;m.h64=lambda x:isinstance(x,str) and bool(re.fullmatch('[0-9a-f]{64}',x));m.compact=compact;m.open_sealed=lambda b,c,r,n:json.loads(b)
sys.modules['daily_release']=m
p=types.ModuleType('native_pick_reference');p.POLICY='OWNER_DEFAULT_MINIMUM_50_CENTS_V1';p.MODE='native_timeform_pick_reference_v1';p.validate_row=lambda *a,**k:None;sys.modules['native_pick_reference']=p
import competitive_native_pick as rx
class Storage:
 def __init__(self):self.data={};self.writes=0
 def get(self,k):return self.data.get(k,(None,{}))
 def put(self,k,b,m):self.data[k]=(b,m);self.writes+=1
 def put_recovery_manifest(self,k,b,m,old,om):
  assert self.get(k)==(old,om);self.put(k,b,m)
class Test(unittest.TestCase):
 def fixture(self):
  day='2026-12-22';due=day+'T08:00:00Z';src='a'*64;slug='sample-park';track='Sample Park'
  card=dict(races=[dict(race_number=i,post_time_et='12:15 PM ET',timeform_wagers='Pick 3 (1-3)',entries=[dict(program_number='1',win_probability_exact=60),dict(program_number='2',win_probability_exact=40)]) for i in (1,2,3)])
  cb=compact(card);row=dict(name='Pick 3',races=[1,2,3],unit_cents=50,unit_basis='PRINTED_EXPLICIT',minimum_total_cents=50,minimum_verified=False,ticket=dict(legs=[dict(race=i,programs=['1'],coverage='.6') for i in (1,2,3)],combinations=1,cost_cents=50,projected_hit_rate='.216'),play_status='CONDITIONAL',printed_span='Pick 3 (1-3)')
  packet=dict(date=day,release_at=due,source_sha256=src,policy=p.POLICY,edition=rx.EDITION,tracks=[dict(slug=slug,track=track,source_card_sha256=sha(cb),rows=[row])])
  st=Storage();key='pick-tickets/native-reference-stage/'+day+'.json';old=compact(packet)
  st.put(key,old,dict(sha256=sha(old),stage_only='true',customer_publish_approved='false',release_at=due,source_sha256=src,reference_policy=p.POLICY,edition=rx.EDITION))
  st.put('projections/qa/'+day+'/staged-release.json',compact(dict(scope='OWNER_TIMEFORM_NATIVE_CORE_V1',status='VERIFIED_STAGED',race_date=day,release_at=due,source_sha256=src,tracks=[dict(slug=slug,name=track,dashboard_sha256=sha(cb))])),dict(customer_publish_approved='true',release_at=due))
  st.put('projections/dashboard/'+day+'/'+slug+'.json',cb,dict(customer_publish_approved='true',release_at=due))
  row['play_status']='PASS';new=compact(packet);control=dict(date=day,release_at=due,source_sha256=src,mode=p.MODE,release_scope=p.POLICY,schema_version=1,reference=dict(edition=rx.EDITION,cipher_sha256=sha(new),raw_sha256=sha(new),tracks=1,tickets=1,prior_raw_sha256=sha(old)))
  return st,control,new,key
 def test_next_day_restage_and_outside_window(self):
  for now,ok in [('2026-12-21T19:00:00+00:00',True),('2026-12-20T19:00:00+00:00',False),('2026-12-22T17:16:00+00:00',False),('2026-12-23T00:00:00+00:00',False)]:
   st,c,b,key=self.fixture()
   with tempfile.TemporaryDirectory() as tmp:
    Path(tmp,'native-pick-competitive-revision.enc.txt').write_bytes(b)
    if ok:
     rx.run(c,st,dt.datetime.fromisoformat(now),source_dir=tmp);self.assertEqual(st.get(key)[0],b)
    else:
     count=st.writes
     with self.assertRaises(ValueError):rx.run(c,st,dt.datetime.fromisoformat(now),source_dir=tmp)
     self.assertEqual(st.writes,count)
if __name__=='__main__':unittest.main()
