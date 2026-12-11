"""Read-only current customer ticket inventory and independent challenge.
No model, card, catalog, or ticket writes. Private QA report contains audit evidence only.
"""
import os,sys,json,hashlib,re,copy
from datetime import datetime,timezone
from zoneinfo import ZoneInfo
from pathlib import Path
import boto3
from botocore.exceptions import ClientError
from rr_pick_construction_challenge import inspect_sequence
D=sys.argv[1]
assert re.fullmatch(r'\d{4}-\d{2}-\d{2}',D)
assert os.environ['GITHUB_REPOSITORY']=='scottjazdzewski/rail-and-rye-website' and os.environ['GITHUB_REF']=='refs/heads/main'
B='rail-and-rye-private-cards'
s=boto3.client('s3',region_name='auto',endpoint_url='https://'+os.environ['TRI_CLOUDFLARE_ACCOUNT_ID'].strip()+'.r2.cloudflarestorage.com',aws_access_key_id=os.environ['TRI_R2_ACCESS_KEY_ID'].strip(),aws_secret_access_key=os.environ['TRI_R2_SECRET_ACCESS_KEY'].strip())
sha=lambda b:hashlib.sha256(b).hexdigest()
C=lambda x:json.dumps(x,separators=(',',':'),ensure_ascii=False,allow_nan=False).encode()
slug=lambda v:re.sub('[^a-z0-9]+','-',v.lower()).strip('-')
def get(k):
 try:
  o=s.get_object(Bucket=B,Key=k);raw=o['Body'].read();return json.loads(raw),o['Metadata'],sha(raw)
 except ClientError as e:
  if e.response['Error']['Code'] in ('404','NoSuchKey','NotFound'):return None,{},None
  raise
def keys(p):
 for page in s.get_paginator('list_objects_v2').paginate(Bucket=B,Prefix=p):
  for o in page.get('Contents',[]):
   if o['Key'].endswith('.json'):yield o['Key']
def need(v,m):
 if not v:raise ValueError(m)
def menu(q):
 return (q['name'],tuple(q.get('leg_races') or range(q['start_race'],q['end_race']+1)),q['tickets'][0]['unit_cents'])
def map_fields(card,proof,stage):
 fields={str(r['race_number']):{e['program_number']:e['win_probability_exact'] for e in r['entries']} for r in card['races']}
 if card.get('projection_status')=='scratch_final':
  for r in (proof or {}).get('races',[]):
   p=fields[str(r['race_number'])]
   for g in r.get('coupled_interests',[]):
    v=sum(p.pop(k) for k in g['members']);p[g['program']]=v
 else:
  for race,groups in (stage or {}).get('coupled_interests',{}).items():
   p=fields[str(race)]
   for g in groups:
    v=sum(p.pop(m['program']) for m in g['members']);p[g['program']]=v
 return fields
def inspect(q):
 # V1 expects consecutive coordinates; preserve exact actual identities separately.
 rr=list(q.get('leg_races') or range(q['start_race'],q['end_race']+1))
 if rr==list(range(q['start_race'],q['end_race']+1)):return inspect_sequence(q)
 v=copy.deepcopy(q);v['start_race']=1;v['end_race']=len(rr)
 v['review_probabilities']={str(i):q['review_probabilities'][str(r)] for i,r in enumerate(rr,1)}
 for i,f in enumerate(v['race_fields'],1):f['race_number']=i
 for i,l in enumerate(v['tickets'][0]['legs'],1):l['race_number']=i
 return inspect_sequence(v)
stage,md,h=get('pick-tickets/staging/'+D+'/revision-0001.json')
need(stage and md.get('stage_only')=='true' and md.get('sha256')==h,'Main stage authority')
expected={slug(r['card']['track']):r for r in stage['tracks']}
for k in keys('pick-tickets/staging/'+D+'/supplements/'):
 d,m,h=get(k);need(m.get('stage_only')=='true' and m.get('sha256')==h and d['date']==D and len(d['tracks'])==1,'Supplement authority')
 r=d['tracks'][0];t=slug(r['card']['track']);need(t not in expected,'Duplicate supplement');expected[t]=r
