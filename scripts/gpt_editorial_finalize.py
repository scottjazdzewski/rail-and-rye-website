#!/usr/bin/env python3
"""Private deterministic editorial assembly and existing receiver verification.
No numerical rescoring, editorial approval invention, or publication. This add-on
consumes existing morning_review evidence plus independently reviewed dispositions.
"""
import argparse, datetime as dt, hashlib, json, math, os, re, subprocess, tempfile
from pathlib import Path
try:
    import fcntl
except ImportError:
    import rr_platform as fcntl
from zoneinfo import ZoneInfo
P=Path
sha=lambda b:hashlib.sha256(b).hexdigest()
compact=lambda x:json.dumps(x,separators=(',',':'),ensure_ascii=False,allow_nan=False).encode()
def need(v,m):
    if not v:raise ValueError(m)
def read(ref):
    p=P(ref['path']);b=p.read_bytes();need(sha(b)==ref['sha256'],'Input pin mismatch: '+p.name);return b
def load(ref):return json.loads(read(ref))
def pin(p):return {'path':str(p.resolve()),'sha256':sha(p.read_bytes())}
def write_once(p,b):
    p.parent.mkdir(parents=True,exist_ok=True,mode=0o700)
    if p.exists():need(p.is_file() and not p.is_symlink() and p.read_bytes()==b,'Checkpoint conflict: '+p.name);return
    fd,tmp=tempfile.mkstemp(dir=p.parent)
    try:
        with os.fdopen(fd,'wb') as f:f.write(b);f.flush();os.fsync(f.fileno())
        os.link(tmp,p)
    finally:P(tmp).unlink(missing_ok=True)
def hash64(x):return isinstance(x,str) and bool(re.fullmatch('[a-f0-9]{64}',x))
def text(x,limit):need(isinstance(x,str) and 0<len(x.strip())<=limit,'Missing or invalid reviewed text');return x.strip()
def key(x):return (x['product'],x['track'],x['race'],x['program'])
def odds(h):
    m=re.fullmatch(r'(\d+)[/-](\d+)',h['morning_line']);need(m and int(m[2])>0,'Invalid source ML');return int(m[1])/int(m[2])
# Owner-approved metadata only; preserve accepted card, score and roster receipts.
EDITORIAL_CORRECTED_SOURCE="a07a2e445e2b7acf9bc4fdaaff298e24f7c04fee4658b7221be5d6bcce856199"
def editorial_entries(card,race,source=None):
    entries=race['entries']
    if source!=EDITORIAL_CORRECTED_SOURCE or card.get('race_date')!='2026-12-27' or card.get('projection_status')!='prescratch':return entries
    rule=(card['track_name'],race['race_number'])
    if rule not in (('Belmont Park',9),('Sam Houston',4)):return entries
    program,name,corrected=('6','Great Mates (GB)','15-1') if rule==('Belmont Park',9) else ('4','Tx Code',None)
    matched=[h for h in entries if h['program_number']==program and h['horse_name']==name]
    need(len(matched)==1 and not re.fullmatch(r'\d+[-/]\d+',str(matched[0]['morning_line'])),'Approved editorial correction source identity')
    return [({**h,'morning_line':corrected} if h is matched[0] else h) for h in entries if h is not matched[0] or corrected is not None]
def qualifiers(card,source=None):
    out={}
    for race in card['races']:
        entries=editorial_entries(card,race,source);need(entries and len({h['program_number'] for h in entries})==len(entries),'Invalid source field')
        fav=min(entries,key=odds);unique=sum(odds(h)==odds(fav) for h in entries)==1
        for h in entries:
            p=h['win_probability_exact']/100;v=odds(h);need(math.isfinite(p) and 0<=p<=1,'Invalid probability');k=(card['track_name'],race['race_number'],h['program_number'])
            if v>=6 and p>=1/7 and p*(1+v)-1>=.5:out[('Radar',*k)]=(race,h,None)
            if unique and h!=fav and v>odds(fav) and h['win_probability_exact']-fav['win_probability_exact']>=10 and p>0 and v>1/p-1:out[('Target',*k)]=(race,h,fav)
    return out
def source_excerpt(e,ref):
    # Exact structured field or source-line pointer, not an unverified textual claim.
    path=ref['path'];need(isinstance(path,list) and len(path)>=2 and path[0] in ('candidate','favorite','race_info'),'Evidence path scope')
    need(path[0]=='race_info' or path[1] in ('profile','history','source_lines'),'Use actual past performances, not a displayed statistic')
    value=e
    for k in path:
        if isinstance(value,list):need(type(k) is int and 0<=k<len(value),'Evidence list index');value=value[k]
        else:need(isinstance(value,dict) and isinstance(k,str) and k in value,'Evidence path missing');value=value[k]
    need(value is not None and value!='' and value!=[] and value!={} and sha(compact(value))==ref['value_sha256'],'Evidence value changed')
    return path[0]
