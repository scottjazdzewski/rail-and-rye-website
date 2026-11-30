"""Pulse-only paired Sloppy replay. Never write a paid-product object."""
import os,sys,json,hashlib,zlib,base64,subprocess,math
from pathlib import Path
import boto3
from nacl.public import SealedBox
from botocore.exceptions import ClientError
from pick_private_score_bridge import private_key,BUCKET,REPO
def need(v,m):
    if not v:raise RuntimeError(m)
def sha(b):return hashlib.sha256(b).hexdigest()
def compact(x):return json.dumps(x,separators=(',',':'),ensure_ascii=False,allow_nan=False).encode()
need(os.environ['GITHUB_REPOSITORY']==REPO and os.environ['GITHUB_REF']=='refs/heads/main','authority')
t=json.loads(Path('private-ingest/pulse-20261130/mvr-scratch02-sealed.json').read_text())
enc=t['ciphertext'];need(t['scope']=='PULSE_ONLY' and t['date']=='2026-11-30' and sha(enc.encode())==t['cipher_sha256'],'envelope')
de=zlib.decompressobj();raw=de.decompress(SealedBox(private_key()).decrypt(base64.b64decode(enc,validate=True)),30001)
need(de.eof and not de.unused_data and len(raw)<=30000 and sha(raw)==t['raw_sha256'],'payload')
x=json.loads(raw);d='2026-11-30';slug='mahoning-valley';name='Mahoning Valley'
need((x['date'],x['slug'],x['track'],x['engine'])==(d,slug,name,'1.4.1') and x['f4_status']=='PASS','identity')
s=boto3.client('s3',region_name='auto',endpoint_url='https://'+os.environ['TRI_CLOUDFLARE_ACCOUNT_ID'].strip()+'.r2.cloudflarestorage.com',aws_access_key_id=os.environ['TRI_R2_ACCESS_KEY_ID'].strip(),aws_secret_access_key=os.environ['TRI_R2_SECRET_ACCESS_KEY'].strip())
def get(k):
    o=s.get_object(Bucket=BUCKET,Key=k);return o['Body'].read(),o['Metadata']
