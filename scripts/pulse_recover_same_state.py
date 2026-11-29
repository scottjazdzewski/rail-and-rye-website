#!/usr/bin/env python3
"""Pulse-only paired SSRE recovery from encrypted independent replay evidence.
All writes are private Pulse namespaces and bound to exact existing canonical
PWIN/F4, source, roster, model matrix and the approved final-field receipt.
No paid-product writes, source reconstruction or probability normalization.
"""
import os,sys,json,hashlib,zlib,base64,math,subprocess,re
from pathlib import Path
from fractions import Fraction
import boto3
from botocore.exceptions import ClientError
from nacl.public import SealedBox
from pick_private_score_bridge import private_key,BUCKET,REPO
def need(ok,msg):
    if not ok:raise RuntimeError(msg)
def sha(b):return hashlib.sha256(b).hexdigest()
def compact(x):return json.dumps(x,separators=(',',':'),ensure_ascii=False,allow_nan=False).encode()
def distance_f(text):
    s=str(text).strip().lower().replace('miles','m').replace('mile','m').replace('furlongs','f').replace('furlong','f').replace('yards','y').replace('yard','y')
    s=re.sub(r'\s+',' ',s)
    def num(v):return float(sum(Fraction(x) for x in v.strip().split()))
    pat=r'([0-9]+(?:\.[0-9]+)?(?:\s+[0-9]+/[0-9]+)?|[0-9]+/[0-9]+)\s*(m|f|y)(?:\b|$)'
    m=list(re.finditer(pat,s))
    if not m:raise RuntimeError('Unrecognized canonical distance')
    if re.sub(pat,'',s).strip(' ,+'):raise RuntimeError('Unrecognized canonical distance suffix')
    return sum(num(x[1])*{'m':8,'f':1,'y':1/220}[x[2]] for x in m)
def canon_surface(v):
    s=str(v).lower().strip()
    return {'all weather':'synthetic','all-weather':'synthetic','tapeta':'synthetic','inner turf':'turf','outer turf':'turf'}.get(s,s)
