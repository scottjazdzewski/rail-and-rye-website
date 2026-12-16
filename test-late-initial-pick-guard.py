"""Exercise the exact late-initial guard without credentials or network access."""
import ast,datetime as d,hashlib,re
from pathlib import Path
from zoneinfo import ZoneInfo
s=ast.parse(Path('scripts/daily_release.py').read_text())
nodes=[n for n in s.body if isinstance(n,ast.FunctionDef) and n.name in ('need','h64','late_pick_guard')]
ns=dict(datetime=d.datetime,date=d.date,timedelta=d.timedelta,ZoneInfo=ZoneInfo,re=re,sha=lambda b:hashlib.sha256(b).hexdigest(),LATE_INITIAL_PICK_MODE='late_initial_pick_only')
exec(compile(ast.Module(body=nodes,type_ignores=[]),'late guard','exec'),ns)
class Store:
 def __init__(self):self.objects={}
 def get(self,k):return self.objects.get(k,(None,{}))
D='2028-02-29';due=D+'T08:00:00Z';b=b'canonical synthetic';m=b'manifest synthetic';key='projections/dashboard/'+D+'/test.json';mk='projections/qa/'+D+'/staged-release.json';qk='projections/qa/'+D+'/final-fields/test.json';pk='racing-intelligence/product-tabs/pick-tickets/'+D+'/test.json';md={'customer_publish_approved':'true','release_at':due};sha=ns['sha'];batch={'date':D,'release_at':due,'initial_release_mode':'late_initial_pick_only','tracks':[{'card':{'post_times_by_race':{'1':'1:00 PM ET'}},'canonical_source':{'key':key,'sha256':sha(b)}}]};guard=ns['late_pick_guard'];now=d.datetime.fromisoformat(D+'T10:00:00+00:00');st=Store();st.objects={mk:(m,md),key:(b,md)};guard(st,batch,now,sha(m));checks=1
for k,v in [(mk,(b'changed',md)),(key,(b'changed',md)),(qk,(b'new scratch',{})),(pk,(b'issued',{})),(key,(b,{'customer_publish_approved':'false','release_at':due}))]:
 old=st.objects.copy();st.objects[k]=v
 try:guard(st,batch,now,sha(m));raise AssertionError('accepted changed source')
 except ValueError:checks+=1
 st.objects=old
for clock in [d.datetime.fromisoformat(D+'T07:59:00+00:00'),d.datetime.fromisoformat(D+'T17:59:00+00:00'),d.datetime.fromisoformat('2028-03-01T10:00:00+00:00')]:
 try:guard(st,batch,clock,sha(m));raise AssertionError('accepted unsafe date')
 except ValueError:checks+=1
print(checks,'actual Python late stage guard checks PASS, no writes')
