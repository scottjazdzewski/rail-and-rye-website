"""Read-only approved Sunday customer delivery and pre-off eligibility.
Existing production verification credential scope. Never exports customer bytes,
logs private content, changes R2, or constructs tickets."""
import hashlib,json,os,urllib.request
from datetime import datetime,timedelta
from zoneinfo import ZoneInfo
from daily_release import Storage
D="2026-12-13"
T={"belmont-park":15,"laurel-park":11,"mahoning-valley":10,"gulfstream-park":13,"woodbine":17,"oaklawn-park":15,"fair-grounds":11,"los-alamitos-race-course":13,"turfway-park":12}
tz=ZoneInfo("America/New_York")
now=datetime.now(tz)
assert now.date().isoformat()==D
s=Storage(False)
sha=lambda b:hashlib.sha256(b).hexdigest()
def get(k):
 b,m=s.get(k);return b,m,json.loads(b) if b else {}
def valid(b,m):
 return bool(b and m.get("customer_publish_approved")=="true" and m.get("content_sha256")==sha(b))
stage,sm,st=get("pick-tickets/staging/"+D+"/revision-0001.json")
print("SUNDAY_STAGE",json.dumps(dict(exists=bool(stage),sha256=sha(stage) if stage else None,stage_only=sm.get("stage_only")=="true",expected=sm.get("sha256")==sha(stage) if stage else False)),flush=True)
for t,n in T.items():
 suffix=D+"/"+t+".json"
 raw,m,q=get("racing-intelligence/product-tabs/pick-tickets/"+suffix)
 card,cm,c=get("projections/dashboard/"+suffix)
 final,fm,f=get("projections/qa/"+D+"/final-fields/"+t+".json")
 opened=False
 if q.get("sequences") and q.get("post_times_by_race"):
  try:
   opened=all(datetime.strptime(D+" "+q["post_times_by_race"][str(x["start_race"])],"%Y-%m-%d %I:%M %p ET").replace(tzinfo=tz)>now+timedelta(minutes=2) for x in q["sequences"])
  except (KeyError,ValueError,TypeError):pass
 row=dict(track=t,expected=n,count=len(q.get("sequences",[])),approved=valid(raw,m),parent_sha256=sha(raw) if raw else None,revision=q.get("revision"),status=q.get("status"),source_match=bool(card and q.get("source_input_sha256")==sha(card)),card_sha256=sha(card) if card else None,stage_bound=bool(stage and m.get("initial_stage_sha256")==sha(stage)),card_approved=cm.get("customer_publish_approved")=="true",card_status=c.get("projection_status"),final_fields_present=bool(final),all_pools_unstarted=opened)
 print("SUNDAY_PICK_READBACK",json.dumps(row,separators=(",",":")),flush=True)
for kind,field,n in [("longshot-radar","candidates",16),("target-list","targets",20)]:
 b,m,q=get("racing-intelligence/product-tabs/"+kind+"/"+D+".json")
 print("SUNDAY_EDITORIAL_READBACK",json.dumps(dict(kind=kind,approved=valid(b,m),count=len(q.get(field,[])),expected=n)),flush=True)
try:
 req=urllib.request.Request("https://railandryeracing.com/api/health?qa=20261213-revision",headers={"Cache-Control":"no-cache","User-Agent":"RailRyeReleaseQA/1"})
 with urllib.request.urlopen(req,timeout=15) as r: health=json.load(r)
 print("SUNDAY_HEALTH",json.dumps(dict(competitive=health.get("pick_competitive_review"),family=health.get("pick_family_review"),storage=health.get("storage"),database=health.get("database"))),flush=True)
except Exception as e:print("SUNDAY_HEALTH_UNAVAILABLE",type(e).__name__,flush=True)
