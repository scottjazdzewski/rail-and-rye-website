"""Pulse only: reconcile latest exact independently scored same-state pairs.
No writes to canonical TRI or paid-product paths. Preserve old Pulse evidence.
"""
import os,json,hashlib,zlib,base64,subprocess,sys,math
from pathlib import Path
import boto3
from nacl.public import SealedBox
from botocore.exceptions import ClientError
from pick_private_score_bridge import private_key,BUCKET,REPO
from tri_swd_interim_lock import require_receipt
def need(x,m):
    if not x:raise RuntimeError(m)
def sha(b):return hashlib.sha256(b).hexdigest()
def compact(x):return json.dumps(x,separators=(',',':'),ensure_ascii=False,allow_nan=False).encode()
need(os.environ['GITHUB_REPOSITORY']==REPO and os.environ['GITHUB_REF']=='refs/heads/main','authority')
s=boto3.client('s3',region_name='auto',endpoint_url='https://'+os.environ['TRI_CLOUDFLARE_ACCOUNT_ID'].strip()+'.r2.cloudflarestorage.com',aws_access_key_id=os.environ['TRI_R2_ACCESS_KEY_ID'].strip(),aws_secret_access_key=os.environ['TRI_R2_SECRET_ACCESS_KEY'].strip())
def get(k,optional=False):
    try:o=s.get_object(Bucket=BUCKET,Key=k);return o['Body'].read(),o
    except ClientError as e:
        if optional and e.response['Error']['Code'] in ('404','NoSuchKey','NotFound'):return None,None
        raise
def put_revision(k,body,meta):
    old,o=get(k,True)
    if old!=body or not o or any(o['Metadata'].get(a)!=b for a,b in meta.items()):
        if old is not None:
            history=k.replace('/same-state/','/same-state-history/').replace('/same-state-proof/','/same-state-proof-history/')[:-5]+'/'+sha(old)+'.json'
            try:s.put_object(Bucket=BUCKET,Key=history,Body=old,Metadata=o['Metadata'],ContentType='application/json',CacheControl='private,no-store',IfNoneMatch='*')
            except ClientError as e:
                if e.response['ResponseMetadata']['HTTPStatusCode']!=412:raise
            need(get(history)[0]==old,'archive readback')
        s.put_object(Bucket=BUCKET,Key=k,Body=body,Metadata=meta,ContentType='application/json',CacheControl='private,no-store',**({'IfMatch':o['ETag']} if o else {'IfNoneMatch':'*'}))
    rb,ro=get(k);need(rb==body and all(ro['Metadata'].get(a)==b for a,b in meta.items()),'pair readback')
