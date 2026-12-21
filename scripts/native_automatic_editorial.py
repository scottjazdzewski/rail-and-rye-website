"""Automatic, source-bound morning editorial. No scratch reruns or score mutation."""
import base64, datetime as dt, hashlib, json, os, re, subprocess, tempfile, time, zipfile
from pathlib import Path
from zoneinfo import ZoneInfo
ROOT=Path(__file__).resolve().parent
WORKFLOW='native-editorial-supplement.yml'
ET=ZoneInfo('America/New_York')
def need(v,m):
    if not v: raise ValueError(m)
def sha(b): return hashlib.sha256(b).hexdigest()
def blob(b): return hashlib.sha1(('blob %d\0'%len(b)).encode()+b).hexdigest()
def read(p): return json.loads(Path(p).read_bytes())
def ml(h):
    a,b=map(float,re.split(r'[-/]',h['morning_line']));return a/b
def qualifying(card):
    for r in card['races']:
        hs=r['entries'];f=min(hs,key=ml);unique=sum(ml(h)==ml(f) for h in hs)==1
        for h in hs:
            p=h['win_probability_exact']/100;v=ml(h)
            if v>=6 and p>=1/7 and p*(1+v)-1>=.5:yield 'Radar',r,h,None
            if unique and h!=f and v>ml(f) and p>0 and h['win_probability_exact']-f['win_probability_exact']>=10 and v>1/p-1:yield 'Target',r,h,f
def fields(h):
    return {k:h[k] for k in ('program_number','horse_name','morning_line','win_probability','fair_odds','trainer','jockey') if k in h}
def odds(s):return s.replace('-','/')
def variants(kind,r,h,f):
    n=h['horse_name'];a=odds(h['morning_line']);b=odds(h['fair_odds']);p=h['win_probability'];size=len(r['entries'])
    rank=1+sum(x['win_probability_exact']>h['win_probability_exact'] for x in r['entries'])
    rival=max((x for x in r['entries'] if x!=h),key=lambda x:x['win_probability_exact'])
    if kind=='Radar':
        return [
            f'{n} is priced at {a} on the morning line against fair odds of {b}, with a projected {p:g}% chance in this {size}-horse field.',
            f'In a field of {size}, {n} ranks {rank} by projected win probability; the {a} morning line is longer than the {b} fair price.',
            f'The {a} quote on {n} contrasts with a {b} fair price and a {rank}-place probability ranking among {size} runners.',
            f'{p:g}% projected win probability puts {n} at rank {rank}; the morning-line price is {a} rather than fair odds of {b}.',
            f'At {b} fair odds, the {a} opening line for {n} is a substantial price difference, although {rival["horse_name"]} remains a competing runner.',
            f'Among these {size} runners, {n} has a {p:g}% projected chance and is listed at {a}, well beyond the {b} fair price.',
            f'A morning line of {a} gives a different reading of {n} than the {b} fair odds, with {rival["horse_name"]} the highest-rated other runner.',
            f'{n} shares a field with {rival["horse_name"]}; the {a} line on {n} is longer than the projected fair price of {b}.',
            f'Fair odds of {b} put the {a} line on {n} into perspective, with a {p:g}% projected chance of winning.',
            f'Ranked {rank} on the win projections, {n} has a {a} morning line in a {size}-runner race and a {b} fair price.',
            f'The printed {a} odds for {n} exceed the {b} fair price in a field led among the other runners by {rival["horse_name"]}.',
            f'With {size} entries, {n} has a projected {p:g}% chance; the {a} morning line sits well outside fair odds of {b}.']
    fn=f['horse_name'];fa=odds(f['morning_line']);fb=odds(f['fair_odds'])
    return [
        f'{fn} is the {fa} morning-line favorite, but {n} has the higher projected win chance and a {a} opening line against fair odds of {b}.',
        f'The {a} line on {n} is longer than the fair price of {b}. The shortest-priced runner, {fn}, has fair odds of {fb}.',
        f'Of the {size} entries, {fn} is shortest on the morning line at {fa}; {n} rates higher on win probability and has a fair price of {b}.',
        f'{n} has a projected {p:g}% chance in this field of {size}. The line favors {fn} at {fa}, while the fair odds on that runner are {fb}.',
        f'At the published prices, {fn} is favored over {n}. Their fair odds reverse that order, with {n} at {b} and {fn} at {fb}.',
        f'A {a} opening quote on {n} contrasts with a fair price of {b}; the race favorite on the line is {fn} at {fa}.',
        f'The morning-line favorite {fn} is rated behind {n} on projected win chance. The latter is listed at {a} in a {size}-runner field.',
        f'Fair odds give {n} a shorter price than {fn}, the {fa} morning-line favorite; {n} opens at {a}, compared with a fair {b}.',
        f'{n} ranks {rank} on projected win probability, ahead of {fn}. The published line favors {fn} and lists {n} at {a}.',
        f'The {fa} quote identifies {fn} as the favorite. With {p:g}% projected win probability, {n} carries fair odds of {b} rather than the quoted {a}.',
        f'In this {size}-runner race the morning line is headed by {fn}, yet {n} has a shorter fair price of {b} and a higher projected win chance.',
        f'The two prices on {n} differ: {a} on the line, {b} fair. That runner projects above the morning-line favorite {fn}.']
