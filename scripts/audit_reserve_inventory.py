import json,os
from daily_release import Storage
from pick_private_score_bridge import BUCKET,REPO
from verify_reserve_roster import inventory
assert os.environ['GITHUB_REPOSITORY']==REPO
s=Storage(False).client
def get(k):return json.loads(s.get_object(Bucket=BUCKET,Key=k)['Body'].read())
D='2026-12-10'
m=get('projections/qa/'+D+'/staged-release.json')
# Stored stage inventory is the canonical track list; no object scans.
stage=get('pick-tickets/staging/'+D+'/revision-0001.json')
total=0;count=0
for tr in stage['tracks']:
 T=tr['canonical_source']['key'].split('/')[-1][:-5]
 c=get('race-day-pulse/prescratch/'+D+'/'+T+'.json')
 cr=get('projections/qa/'+D+'/conditional-roster/'+T+'.json')
 rows,res=inventory(c,cr);n=sum(map(len,res.values()));total+=n;count+=len(res)
 if n:print('TOMORROW_RESERVE_INVENTORY',T,len(res),n)
assert total==27
print('TOMORROW_RESERVE_TOTAL',len(stage['tracks']),count,total)
D='2026-12-09';T='turfway-park'
c=get('race-day-pulse/prescratch/'+D+'/'+T+'.json');cr=get('projections/qa/'+D+'/conditional-roster/'+T+'.json')
rows,res=inventory(c,cr)
current=get('projections/dashboard/'+D+'/'+T+'.json')
r=next(x for x in current['races'] if x['race_number']==5)
active={str(e['program_number']) for e in r['entries']};scr={str(e['program_number']) for e in r['scratches']}
print('TURFWAY_R5_STORED_READBACK',json.dumps({'original':len(rows[5]),'morning_reserves':list(res.get(5,{})),'active':len(active),'scratch':sorted(scr),'elvis_tony_present':'13' in active}))
