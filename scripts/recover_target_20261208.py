import os,json,hashlib,urllib.request,subprocess
from datetime import datetime,timezone
from pathlib import Path
from botocore.exceptions import ClientError
from daily_release import Storage,open_sealed,compact,sha
D='2026-12-08'; DUE=D+'T08:00:00Z'
assert os.environ['GITHUB_REPOSITORY']=='scottjazdzewski/rail-and-rye-website' and os.environ['GITHUB_REF']=='refs/heads/main'
assert datetime.fromisoformat(DUE.replace('Z','+00:00'))<=datetime.now(timezone.utc)<datetime.fromisoformat('2026-12-09T08:00:00+00:00')
s=Storage(False);b='rail-and-rye-private-cards';base='intelligence/target-list/staging/'+D+'/'
sk=base+'revision-0001.json';mk='projections/qa/'+D+'/staged-release.json'
oldhash='a553d8f2eca2270ca7b12992568a3dfc3fd885885ae62db1fec79b6001f9de9f'
def get(k):
 try:
  o=s.client.get_object(Bucket=b,Key=k);return {'raw':o['Body'].read().decode(),'meta':o['Metadata'],'etag':o['ETag']}
 except ClientError as e:
  if e.response['Error']['Code'] in ('404','NoSuchKey','NotFound'):return None
  raise
def digest(o):return sha(o['raw'].encode())
def fetch_json(url):
 req=urllib.request.Request(url,headers={'Cache-Control':'no-cache','User-Agent':'RailRyeReleaseQA/1'})
 with urllib.request.urlopen(req,timeout=25) as f:return json.load(f)
mobj=get(mk);m=json.loads(mobj['raw']);assert digest(mobj)=='3d8096411b165d9596fba69219f76a9b4ecdfe5f17cadd6105978999ebe586f4' and m['status']=='VERIFIED_STAGED' and m['scope']=='VERIFIED_COMPLETE_SLATE' and m['race_date']==D
pdir=Path('private-ingest/20261208');local=json.loads((pdir/'manifest.json').read_text());control=json.loads(Path('private-ingest/daily-release/current.json').read_text());src=m['source_sha256']
assert control['date']==D and local['source_sha256']==control['source_sha256']==src
ed=control['editorial'];e=open_sealed(b''.join((pdir/('editorial-part%02d.txt'%i)).read_bytes().strip() for i in range(ed['parts'])),ed['cipher_sha256'],ed['raw_sha256'],1000000)
original=e['target'];original['source_manifest_sha256']=digest(mobj)
assert sha(compact(original))==oldhash and len(original['targets'])==11 and original['targets']==original['customer_edition']['targets']
stage=get(sk);assert stage and stage['meta']['stage_only']=='true' and digest(stage)==stage['meta']['sha256']
packet=json.loads(compact(original));receipts=[];exclusions=[];objects={mk:mobj}
for t in local['tracks']:
 q=open_sealed((pdir/(t['slug']+'.txt')).read_bytes().strip(),t['cipher_sha256'],t['raw_sha256'],200000);r=json.loads(q['tri_receipt_raw']);c=q['card'];proof=r['permanent_tj_v4_role_proof'];assert r['status']=='PASS_TRI_TJ_V4_PERMANENT_FORWARD_RUNTIME' and proof['all_roles_complete'] and proof['exact_consumed_model_matrix_verified'] and proof['complete_active_runner_count']==t['runners'] and proof['trainer_jockey_roles_proven']==2*t['runners']
 prior=next(x for x in original['source_receipts'] if x['track']==t['name']);receipt=dict(prior,track_code=t['track_code'],races=t['races'],runners=t['runners'],receipt_status=r['status'],tj_role_receipt=proof,max_mass_error=r['max_race_probability_mass_error'])
 assert prior['receipt_sha256']==sha(q['tri_receipt_raw'].encode())==c['model_receipts']['tri_sha256'] and prior['score_sha256']==r['scored_pwin_output_sha256'] and prior['effective_79_sha256']==r['scored_79_feature_matrix_sha256'] and prior['audit_sha256']==r['trainer_jockey_model_input_audit_sha256'] and prior['pdf_sha256']==q['original_pdf_sha256']
 assert prior['listed_runners']==t['runners']+len(q['conditional_roster'])
 receipts.append(receipt);exclusions.extend(dict(x,track=t['name']) for x in q['conditional_roster'])
 mt=next(x for x in m['tracks'] if x['slug']==t['slug']);key='projections/dashboard/'+D+'/'+t['slug']+'.json';o=get(key);assert o and digest(o)==mt['dashboard_sha256']==sha(compact(c));objects[key]=o
 for prefix,h in [('projections/f4-ordered/',mt['ordered_sha256']),('race-day-pulse/prescratch/',mt['dashboard_sha256'])]:
  obj=get(prefix+D+'/'+t['slug']+'.json');assert obj and digest(obj)==h
 print('CARD_F4_PULSE_STORAGE_PASS',t['name'],t['runners'],flush=True)
