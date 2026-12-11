"""RR-PICK-CONSTRUCTION-CHALLENGE-V1: private, read-only audit of finished card JSON.
Usage: python rr_pick_construction_challenge.py card.json > private-audit.json
No scoring, publication, or automatic status change. Requires exact full-field PWIN.
"""
import json, math, sys
from itertools import product
EPS=1e-9

def inspect_sequence(s):
    t, = s['tickets']; legs=t['legs']; n=len(legs)
    if n not in (3,4,5,6) or [l['race_number'] for l in legs]!=list(range(s['start_race'],s['end_race']+1)): raise ValueError('Invalid sequence')
    if s['play_status'] not in ('PLAY','CONDITIONAL','PASS'): raise ValueError('Invalid status')
    unit=t['unit_cents']
    if not isinstance(unit,int) or unit<=0: raise ValueError('Invalid denomination')
    fields={f['race_number']:f['programs'] for f in s['race_fields']}
    ranked=[]; masses=[]; old=[]
    for l in legs:
        r=l['race_number']; p=s['review_probabilities'][str(r)]
        if set(p)!=set(fields[r]) or len(fields[r])!=len(p) or any(not isinstance(v,(float,int)) or not math.isfinite(v) or v<0 or v>100 for v in p.values()) or abs(sum(p.values())-100)>1e-6: raise ValueError(f'Incomplete PWIN R{r}')
        a=sorted(p,key=lambda k:(-p[k],k)); k=len(l['programs'])
        if not k or l['programs']!=a[:k]: raise ValueError(f'Noncanonical selections R{r}')
        m=[0]+[sum(p[q] for q in a[:j])/100 for j in range(1,len(a)+1)]
        if m[k]<.4-EPS: raise ValueError(f'Coverage floor R{r}')
        ranked.append(a);masses.append(m);old.append(k)
    def metrics(d):
        c=[m[k] for m,k in zip(masses,d)]; count=math.prod(d)
        return dict(depths=list(d),coverage=c,combinations=count,cost_cents=count*unit,hit=math.prod(c),weakest=min(c),spread=max(c)-min(c),programs=[a[:k] for a,k in zip(ranked,d)])
    base=metrics(old)
    if base['combinations']!=t['combinations'] or base['cost_cents']!=t['total_cents']: raise ValueError('Ticket arithmetic')
    # Every leg, every depth. Preserve current single mask: do not manufacture or remove singles.
    opts=[[1] if k==1 else [j for j in range(2,len(m)) if m[j]>=.4-EPS] for k,m in zip(old,masses)]
    # Enumerate all feasible rectangles at or below existing spend; prune by combinations.
    def walk(i=0,d=(),count=1):
        if i==n:
            yield d;return
        for k in opts[i]:
            if count*k<=base['combinations']: yield from walk(i+1,d+(k,),count*k)
    dominates=[]; balance=[]; checked=0
    for d in walk():
        checked+=1
        if list(d)==old: continue
        q=metrics(d)
        if q['hit']>=base['hit']-EPS and (q['hit']>base['hit']+EPS or q['combinations']<base['combinations']): dominates.append(q)
        if q['weakest']>base['weakest']+EPS and q['spread']<base['spread']-EPS: balance.append(q)
    # Evidence only: don't automatically accept a tradeoff or weaken a protected core.
    best=max(dominates,key=lambda q:(q['hit'],-q['combinations'],q['weakest'], -q['spread']),default=None)
    balanced=max(balance,key=lambda q:(q['hit'],q['weakest'],-q['combinations'],-q['spread']),default=None)
    return dict(name=s['name'],status=s['play_status'],current=base,rectangles_checked=checked,dominating_candidate=best,balanced_candidate=balanced,disposition='REVIEW_REQUIRED' if best or balanced else 'NO_SAME_BUDGET_CHALLENGER',scope='fixed-single-mask; same/lower cost; not payout validation')

def audit(card):
    shared={}; reports=[]; keys=set()
    for s in card['sequences']:
        key=(s['name'],s['start_race'],s['end_race'])
        if key in keys: raise ValueError('Duplicate sequence')
        keys.add(key)
        for r,p in s['review_probabilities'].items():
            if r in shared and shared[r]!=p: raise ValueError('Inconsistent shared field R'+r)
            shared[r]=p
        reports.append(inspect_sequence(s))
    if not reports: raise ValueError('Empty card')
    return dict(policy='RR-PICK-CONSTRUCTION-CHALLENGE-V1',date=card['date'],track=card['track'],sequence_count=len(reports),review_required=sum(r['disposition']=='REVIEW_REQUIRED' for r in reports),reports=reports)

def self_test():
    # Synthetic probabilities only. Reproduce the >50% weak-leg loophole.
    p={'1':{'1':30,'2':25,'3':20,'4':15,'5':10},'2':{'1':25,'2':22,'3':18,'4':14,'5':12,'6':9},'3':{'1':29,'2':25,'3':24,'4':12,'5':10},'4':{'1':32,'2':29,'3':18,'4':12,'5':9}}
    # Make R2 five deep and another race only two deep despite third at 24%.
    p['2']={'1':29,'2':25,'3':15,'4':11,'5':8,'6':7,'7':5}
    d=[2,5,2,2]
    for label in ('PLAY','CONDITIONAL','PASS'):
        legs=[dict(race_number=i,programs=list(p[str(i)])[:k]) for i,k in enumerate(d,1)]
        s=dict(name='Pick 4',start_race=1,end_race=4,play_status=label,race_fields=[dict(race_number=int(r),programs=list(v)) for r,v in p.items()],review_probabilities=p,tickets=[dict(unit_cents=50,combinations=40,total_cents=2000,legs=legs)])
        q=inspect_sequence(s);assert q['current']['weakest']>.5 and q['current']['spread']>.30
        assert q['disposition']=='REVIEW_REQUIRED' and q['balanced_candidate'] is not None
        assert q['balanced_candidate']['combinations']<=40
    print('PASS: synthetic all-label imbalance challenge (3 labels)')

if __name__=='__main__':
    if sys.argv[1:]==['--self-test']: self_test()
    else:
        with open(sys.argv[1]) as f: print(json.dumps(audit(json.load(f)),indent=2))
