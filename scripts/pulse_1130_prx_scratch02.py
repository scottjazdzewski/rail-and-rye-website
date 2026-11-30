"""Release current independently scored Parx Pulse field only; no paid writes."""
import os,json,hashlib,zlib,base64,subprocess,math,copy
from pathlib import Path
from datetime import datetime,timezone
import boto3
from nacl.public import SealedBox
from botocore.exceptions import ClientError
from pick_private_score_bridge import private_key,BUCKET,REPO
from tri_swd_interim_lock import require_receipt
def need(v,m):
    if not v:raise RuntimeError(m)
def sha(b):return hashlib.sha256(b).hexdigest()
def compact(x):return json.dumps(x,separators=(',',':'),ensure_ascii=False,allow_nan=False).encode()
def stamp(v):return datetime.fromisoformat(v.replace('Z','+00:00'))
need(os.environ['GITHUB_REPOSITORY']==REPO and os.environ['GITHUB_REF']=='refs/heads/main','authority')
t=json.loads(Path('private-ingest/pulse-20261130/prx-scratch02-sealed.json').read_text());enc=t['ciphertext']
need(t['scope']=='PULSE_ONLY' and t['date']=='2026-11-30' and sha(enc.encode())==t['cipher_sha256'],'envelope')
dec=zlib.decompressobj();raw=dec.decompress(SealedBox(private_key()).decrypt(base64.b64decode(enc,validate=True)),150001)
need(dec.eof and not dec.unused_data and len(raw)<=150000 and sha(raw)==t['raw_sha256'],'payload')
x=json.loads(raw);d='2026-11-30';slug='parx-racing';name='Parx Racing';a=x['ssre']
need((x['date'],x['slug'],x['track'],x['scope'])==(d,slug,name,'PULSE_ONLY'),'identity')
tr=json.loads(x['tri_receipt']);fr=json.loads(x['f4_receipt']);g=tr['scratch_feature_guard_receipt'];u=tr['scratch_final_utility_receipt']
need(sha(x['tri_receipt'].encode())==a['tri_receipt_sha256'] and sha(x['f4_receipt'].encode())==a['f4_receipt_sha256'],'receipt bytes')
need(require_receipt(tr)==a['swd_interim_policy'] and tr['scored_pwin_output_sha256']==a['pwin_sha256']==fr['pwin_output_sha256'] and tr['scored_79_feature_matrix_sha256']==a['feature_sha256']==fr['consumed_feature_matrix_sha256'] and tr['prescratch_reference_output_sha256']==a['prescratch_reference_output_sha256'] and g['active_roster_sha256']==a['active_roster_sha256'] and fr['status']=='PASS' and fr['pwin_receipt_sha256']==a['tri_receipt_sha256'] and fr['parent_prescratch_receipt_sha256']==x['parent_f4_sha256'],'paired engine binding')
need(a['version']=='1.4.1' and tr['starters']==fr['starter_rows']==58 and tr['races']==fr['race_count']==9 and u['survivor_probability_drops_without_pace_change']==0 and g['pace_recomputed_races']==[] and tr['permanent_tj_v4_role_proof']['trainer_jockey_roles_proven']==116,'active field QA')
need(fr['output_hashes']['TRI_F4_V2_20261130_SCRATCH_FINAL_RUNNER_POSITIONS.csv']==a['f4_positions_sha256'] and fr['output_hashes']['TRI_F4_V2_20261130_SCRATCH_FINAL_ORDERED_PREFIXES.csv']==x['prefix_sha256'],'F4 outputs')
s=boto3.client('s3',region_name='auto',endpoint_url='https://'+os.environ['TRI_CLOUDFLARE_ACCOUNT_ID'].strip()+'.r2.cloudflarestorage.com',aws_access_key_id=os.environ['TRI_R2_ACCESS_KEY_ID'].strip(),aws_secret_access_key=os.environ['TRI_R2_SECRET_ACCESS_KEY'].strip())
def get(k,optional=False):
    try:o=s.get_object(Bucket=BUCKET,Key=k);return o['Body'].read(),o
    except ClientError as e:
        if optional and e.response['Error']['Code'] in ('404','NoSuchKey','NotFound'):return None,None
        raise
