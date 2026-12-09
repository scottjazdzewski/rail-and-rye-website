"""Exact owner-supplied Delta Downs notice. No active-field change; retain scored cards and tickets."""
import os,json,hashlib,subprocess,urllib.request
from datetime import datetime
from zoneinfo import ZoneInfo
import boto3
from botocore.exceptions import ClientError
D='2026-12-09';T='delta-downs';N='Delta Downs';B='rail-and-rye-private-cards'
H='8c1f63e37018d3f128167808f00e502107cf07a57c8b5aa6b40ca008ca343227'
IMG='69000dcb2ca3e577bf627ced74ce33801ffe142cbecbb873e7fc33fde17e5f61'
def need(v,m):
 if not v:raise RuntimeError(m)
def sha(b):return hashlib.sha256(b).hexdigest()
def compact(v):return json.dumps(v,separators=(',',':'),ensure_ascii=False).encode()
need(os.environ.get('GITHUB_REPOSITORY')=='scottjazdzewski/rail-and-rye-website' and os.environ.get('GITHUB_REF')=='refs/heads/main' and datetime.now(ZoneInfo('America/New_York')).date().isoformat()==D,'Owner scope/date')
s=boto3.client('s3',region_name='auto',endpoint_url='https://'+os.environ['TRI_CLOUDFLARE_ACCOUNT_ID'].strip()+'.r2.cloudflarestorage.com',aws_access_key_id=os.environ['TRI_R2_ACCESS_KEY_ID'].strip(),aws_secret_access_key=os.environ['TRI_R2_SECRET_ACCESS_KEY'].strip())
def get(k):
 try:
  o=s.get_object(Bucket=B,Key=k);return o['Body'].read(),o
 except ClientError as e:
  if e.response['Error']['Code'] in ('404','NoSuchKey','NotFound'):return None,None
  raise
def put(k,raw,md,old=None):
 s.put_object(Bucket=B,Key=k,Body=raw,Metadata=md,ContentType='application/json',CacheControl='private,no-store',**({'IfMatch':old['ETag']} if old else {'IfNoneMatch':'*'}))
 b,m=get(k);need(b==raw and m['Metadata']==md,'Readback '+k)
def immutable(k,raw,md):
 b,m=get(k)
 if b is None:put(k,raw,md)
 else:need(b==raw and m['Metadata']==md,'Immutable receipt collision '+k)
ck='projections/dashboard/'+D+'/'+T+'.json';fk='projections/f4-ordered/'+D+'/'+T+'.json';pk='racing-intelligence/product-tabs/pick-tickets/'+D+'/'+T+'.json';rk='projections/qa/'+D+'/conditional-roster/'+T+'.json'
raw,cmeta=get(ck);fraw,fmeta=get(fk);praw,pmeta=get(pk);rraw,rmeta=get(rk);mraw,mm=get('projections/qa/'+D+'/staged-release.json')
need(all(x is not None for x in (raw,fraw,praw,rraw,mraw)),'Current verified source missing')
need(sha(raw)==H and sha(mraw)=='6dd3df8bb37e5cbfbb8b9e4287aef0fd0f59294558a18733be52a828fde36fcd','Morning source changed; no write')
c,p,r,m=map(json.loads,(raw,praw,rraw,mraw))
mt=next(x for x in m['tracks'] if x['slug']==T)
need(mt['dashboard_sha256']==H and mt['ordered_sha256']==sha(fraw) and c['track_name']==N and c['race_date']==D and c['projection_status']=='prescratch','Card/F4 binding')
need(len(c['races'])==8 and sum(len(x['entries']) for x in c['races'])==68 and cmeta['Metadata'].get('customer_publish_approved')=='true' and pmeta['Metadata'].get('customer_publish_approved')=='true','Active-field inventory')
need(p['track']==N and p['date']==D and p['source_input_sha256']==H and len(p['sequences'])==10 and pmeta['Metadata'].get('content_sha256')==sha(praw) and pmeta['Metadata'].get('csf_revision_authority')=='RR-PICK-whole-sequence-full-slate-owner-2026-12-09','Refined Pick binding')
need(r['track']==N and r['race_date']==D and r['original_pdf_sha256']=='9d7b399432fe0a42146edcbaa35ee5c1f0fb6c2b6bbe1f3a9cc5558718ae4991' and r['scoring_pdf_sha256']=='4df73ac8bbf9564a4652ad8396f866fa9b1fcd9654287ec0fd60d2d3a99534f1','Conditional source identity')
sc=[(2,'11','Righteous Star'),(3,'11','Letmethinkaboutit')]
for race,program,horse in sc:
 need(any(x['race']==race and x['program']==program and x['horse']==horse and x['status']=='NOT_DRAWN' for x in r['conditional_roster']),'Reserve proof absent')
 need(not any(x['program_number']==program for x in c['races'][race-1]['entries']),'Scratch changes active field')
