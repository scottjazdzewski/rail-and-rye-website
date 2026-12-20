"""Immutable per-track native release roots; never rewrite original edition pins."""
import json,re
def require(ok,msg):
    if not ok:raise ValueError(msg)
def keys(day,slug):
    require(re.fullmatch(r'\d{4}-\d{2}-\d{2}',day) and re.fullmatch(r'[a-z0-9-]+',slug),'Supplement identity')
    return ('projections/qa/'+day+'/supplements/'+slug+'/staged-release.json',
            'pick-tickets/native-reference-stage/'+day+'/'+slug+'.json')
def primary_keys(day):
    return ('projections/qa/'+day+'/staged-release.json','pick-tickets/native-reference-stage/'+day+'.json')
class ScopedStorage:
    """Maps only the immutable edition-level objects, not per-track objects."""
    def __init__(self,store,day,slug):
        self.base=store;self.mapping=dict(zip(primary_keys(day),keys(day,slug)))
        raw,md=store.get(primary_keys(day)[0])
        require(raw and md.get('customer_publish_approved')=='true','Accepted original edition required')
        m=json.loads(raw)
        require(m.get('status')=='VERIFIED_STAGED' and m.get('race_date')==day and m.get('scope')=='OWNER_TIMEFORM_NATIVE_CORE_V1','Original edition identity')
        require(all(t['slug']!=slug for t in m['tracks']),'Supplement overlaps existing original track')
    def get(self,k):return self.base.get(self.mapping.get(k,k))
    def put(self,k,b,md):return self.base.put(self.mapping.get(k,k),b,md)
    @property
    def reads(self):return self.base.reads
    @property
    def writes(self):return self.base.writes
def select_keys(get,day,slug):
    """Existing initial tracks retain exact old pins; additional tracks use own manifest."""
    mk,pk=primary_keys(day)
    main=get(mk)
    if main and any(t.get('slug')==slug for t in json.loads(main['raw']).get('tracks',[])):return mk,pk
    mk,pk=keys(day,slug);supp=get(mk)
    if supp:
        m=json.loads(supp['raw'])
        require(m.get('status')=='VERIFIED_STAGED' and m.get('race_date')==day and [t['slug'] for t in m['tracks']]==[slug] and supp['meta'].get('customer_publish_approved')=='true','Supplement scope')
        return mk,pk
    return primary_keys(day)
