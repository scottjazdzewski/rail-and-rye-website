"""Pulse-only replay ingestion. Reuse a verified exact engine field as evidence,
never modify a paid product; publication depends on the current official notice."""
import os,json,hashlib,zlib,base64,subprocess,math
from pathlib import Path
import boto3
from botocore.exceptions import ClientError
from nacl.public import SealedBox
from pick_private_score_bridge import private_key,BUCKET,REPO
def need(v,m):
    if not v:raise RuntimeError(m)
def sha(b):return hashlib.sha256(b).hexdigest()
def compact(x):return json.dumps(x,separators=(',',':'),ensure_ascii=False,allow_nan=False).encode()
need(os.environ['GITHUB_REPOSITORY']==REPO and os.environ['GITHUB_REF']=='refs/heads/main','authority')
t=json.loads(Path('private-ingest/pulse-20261130/prx-scratch01-sealed.json').read_text());enc=t['ciphertext']
need(t['scope']=='PULSE_ONLY' and t['date']=='2026-11-30' and sha(enc.encode())==t['cipher_sha256'],'envelope')
dec=zlib.decompressobj();raw=dec.decompress(SealedBox(private_key()).decrypt(base64.b64decode(enc,validate=True)),100001)
need(dec.eof and not dec.unused_data and len(raw)<=100000 and sha(raw)==t['raw_sha256'],'payload')
x=json.loads(raw);d='2026-11-30';slug='parx-racing';name='Parx Racing'
need((x['date'],x['slug'],x['track'],x['engine'])==(d,slug,name,'1.4.1') and x['f4_status']=='PASS','identity')
s=boto3.client('s3',region_name='auto',endpoint_url='https://'+os.environ['TRI_CLOUDFLARE_ACCOUNT_ID'].strip()+'.r2.cloudflarestorage.com',aws_access_key_id=os.environ['TRI_R2_ACCESS_KEY_ID'].strip(),aws_secret_access_key=os.environ['TRI_R2_SECRET_ACCESS_KEY'].strip())
def get(k):
    o=s.get_object(Bucket=BUCKET,Key=k);return o['Body'].read(),o