dk=f'projections/dashboard/{d}/{slug}.json';fk=f'projections/f4-ordered/{d}/{slug}.json';pk=f'projections/qa/{d}/final-fields/{slug}.json'
db,dm=get(dk);fb,fm=get(fk);pb,pm=get(pk);c=json.loads(db);p=json.loads(pb);a=p['ssre']
need(pm.get('customer_publish_approved')=='true' and (pm.get('engine_version')=='1.4.1' or pm.get('content_sha256')==sha(pb)) and dm.get('engine_version')=='1.4.1','canonical approval')
need(sha(db)==p['dashboard_sha256'] and sha(fb)==p['ordered_sha256'],'canonical hashes')
js="import fs from 'node:fs';import {verifyFinalFieldReceipt} from './src/pick-final-field-gate.js';import {requireSSRERelease} from './src/ssre-release-gate.js';const x=JSON.parse(fs.readFileSync(0,'utf8')),b=JSON.parse(x.dashboard),f=JSON.parse(x.ordered);const field=verifyFinalFieldReceipt(x.proof,b,f);requireSSRERelease(x.proof,b,f);const r=Date.parse(x.uploaded);if(!Number.isFinite(r)||r<field.verifiedAt||r-field.oldestOfficialAt>1800000)throw Error('canonical release chronology');"
# The release writer timestamps the uploaded card just after proof creation.
subprocess.run(['node','--input-type=module','-e',js],input=compact({'proof':p,'dashboard':db.decode(),'ordered':fb.decode(),'uploaded':dm.get('uploaded_at')}),check=True)
checks={'pwin':a['pwin_sha256']==x['pwin_sha256'],'matrix':a['feature_sha256']==x['feature_sha256'],'roster':a['active_roster_sha256']==x['roster_sha256'],'pdf':all(r['scoring_pdf_sha256']==x['source_pdf_sha256'] for r in p['races']),'pace':sorted(a['pace_recomputed_races'])==sorted(x['pace_recomputed_races']),'swd':a['swd_interim_policy']==x['swd'],'counts':a['races']==8 and a['active_runners']==51}
print('PULSE_MVR_EXACT_REPLAY',checks,flush=True)
need(all(checks.values()),'Exact independent replay mismatch')
need(x['swd']['gamma']==.925 and x['swd']['paired_prescratch_verified'] and a.get('prescratch_reference_output_sha256',x['reference_sha256'])==x['reference_sha256'],'paired calibration')
stage,sm=get(f'race-day-pulse/staging/{d}/{slug}.json');st=json.loads(stage)
need(sm['content_sha256']==sha(stage) and st['source_pdf_sha256']==x['source_pdf_sha256'],'immutable staged source')
expected={2:['2','5'],3:['6','7'],4:['1','3','4'],5:['4','10'],7:['6'],8:['3','4','5']}
need(len(x['reference_rows'])==64 and len(x['final_rows'])==51,'complete fields')
races=[];insights=[]
for r in c['races']:
    n=r['race_number'];q=next(z for z in p['races'] if z['race_number']==n);sr=next(z for z in st['races'] if z['race_number']==n)
    rr=[z for z in x['reference_rows'] if z[0]==n];ff=[z for z in x['final_rows'] if z[0]==n]
    ids={z[1]:z[2] for z in rr};before={z[1]:z[3] for z in rr};after={z[1]:(z[2],z[3]) for z in ff};actual={e['program_number']:(e['horse_name'],e['win_probability_exact']) for e in r['entries']}
    need(str(r['track_condition']).lower()=='sloppy' and str(r['surface']).lower()=='dirt','condition')
    need(ids=={e['program_number']:e['horse_name'] for e in sr['entries']}=={z['program']:z['horse'] for z in q['original']},'original roster')
    need(set(ids)-set(after)==set(expected.get(n,[]))=={e['program_number'] for e in r['scratches']},'cumulative scratches')
    need(after.keys()==actual.keys() and all(after[k][0]==actual[k][0] and abs(after[k][1]-actual[k][1])<1e-8 for k in after),'exact released race')
    need(all(math.isfinite(z[3]) and 0<=z[3]<=100 for z in rr+ff) and abs(sum(before.values())-100)<1e-6 and abs(sum(z[1] for z in after.values())-100)<1e-6,'probability mass')
    if not any(str(k).split('|')[-1]==str(n) for k in a['pace_recomputed_races']):need(all(actual[k][1]+1e-7>=before[k] for k in actual),'unexplained survivor drop')
    races.append({'race_number':n,'surface':r['surface'],'track_condition':r['track_condition'],'distance':r['distance'],'temporary_rail_feet':r.get('temporary_rail_feet'),'entries':[{'program_number':z[1],'horse_name':z[2],'win_probability_exact':z[3]} for z in rr]})
    if not expected.get(n):continue
    old=max(before,key=before.get);new=max(actual,key=lambda k:actual[k][1]);big=max(actual,key=lambda k:abs(actual[k][1]-before[k]))
    if old!=new:insights.append([n,actual[new][0],'NEW_FAVORITE' if old in actual else 'FAVORITE_SCRATCHED'])
    elif abs(actual[big][1]-before[big])>=4:insights.append([n,actual[big][0],'WIN_SHIFT'])
need(len(races)==8 and len(insights)==4,'expected qualification')
base={'schema_version':1,'race_date':d,'track_name':name,'projection_status':'prescratch','factor_basis':'verified_prescratch','races':races}
bb=compact(base);ch=sha(pb)
rec={'status':'VERIFIED_SAME_STATE_INDEPENDENT_REPLAY','race_date':d,'track':name,'canonical_final_receipt_sha256':ch,'tri_receipt_sha256':a['tri_receipt_sha256'],'replay_tri_receipt_sha256':x['tri_receipt_sha256'],'replay_pwin_sha256':x['pwin_sha256'],'replay_feature_sha256':x['feature_sha256'],'replay_active_roster_sha256':x['roster_sha256'],'prescratch_pwin_sha256':x['reference_sha256'],'dashboard_sha256':sha(bb)}
meta={'customer_publish_approved':'true','engine_version':'1.4.1','prescratch_pwin_sha256':x['reference_sha256'],'canonical_final_receipt_sha256':ch}
need(get(pk)[0]==pb and get(dk)[0]==db and get(fk)[0]==fb,'concurrent release change')
for key,body in [(f'race-day-pulse/same-state/{d}/{slug}.json',bb),(f'race-day-pulse/same-state-proof/{d}/{slug}.json',compact(rec))]:
    try:s.put_object(Bucket=BUCKET,Key=key,Body=body,Metadata=meta,ContentType='application/json',CacheControl='private,no-store',IfNoneMatch='*')
    except ClientError as e:
        if e.response['ResponseMetadata']['HTTPStatusCode']!=412:raise
    rb,rm=get(key);need(rb==body and all(rm.get(k)==v for k,v in meta.items()),'private write readback')
need(get(pk)[0]==pb,'canonical changed after write')
Path('/tmp/pulse-mvr-expected.json').write_bytes(compact(insights))
print('PULSE_MVR_SLOPPY_READBACK_PASS',len(insights),insights,flush=True)