def verify_copy(d,e):
    need(d['decision'] in ('PASS','HOLD'),'Invalid disposition');reason=text(d['review_reason'],1000)
    need(d['evidence_sha256']==sha(compact(e)),'Review bound to different evidence')
    facts=d['evidence_refs'];need(isinstance(facts,list) and facts,'No checked source evidence')
    roles={source_excerpt(e,r) for r in facts};need('candidate' in roles,'Candidate source evidence missing')
    if d['decision']=='HOLD':need(d.get('analysis','')=='','Held row cannot have customer prose');return '',reason
    copy=text(d['analysis'],360 if e['product']=='Radar' else 4000);need(copy.endswith(('.','!','?')),'Incomplete copy')
    # A deliberately conservative sentence gate; reviewer must still check factual and causal claims.
    sentences=re.split(r'(?<=[.!?])\s+(?=[A-Z])',copy)
    need(len(sentences)==1 if e['product']=='Radar' else 2<=len(sentences)<=3,'House sentence count')
    need(d.get('source_reviewed') is True and d.get('counterargument_reviewed') is True,'Independent source and counterargument review missing')
    if e['product']=='Target':need('favorite' in roles,'Favorite source evidence missing')
    return copy,reason

def receiver_verify(receiver,cards,edition,mode):
    # Exact existing local receiver closure must be separately supplied and pinned by its manifest.
    p=subprocess.run(['node',str(receiver/'scripts/verify_daily_editorial.mjs'),mode],input=compact({'cards':cards,'edition':edition}),capture_output=True,timeout=60)
    need(p.returncode==0,'Existing '+mode+' receiver held: '+p.stderr.decode(errors='replace')[-800:]);return json.loads(p.stdout)
def verify_receiver(root,manifest):
    # Bind every JS dependency and package config, including actual voice/parity gate.
    m=load(manifest);need(m['scope']=='PRIVATE_EDITORIAL_RECEIVER_QUALIFICATION' and isinstance(m['files'],dict),'Receiver manifest scope')
    required={'scripts/verify_daily_editorial.mjs','src/editorial-voice-gate.js','src/production-parity.js','src/longshot-radar.js','src/target-list.js','package.json'}
    need(required<=set(m['files']),'Receiver missing required validators')
    for name,h in m['files'].items():
        p=P(name);need(not p.is_absolute() and '..' not in p.parts and hash64(h) and sha((root/p).read_bytes())==h,'Receiver dependency changed: '+name)
    actual={str(p.relative_to(root)) for p in root.rglob('*') if p.is_file() and (p.suffix in ('.js','.mjs','.json') and (p.relative_to(root).parts[0] in ('src','public') or p==root/'package.json' or p==root/'scripts/verify_daily_editorial.mjs'))}
    need(actual<=set(m['files']),'Unpinned receiver dependencies');return m

def due_dt_delta(due,stamp):return dt.datetime.fromisoformat(due.replace('Z','+00:00'))-stamp