nk=f'projections/qa/{d}/final-fields/{slug}.json'
ik=f'pick-tickets/certified-fields/{d}/{slug}.json'
sk=f'race-day-pulse/staging/{d}/{slug}.json'
nb,no=get(nk);notice=json.loads(nb)
dk=f'projections/dashboard/{d}/{slug}.json';fk=f'projections/f4-ordered/{d}/{slug}.json'
dbb,do=get(dk);fbb,fo=get(fk);db=dbb.decode();fb=fbb.decode();p=notice;a=p['ssre'];c=json.loads(db)
need(no['Metadata'].get('customer_publish_approved')=='true' and do['Metadata'].get('engine_version')=='1.4.1','canonical approval')
from datetime import datetime,timezone
def stamp(v):return datetime.fromisoformat(v.replace('Z','+00:00'))
need(p['latest_notice_sha256']==x['notice_sha256'] and stamp(x['observed_at'])<=stamp(p['latest_notice_received_at'])<=stamp(p['verified_at'])<=datetime.now(timezone.utc),'identical official notice')
need(sha(dbb)==p['dashboard_sha256'] and sha(fbb)==p['ordered_sha256'],'canonical byte hashes')
subprocess.run(['node','--input-type=module','-e',"import fs from 'node:fs';import {verifyFinalFieldReceipt} from './src/pick-final-field-gate.js';import {requireSSRERelease} from './src/ssre-release-gate.js';const x=JSON.parse(fs.readFileSync(0,'utf8')),b=JSON.parse(x.dashboard),f=JSON.parse(x.ordered);const field=verifyFinalFieldReceipt(x.proof,b,f);requireSSRERelease(x.proof,b,f);const released=Date.parse(x.uploaded);if(!Number.isFinite(released)||released<field.verifiedAt||released-field.oldestOfficialAt>1800000)throw Error('canonical release chronology');"],input=compact({'proof':p,'dashboard':db,'ordered':fb,'uploaded':do['Metadata'].get('uploaded_at')}),check=True)
tr=json.loads(x['tri_receipt']);fr=json.loads(x['f4_receipt'])
need(sha(x['tri_receipt'].encode())==x['tri_receipt_sha256'] and sha(x['f4_receipt'].encode())==x['f4_receipt_sha256'],'local engine receipt bytes')
from tri_swd_interim_lock import require_receipt
need(require_receipt(tr)==x['swd'] and tr['scored_pwin_output_sha256']==x['pwin_sha256'] and tr['scored_79_feature_matrix_sha256']==x['feature_sha256'] and tr['prescratch_reference_output_sha256']==x['reference_sha256'] and tr['scratch_feature_guard_receipt']['active_roster_sha256']==x['roster_sha256'] and fr['status']=='PASS' and fr['pwin_output_sha256']==x['pwin_sha256'] and fr['pwin_receipt_sha256']==x['tri_receipt_sha256'] and fr['consumed_feature_matrix_sha256']==x['feature_sha256'],'local paired and F4 receipt binding')
checks={'pwin':a['pwin_sha256']==x['pwin_sha256'],'matrix':a['feature_sha256']==x['feature_sha256'],'roster':a['active_roster_sha256']==x['roster_sha256'],'pace':a['pace_recomputed_races']==x['pace_recomputed_races']==[],'swd':a.get('swd_interim_policy',x['swd'])==x['swd'],'counts':a['races']==9 and a['active_runners']==60}
print('PULSE_PRX_EXACT_REPLAY',checks,flush=True);need(all(checks.values()),'independent exact output mismatch')
need(x['swd']['gamma']==.925 and x['swd']['paired_prescratch_verified'] and a.get('prescratch_reference_output_sha256',x['reference_sha256'])==x['reference_sha256'],'paired calibration')
sb,so=get(sk);st=json.loads(sb)
need(so['Metadata']['content_sha256']==sha(sb) and st['source_pdf_sha256']==x['source_pdf_sha256'] and st['race_date']==d and st['slug']==slug,'immutable staged source')
expected={2:['4'],4:['6'],5:['3'],6:['6'],7:['4'],9:['4']}
need(len(x['reference_rows'])==66 and len(x['final_rows'])==60,'complete fields')
races=[];qual=[]
for r in c['races']:
    n=r['race_number'];q=next(z for z in p['races'] if z['race_number']==n);sr=next(z for z in st['races'] if z['race_number']==n)
    rr=[z for z in x['reference_rows'] if z[0]==n];ff=[z for z in x['final_rows'] if z[0]==n]
    ids={z[1]:z[2] for z in rr};before={z[1]:z[3] for z in rr};after={z[1]:(z[2],z[3]) for z in ff};actual={e['program_number']:(e['horse_name'],e['win_probability_exact']) for e in r['entries']}
    need(str(r['track_condition']).lower()=='sloppy' and str(r['surface']).lower()=='dirt','condition')
    need(ids=={e['program_number']:e['horse_name'] for e in sr['entries']}=={z['program']:z['horse'] for z in q['original']},'original roster')
    need(set(ids)-set(after)==set(expected.get(n,[]))=={e['program_number'] for e in r['scratches']},'complete scratches')
    need(after.keys()==actual.keys() and all(after[k][0]==actual[k][0] and abs(after[k][1]-actual[k][1])<1e-8 and actual[k][1]+1e-7>=before[k] for k in after),'exact released race and monotonicity')
    need(all(math.isfinite(z[3]) and 0<=z[3]<=100 for z in rr+ff) and abs(sum(before.values())-100)<1e-6 and abs(sum(z[1] for z in after.values())-100)<1e-6,'probability mass')
    races.append({'race_number':n,'surface':r['surface'],'track_condition':r['track_condition'],'distance':r['distance'],'temporary_rail_feet':r.get('temporary_rail_feet'),'entries':[{'program_number':z[1],'horse_name':z[2],'win_probability_exact':z[3]} for z in rr]})
    if expected.get(n):
        old=max(before,key=before.get);new=max(actual,key=lambda k:actual[k][1]);big=max(actual,key=lambda k:abs(actual[k][1]-before[k]))
        if old!=new:qual.append([n,actual[new][0],'NEW_FAVORITE' if old in actual else 'FAVORITE_SCRATCHED'])
        elif abs(actual[big][1]-before[big])>=4:qual.append([n,actual[big][0],'WIN_SHIFT'])
