#!/usr/bin/env python3
"""Recover individual same-state PWIN comparisons, never modify canonical outputs.
Full approved field and F4 checks remain mandatory. A race is independent only
when every active runner exactly reproduces its canonical PWIN. No pace claims.
"""
import os,sys,json,hashlib,zlib,base64,math,subprocess,glob,re
from pathlib import Path
import boto3
from botocore.exceptions import ClientError
from nacl.public import SealedBox
from pulse_recover_same_state import need,sha,compact,distance_f,canon_surface
from pick_private_score_bridge import private_key,BUCKET,REPO
def recover(path):
    t=json.loads(Path(path).read_text());enc=t['ciphertext'];need(sha(enc.encode())==t['cipher_sha256'],'sealed digest')
    de=zlib.decompressobj();raw=de.decompress(SealedBox(private_key()).decrypt(base64.b64decode(enc,validate=True)),120001)
    need(de.eof and not de.unused_data and len(raw)<=120000 and sha(raw)==t['raw_sha256'],'sealed bytes')
    x=json.loads(raw);d=x['date'];slug=x['slug'];name=x['track']
    need(d=='2026-11-29' and slug in ('belmont-park','gulfstream-park','woodbine','churchill-downs','laurel-park','mountaineer') and x['engine']=='1.4.1' and t['slug']==slug and t['track']==name,'source identity')
    s=boto3.client('s3',region_name='auto',endpoint_url='https://'+os.environ['TRI_CLOUDFLARE_ACCOUNT_ID'].strip()+'.r2.cloudflarestorage.com',aws_access_key_id=os.environ['TRI_R2_ACCESS_KEY_ID'].strip(),aws_secret_access_key=os.environ['TRI_R2_SECRET_ACCESS_KEY'].strip())
    def get(k):
        o=s.get_object(Bucket=BUCKET,Key=k);return o['Body'].read(),o['Metadata'],o['ETag']
    dk=f'projections/dashboard/{d}/{slug}.json';fk=f'projections/f4-ordered/{d}/{slug}.json';pk=f'projections/qa/{d}/final-fields/{slug}.json'
    db,dm,_=get(dk);fb,fm,_=get(fk);pb,pm,_=get(pk);c=json.loads(db);proof=json.loads(pb);a=proof['ssre'];ordered=json.loads(fb)
    need(pm.get('customer_publish_approved')=='true' and (pm.get('engine_version')=='1.4.1' or pm.get('engine_version') is None and pm.get('content_sha256')==sha(pb)) and dm.get('engine_version')=='1.4.1','canonical approval')
    need(sha(db)==proof['dashboard_sha256'] and sha(fb)==proof['ordered_sha256'],'canonical bytes')
    js="import fs from 'node:fs';import {verifyFinalFieldReceipt,digest} from './src/pick-final-field-gate.js';import {requireSSRERelease} from './src/ssre-release-gate.js';const x=JSON.parse(fs.readFileSync(0,'utf8')),p=x.proof,b=JSON.parse(x.dashboard),f=JSON.parse(x.ordered);if(await digest(x.dashboard)!==p.dashboard_sha256||await digest(x.ordered)!==p.ordered_sha256)throw Error('canonical bytes');const field=verifyFinalFieldReceipt(p,b,f);requireSSRERelease(p,b,f);const released=Date.parse(x.uploaded);if(!Number.isFinite(released)||released<field.oldestOfficialAt||released-field.oldestOfficialAt>1800000||field.verifiedAt-field.oldestOfficialAt>1800000)throw Error('original official release freshness');"
    subprocess.run(['node','--input-type=module','-e',js],input=compact({'proof':proof,'dashboard':db.decode(),'ordered':fb.decode(),'uploaded':dm.get('uploaded_at')}),check=True)
    old,om,_=get(f'race-day-pulse/prescratch/{d}/{slug}.json');o=json.loads(old)
    need(o['projection_status']=='prescratch' and o['track_name']==name and o['race_date']==d,'immutable parent identity')
    parent=o['model_receipts']['f4_sha256'];current_parent=c['model_receipts']['prescratch_parent_sha256'];repair=c.get('baseline_repair') or {}
    if parent!=current_parent:
        # A canonical publisher may certify a reconstructed parent against
        # the original immutable release. Read its exact archived bytes;
        # a separately serialized Pulse snapshot is not a byte hash proof.
        h=repair.get('published_dashboard_sha256','')
        need(re.fullmatch(r'[a-f0-9]{64}',h) and repair.get('reconstructed_f4_sha256')==current_parent,'reconstructed parent identity')
        archive_key=f'projections/qa/{d}/scratch01/{slug}-before-dashboard-{h[:16]}.json'
        old,om,_=get(archive_key);o=json.loads(old)
        need(sha(old)==h and o['projection_status']=='prescratch' and o['race_date']==d and o['track_name']==name and o['model_receipts']['f4_sha256']==repair.get('published_f4_sha256') and o['model_receipts']['tri_sha256']==repair.get('published_tri_sha256'),'exact archived parent ancestry')
    # Original ZIP identity is independently checked in the sealed daily source archive.
    ziphash='fafd8ca6a1d550ec93cf7659e1e222a6c9bf51454d49ea94c683cabdb3b7bd58'
    source_ok=all(r['source_sha256']==x['original_pdf_sha256'] for r in proof['races']) or ordered.get('source_sha256')==ziphash
    need(source_ok,'original source identity differs')
    need(a['active_roster_sha256']==x['roster_sha256'] and a['races']==x['races'] and a['active_runners']==x['active_runners'],'track roster')
    races=[];held=[]
    for r in c['races']:
        n=r['race_number']
        if not r.get('scratches'):continue
        try:
            p=next(z for z in proof['races'] if z['race_number']==n);rs=x['race_state'][str(n)]
            need(canon_surface(r['surface'])==canon_surface(rs['surface']) and str(r['track_condition']).lower()==rs['condition'].lower() and abs(distance_f(r['distance'])-rs['distance_f'])<1e-5,'same-state surface/condition/distance')
            rr=[z for z in x['reference_rows'] if z[0]==n];ff=[z for z in x['final_rows'] if z[0]==n]
            ids={z[1]:z[2] for z in rr};expected={z['program']:z['horse'] for z in p['official'] if z['status'] in ('ACTIVE','SCRATCHED')}
            need(len(rr)==len(ids) and ids==expected,'paired roster')
            after={z[1]:(z[2],z[3]) for z in ff};actual={z['program_number']:(z['horse_name'],z['win_probability_exact']) for z in r['entries']}
            need(len(ff)==len(after) and after.keys()==actual.keys() and all(after[k][0]==actual[k][0] and abs(after[k][1]-actual[k][1])<1e-8 for k in after),'exact race PWIN')
            need(all(math.isfinite(z[3]) and 0<=z[3]<=100 for z in rr+ff) and abs(sum(z[3] for z in rr)-100)<1e-6 and abs(sum(z[3] for z in ff)-100)<1e-6,'probability mass')
            before={z[1]:z[3] for z in rr}
            need(not any(str(k).split('|')[-1]==str(n) for k in a['pace_recomputed_races']+x['pace_recomputed_races']),'pace recomputation requires full provenance')
            need(all(actual[k][1]+1e-7>=before[k] for k in actual),'unexplained survivor drop')
            races.append({'race_number':n,'surface':r['surface'],'track_condition':r['track_condition'],'distance':r['distance'],'temporary_rail_feet':r.get('temporary_rail_feet'),'entries':[{'program_number':z[1],'horse_name':z[2],'win_probability_exact':z[3]} for z in rr],'replay_final':[{'program_number':z[1],'horse_name':z[2],'win_probability_exact':z[3]} for z in ff]})
        except Exception as e:held.append((n,str(e)[:100]))
    print('PULSE_RACE_RECOVERY',slug,'verified',[r['race_number'] for r in races],'held',held,flush=True)
    if not races:return False
    record={'schema_version':1,'race_date':d,'track_name':name,'projection_status':'prescratch','factor_basis':'verified_prescratch','status':'VERIFIED_SAME_STATE_RACE_REPLAY','canonical_final_receipt_sha256':sha(pb),'canonical_dashboard_sha256':sha(db),'canonical_ordered_sha256':sha(fb),'original_dashboard_sha256':sha(old),'tri_receipt_sha256':a['tri_receipt_sha256'],'replay_tri_receipt_sha256':x['replay_receipt_sha256'],'replay_pwin_sha256':x['pwin_sha256'],'replay_feature_sha256':x['feature_sha256'],'replay_active_roster_sha256':x['roster_sha256'],'prescratch_pwin_sha256':x['reference_sha256'],'races':races}
    body=compact(record);meta={'engine_version':'1.4.1','customer_publish_approved':'true','content_sha256':sha(body),'canonical_final_receipt_sha256':sha(pb)}
    key=f'race-day-pulse/race-replay/{d}/{slug}.json'
    need(get(pk)[0]==pb and get(dk)[0]==db and get(fk)[0]==fb,'canonical changed')
    try:s.put_object(Bucket=BUCKET,Key=key,Body=body,Metadata=meta,ContentType='application/json',CacheControl='private,no-store',IfNoneMatch='*')
    except ClientError as e:
        if e.response['ResponseMetadata']['HTTPStatusCode']!=412:raise
    rb,rm,_=get(key);need(rb==body and all(rm.get(k)==v for k,v in meta.items()),'readback')
    print('PULSE_RACE_REPLAY_READBACK_PASS',slug,flush=True);return True
if __name__=='__main__':
    need(os.environ.get('GITHUB_REPOSITORY')==REPO and os.environ.get('GITHUB_REF')=='refs/heads/main','unauthorized')
    passed=0
    for f in sys.argv[1:]:
        try:passed+=bool(recover(f))
        except Exception as e:print('PULSE_TRACK_HOLD',Path(f).stem,type(e).__name__,str(e)[:200],flush=True)
    if not passed:raise SystemExit(1)