nk=f'projections/qa/{d}/final-fields/{slug}.json';ik=f'pick-tickets/certified-fields/{d}/{slug}.json';sk=f'race-day-pulse/staging/{d}/{slug}.json'
nb,no=get(nk);n=json.loads(nb);ib,io=get(ik);src=json.loads(ib);p=copy.deepcopy(src['proof']);c=json.loads(src['dashboard']);ordered=json.loads(src['ordered'])
need(io['Metadata'].get('customer_publish_approved')=='true' and io['Metadata'].get('content_sha256')==sha(ib),'official evidence approval')
need(n['latest_notice_sha256']==p['latest_notice_sha256']==x['notice_sha256'] and stamp(n['latest_notice_received_at'])==stamp(p['latest_notice_received_at'])==stamp(x['observed_at']) and 0<=(datetime.now(timezone.utc)-stamp(x['observed_at'])).total_seconds()<1800,'latest official notice')
need(sha(src['dashboard'].encode())==p['dashboard_sha256'] and sha(src['ordered'].encode())==p['ordered_sha256'],'official source bytes')
js="import fs from 'node:fs';import {verifyFinalFieldReceipt} from './src/pick-final-field-gate.js';import {requireSSRERelease} from './src/ssre-release-gate.js';const x=JSON.parse(fs.readFileSync(0,'utf8')),b=JSON.parse(x.dashboard),f=JSON.parse(x.ordered);verifyFinalFieldReceipt(x.proof,b,f);requireSSRERelease(x.proof,b,f);"
subprocess.run(['node','--input-type=module','-e',js],input=ib,check=True)
sb,so=get(sk);st=json.loads(sb)
need(so['Metadata']['content_sha256']==sha(sb) and st['source_pdf_sha256']==x['source_pdf_sha256'] and st['race_date']==d and st['slug']==slug,'staged PDF')
need(fr['source_pdf_hashes_verified_locally']['11302026TFUSPRX99.pdf']==x['source_pdf_sha256'],'F4 PDF')
# The official independent proof has a compact field schema. Recover race title,
# post time and geometry from the immutable staged/previous Race Card metadata,
# never its obsolete runner probabilities.
canonical=json.loads(get(f'projections/dashboard/{d}/{slug}.json')[0])
need(canonical['race_date']==d and canonical['track_name']==name and len(canonical['races'])==9,'race metadata identity')
expected={2:{'4','6'},4:{'6'},5:{'3'},6:{'6'},7:{'3','4'},9:{'4'}}
need(len(x['reference_rows'])==66 and len(x['final_rows'])==58 and len(c['races'])==len(p['races'])==9,'complete fields')
baseline=[];qual=[];maxdiff=0
for r in c['races']:
    k=r['race_number'];q=next(z for z in p['races'] if z['race_number']==k);sr=next(z for z in st['races'] if z['race_number']==k)
    rr=[z for z in x['reference_rows'] if z[0]==k];ff=[z for z in x['final_rows'] if z[0]==k];old={e['program_number']:e for e in r['entries']}
    ids={z[1]:z[2] for z in rr};before={z[1]:z[3] for z in rr};after={z[1]:z for z in ff}
    metadata=next(z for z in canonical['races'] if z['race_number']==k)
    for field,value in metadata.items():
        if field not in ('entries','scratches','scratch_count','field_size','pace','pace_meta'):r.setdefault(field,value)
    need(str(r['track_condition']).lower()=='sloppy' and str(r['surface']).lower()==str(sr['surface']).lower()=='dirt','condition')
    if 'field_size' in r:r['field_size']=len(ff)
    need(ids=={e['program_number']:e['horse_name'] for e in sr['entries']}=={z['program']:z['horse'] for z in q['original']},'original roster')
    need(set(ids)-set(after)==expected.get(k,set())=={e['program_number'] for e in r['scratches']}=={e['program'] for e in q['official'] if e['status']=='SCRATCHED'},'cumulative scratches')
    need(set(after)==set(old) and all(after[j][2]==old[j]['horse_name']==ids[j] and after[j][3]+1e-7>=before[j] and abs(after[j][4]['exact_p1']*100-after[j][3])<1e-9 for j in after),'active runner identity and PWIN/F4')
    need(abs(sum(before.values())-100)<1e-6 and abs(sum(z[3] for z in ff)-100)<1e-6,'probability mass')
    maxdiff=max(maxdiff,max(abs(old[z[1]]['win_probability_exact']-z[3]) for z in ff))
    ranked=sorted(ff,key=lambda z:(-z[3],z[1]))
    # Only the fields consumed by Pulse and its F4 validator are exported.
    # The independent Pick field is used for official roster/race metadata,
    # not for scoring probabilities or ranks.
    r['entries']=[{'program_number':z[1],'horse_name':z[2],'win_probability_exact':z[3],'f4_probabilities':z[4],'rank':i+1} for i,z in enumerate(ranked)]
    baseline.append({'race_number':k,'surface':r['surface'],'track_condition':r['track_condition'],'distance':r['distance'],'temporary_rail_feet':r.get('temporary_rail_feet'),'entries':[{'program_number':z[1],'horse_name':z[2],'win_probability_exact':z[3]} for z in rr]})
    if expected.get(k):
        orig=max(before,key=before.get);new=max(after,key=lambda j:after[j][3]);big=max(after,key=lambda j:abs(after[j][3]-before[j]))
        if orig!=new:qual.append([k,after[new][2],'NEW_FAVORITE' if orig in after else 'FAVORITE_SCRATCHED'])
        elif abs(after[big][3]-before[big])>=4:qual.append([k,after[big][2],'WIN_SHIFT'])