for q in p['sequences']:
 for l in q['tickets'][0]['legs']:
  race=l['race_number'];need(all(k in {x['program_number'] for x in c['races'][race-1]['entries']} for k in l['programs']),'Pick contains unavailable selection')
need(any(x['program_number']=='5' and x['horse_name']=='Black Iron' for x in c['races'][6]['entries']),'Gelding identity')
notice={'schema_version':1,'date':D,'notices':[{'track':N,'race':race,'program':program,'horse':horse,'observed_at':'2026-12-09T18:47:38Z','source':'OWNER_SUPPLIED_OFFICIAL_NOTICE'} for race,program,horse in sc]}
dk='fantasy/scratches/'+D+'.json';old,om=get(dk)
need(old and om['Metadata'].get('sha256')==sha(old) and om['Metadata'].get('official_scratch_only')=='true','Prior DFS checksum')
z=subprocess.run(['node','scripts/publish_fantasy_scratches.mjs'],input=compact({'notice':notice,'prior':json.loads(old)}),capture_output=True)
need(z.returncode==0,'DFS gate '+z.stderr.decode(errors='replace')[-500:])
v=json.loads(z.stdout);body=v['raw'].encode();need(sha(body)==v['sha256'],'DFS digest')
md={'official_scratch_only':'true','sha256':v['sha256'],'revision':str(v['revision']),'customer_publish_approved':'true'}
if body!=old:
 immutable('fantasy/scratch-revisions/'+D+'/'+str(v['revision']).zfill(5)+'-'+v['sha256']+'.json',body,md)
 put(dk,body,md,om)
else:need(om['Metadata']==md,'DFS no-op metadata')
need(get(dk)[0]==body,'DFS readback')
for key,before in [(ck,raw),(fk,fraw),(pk,praw),(rk,rraw)]:need(get(key)[0]==before,'Concurrent track change '+key)
def api(path):
 with urllib.request.urlopen(urllib.request.Request('https://railandryeracing.com'+path,headers={'User-Agent':'RailRyeReleaseQA/1','Cache-Control':'no-cache'}),timeout=20) as resp:return json.load(resp)
f=api('/api/fantasy-preview');need(f.get('date')==D and f.get('complete') and f.get('scratchRevision',0)>=v['revision'],'Live DFS readback not current')
pulse=api('/api/race-day-pulse');need(pulse.get('date')==D and pulse.get('status')=='ok','Pulse feed unavailable')
receipt={'date':D,'track':N,'status':'VERIFIED_RESERVE_ONLY_OFFICIAL_NOTICE','notice_image_sha256':IMG,'posted_at':'2026-12-09T18:12:00Z','observed_at':'2026-12-09T18:47:38Z','scratches':notice['notices'],'other_changes':[{'race':7,'program':'5','horse':'Black Iron','change':'First Start Since Reported as Gelding','posted_at':'2026-12-09T10:00:00Z','disposition':'Already identified as gelding in original Timeform; no dedicated frozen consumed feature; no model override'}],'active_runners':68,'active_removals':0,'race_card_sha256':H,'f4_sha256':sha(fraw),'pick_sha256':sha(praw),'pick_sequences':10,'dfs_revision':v['revision'],'dfs_count':v['count'],'pulse_disposition':'NO_ACTIVE_FIELD_CHANGE'}
b=compact(receipt);immutable('production/official-notices/'+D+'/'+T+'/'+IMG+'.json',b,{'sha256':sha(b),'customer_publish_approved':'false'})
print('DELTA_RESERVE_ONLY_VERIFIED active=68 races=8 picks=10 withdrawals=2 active_removals=0',flush=True)
print('DFS_SCRATCH_READBACK_SALARIES_UNCHANGED',v['count'], 'revision',v['revision'],flush=True)
print('LIVE_DFS_PREVIEW_PASS','LIVE_PULSE_FEED_PASS','CARD_F4_PICK_BYTES_UNCHANGED','OFFICIAL_NOTICE_RETAINED',flush=True)
