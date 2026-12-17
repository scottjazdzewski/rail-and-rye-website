"""Owner-authorized source-first ordered AE reconciliation, not an entry-table claim.

The independently stored morning reserve ledger binds original Timeform identity,
printed order and AE/MTO designation. The supplied official notice supplies exact
withdrawals and any surface change. No reserve is admitted by vacancy count alone.
"""
from datetime import datetime
import re
from collections import defaultdict

POLICY='OWNER_TIMEFORM_ORDERED_AE_V1'
# Initial date-scoped release: exact owner screenshots and original source PDFs.
# Other dates/tracks continue to use the existing independent entry table gate.
AUTHORITY={
 ('2026-12-16','Turfway Park'):('e01f642ed5a7ac3c6ae32a8534e313525417bda84a51b89db1fc3db1a7636d21','cfcaa9ec86a5a00aafdb62ff89c9ae537e0206f39dfa5a7d627ab78a8f8bcd3a','2026-12-16T15:21:00-05:00'),
 ('2026-12-16','Charles Town'):('6faa9a5ef788efce254f408bb95cd44f5f297704ed8cf6ce9f6168e657cc4ee4','740fc196cea887a53ef744e25d5e57fb8de7d558997f226f64562a3080586a6b','2026-12-16T11:20:12-05:00'),
 ('2026-12-16','Tampa Bay Downs'):('9ef192c68e27beac198e8c0f6bdbebdf017f344e288a385c07a48129b1ad5f24','295c863c5f0695138b8045fd94a6711d70bd0497135f476b6af2674a9b6f1b30','2026-12-16T11:20:32-05:00'),
}

def require(ok,msg):
    if not ok: raise ValueError('OWNER_TIMEFORM_ROSTER_HOLD: '+msg)

def identity(rows):
    d={}
    for row in rows:
        k=(int(row['race']),str(row['program'])); h=row['horse']
        require(k not in d and isinstance(h,str) and h.strip()==h and bool(h),'duplicate or missing source identity')
        d[k]=h
    return d

def derive(morning,conditional,notice,manifest_authority=None):
    date,track=morning['race_date'],morning['track_name']
    if manifest_authority is not None:
        from timeform_authority import pin as manifest_pin
        pdf,image,received=manifest_pin(morning,conditional,notice,manifest_authority)
    else:
        pin=AUTHORITY.get((date,track))
        require(pin is not None,'unqualified date/track; independent manifest authority required')
        pdf,image,received=pin
    e=notice.get('reserve_disposition_evidence') or {}
    require(e=={'kind':POLICY,'source_pdf_sha256':pdf,'notice_image_sha256':image,'received_at':received,'basis':'SOURCE_ORDER_CAPACITY_AND_OWNER_OFFICIAL_WITHDRAWALS','independent_entry_table_verified':False},'source authority')
    require(conditional['race_date']==date==notice['race_date'] and conditional['track']==track==notice['track'] and conditional['original_pdf_sha256']==pdf,'immutable source identity')
    require(notice.get('owner_notice_as_of') is True and notice['notice_image_sha256']==image and notice['latest_notice_received_at']==received and notice['observed_at']==received,'original screenshot provenance')
    require(not notice.get('official_full_rosters'),'independent table takes precedence; do not substitute source derivation')
    removed=identity(notice['scratches']); groups=defaultdict(list); main={}; original={}; declared=[]
    for z in conditional['conditional_roster']:
        require(z['status'] in ('NOT_DRAWN','SCRATCHED'),'unresolved reserve status')
        if z['status']=='NOT_DRAWN':
            require(z.get('official_designation') in ('AE','MTO') and re.fullmatch(r'[1-9]\d*',str(z['program'])) and type(z.get('page')) is int,'unverified reserve designation/order')
            groups[z['race']].append(z)
        else:
            require(removed.get((z['race'],str(z['program'])))==z['horse'],'previously withdrawn runner not retained')
    for race in morning['races']:
        n=race['race_number']; rows=race['entries']+race.get('scratches',[])
        require(n not in main and bool(rows),'invalid original main body')
        body=identity([{'race':n,'program':r['program_number'],'horse':r['horse_name']} for r in rows])
        rs=groups.get(n,[]); order=[(int(z['program']),z['page']) for z in rs]
        require(order==sorted(order) and [p for p,_ in order]==sorted(set(p for p,_ in order)) and [q for _,q in order]==sorted(q for _,q in order),'source-declared reserve order')
        reserve=identity(rs);require(not(set(body)&set(reserve)),'reserve already in main body')
        require(all(int(k[1])<min((p for p,_ in order),default=10**8) for k in body if k[1].isdigit()),'reserve order overlaps main body')
        main[n]=body; original.update(body);original.update(reserve)
        vacancies=sum(k in removed for k in body)
        eligible=[]
        for z in rs:
            k=(n,str(z['program']))
            if k in removed:continue
            if z['official_designation']=='MTO':
                # MTO is eligible only on a genuine supplied turf-to-dirt change.
                if str(race.get('surface','')).lower()!='turf' or n not in notice.get('surface_changes',[]) or notice.get('surface_by_race',{}).get(str(n))!='Dirt':continue
                state=[v for k,v in notice.get('scoring_final_state',{}).items() if k.split('|')[-1]==str(n)]
                require(len(state)==1 and state[0].get('surface_family')=='dirt','MTO surface evidence')
            eligible.append(z)
        # Do not infer priority between competing MTO/AE groups when capacity is limited.
        require(len({z['official_designation'] for z in eligible})<2 or len(eligible)<=vacancies,'mixed MTO/AE priority unresolved')
        declared.extend({'race':n,'program':str(z['program']),'horse':z['horse']} for z in eligible[:vacancies])
    require(set(groups)<=set(main),'reserve race absent')
    require(all(original.get(k)==v for k,v in removed.items()),'withdrawal differs from original source')
    require(identity(notice['draw_ins'])==identity(declared) and notice['draw_ins']==declared,'draw-ins differ from capacity and source order')
    admits=identity(declared);body_keys={k for v in main.values() for k in v}
    states={n:{} for n in main}
    for k,h in original.items(): states[k[0]][k[1]]='SCRATCHED' if k in removed else 'ACTIVE' if k in body_keys or k in admits else 'NOT_DRAWN'
    return states,declared

def verify(morning,conditional,proof,notice,manifest_authority=None):
    states,draws=derive(morning,conditional,notice,manifest_authority);ev=notice['reserve_disposition_evidence']
    require(proof.get('roster_derivation')==ev and proof.get('evidence_policy')=='OWNER_SUPPLIED_NOTICE_AS_OF' and proof['ssre'].get('exact_official_roster') is False and proof['ssre'].get('exact_source_derived_roster') is True,'explicit derived evidence contract')
    require(proof['latest_notice_sha256']==ev['notice_image_sha256'] and proof['official_snapshot_at']==proof['latest_notice_received_at']==ev['received_at'],'proof source clock')
    require(len(proof['races'])==len(states) and {r['race_number'] for r in proof['races']}==set(states),'full proof scope')
    for r in proof['races']:
        require(r['source_sha256']==ev['source_pdf_sha256'] and r['official_evidence_sha256']==ev['notice_image_sha256'] and r['official_evidence_origin']=='OWNER_SUPPLIED_OFFICIAL_SCREENSHOT' and r['official_retrieved_at']==ev['received_at'],'race source provenance')
        require({str(z['program']):z['status'] for z in r['official']}==states[r['race_number']],'source-derived field differs R'+str(r['race_number']))
    return states,draws