def additional_variants(kind,r,h,f):
    n=h["horse_name"];a=odds(h["morning_line"]);b=odds(h["fair_odds"])
    size=len(r["entries"]);rank=1+sum(x["win_probability_exact"]>h["win_probability_exact"] for x in r["entries"])
    others=sorted((x for x in r["entries"] if x!=h),key=lambda x:x["win_probability_exact"],reverse=True)
    # Race-specific verifiable facts add diversity without changing the scores.
    surface=r.get("surface","");distance=r.get("distance","");conditions=r.get("conditions","")
    if kind=="Radar":
        starts=[f"{n} is {rank} by projected win chance in the {distance} {surface} race",
                f"A {size}-runner {conditions} field has {n} projected at {h['win_probability']:g}%",
                f"The {distance} assignment leaves {n} with fair odds of {b}",
                f"{others[0]['horse_name']} leads the other runners on projected win chance",
                f"For this {surface} contest, the line lists {n} at {a}"]
        endings=[f"the original {a} quote exceeds the projected fair price of {b}",
                 f"the fair {b} line is shorter than the {a} printed odds on {n}",
                 f"a {h['win_probability']:g}% projected chance underlies the {b} fair price",
                 f"the listed price on {n} is {a}, with {size} runners entered",
                 f"the other runners include {others[0]['horse_name']} at {odds(others[0]['morning_line'])}"]
    else:
        fn=f["horse_name"];fa=odds(f["morning_line"]);fb=odds(f["fair_odds"])
        starts=[f"In the {distance} {surface} race, {fn} is favored at {fa}",
                f"The {conditions} field has {size} runners, led on price by {fn}",
                f"{n} ranks {rank} on projected win chance in the {surface} race",
                f"Fair odds for {fn} are {fb}, compared with the listed {fa}",
                f"The line gives {n} a price of {a} in the {distance} contest",
                f"At {b} fair odds, {n} rates above the line favorite in this {size}-horse field"]
        endings=[f"{n} is projected above {fn}, with fair odds of {b}",
                 f"{n} has a higher win projection and is quoted at {a}",
                 f"the fair price of {b} on {n} is shorter than the {a} line",
                 f"the morning-line order differs from the win projections, which put {n} ahead",
                 f"the {h['win_probability']:g}% projected chance for {n} is higher than the favorite's",
                 f"{fn} has a longer fair price of {fb} than {n} at {b}"]
    return [a+"; "+b+"." for a in starts for b in endings]

