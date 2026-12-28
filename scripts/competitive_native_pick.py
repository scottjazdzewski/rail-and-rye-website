"""Owner Timeform-only competitive Pick edition. Separate from official Pick approvals.
No raw model or private audit is published. Existing official tickets take priority.
"""
import json, math, re
from datetime import datetime, date, time, timezone, timedelta
from decimal import Decimal
from pathlib import Path
from zoneinfo import ZoneInfo
from daily_release import Storage, need, sha, h64, compact, open_sealed, late_native_initial_authorized
from native_pick_reference import POLICY, MODE, validate_row

EDITION='OWNER_TIMEFORM_COMPETITIVE_PICK_V2'
ET=ZoneInfo('America/New_York')

def run(control,storage=None,now=None,*,supplement=False,source_dir=None):
    storage=storage if storage is not None else Storage(False)
    day,due,src=control['date'],control['release_at'],control['source_sha256']
    p=control['reference'];prior=p.get('prior_raw_sha256')
    need(control['mode']==MODE and control['release_scope']==POLICY and control['schema_version']==1 and h64(src) and p.get('edition')==EDITION,'Competitive native control')
    need(set(p)=={'edition','cipher_sha256','raw_sha256','tracks','tickets','prior_raw_sha256'} and (prior is None or h64(prior)),'Competitive native approval')
    now=now or datetime.now(timezone.utc)
    race_day=date.fromisoformat(day)
    expected=datetime.combine(race_day,time(3),ET).astimezone(timezone.utc)
    late_initial=prior is None and late_native_initial_authorized(control,now)
    need(due==expected.isoformat().replace('+00:00','Z'),'Release time')
    fname='native-pick-competitive-revision.enc.txt' if prior else 'native-pick-reference.enc.txt'
    enc=((Path(source_dir) if source_dir else Path('private-ingest')/day.replace('-',''))/fname).read_bytes().strip()
    packet=open_sealed(enc,p['cipher_sha256'],p['raw_sha256'],1500000)
    need(set(packet)=={'date','release_at','source_sha256','policy','edition','tracks'} and packet['date']==day and packet['release_at']==due and packet['source_sha256']==src and packet['policy']==POLICY and packet['edition']==EDITION,'Competitive packet identity')
    # Preserve full sealed intake totals; independently hold any unverified coupled-interest sequence.
    held=[];eligible=[]
    key='pick-tickets/native-reference-stage/'+day+'.json'
    metadata={'sha256':p['raw_sha256'],'stage_only':'true','customer_publish_approved':'false','release_at':due,'source_sha256':src,'reference_policy':POLICY,'edition':EDITION}
    old,om=storage.get(key)
    if old==compact(packet):
        need(all(om.get(k)==v for k,v in {**metadata,'sha256':sha(old)}.items()),'Competitive stage metadata changed')
        print('NATIVE_COMPETITIVE_PICK_REUSE',day,p['tickets']);return
    if prior is None:need(now<expected or old is not None or late_initial or supplement and now.astimezone(ET).date()==race_day and now>=expected,'Initial stage conflict or late initial window')
    else:
        need(old and sha(old)==prior and om.get('sha256')==prior and om.get('source_sha256')==src and om.get('reference_policy')==POLICY and om.get('stage_only')=='true' and om.get('customer_publish_approved')=='false' and om.get('release_at')==due,'Prior native edition changed')
        need(now.astimezone(ET).date()==race_day or (now<expected and now.astimezone(ET).date()+timedelta(days=1)==race_day),'Revision date passed or not yet in next-day window')
    mb,mm=storage.get('projections/qa/'+day+'/staged-release.json')
    need(mb and mm.get('customer_publish_approved')=='true' and mm.get('release_at')==due,'Canonical stage missing')
    m=json.loads(mb);need(m.get('scope')=='OWNER_TIMEFORM_NATIVE_CORE_V1' and m.get('status')=='VERIFIED_STAGED' and m['race_date']==day and m['release_at']==due and m['source_sha256']==src,'Canonical stage scope')
    by={r['slug']:r for r in m['tracks']};seen=set();total=0
    old_pools={}
    if old:
        for tr in json.loads(old)['tracks']:
            old_pools[tr['slug']]={(r['name'],tuple(r['races']),r['unit_cents']) for r in tr['rows']}
    for tr in packet['tracks']:
        need(set(tr)=={'slug','track','source_card_sha256','rows'} and tr['slug'] in by and tr['slug'] not in seen and tr['rows'],'Track inventory')
        slug=tr['slug'];mt=by[slug];seen.add(slug)
        need(mt['name']==tr['track'] and mt['dashboard_sha256']==tr['source_card_sha256'],'Canonical card pin')
        raw,md=storage.get('projections/dashboard/'+day+'/'+slug+'.json')
        need(raw and sha(raw)==tr['source_card_sha256'] and md.get('customer_publish_approved')=='true' and md.get('release_at')==due,'Canonical card changed')
        c=json.loads(raw,parse_float=Decimal);fields={};race_map={}
        for r in c['races']:
            f={e['program_number']:Decimal(e['win_probability_exact'])/100 for e in r['entries']}
            need(len(f)==len(r['entries']) and abs(sum(f.values())-1)<Decimal('1e-7') and all(0<=v<=1 for v in f.values()),'Field mass')
            fields[r['race_number']]=f;race_map[r['race_number']]=r
        # Existing official tickets are never replaced by this fallback edition.
        issued,_=storage.get('racing-intelligence/product-tabs/pick-tickets/'+day+'/'+slug+'.json')
        need(not issued,'Official Pick already issued; preserve it')
        keys=set();accepted=[]
        for row in tr['rows']:
            need(set(row)=={'name','races','unit_cents','unit_basis','minimum_total_cents','minimum_verified','ticket','play_status','printed_span'},'Competitive row shape')
            need(row['play_status'] in ('PLAY','CONDITIONAL','PASS'),'Missing classification')
            k=(row['name'],tuple(row['races']),row['unit_cents']);need(k not in keys,'Duplicate pool');keys.add(k)
            need(type(row['printed_span']) is str and row['printed_span'] and row['printed_span'] in race_map[row['races'][0]]['timeform_wagers'],'Source printed wager span')
            if row['unit_basis']=='OWNER_DEFAULT_BASE_50_CENTS':need(row['unit_cents']==50,'Assumed base must be 50 cents')
            if not prior and any(any(not re.fullmatch('[0-9]+',k) for k in fields[r]) for r in row['races']):
                held.append((slug,row['races']));total+=1;continue
            validate_row({k:v for k,v in row.items() if k not in ('play_status','printed_span')},fields,allow_assumed_base=True)
            cov=[Decimal(x['coverage']) for x in row['ticket']['legs']];n=len(cov)
            for leg,coverage in zip(row['ticket']['legs'],cov):
                need(coverage>=Decimal('.4')-Decimal('1e-10'),'Leg coverage below floor')
                if n>=5 and len(leg['programs'])>1:need(coverage>=Decimal('.5')-Decimal('1e-10'),'Long leg coverage below floor')
            # Owner-supplied Timeform printed post is the available clock; use
            # Eastern as the conservative earliest continental US interpretation.
            if (prior or supplement or late_initial) and now>=expected:
                text=race_map[row['races'][0]]['post_time_et'].removesuffix(' ET')
                post=datetime.combine(race_day,datetime.strptime(text,'%I:%M %p').time(),ET)
                need(now+timedelta(minutes=2)<post,'Sequence already started or about to start')
            total+=1;accepted.append(row)
        if accepted:eligible.append({**tr,'rows':accepted})
        need(old_pools.get(slug,set())<=keys,'Previously delivered pool missing')
    need((not prior or set(by)==seen) and len(seen)==p['tracks'] and total==p['tickets'] and total>0,'Native track inventory')
    if not prior and set(by)!=seen:print('NATIVE_COMPETITIVE_PICK_TRACKS_HELD',','.join(sorted(set(by)-seen)),flush=True)
    need(eligible,'No independently verified sequences')
    packet={**packet,'tracks':eligible};body=compact(packet);metadata['sha256']=sha(body)
    if held:print('NATIVE_COMPETITIVE_PICK_COUPLED_INTEREST_HOLDS',json.dumps(held),flush=True)
    if old==body:
        need(all(om.get(k)==v for k,v in metadata.items()),'Competitive stage metadata changed')
        print('NATIVE_COMPETITIVE_PICK_REUSE',day,total-len(held));return
    need(prior is not None or old is None,'Initial stage conflict')
    if old:
        # Archive exact predecessor; conditional CAS preserves any concurrent writer.
        storage.put('pick-tickets/native-reference-history/'+day+'/'+prior+'.json',old,om)
        storage.put_recovery_manifest(key,body,metadata,old,om)
    else:storage.put(key,body,metadata)
    print('NATIVE_COMPETITIVE_PICK_STAGE_COMPLETE',day,len(eligible),total-len(held),flush=True)