def assemble(job,root,packet_only=False,*,receiver_replay=False):
    day=job['date'];date=dt.date.fromisoformat(day);need(date.isoformat()==day and job['mode']=='PRIVATE_EDITORIAL_ASSEMBLY_QUALIFICATION','Private morning-only scope')
    source=job['source_sha256'];need(hash64(source),'Source hash');due=dt.datetime.combine(date,dt.time(3),ZoneInfo('America/New_York')).astimezone(dt.timezone.utc)
    due=due.isoformat().replace('+00:00','Z');now=job['generated_at'];stamp=dt.datetime.fromisoformat(now.replace('Z','+00:00'));need(now.endswith('Z') and -dt.timedelta(hours=21)<due_dt_delta(due,stamp)<=dt.timedelta(days=2),'Morning generation clock')
    cards=[];receipts=[];evidence={};expected={};model=[];need(job['tracks'],'Complete track scope')
    for name,item in sorted(job['tracks'].items()):
        packet=load(item['packet']);c=packet['card'];tr=json.loads(packet['tri_receipt_raw']);fr=json.loads(packet['f4_receipt_raw']);cardhash=sha(compact(c));pdf=packet['original_pdf_sha256']
        need(c['track_name']==name and c['race_date']==day and c['projection_status']=='prescratch' and packet['model']['source_sha256']==source and hash64(pdf),'Canonical morning source identity')
        need(c['model_receipts']=={'tri_sha256':sha(packet['tri_receipt_raw'].encode()),'f4_sha256':sha(packet['f4_receipt_raw'].encode())} and tr['status']=='PASS_TRI_TJ_V4_PERMANENT_FORWARD_RUNTIME' and fr['status']=='PASS' and fr['pwin_mutated'] is False and fr['expected_date']==day and fr['scratch_state']=='PRESCRATCH' and tr['starters']==sum(len(r['entries']) for r in c['races']),'Frozen receipt lineage')
        proof=tr['permanent_tj_v4_role_proof'];need(proof['all_roles_complete'] and proof['exact_consumed_model_matrix_verified'] and proof['trainer_jockey_roles_proven']==2*tr['starters'],'TRI role gate')
        receipt=dict(track=name,receipt_sha256=c['model_receipts']['tri_sha256'],score_sha256=tr['scored_pwin_output_sha256'],effective_79_sha256=tr['scored_79_feature_matrix_sha256'],audit_sha256=tr['trainer_jockey_model_input_audit_sha256'],pdf_sha256=pdf,listed_runners=tr['starters']+len(packet['conditional_roster']))
        need(all(hash64(receipt[k]) for k in ('score_sha256','effective_79_sha256','audit_sha256')),'Numerical receipt hashes');receipts.append(receipt);cards.append(c);model.append(c['model_receipts'])
        q=qualifiers(c,source);expected.update(q);ev=load(item['evidence']);need(ev['date']==day and ev['track']==name and ev['card_sha256']==cardhash and ev['source_pdf_sha256']==pdf and ev['status']=='PRIVATE_EDITORIAL_EVIDENCE_NOT_REVIEWED','Editorial evidence parent')
        for e in ev['candidates']:
            k=key(e);need(k in q and k not in evidence and e['card_sha256']==cardhash and e['source_pdf_sha256']==pdf,'Unexpected or duplicate editorial candidate')
            race,h,f=q[k];need(e['horse']==h['horse_name'] and e['candidate']['entry']==h and type(e['candidate']['source_page']) is int and e['candidate']['source_page']>0,'Candidate exact identity')
            if f:need(e['favorite']['entry']==f and type(e['favorite']['source_page']) is int and e['favorite']['source_page']>0,'Favorite exact identity')
            else:need(e.get('favorite') is None,'Unexpected favorite');
            evidence[k]=e
    need(set(expected)==set(evidence),'Missing numerical qualifier evidence')
    review=load(job['independent_review']);need(review['scope']=='INDEPENDENT_EDITORIAL_REVIEW_V1' and review['date']==day and review['source_sha256']==source and review['track_inputs']==job['tracks'],'Independent review scope')
    decisions={key(d):d for d in review['decisions']};need(len(decisions)==len(review['decisions']) and set(decisions)==set(expected),'Every qualifier needs one independent disposition')
    # Copy-only preflight runs before sealing, never changes a numerical selection or drops a row.
    # Old accepted editions replay under their original policy.
    from editorial_angle_policy import audit, require_diversity
    angle_rows=[(decisions[k], evidence[k]) for k in sorted(expected)]
    if receiver_replay:
        # A valid, already sealed review must not become an operational hold
        # solely because the author used the older style. Report only row IDs.
        flagged=audit(day,angle_rows)
        if flagged:
            print("EDITORIAL_ANGLE_REVIEW_NOTICE",day,json.dumps([{k:x[k] for k in ("product","track","race","program")} for x in flagged]),flush=True)
    else:
        require_diversity(day,angle_rows)
    ledger=[];rad=[];targets=[];fields=[];seen=set();pick=lambda h:{k:h[k] for k in ('program_number','horse_name','morning_line','fair_odds','win_probability','trainer','jockey')}
    for k in sorted(expected):
        race,h,f=expected[k];e=evidence[k];d=decisions[k];copy,reason=verify_copy(d,e);mode,name,num,prog=k
        ledger.append(dict(product=mode,track=name,race=num,program=prog,horse=h['horse_name'],decision=d['decision'],analysis=copy,review_reason=reason,source_page=e['candidate']['source_page'],source_pdf_sha256=e['source_pdf_sha256'],evidence_sha256=d['evidence_sha256'],evidence_refs=d['evidence_refs']))
        if d['decision']=='HOLD':continue
        if mode=='Radar':rad.append(dict(track=name,race_number=num,program_number=prog,horse_name=h['horse_name'],original_morning_line=h['morning_line'],pwin_exact=h['win_probability_exact']/100,pwin_display=h['win_probability'],fair_odds_display=h['fair_odds'].replace('-','/'),betting_case=copy,source_causal_evidence=text(d['source_causal_evidence'],1000),counterargument_checked=text(d['counterargument_checked'],600),post_time_et=race['post_time_et'],jockey=h['jockey'],trainer=h['trainer']))
        else:
            need((name,num) not in seen,'Multiple approved alternatives in one Target race; independent disposition required');seen.add((name,num));targets.append(dict(rank=0,track=name,race_number=num,tier='',post_time_et=race['post_time_et'],surface=race['surface'],distance=race['distance'],conditions=race['conditions'],analysis=copy,favorite=pick(f),attack=pick(h),also_live=None,scratches=race.get('scratches') or [],is_stakes=race.get('is_stakes',False)));fields.append(dict(track=name,race=num,runners=race['entries']))
    targets.sort(key=lambda t:(-(t['attack']['win_probability']-t['favorite']['win_probability']),t['track'],t['race_number']));
    for i,t in enumerate(targets,1):t['rank']=i
    h=sha(compact(ledger));radar=dict(schema_version=1,product_type='longshot_radar',race_date=day,revision=1,status='prescratch',generated_at=now,receipts=dict(release_status='PASS',model_sha256=sha(compact(model)),source_sha256=source,editorial_qa_sha256=h),candidates=rad);target=dict(schema_version=1,product_type='target_list',race_date=day,revision=1,status='initial',publication_mode='owner-approved-gpt',source=dict(editorial_sha256=h),targets=targets)
    result=dict(date=day,source=source,release_at=due,decisions=ledger,radar=radar,target=dict(editorial_sha256=h,source_receipts=receipts,selected_race_full_fields=fields,targets=targets,customer_edition=target))
    if packet_only:return result
    # No artificial selection cap, no fake Target when current reader rejects certified empty.
    receiver=P(job['receiver_root']).resolve();verify_receiver(receiver,job['receiver_manifest']);outputs={};errors={}
    # Exact successful receiver checks are reusable, not a reason to rerun the engine.
    # Bind edition, all source cards, validator closure and this assembler version.
    stage_identity={'cards_sha256':sha(compact(cards)),'receiver':job['receiver_manifest']['sha256'],'assembler':sha(P(__file__).read_bytes())}
    def check_product(mode,ed):
        ident={**stage_identity,'mode':mode,'edition_sha256':sha(compact(ed))};receipt=root/'checks'/(sha(compact(ident))+'.json')
        if receipt.exists():
            old=json.loads(receipt.read_bytes());need(old['identity']==ident and old['output_sha256']==sha(compact(old['output'])),'Product verification checkpoint changed');return old['output']
        result=receiver_verify(receiver,cards,ed,mode)
        write_once(receipt,compact({'identity':ident,'output_sha256':sha(compact(result)),'output':result}));return result
    for mode,ed in [('radar',radar),('target',target)]:
        try:outputs[mode]=check_product(mode,ed)
        except Exception as exc:errors[mode]=str(exc)
    # Keep all evidence, and independently passing product, even if another holds.
    report={'status':'PRIVATE_EDITORIAL_ASSEMBLY_PASS_NOT_SUBMITTED' if not errors else 'PRIVATE_EDITORIAL_ASSEMBLY_PARTIAL_HOLD','date':day,'counts':{'qualifiers':len(ledger),'radar':len(rad),'target':len(targets)},'holds':errors,'publication_complete':False,'release_approval':False,'input_sha256':sha(compact(job))}
    for mode,ed in outputs.items():write_once(root/(mode+'.json'),compact(ed))
    write_once(root/'decisions.json',compact(ledger))
    if not errors:write_once(root/'editorial-release-private.json',compact(result));report['packet']=pin(root/'editorial-release-private.json')
    # Preserve each prior attempt; latest pointer is atomic and never an approval.
    write_once(root/'attempts'/(sha(compact(report))+'.json'),compact(report))
    root.mkdir(parents=True,exist_ok=True);fd,tmp=tempfile.mkstemp(dir=root)
    try:
        with os.fdopen(fd,'wb') as out:out.write(compact(report));out.flush();os.fsync(out.fileno())
        os.replace(tmp,root/'receipt.json')
    finally:P(tmp).unlink(missing_ok=True)
    return report

def main():
    p=argparse.ArgumentParser();p.add_argument('--job',type=P,required=True);p.add_argument('--job-sha256',required=True);p.add_argument('--workspace',type=P,required=True);a=p.parse_args();job=load({'path':str(a.job),'sha256':a.job_sha256});w=a.workspace/a.job_sha256;w.mkdir(parents=True,exist_ok=True)
    with (w/'lock').open('a') as lock:
        fcntl.flock(lock,fcntl.LOCK_EX);r=assemble(job,w)
    print(json.dumps(r));return 0 if r['status']=='PRIVATE_EDITORIAL_ASSEMBLY_PASS_NOT_SUBMITTED' else 1
if __name__=='__main__':raise SystemExit(main())


