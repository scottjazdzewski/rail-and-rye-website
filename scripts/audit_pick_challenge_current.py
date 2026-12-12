"""Read-only current and prior-date construction audit; never export runner data."""
import json,os,sys,re,subprocess,hashlib
from datetime import datetime,timezone
from concurrent.futures import ThreadPoolExecutor
from daily_release import Storage
from pick_private_score_bridge import BUCKET,REPO
from botocore.exceptions import ClientError
from rr_pick_construction_challenge import inspect_sequence
import copy
assert os.environ['GITHUB_REPOSITORY']==REPO and os.environ['GITHUB_REF']=='refs/heads/main'
s=Storage(False).client
def get(k):
 try:
  o=s.get_object(Bucket=BUCKET,Key=k)
  return {'raw':o['Body'].read().decode(),'meta':o['Metadata'],'etag':o['ETag']}
 except ClientError as e:
  if e.response['Error']['Code'] in ('404','NoSuchKey','NotFound'):return None
  raise
def keys(p):
 return [o['Key'] for page in s.get_paginator('list_objects_v2').paginate(Bucket=BUCKET,Prefix=p) for o in page.get('Contents',[]) if o['Key'].endswith('.json')]
def check(D):
 pk='racing-intelligence/product-tabs/pick-tickets/'+D+'/';sk='pick-tickets/staging/'+D+'/revision-0001.json';man='projections/qa/'+D+'/staged-release.json'
 stage,manifest=get(sk),get(man)
 if not stage or not manifest:print('AUDIT_DATE_SOURCE_UNAVAILABLE',D,flush=True);return
 live=keys(pk);expected={re.sub('[^a-z0-9]+','-',r['card']['track'].lower()).strip('-') for r in json.loads(stage['raw'])['tracks']}
 extras={k.split('/')[-1][:-5]:k for k in keys('pick-tickets/staging/'+D+'/supplements/')}
 if set(expected)|set(extras)!={k[len(pk):-5] for k in live}:raise RuntimeError('Track inventory mismatch '+D)
 def one(k):
  T=k[len(pk):-5];suffix=D+'/'+T+'.json';ks=[k,'projections/dashboard/'+suffix,'projections/f4-ordered/'+suffix,'projections/qa/'+D+'/final-fields/'+T+'.json','production/supplements/'+D+'/'+T+'/pick-menu.json']
  if T in extras:ks.append(extras[T])
  obs={key:get(key) for key in ks};obs[sk]=stage;obs[man]=manifest
  old=json.loads(obs[k]['raw']);now=datetime.now(timezone.utc).isoformat().replace('+00:00','Z')
  p=subprocess.run(['node','scripts/audit_pick_challenge_current.mjs'],input=json.dumps({'date':D,'slug':T,'stamp':now,'objects':{k:v for k,v in obs.items() if v}},separators=(',',':')).encode(),capture_output=True)
  if p.returncode:raise RuntimeError(T+' reader gate failed')
  r=json.loads(p.stdout)
  assert len(old['sequences'])==len(r['rows'])
  for q,v in zip(old['sequences'],r['rows']):
   w=copy.deepcopy(q)
   if q.get('leg_races'):
    rr=q['leg_races'];w.update(start_race=1,end_race=len(rr));w['review_probabilities']={str(i):q['review_probabilities'][str(j)] for i,j in enumerate(rr,1)}
    for i,(f,l) in enumerate(zip(w['race_fields'],w['tickets'][0]['legs']),1):f['race_number']=l['race_number']=i
   a=inspect_sequence(w)
   assert a['rectangles_checked']==v['checked'] and bool(a['dominating_candidate'])==v['dominance'] and bool(a['balanced_candidate'])==v['balance']
  return r
 results=[];holds=[]
 with ThreadPoolExecutor(max_workers=3) as pool:
  from concurrent.futures import as_completed
  fs={pool.submit(one,k):k[len(pk):-5] for k in live}
  for f in as_completed(fs):
   try:results.append(f.result())
   except Exception as e:holds.append(fs[f]);print('AUDIT_HOLD',D,fs[f],type(e).__name__,flush=True)
 rows=[r for t in results for r in t['rows']]
 def summary(rows):
  return {'sequences':len(rows),'started_or_imminent':sum(r['started'] for r in rows),'open':sum(not r['started'] for r in rows),'fixed_mask_tested':sum(r['checked'] for r in rows),'broad_tested':sum(r['broad_checked'] for r in rows),'challenge_flags':sum(r['dominance'] or r['balance'] for r in rows),'proposed_open_changes':sum(r['review_changed'] and not r['started'] for r in rows),'proposed_open_shapes':sum(r['shape_changed'] and not r['started'] for r in rows),'proposed_open_label_changes':sum(r['label_changed'] and not r['started'] for r in rows),'under50_long':sum(r['floor'] for r in rows),'under50_open':sum(r['floor'] and not r['started'] for r in rows),'under50_open_same_budget':sum(r['floor'] and not r['started'] and bool(r['balanced_best']) for r in rows),'under50_open_minimum_cost_increase':sum(r['floor'] and not r['started'] and not r['balanced_best'] for r in rows)}
 for t in sorted(results,key=lambda t:t['track']):print('AUDIT_TRACK',D,t['track'],json.dumps(summary(t['rows'])),flush=True)
 print('AUDIT_SUMMARY',D,json.dumps({'tracks':len(results),'holds':holds,**summary(rows)}),flush=True)
for D in sys.argv[1:]:check(D)