need(len(qual)==3,'qualifier count')
line={'tri_sha256':a['tri_receipt_sha256'],'f4_sha256':a['f4_receipt_sha256'],'prescratch_parent_sha256':x['parent_f4_sha256'],'official_changes_sha256':p['official_changes_sha256']}
c.update(model_receipts=line,projection_status='scratch_final',factor_basis='verified_scratch_final',ssre_version='1.4.1')
ordered.update(races=x['models'],f4_receipt_sha256=a['f4_receipt_sha256'],prefix_file_sha256=x['prefix_sha256'],dashboard_receipts=line,scratch_state='SCRATCH_FINAL')
db=compact(c).decode();fb=compact(ordered).decode();p.update(ssre=a,dashboard_sha256=sha(db.encode()),ordered_sha256=sha(fb.encode()))
base={'schema_version':1,'race_date':d,'track_name':name,'projection_status':'prescratch','factor_basis':'verified_prescratch','races':baseline};bb=compact(base).decode()
record={'schema_version':1,'scope':'PULSE_ONLY','date':d,'track':name,'source_pdf_sha256':x['source_pdf_sha256'],'stage_sha256':sha(sb),'dashboard':db,'ordered':fb,'proof':p,'baseline':bb,'baseline_sha256':sha(bb.encode()),'reference_sha256':a['prescratch_reference_output_sha256'],'replay_pwin_sha256':a['pwin_sha256'],'replay_feature_sha256':a['feature_sha256'],'replay_roster_sha256':a['active_roster_sha256'],'replay_tri_receipt_sha256':a['tri_receipt_sha256'],'replay_swd':a['swd_interim_policy']}
subprocess.run(['node','--input-type=module','-e',js],input=compact(record),check=True)
body=compact(record);key=f'race-day-pulse/certified-field/{d}/{slug}.json';meta={'scope':'PULSE_ONLY','engine_version':'1.4.1','customer_publish_approved':'true','content_sha256':sha(body)}
old,oo=get(key,True)
if old!=body:
    if old:
        previous=json.loads(old);need(stamp(previous['proof']['latest_notice_received_at'])<stamp(p['latest_notice_received_at']),'older or conflicting Pulse revision')
        history=f'race-day-pulse/certified-field-history/{d}/{slug}/{sha(old)}.json'
        try:s.put_object(Bucket=BUCKET,Key=history,Body=old,Metadata=oo['Metadata'],ContentType='application/json',CacheControl='private,no-store',IfNoneMatch='*')
        except ClientError as e:
            if e.response['ResponseMetadata']['HTTPStatusCode']!=412:raise
        need(get(history)[0]==old,'immutable history')
    need(get(nk)[0]==nb and get(ik)[0]==ib and get(sk)[0]==sb and get(key,True)[0]==old,'concurrent notice/field change')
    s.put_object(Bucket=BUCKET,Key=key,Body=body,Metadata=meta,ContentType='application/json',CacheControl='private,no-store',**({'IfMatch':oo['ETag']} if oo else {'IfNoneMatch':'*'}))
rb,ro=get(key);need(rb==body and all(ro['Metadata'].get(k)==v for k,v in meta.items()) and get(nk)[0]==nb,'release readback')
Path('/tmp/pulse-prx-expected.json').write_bytes(compact(qual))
print('PULSE_PRX_SCRATCH02_PRIVATE_PASS',qual,'max_shared_PWIN_difference',maxdiff,flush=True)