def publish(file,slug,name,nr,nh,printed,expected):
    t=json.loads(Path('private-ingest/pulse-20261130/'+file).read_text());enc=t['ciphertext']
    need(t['scope']=='PULSE_ONLY' and t['date']=='2026-11-30' and sha(enc.encode())==t['cipher_sha256'],'envelope')
    dec=zlib.decompressobj();raw=dec.decompress(SealedBox(private_key()).decrypt(base64.b64decode(enc,validate=True)),200001)
    need(dec.eof and not dec.unused_data and len(raw)<=200000 and sha(raw)==t['raw_sha256'],'payload')
    x=json.loads(raw);d='2026-11-30'
    need((x['date'],x['slug'],x['track'],x['scope'])==(d,slug,name,'PULSE_ONLY'),'identity')
    tr=json.loads(x['tri_receipt']);fr=json.loads(x['f4_receipt']);g=tr['scratch_feature_guard_receipt'];u=tr['scratch_final_utility_receipt'];swd=require_receipt(tr)
    ph=tr['scored_pwin_output_sha256'];mh=tr['scored_79_feature_matrix_sha256'];rh=g['active_roster_sha256'];ref=tr['prescratch_reference_output_sha256'];th=sha(x['tri_receipt'].encode())
    need(tr['status']=='PASS_TRI_TJ_V4_PERMANENT_FORWARD_RUNTIME' and g['status']=='PASS' and tr['scratch_recalculation_engine']['version']=='1.4.1' and tr['starters']==fr['starter_rows']==nh and tr['races']==fr['race_count']==nr and u['survivor_probability_drops_without_pace_change']==0 and tr['permanent_tj_v4_role_proof']['trainer_jockey_roles_proven']==2*nh,'local TRI QA')
    need(fr['status']=='PASS' and fr['pwin_receipt_sha256']==th and fr['pwin_output_sha256']==ph and fr['consumed_feature_matrix_sha256']==mh and fr['probability_contract']['first_place_equals_frozen_tri_v137_pwin'],'local F4 binding')
    nk=f'projections/qa/{d}/final-fields/{slug}.json';dk=f'projections/dashboard/{d}/{slug}.json';fk=f'projections/f4-ordered/{d}/{slug}.json';sk=f'race-day-pulse/staging/{d}/{slug}.json'
    nb,no=get(nk);db,do=get(dk);fb,fo=get(fk);sb,so=get(sk);p=json.loads(nb);c=json.loads(db);st=json.loads(sb);a=p['ssre']
    need(no['Metadata'].get('customer_publish_approved')=='true' and do['Metadata'].get('engine_version')=='1.4.1' and sha(db)==p['dashboard_sha256'] and sha(fb)==p['ordered_sha256'],'canonical approval and bytes')
    js="import fs from 'node:fs';import {verifyFinalFieldReceipt} from './src/pick-final-field-gate.js';import {requireSSRERelease} from './src/ssre-release-gate.js';const x=JSON.parse(fs.readFileSync(0,'utf8')),b=JSON.parse(x.dashboard),f=JSON.parse(x.ordered);verifyFinalFieldReceipt(x.proof,b,f);requireSSRERelease(x.proof,b,f);"
    subprocess.run(['node','--input-type=module','-e',js],input=compact({'proof':p,'dashboard':db.decode(),'ordered':fb.decode()}),check=True)
    checks={'pwin':a['pwin_sha256']==ph,'matrix':a['feature_sha256']==mh,'roster':a['active_roster_sha256']==rh,'pace':sorted(a['pace_recomputed_races'])==sorted(g['pace_recomputed_races']),'swd':a.get('swd_interim_policy',swd)==swd,'counts':a['races']==nr and a['active_runners']==nh,'reference':a.get('prescratch_reference_output_sha256',ref)==ref}
    print('PULSE_LATEST_HASH_PARITY',slug,checks,flush=True)
    need(all(checks.values()),'exact current TRI parity')
    # The current official notice may carry a compact roster proof rather than
    # a per-race scoring PDF field. Verify the staged source, local F4 receipt,
    # and canonical conditional roster's exact PDF identity independently.
    roster=json.loads(get(f'projections/qa/{d}/conditional-roster/{slug}.json')[0])
    archive=json.loads(get(f'projections/qa/{d}/staged-release.json')[0])
    checks={'stage':so['Metadata']['content_sha256']==sha(sb) and st['source_pdf_sha256']==x['source_pdf_sha256'] and st['race_date']==d and st['slug']==slug,'f4_pdf':x['source_pdf_sha256'] in fr['source_pdf_hashes_verified_locally'].values(),'conditional_roster':roster['scoring_pdf_sha256']==x['source_pdf_sha256'] and roster['conditional_roster']==[],'official_sources':all(q.get('scoring_pdf_sha256',x['source_pdf_sha256'])==x['source_pdf_sha256'] and q.get('source_sha256') in (archive['source_sha256'],x['source_pdf_sha256']) for q in p['races'])}
    print('PULSE_LATEST_SOURCE_PARITY',slug,checks,flush=True)
    need(all(checks.values()),'source PDF')
    need(len(x['reference_rows'])==printed and len(x['final_rows'])==nh and len(c['races'])==nr,'full fields')
    races=[];qual=[]
    for r in c['races']:
        n=r['race_number'];q=next(z for z in p['races'] if z['race_number']==n);sr=next(z for z in st['races'] if z['race_number']==n)
        rr=[z for z in x['reference_rows'] if z[0]==n];ff=[z for z in x['final_rows'] if z[0]==n]
        ids={z[1]:z[2] for z in rr};before={z[1]:z[3] for z in rr};after={z[1]:(z[2],z[3]) for z in ff};actual={e['program_number']:(e['horse_name'],e['win_probability_exact']) for e in r['entries']}
        need(ids=={e['program_number']:e['horse_name'] for e in sr['entries']}=={z['program']:z['horse'] for z in q['original']},'original roster')
        need(set(ids)-set(after)==expected.get(n,set())=={e['program_number'] for e in r['scratches']}=={e['program'] for e in q['official'] if e['status']=='SCRATCHED'},'cumulative notice')
        need(after.keys()==actual.keys() and all(after[k][0]==actual[k][0] and abs(after[k][1]-actual[k][1])<1e-8 for k in after),'exact released probabilities')
        need(all(math.isfinite(z[3]) and 0<=z[3]<=100 for z in rr+ff) and abs(sum(before.values())-100)<1e-6 and abs(sum(z[1] for z in after.values())-100)<1e-6,'mass')
        if not any(str(k).split('|')[-1]==str(n) for k in a['pace_recomputed_races']):need(all(actual[k][1]+1e-7>=before[k] for k in actual),'unexplained decline')
        if slug!='mountaineer':need(str(r['track_condition']).lower()=='sloppy','Sloppy condition')
        else:need(str(r.get('track_condition','')).lower() in ('unknown','not reported','none',''),'unconfirmed condition must not be inferred')
        races.append({'race_number':n,'surface':r['surface'],'track_condition':r.get('track_condition'),'distance':r['distance'],'temporary_rail_feet':r.get('temporary_rail_feet'),'entries':[{'program_number':z[1],'horse_name':z[2],'win_probability_exact':z[3]} for z in rr]})
        if expected.get(n):
            old=max(before,key=before.get);new=max(actual,key=lambda k:actual[k][1]);big=max(actual,key=lambda k:abs(actual[k][1]-before[k]))
            if old!=new:qual.append([n,actual[new][0],'NEW_FAVORITE' if old in actual else 'FAVORITE_SCRATCHED'])
            elif abs(actual[big][1]-before[big])>=4:qual.append([n,actual[big][0],'WIN_SHIFT'])
    base={'schema_version':1,'race_date':d,'track_name':name,'projection_status':'prescratch','factor_basis':'verified_prescratch','races':races};bb=compact(base);ch=sha(nb)
    rec={'status':'VERIFIED_SAME_STATE_INDEPENDENT_REPLAY','race_date':d,'track':name,'canonical_final_receipt_sha256':ch,'tri_receipt_sha256':a['tri_receipt_sha256'],'replay_tri_receipt_sha256':th,'replay_pwin_sha256':ph,'replay_feature_sha256':mh,'replay_active_roster_sha256':rh,'prescratch_pwin_sha256':ref,'dashboard_sha256':sha(bb)}
    meta={'customer_publish_approved':'true','engine_version':'1.4.1','prescratch_pwin_sha256':ref,'canonical_final_receipt_sha256':ch}
    need(get(nk)[0]==nb and get(dk)[0]==db and get(fk)[0]==fb,'concurrent official release')
    put_revision(f'race-day-pulse/same-state/{d}/{slug}.json',bb,meta)
    need(get(nk)[0]==nb,'notice changed')
    put_revision(f'race-day-pulse/same-state-proof/{d}/{slug}.json',compact(rec),meta)
    need(get(nk)[0]==nb and get(dk)[0]==db and get(fk)[0]==fb,'concurrent release after pair')
    print('PULSE_LATEST_PAIR_PASS',slug,qual,flush=True)
    return qual
tracks=[
 ('mvr-latest-sealed.json','mahoning-valley','Mahoning Valley',8,49,64,{2:{'2','5','6'},3:{'6','7'},4:{'1','3','4','8'},5:{'4','10'},7:{'6'},8:{'3','4','5'}}),
 ('mnr-latest-sealed.json','mountaineer','Mountaineer',8,61,70,{1:{'2','9'},3:{'7'},5:{'11'},6:{'2'},7:{'3'},8:{'5','6','11'}}),
 ('prx-scratch02-sealed.json','parx-racing','Parx Racing',9,58,66,{2:{'4','6'},4:{'6'},5:{'3'},6:{'6'},7:{'3','4'},9:{'4'}})]
ok={};failed=[]
for args in tracks:
    try:ok[args[2]]=publish(*args)
    except Exception as e:failed.append(args[1]);print('PULSE_LATEST_HOLD',args[1],type(e).__name__,str(e)[:200],flush=True)
Path('/tmp/pulse-latest-expected.json').write_bytes(compact(ok))
print('PULSE_LATEST_SUMMARY',list(ok),failed,flush=True)
need(ok,'no track released')
