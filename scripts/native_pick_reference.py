"""Stage owner-approved assumed-minimum references; never publish an official Pick packet."""
import json, re, math
from decimal import Decimal
from datetime import date, datetime, time, timezone
from zoneinfo import ZoneInfo
from pathlib import Path
from daily_release import Storage, need, sha, h64, compact, open_sealed
POLICY='OWNER_DEFAULT_MINIMUM_50_CENTS_V1'
MODE='native_timeform_pick_reference_v1'

def validate_row(row,fields,allow_assumed_base=False):
    need(set(row)=={'name','races','unit_cents','unit_basis','minimum_total_cents','minimum_verified','ticket'},'Reference row shape')
    rs=row['races'];u=row['unit_cents'];t=row['ticket']
    need(isinstance(row['name'],str) and 0<len(row['name'])<=100 and len(rs) in (3,4,5,6) and all(type(r) is int for r in rs) and rs==list(range(rs[0],rs[0]+len(rs))),'Reference pool')
    need(type(u) is int and 0<u<=10000 and (row['unit_basis'] in ('PRINTED_EXPLICIT','PINNED_EXISTING_TRACK_POOL_REGISTRY','PINNED_EXISTING_DECIMAL_CENT_NOTATION') or (allow_assumed_base and row['unit_basis']=='OWNER_DEFAULT_BASE_50_CENTS' and u==50)),'Reference denomination')
    minimum=max(u,((50+u-1)//u)*u)
    need(row['minimum_total_cents']==minimum and row['minimum_verified'] is False,'Assumed minimum')
    need(set(t)=={'legs','combinations','cost_cents','projected_hit_rate'} and len(t['legs'])==len(rs),'Reference ticket shape')
    coverage=[];combos=1
    for r,leg in zip(rs,t['legs']):
        need(r in fields and set(leg)=={'race','programs','coverage'} and leg['race']==r,'Reference race')
        f=fields[r];p=leg['programs']
        need(p and len(set(p))==len(p) and set(p)<=set(f) and all(re.fullmatch('[0-9]+',k) for k in f),'Unverified wagering interest')
        v=sum(f[k] for k in p);need(abs(v-Decimal(leg['coverage']))<Decimal('1e-10'),'Reference leg coverage')
        coverage.append(v);combos*=len(p)
    need(t['combinations']==combos and t['cost_cents']==combos*u and t['cost_cents']>=minimum and abs(math.prod(coverage)-Decimal(t['projected_hit_rate']))<Decimal('1e-10'),'Reference arithmetic')
def run(control,storage=None,now=None):
    if control.get("reference",{}).get("edition")=="OWNER_TIMEFORM_COMPETITIVE_PICK_V2":
        from competitive_native_pick import run as competitive_run
        return competitive_run(control,storage,now)
    storage=storage if storage is not None else Storage(False)
    day=control['date'];due=control['release_at'];src=control['source_sha256']
    need(control['mode']==MODE and control['release_scope']==POLICY and control['schema_version']==1 and h64(src),'Reference control')
    expected=datetime.combine(date.fromisoformat(day),time(3),ZoneInfo('America/New_York')).astimezone(timezone.utc).isoformat().replace('+00:00','Z')
    need(due==expected,'Reference release time')
    now=now or datetime.now(timezone.utc)
    enc=(Path('private-ingest')/day.replace('-','')/'native-pick-reference.enc.txt').read_bytes().strip()
    p=control['reference'];packet=open_sealed(enc,p['cipher_sha256'],p['raw_sha256'],500000)
    need(set(packet)=={'date','release_at','source_sha256','policy','tracks'} and packet['date']==day and packet['release_at']==due and packet['source_sha256']==src and packet['policy']==POLICY,'Reference packet identity')
    key='pick-tickets/native-reference-stage/'+day+'.json'
    body=compact(packet);metadata={'sha256':sha(body),'stage_only':'true','customer_publish_approved':'false','release_at':due,'source_sha256':src,'reference_policy':POLICY}
    old,md=storage.get(key)
    if old is not None:
        need(old==body and all(md.get(k)==v for k,v in metadata.items()),'Immutable reference stage conflict')
        print('NATIVE_PICK_REFERENCE_STAGE_REUSE',day,p['tickets']);return
    need(now<datetime.fromisoformat(due.replace('Z','+00:00')),'Reference staging window closed')
    mb,mm=storage.get('projections/qa/'+day+'/staged-release.json')
    need(mb and mm.get('customer_publish_approved')=='true' and mm.get('release_at')==due,'Canonical stage missing')
    m=json.loads(mb);need(m.get('scope')=='OWNER_TIMEFORM_NATIVE_CORE_V1' and m.get('status')=='VERIFIED_STAGED' and m['race_date']==day and m['release_at']==due and m['source_sha256']==src,'Canonical stage scope')
    by={r['slug']:r for r in m['tracks']};seen=set();total=0
    for tr in packet['tracks']:
        need(set(tr)=={'slug','track','source_card_sha256','rows'} and tr['slug'] in by and tr['slug'] not in seen and tr['rows'],'Reference track inventory')
        slug=tr['slug'];mt=by[slug];seen.add(slug)
        need(mt['name']==tr['track'] and mt['dashboard_sha256']==tr['source_card_sha256'],'Reference canonical pin')
        raw,md=storage.get('projections/dashboard/'+day+'/'+slug+'.json')
        need(raw and sha(raw)==tr['source_card_sha256'] and md.get('customer_publish_approved')=='true' and md.get('release_at')==due,'Canonical card changed')
        c=json.loads(raw,parse_float=Decimal);fields={}
        for r in c['races']:
            f={e['program_number']:Decimal(e['win_probability_exact'])/100 for e in r['entries']}
            need(len(f)==len(r['entries']) and abs(sum(f.values())-1)<Decimal('1e-7') and all(0<=v<=1 for v in f.values()),'Canonical field mass');fields[r['race_number']]=f
        keys=set()
        for row in tr['rows']:
            k=(row['name'],tuple(row['races']),row['unit_cents']);need(k not in keys,'Duplicate pool');keys.add(k)
            validate_row(row,fields);total+=1
    need(len(seen)==p['tracks'] and total==p['tickets'] and total>0,'Reference stage totals')
    storage.put(key,body,metadata)
    print('NATIVE_PICK_REFERENCE_STAGE_COMPLETE',day,len(seen),total,flush=True)
