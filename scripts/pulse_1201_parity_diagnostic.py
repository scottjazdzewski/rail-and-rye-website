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
# Read-only diagnostic; never publish or expose proprietary features.
def unpack(t):
    enc=t['ciphertext'];need(sha(enc.encode())==t['cipher_sha256'],'cipher hash')
    z=zlib.decompressobj();raw=z.decompress(SealedBox(private_key()).decrypt(base64.b64decode(enc,validate=True)),500001)
    need(z.eof and len(raw)<=500000 and sha(raw)==t['raw_sha256'],'raw hash')
    return json.loads(raw)
for code,slug,filename in [('prx','parx-racing','prx-scratch-rev2.json'),('zia','zia-park','zia-scratch.json'),('mnr','mountaineer','mnr-scratch.json')]:
    try:
        x=unpack(json.loads(Path('private-ingest/pulse-20261201/'+code+'-latest-sealed.json').read_text()))
        y=json.loads(Path('private-ingest/20261201/'+filename).read_text())
        m=next(t for t in y['manifest']['tracks'] if t['slug']==slug)
        z=unpack({**m,'ciphertext':y['encrypted'][slug]})
        a=json.loads(x['tri_receipt']);b=json.loads(base64.b64decode(z['tri_receipt_raw_b64'])) if 'tri_receipt_raw_b64' in z else z['tri_receipt']
        keys=['frozen_runtime_archive_sha256','scored_pwin_output_sha256','scored_79_feature_matrix_sha256','prescratch_reference_output_sha256','swd_interim_policy','condition_receipt','scratch_recalculation_engine','starters','races','permanent_tj_v4_role_proof']
        print('PULSE_PARITY_DIAGNOSTIC',slug,{k:a.get(k)==b.get(k) for k in keys},flush=True)
        print('PULSE_PARITY_INPUT_KEYS',slug,sorted(k for k in set(a)|set(b) if a.get(k)!=b.get(k)),flush=True)
        for k in ['scratch_feature_guard_receipt','permanent_tj_v4_role_proof']:
            av=a.get(k,{});bv=b.get(k,{})
            print('PULSE_PARITY_SUBKEYS',slug,k,[j for j in sorted(set(av)|set(bv)) if av.get(j)!=bv.get(j)],flush=True)
        for r in z['card']['races']:
            n=r['race_number'];actual={e['program_number']:e['win_probability_exact'] for e in r['entries']};ours={v[1]:v[3] for v in x['final_rows'] if v[0]==n}
            if set(actual)!=set(ours):print('PULSE_ROSTER_DIFFERENCE',slug,n,sorted(set(actual)^set(ours)),flush=True);continue
            print('PULSE_SCORE_DIFFERENCE',slug,n,max(abs(v-ours[k]) for k,v in actual.items()),flush=True)
    except Exception as e:print('PULSE_DIAGNOSTIC_HOLD',slug,type(e).__name__,str(e)[:120],flush=True)