def recover(t):
    enc=t['ciphertext'];need(sha(enc.encode())==t['cipher_sha256'],'sealed transfer digest')
    dec=zlib.decompressobj();raw=dec.decompress(SealedBox(private_key()).decrypt(base64.b64decode(enc,validate=True)),120001)
    need(dec.eof and not dec.unused_data and len(raw)<=120000 and sha(raw)==t['raw_sha256'],'local replay payload digest')
    x=json.loads(raw);d=t['date'];slug=t['slug'];name=t['track']
    need(x['date']==d and x['track']==name and x['slug']==slug and x['engine']=='1.4.1','replay identity')
    need(d=='2026-11-29' and slug in ('woodbine','gulfstream-park','belmont-park','laurel-park'),'authorized racing date and track')
    s=boto3.client('s3',region_name='auto',endpoint_url='https://'+os.environ['TRI_CLOUDFLARE_ACCOUNT_ID'].strip()+'.r2.cloudflarestorage.com',aws_access_key_id=os.environ['TRI_R2_ACCESS_KEY_ID'].strip(),aws_secret_access_key=os.environ['TRI_R2_SECRET_ACCESS_KEY'].strip())
    def get(k):
        o=s.get_object(Bucket=BUCKET,Key=k);return o['Body'].read(),o['Metadata']
    dk=f'projections/dashboard/{d}/{slug}.json';fk=f'projections/f4-ordered/{d}/{slug}.json';pk=f'projections/qa/{d}/final-fields/{slug}.json'
    db,dm=get(dk);fb,fm=get(fk);pb,pm=get(pk);c=json.loads(db);proof=json.loads(pb);a=proof['ssre']
    need(pm.get('customer_publish_approved')=='true' and (pm.get('content_sha256')==sha(pb) or pm.get('engine_version')=='1.4.1') and a['version']=='1.4.1' and dm.get('engine_version')=='1.4.1','canonical final approval')
    need(sha(db)==proof['dashboard_sha256'] and sha(fb)==proof['ordered_sha256'],'canonical final bytes')
    js="import fs from 'node:fs';import {verifyFinalFieldReceipt,digest} from './src/pick-final-field-gate.js';import {requireSSRERelease} from './src/ssre-release-gate.js';const x=JSON.parse(fs.readFileSync(0,'utf8')),p=x.proof,b=JSON.parse(x.dashboard),f=JSON.parse(x.ordered);if(await digest(x.dashboard)!==p.dashboard_sha256||await digest(x.ordered)!==p.ordered_sha256)throw Error('canonical bytes');const field=verifyFinalFieldReceipt(p,b,f);requireSSRERelease(p,b,f);const released=Date.parse(x.uploaded);if(!Number.isFinite(released)||released<field.oldestOfficialAt||released-field.oldestOfficialAt>1800000||field.verifiedAt-field.oldestOfficialAt>1800000)throw Error('original official release freshness');"
    subprocess.run(['node','--input-type=module','-e',js],input=compact({'proof':proof,'dashboard':db.decode(),'ordered':fb.decode(),'uploaded':dm.get('uploaded_at')}),check=True)
    checks={'pwin':a['pwin_sha256']==x['pwin_sha256'],'matrix':a['feature_sha256']==x['feature_sha256'],'roster':a['active_roster_sha256']==x['roster_sha256'],'pdf':all(r['source_sha256']==x['original_pdf_sha256'] for r in proof['races']),'pace':sorted(a['pace_recomputed_races'])==sorted(x['pace_recomputed_races']),'field':a['races']==x['races'] and a['active_runners']==x['active_runners']}
    print('PULSE_EXACT_REPLAY_MATCH',slug,json.dumps(checks),flush=True)
    need(all(checks.values()),'Independent replay differs from canonical release; no Pulse write')
    need(a.get('prescratch_reference_output_sha256',x['reference_sha256'])==x['reference_sha256'],'reference conflict')
    old,om=get(f'race-day-pulse/prescratch/{d}/{slug}.json');original=json.loads(old)
    need(original['projection_status']=='prescratch' and original['track_name']==name and original['race_date']==d and original['model_receipts']['f4_sha256']==c['model_receipts']['prescratch_parent_sha256'],'immutable original ancestry')
    races=[]
    for r in c['races']:
        n=r['race_number'];p=next(z for z in proof['races'] if z['race_number']==n)
        rs=x['race_state'][str(n)]
        need(canon_surface(r['surface'])==canon_surface(rs['surface']) and str(r['track_condition']).lower()==rs['condition'].lower() and abs(distance_f(r['distance'])-rs['distance_f'])<1e-5,'same-state surface/condition/distance')
        rr=[z for z in x['reference_rows'] if z[0]==n];ids={z[1]:z[2] for z in rr}
        # Active draw-ins are part of the certified final-state population. No
        # NOT_DRAWN entry may affect the reference mass. Use official identities.
        expected={z['program']:z['horse'] for z in p['official'] if z['status'] in ('ACTIVE','SCRATCHED')}
        need(len(rr)==len(ids) and ids==expected,'exact paired roster')
        need(all(math.isfinite(z[3]) and 0<=z[3]<=100 for z in rr) and abs(sum(z[3] for z in rr)-100)<1e-6,'paired probability mass')
        before={z[1]:z[3] for z in rr}
        if not any(str(k).split('|')[-1]==str(n) for k in a['pace_recomputed_races']):
            need(all(z['win_probability_exact']+1e-7>=before[z['program_number']] for z in r['entries']),'unexplained survivor drop')
        races.append({'race_number':n,'surface':r['surface'],'track_condition':r['track_condition'],'distance':r['distance'],'temporary_rail_feet':r.get('temporary_rail_feet'),'entries':[{'program_number':z[1],'horse_name':z[2],'win_probability_exact':z[3]} for z in rr]})
    base={'schema_version':1,'race_date':d,'track_name':name,'projection_status':'prescratch','factor_basis':'verified_prescratch','races':races}
    bb=compact(base);bh=sha(bb)
    rec={'status':'VERIFIED_SAME_STATE_INDEPENDENT_REPLAY','race_date':d,'track':name,'canonical_final_receipt_sha256':sha(pb),'tri_receipt_sha256':a['tri_receipt_sha256'],'replay_tri_receipt_sha256':x['replay_receipt_sha256'],'replay_pwin_sha256':x['pwin_sha256'],'replay_feature_sha256':x['feature_sha256'],'replay_active_roster_sha256':x['roster_sha256'],'prescratch_pwin_sha256':x['reference_sha256'],'dashboard_sha256':bh}
    rb=compact(rec);meta={'customer_publish_approved':'true','engine_version':'1.4.1','prescratch_pwin_sha256':x['reference_sha256'],'canonical_final_receipt_sha256':sha(pb)}
    need(get(pk)[0]==pb and get(dk)[0]==db and get(fk)[0]==fb,'concurrent change; no Pulse write')
    for k,b in [(f'race-day-pulse/same-state/{d}/{slug}.json',bb),(f'race-day-pulse/same-state-proof/{d}/{slug}.json',rb)]:
        try:s.put_object(Bucket=BUCKET,Key=k,Body=b,Metadata=meta,ContentType='application/json',CacheControl='private,no-store',IfNoneMatch='*')
        except ClientError as e:
            if e.response['ResponseMetadata']['HTTPStatusCode']!=412:raise
        stored,md=get(k);need(stored==b and all(md.get(a)==v for a,v in meta.items()),'Pulse private write readback')
    need(get(pk)[0]==pb,'canonical final field changed')
    print('PULSE_SAME_STATE_REPLAY_PRIVATE_READBACK_PASS',slug,'races='+str(len(races)),flush=True)
if __name__=='__main__':
    need(os.environ.get('GITHUB_REPOSITORY')==REPO and os.environ.get('GITHUB_REF')=='refs/heads/main','Unauthorized recovery')
    results=[]
    for fn in sys.argv[1:]:
        t=json.loads(Path(fn).read_text())
        try:recover(t);results.append((t['slug'],'PASS'))
        except Exception as e:
            print('PULSE_TRACK_HELD',t.get('slug'),type(e).__name__,str(e)[:200],flush=True);results.append((t.get('slug'),'HELD'))
    print('PULSE_RECOVERY_RESULTS',json.dumps(results),flush=True)
    if not any(v=='PASS' for _,v in results):raise SystemExit(1)