prefix='racing-intelligence/product-tabs/pick-tickets/'+D+'/'
live={k[len(prefix):-5]:k for k in keys(prefix)}
# Late source additions may be approved through a separate immutable menu receipt.
alltracks=sorted(set(expected)|set(live)|({'oaklawn-park'} if D=='2026-12-11' else set()))
now=datetime.now(ZoneInfo('America/New_York'));report={'date':D,'audited_at':now.isoformat(),'policy':'RR-PICK-CONSTRUCTION-CHALLENGE-V1','tracks':[]}
for t in alltracks:
 row={'slug':t,'reports':[],'holds':[]};report['tracks'].append(row)
 try:
  st=expected.get(t);issued,im,ih=get(live.get(t,prefix+t+'.json'))
  if not issued:
   row['holds'].append('No approved current customer object')
   if not st:continue
   issued=st['card'];row['source']='STAGE_REFERENCE_ONLY'
  else:
   need(im.get('customer_publish_approved')=='true' and im.get('content_sha256')==ih,'Customer approval/hash')
   row['source']='CURRENT_PRIVATE_CUSTOMER_OBJECT';row['customer_sha256']=ih;row['revision']=issued['revision']
  row['track']=issued['track'];need(issued['date']==D,'Date')
  qlist=issued['sequences'];row['expected']=len(st['card']['sequences']) if st else len(qlist)
  need(len({menu(q) for q in qlist})==len(qlist),'Duplicate menu')
  if st:need(set(map(menu,qlist))==set(map(menu,st['card']['sequences'])),'Menu mismatch')
  else:
   w,wm,wh=get('production/supplements/'+D+'/'+t+'/pick-menu.json')
   need(w and wm.get('customer_publish_approved')=='true' and wm.get('sha256')==wh and w['customer_sha256']==ih and w['sequence_count']==len(qlist),'Supplement menu binding')
  c,cm,ch=get('projections/dashboard/'+D+'/'+t+'.json');p,pm,ph=get('projections/qa/'+D+'/final-fields/'+t+'.json')
  if c and cm.get('customer_publish_approved')=='true' and ch==issued.get('source_input_sha256'):
   if c['projection_status']=='scratch_final':
    f,fm,fh=get('projections/f4-ordered/'+D+'/'+t+'.json')
    need(p and pm.get('customer_publish_approved')=='true' and p['status']=='VERIFIED_FINAL_FIELD' and p['dashboard_sha256']==ch and p['ordered_sha256']==fh and f and p['ssre']['status']=='PASS','Final field authority')
   fields=map_fields(c,p,st)
   row['field_binding']='EXACT_CANONICAL_CURRENT'
  else:
   fields=None;row['field_binding']='NOT_CURRENT_CANONICAL';row['holds'].append('Exact current canonical field not bound; audit reference only')
  shared={}
  for q in qlist:
   for race,probs in q['review_probabilities'].items():
    need(race not in shared or shared[race]==probs,'Shared field drift')
    shared[race]=probs
    if fields is not None:
     need(race in fields and set(fields[race])==set(probs) and all(abs(fields[race][k]-v)<1e-7 for k,v in probs.items()),'Canonical full-field parity')
   a=inspect(q);a['start_race']=q['start_race'];a['end_race']=q['end_race'];a['leg_races']=list(q.get('leg_races') or range(q['start_race'],q['end_race']+1))
   need(abs(float(q['hit_rate_display'].rstrip('%'))-100*a['current']['hit'])<=0.0500001,'Projected hit display arithmetic')
   post=(issued.get('post_times_by_race') or {}).get(str(q['start_race']))
   try:
    stamp=datetime.strptime(post.strip().upper().removesuffix(' ET'),'%I:%M %p').time()
   except (ValueError,AttributeError):
    try:stamp=datetime.strptime(post,'%H:%M').time()
    except (ValueError,TypeError):stamp=None
   # Conservative scheduled cutoff; unknown starts are not eligible to change.
   a['started_or_unverified']=stamp is None or datetime.combine(datetime.fromisoformat(D).date(),stamp,now.tzinfo)<=now
   a['classification']=q['play_status'];row['reports'].append(a)
 except Exception as e:row['holds'].append(str(e)[:200])
 finally:
  a=row['reports'];print('CONSTRUCTION_AUDIT_TRACK',json.dumps({'track':row.get('track',t),'source':row.get('source'),'field_binding':row.get('field_binding'),'expected':row.get('expected'),'reviewed':len(a),'started_preserve':sum(v['started_or_unverified'] for v in a),'unstarted_review':sum(not v['started_or_unverified'] and v['disposition']=='REVIEW_REQUIRED' for v in a),'unstarted_dominating':sum(not v['started_or_unverified'] and bool(v['dominating_candidate']) for v in a),'flagged':sum(v['disposition']=='REVIEW_REQUIRED' for v in a),'holds':row['holds']}),flush=True)
rows=report['tracks'];a=[v for r in rows for v in r['reports']]
summary={'tracks':len(rows),'reviewed':len(a),'flagged':sum(v['disposition']=='REVIEW_REQUIRED' for v in a),'dominating':sum(bool(v['dominating_candidate']) for v in a),'started_preserve':sum(v['started_or_unverified'] for v in a),'unstarted_review':sum(not v['started_or_unverified'] and v['disposition']=='REVIEW_REQUIRED' for v in a),'unstarted_dominating':sum(not v['started_or_unverified'] and bool(v['dominating_candidate']) for v in a),'holds':[r['slug'] for r in rows if r['holds']]}
report['summary']=summary
# Preserve exact independent numerical findings privately, not in git or public logs.
raw=C(report);k='pick-tickets/construction-audits/'+D+'/'+os.environ['GITHUB_RUN_ID']+'.json'
s.put_object(Bucket=B,Key=k,Body=raw,ContentType='application/json',CacheControl='private,no-store',Metadata={'sha256':sha(raw),'audit_only':'true'},IfNoneMatch='*')
o=s.get_object(Bucket=B,Key=k);need(o['Body'].read()==raw,'QA receipt readback')
print('CONSTRUCTION_AUDIT_SUMMARY',json.dumps(summary),flush=True);print('PRIVATE_AUDIT_RECEIPT',k,sha(raw),flush=True)