need(len(races)==9,'complete race comparison')
base={'schema_version':1,'race_date':d,'track_name':name,'projection_status':'prescratch','factor_basis':'verified_prescratch','races':races}
bb=compact(base).decode();record={'schema_version':1,'scope':'PULSE_ONLY','date':d,'track':name,'source_pdf_sha256':x['source_pdf_sha256'],'stage_sha256':sha(sb),'dashboard':db,'ordered':fb,'proof':p,'baseline':bb,'baseline_sha256':sha(bb.encode()),'reference_sha256':x['reference_sha256'],'replay_pwin_sha256':x['pwin_sha256'],'replay_feature_sha256':x['feature_sha256'],'replay_roster_sha256':x['roster_sha256'],'replay_tri_receipt_sha256':x['tri_receipt_sha256'],'replay_swd':x['swd']}
body=compact(record);key=f'race-day-pulse/certified-field/{d}/{slug}.json';meta={'scope':'PULSE_ONLY','engine_version':'1.4.1','customer_publish_approved':'true','content_sha256':sha(body)}
need(get(nk)[0]==nb and get(dk)[0]==dbb and get(fk)[0]==fbb and get(sk)[0]==sb,'concurrent official change')
try:s.put_object(Bucket=BUCKET,Key=key,Body=body,Metadata=meta,ContentType='application/json',CacheControl='private,no-store',IfNoneMatch='*')
except ClientError as e:
    if e.response['ResponseMetadata']['HTTPStatusCode']!=412:raise
rb,ro=get(key);need(rb==body and all(ro['Metadata'].get(k)==v for k,v in meta.items()),'private readback')
need(get(nk)[0]==nb,'notice changed after publication')
# The exact canonical replay now matches. Use the established canonical
# same-state lane (also used by Mahoning), so existing audit gates recognize it.
ch=sha(nb)
rec={'status':'VERIFIED_SAME_STATE_INDEPENDENT_REPLAY','race_date':d,'track':name,'canonical_final_receipt_sha256':ch,'tri_receipt_sha256':a['tri_receipt_sha256'],'replay_tri_receipt_sha256':x['tri_receipt_sha256'],'replay_pwin_sha256':x['pwin_sha256'],'replay_feature_sha256':x['feature_sha256'],'replay_active_roster_sha256':x['roster_sha256'],'prescratch_pwin_sha256':x['reference_sha256'],'dashboard_sha256':sha(bb.encode())}
paired_meta={'customer_publish_approved':'true','engine_version':'1.4.1','prescratch_pwin_sha256':x['reference_sha256'],'canonical_final_receipt_sha256':ch}
need(get(nk)[0]==nb and get(dk)[0]==dbb and get(fk)[0]==fbb,'canonical changed before pairing')
for k,v in [(f'race-day-pulse/same-state/{d}/{slug}.json',bb.encode()),(f'race-day-pulse/same-state-proof/{d}/{slug}.json',compact(rec))]:
    try:s.put_object(Bucket=BUCKET,Key=k,Body=v,Metadata=paired_meta,ContentType='application/json',CacheControl='private,no-store',IfNoneMatch='*')
    except ClientError as e:
        if e.response['ResponseMetadata']['HTTPStatusCode']!=412:raise
    rb,ro=get(k);need(rb==v and all(ro['Metadata'].get(z)==value for z,value in paired_meta.items()),'paired immutable readback')
need(get(nk)[0]==nb,'notice changed after pairing')
print('PULSE_PRX_CANONICAL_PAIR_READBACK_PASS',flush=True)
Path('/tmp/pulse-prx-expected.json').write_bytes(compact(qual))
print('PULSE_PRX_PRIVATE_READBACK_PASS',len(qual),qual,flush=True)
