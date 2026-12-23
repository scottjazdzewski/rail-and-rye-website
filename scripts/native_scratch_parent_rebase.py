"""Exact same-track parent rebinding, never rescoring or changing a wager.
Only an unchanged previously issued row can survive a reference-stage revision.
"""
import copy,hashlib,json,re
from pathlib import Path

def sha(b):return hashlib.sha256(b.encode() if isinstance(b,str) else b).hexdigest()
def need(ok,reason):
    if not ok:raise ValueError(reason)
def key(r):return (r['name'],tuple(r['races']),r['unit_cents'])
def rows(track):
    d={key(r):r for r in track['rows']};need(len(d)==len(track['rows']),'Duplicate issued pool');return d

def authenticated_stage(obj,manifest,day,slug):
    need(obj and manifest and manifest['meta'].get('customer_publish_approved')=='true','Missing approved source stage')
    st=json.loads(manifest['raw']);p=json.loads(obj['raw']);h=sha(obj['raw']);md=obj['meta']
    need(st.get('scope')=='OWNER_TIMEFORM_NATIVE_CORE_V1' and st.get('status')=='VERIFIED_STAGED' and st.get('race_date')==day and md.get('sha256')==h and md.get('stage_only')=='true' and md.get('customer_publish_approved')=='false' and p.get('date')==day and p.get('edition')=='OWNER_TIMEFORM_COMPETITIVE_PICK_V2' and p.get('policy')=='OWNER_DEFAULT_MINIMUM_50_CENTS_V1' and p.get('source_sha256')==st.get('source_sha256') and p.get('release_at')==st.get('release_at') and md.get('release_at')==p.get('release_at'),'Current native reference integrity')
    tracks=[x for x in p['tracks'] if x['slug']==slug];canonical=[x for x in st['tracks'] if x['slug']==slug]
    need(len(tracks)==len(canonical)==1 and tracks[0]['track']==canonical[0]['name'] and tracks[0]['source_card_sha256']==canonical[0]['dashboard_sha256'],'Current track source pin')
    return p,tracks[0],h

def old_packet(lookup,day,slug,pin,current):
    need(re.fullmatch(r'[a-f0-9]{64}',pin),'Legacy reference pin')
    o=lookup('pick-tickets/native-reference-history/'+day+'/'+pin+'.json')
    if o:
        need(sha(o['raw'])==pin and o['meta'].get('sha256')==pin and o['meta'].get('stage_only')=='true' and o['meta'].get('customer_publish_approved')=='false','Archived reference integrity')
        return json.loads(o['raw'])
    # The intake may have retained the unfiltered sealed reference; prove its
    # hash using the existing key, then compare every surviving issued row.
    from daily_release import open_sealed
    for folder in (Path('private-ingest')/day.replace('-',''),Path('private-ingest/native-supplement')/day/slug):
        for name in ('native-pick-reference.enc.txt','native-pick-competitive-revision.enc.txt'):
            path=folder/name
            if not path.is_file():continue
            enc=path.read_bytes().strip()
            try:return open_sealed(enc,sha(enc),pin,1500000)
            except Exception:continue
    raise ValueError('Exact archived or sealed reference unavailable')

def rebase(p,manifest,current,lookup,resolve=old_packet):
    day,slug=p['date'],p['slug'];stage,base,pin=authenticated_stage(current,manifest,day,slug)
    rev=p['native_pick_revision'];proof=p['proof']['roster_derivation'];oldpin=rev['original_stage_sha256']
    need(proof['original_stage_sha256']==oldpin and proof['original_card_sha256']==rev['original_card_sha256']==base['source_card_sha256'],'Original canonical card changed: desktop rerun required')
    if oldpin==pin:return p
    old=resolve(lookup,day,slug,oldpin,stage)
    need(all(old.get(k)==stage.get(k) for k in ('date','release_at','source_sha256','policy','edition')),'Different reference authority')
    prior=[t for t in old['tracks'] if t['slug']==slug];need(len(prior)==1,'Original reference track missing');prior=prior[0]
    need(prior['track']==base['track'] and prior['source_card_sha256']==base['source_card_sha256'],'Different original card')
    a,b,c=rows(prior),rows(base),rows(rev['track']);need(set(c)==set(a) and set(b)<=set(a),'Issued sequence inventory changed')
    need(all(a[k]==v for k,v in b.items()),'An issued ticket changed: rebuild from current approved engine')
    affected=set(rev['affected_races'])
    need(all(c[k]==a[k] for k in b if not set(k[1])&affected),'Unaffected correction changed')
    result=copy.deepcopy(p);r=result['native_pick_revision'];r['track']['rows']=[c[key(v)] for v in base['rows']];r['original_stage_sha256']=pin
    r['retained_unaffected_sequences']=sum(not bool(set(k[1])&affected) for k in b);r['revised_sequences']=len(b)-r['retained_unaffected_sequences']
    result['proof']['roster_derivation']['original_stage_sha256']=pin
    return result

# Compare customer output and its source/score lineage, not retry timestamps.
def equivalent_key(p):
    q=p['proof'];n=p['notice'];r=p['native_pick_revision']
    norm=lambda x:x.replace('\\r\\n','\\n').replace('\\r','\\n')
    notice={**n,'scoring_final_state_raw':norm(n['scoring_final_state_raw'])}
    fields={'date':p['date'],'slug':p['slug'],'source_pdf_sha256':p['source_pdf_sha256'],'scoring_pdf_sha256':p['scoring_pdf_sha256'],'badge_sha256':p['badge_sha256'],'factor_evaluator_sha256':p['factor_evaluator_sha256'],'card':p['native_card_candidate'],'model':p['native_model_candidate'],'races':p['races'],'notice':notice,'proof_roster':q['races'],'ssre':q['ssre'],'revision_track':r['track'],'revision_affected':r['affected_races'],'current_stage':r['original_stage_sha256'],'tri':norm(p['tri_receipt_raw']),'f4':norm(p['f4_receipt_raw'])}
    return sha(json.dumps(fields,sort_keys=True,separators=(',',':'),ensure_ascii=False))