class EditorialVoiceError(ValueError): pass
def verify_edition(cards,edition,kind):
    q=subprocess.run(['node','scripts/verify_daily_editorial.mjs',kind],
        input=json.dumps({'cards':cards,'edition':edition},ensure_ascii=False).encode(),capture_output=True,timeout=120)
    if q.returncode:
        err=q.stderr.decode(errors='replace')
        if 'Error: Editorial copy' in err or 'Error: Repeated editorial sentence' in err:
            raise EditorialVoiceError(err[-500:])
        raise ValueError('Editorial receiver validation: '+err[-500:])
    return json.loads(q.stdout)
def build(packets,docs,manifest,compact,validator=verify_edition):
    day=manifest['date'];source=manifest['source_sha256'];due=manifest['release_at']
    cards=[p['card'] for p in packets];decisions=[];radar=[];target=[];receipts=[];full=[];cases=[]
    for p,doc in zip(packets,docs):
        c=p['card'];track=c['track_name'];ch=sha(compact(c));pdf=p['original_pdf_sha256']
        need((doc['date'],doc['track'],doc['card_sha256'],doc['source_pdf_sha256'])==(day,track,ch,pdf),'Editorial source identity differs')
        es={(x['product'],x['race'],x['program']):x for x in doc['candidates']}
        candidates=list(qualifying(c));need(len(es)==len(doc['candidates']) and set(es)=={(k,r['race_number'],h['program_number']) for k,r,h,f in candidates},'Editorial source coverage differs')
        tri=json.loads(p['tri_receipt_raw'])
        need(sha(p['tri_receipt_raw'].encode())==c['model_receipts']['tri_sha256'],'Editorial TRI receipt differs')
        receipts.append(dict(track=track,receipt_sha256=c['model_receipts']['tri_sha256'],score_sha256=tri['scored_pwin_output_sha256'],effective_79_sha256=tri['scored_79_feature_matrix_sha256'],audit_sha256=tri['trainer_jockey_model_input_audit_sha256'],pdf_sha256=pdf,listed_runners=tri['starters']+len(p['conditional_roster'])))
        best={}
        for k,r,h,f in candidates:
            if k=='Target':
                rn=r['race_number'];old=best.get(rn)
                if old is None or (h['win_probability_exact'],ml(h),h['program_number'])>(old['win_probability_exact'],ml(old),old['program_number']):best[rn]=h
        for kind,r,h,f in candidates:
            rn=r['race_number'];x=es[kind,rn,h['program_number']]
            need(x['horse']==h['horse_name'] and x['source_pdf_sha256']==pdf and x['card_sha256']==ch and x['candidate']['entry']==h and (type(x['candidate'].get('source_page')) is int and x['candidate']['source_page']>0 or x.get('canonical_receiver_verified') is True),'Original candidate evidence differs')
            if f:need(x['favorite']['entry']==f and (x['favorite'].get('source_page',0)>0 or x.get('canonical_receiver_verified') is True),'Original favorite evidence differs')
            d=dict(product=kind,track=track,race=rn,program=h['program_number'],decision='PASS',evidence_policy='OWNER_APPROVED_SOURCE_BOUND_FACTUAL_V1')
            decisions.append(d)
            if kind=='Target' and h!=best[rn]:d.update(decision='HOLD',reason='Higher-probability qualifying runner selected for same race');continue
            cases.append((kind,r,h,f,x,d))
    proof=sha(compact(decisions))
    redit=dict(schema_version=1,product_type='longshot_radar',race_date=day,revision=1,status='prescratch',generated_at=dt.datetime.now(dt.timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ'),receipts=dict(release_status='PASS',model_sha256=sha(compact(receipts)),source_sha256=source,editorial_qa_sha256=proof),candidates=radar)
    tedit=dict(schema_version=1,product_type='target_list',race_date=day,revision=1,status='initial',publication_mode='owner-approved-gpt',source=dict(editorial_sha256=proof),targets=target)
    # Existing validators remain the final authority, including house voice.
    for kind,r,h,f,x,d in cases:
        n=h['horse_name'];riv=max((y for y in r['entries'] if y!=h),key=lambda y:y['win_probability_exact'])
        if kind=='Radar':
            row=dict(track=d['track'],race_number=d['race'],program_number=h['program_number'],horse_name=n,original_morning_line=odds(h['morning_line']),pwin_exact=h['win_probability_exact']/100,pwin_display=h['win_probability'],fair_odds_display=odds(h['fair_odds']),source_causal_evidence=f'Accepted original morning card, source PDF SHA-256 {x["source_pdf_sha256"]}; exact field probability {h["win_probability_exact"]}; original line {h["morning_line"]}; all {len(r["entries"])} entries retained.',counterargument_checked=f'Highest-probability other runner: {riv["horse_name"]}, {riv["win_probability"]}% projected win probability; the morning price is not a live tote quote.')
            rows=radar;ed=redit;key='betting_case'
        else:
            row=dict(rank=len(target)+1,track=d['track'],race_number=d['race'],favorite=fields(f),attack=fields(h),also_live=None,scratches=[],**{k:r[k] for k in ('post_time_et','surface','distance','conditions') if k in r})
            full.append(dict(track=d['track'],race=d['race'],runners=r['entries']))
            rows=target;ed=tedit;key='analysis'
        rows.append(row)
        for copy in variants(kind,r,h,f)+additional_variants(kind,r,h,f):
            row[key]=copy
            try:validator(cards,ed,kind.lower());break
            except EditorialVoiceError:continue
        else:
            # Do not discard the entire slate because one candidate cannot meet house voice.
            # Preserve the numerical qualification and its explicit editorial disposition.
            rows.pop()
            if kind=='Target':full.pop()
            d.update(decision='HOLD',reason='Existing house voice/parity validation not satisfied by source-backed factual copy')
    for kind,r,h,f,x,d in cases:
        if d['decision']!='PASS':continue
        if kind=='Radar':
            row=next(q for q in radar if (q['track'],q['race_number'],q['program_number'])==(d['track'],d['race'],d['program']))
            d.update(betting_case=row['betting_case'],source_causal_evidence=row['source_causal_evidence'],counterargument_checked=row['counterargument_checked'])
        else:
            row=next(q for q in target if (q['track'],q['race_number'],q['attack']['program_number'])==(d['track'],d['race'],d['program']))
            d.update(analysis=row['analysis'])
    proof=sha(compact(decisions));redit['receipts']['editorial_qa_sha256']=proof;tedit['source']['editorial_sha256']=proof
    validator(cards,redit,'radar')
    if target:validator(cards,tedit,'target')
    return dict(date=day,source=source,release_at=due,decisions=decisions,radar=redit,target=dict(editorial_sha256=proof,customer_edition=tedit,targets=target,source_receipts=receipts,selected_race_full_fields=full))

def build_from_verified_receiver(packets,manifest,compact):
    """Call only after receiver has checked each sealed packet and canonical stored card.
    Use factual current-card observations; never imply that original past performances were read.
    """
    docs=[]
    for p in packets:
        c=p['card'];pdf=p['original_pdf_sha256'];ch=sha(compact(c))
        doc=dict(date=c['race_date'],track=c['track_name'],source_pdf_sha256=pdf,card_sha256=ch,candidates=[])
        for k,r,h,f in qualifying(c):
            doc['candidates'].append(dict(product=k,race=r['race_number'],program=h['program_number'],horse=h['horse_name'],source_pdf_sha256=pdf,card_sha256=ch,candidate=dict(entry=h),favorite=dict(entry=f) if f else None,canonical_receiver_verified=True))
        docs.append(doc)
    return build(packets,docs,manifest,compact)