assert len(receipts)==5 and sum(x['races'] for x in receipts)==42 and sum(x['runners'] for x in receipts)==320 and sum(x['listed_runners'] for x in receipts)==329 and len(exclusions)==9
packet.update(race_date=D,release_at=DUE,source_zip_sha256=src,source_track_count=5,source_race_count=42,source_active_runners=320,source_listed_runners=329,source_exclusions=exclusions,source_receipts=receipts)
assert packet['targets']==original['targets'] and packet['customer_edition']==original['customer_edition'] and packet['selected_race_full_fields']==original['selected_race_full_fields'] and packet['editorial_sha256']==original['editorial_sha256']
raw=compact(packet);newhash=sha(raw);meta=dict(stage['meta'],sha256=newhash)
objects[sk]={'raw':raw.decode(),'meta':meta}
# Exercise the exact deployed source gate before touching storage. No customer writes in this test.
js="""import fs from 'node:fs';import {prepareScheduledTargetStages} from './src/target-list-staging.js';const {objects}=JSON.parse(fs.readFileSync(0,'utf8'));const obj=k=>{const o=objects[k];return o?{text:async()=>o.raw,json:async()=>JSON.parse(o.raw),customMetadata:o.meta}:null};const env={CARDS_BUCKET:{get:async k=>obj(k),put:async()=>{throw Error('UNEXPECTED_WRITE')}},STORE_DB:{prepare(){throw Error('VALIDATED_CATALOG_BOUNDARY')}}};let passed=false;try{await prepareScheduledTargetStages(env,Date.now(),true)}catch(e){if(e.message.endsWith(': VALIDATED_CATALOG_BOUNDARY'))passed=true;else throw e}if(!passed)throw Error('Target source gate failed to reach catalog boundary');console.log('TARGET_FULL_SOURCE_GATE_PASS');"""
subprocess.run(['node','--input-type=module','-e',js],input=compact({'objects':objects}),check=True)
# Preserve the original immutable stage under a separate archival key. Replace ONLY the incomplete envelope, with a conditional ETag lease.
if digest(stage)==oldhash:
 assert not get(base+'prepared-0001.json'),'Existing prepared receipt; no replacement'
 s.put(base+'original-incomplete-envelope-0001.json',stage['raw'].encode(),stage['meta'])
 assert s.client.head_object(Bucket=b,Key=sk)['ETag']==stage['etag']
 s.client.put_object(Bucket=b,Key=sk,Body=raw,ContentType='application/json',CacheControl='private,no-store',Metadata=meta,IfMatch=stage['etag'])
else:assert digest(stage)==newhash,'Unexpected existing stage; no overwrite'
rb=get(sk);assert rb and digest(rb)==newhash==rb['meta']['sha256'] and json.loads(rb['raw'])==packet
print('TARGET_ENVELOPE_REPAIRED',newhash,'11 selections unchanged',flush=True)
# Check customer objects and catalog without dumping paid content.
for root,expect in [('pick-tickets/staging/','0999114aa144f89a73aa98c175f0959cb3497b4a4c18c34743258f61edae64ca'),('intelligence/longshot-radar/staging/','27c463ac79bc36e115689ac421c77f51848278f8bc10ba1555878906223ef656')]:
 o=get(root+D+'/revision-0001.json');assert o and digest(o)==expect==o['meta']['sha256'];print('PRODUCT_STAGE_PASS',root,flush=True)
for t in m['tracks']:
 o=get('racing-intelligence/product-tabs/pick-tickets/'+D+'/'+t['slug']+'.json')
 print('PICK_CUSTOMER',t['name'],len(json.loads(o['raw'])['sequences']) if o and o['meta'].get('customer_publish_approved')=='true' and digest(o)==o['meta'].get('content_sha256') else 'MISSING_OR_UNVERIFIED',flush=True)
for cat,key,n in [('RADAR','longshot-radar','candidates'),('TARGET','target-list','targets')]:
 o=get('racing-intelligence/product-tabs/'+key+'/'+D+'.json')
 print(cat+'_CUSTOMER',len(json.loads(o['raw'])[n]) if o and o['meta'].get('customer_publish_approved')=='true' and digest(o)==o['meta'].get('content_sha256') else 'MISSING_OR_UNVERIFIED',flush=True)
data=fetch_json('https://railandryeracing.com/api/products?qa=dec08-envelope-recovery')
rows=data['products']+[x for p in data['products'] for x in p.get('included_products',[])]
for cat in ('Race Cards','Pick Tickets','Longshot Radar','Target List'):
 matches={(x.get('id'),x.get('track')) for x in rows if x.get('category')==cat and x.get('race_date')==D}
 print('LIVE_CATALOG',cat,len(matches),sorted(str(x[1]) for x in matches),flush=True)
dfs=fetch_json('https://railandryeracing.com/api/fantasy-preview?date='+D+'&qa=dec08-envelope-recovery')
print('DFS_LIVE',dfs.get('date'),dfs.get('complete'),len(dfs.get('races',[])),sum(len(x.get('horses',[])) for x in dfs.get('races',[])),flush=True)
