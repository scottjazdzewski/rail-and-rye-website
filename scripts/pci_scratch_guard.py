"""Fail closed on accidental confidence loss for current scratch releases."""
from copy import deepcopy
from pci_card_overlay import overlay,compact,rowmap,need
from pci_morning_field_hold import holdmap

def verified_scratch_overlay(card,track,conditional_roster):
    # Use only existing independently classified low-confidence survivors
    # when all missing candidates have been explicitly withdrawn.
    # The original authenticated morning ledger remains immutable.
    original_holds=holdmap(track)
    view=deepcopy(track)
    recovered=set()
    for f in track.get('held_fields',[]):
        n=f['race']
        race=next((r for r in card['races'] if r['race_number']==n),None)
        if not race: continue
        active={e['program_number']:e['horse_name'] for e in race['entries']}
        withdrawn={e['program_number']:e['horse_name'] for e in race.get('scratches',[])}
        original={x['program']:x for x in f['runners']}
        if not active or not set(active)<=set(original): continue
        if any(active[p]!=original[p]['horse'] for p in active): continue
        if any(original[p]['candidate_level']!='L' for p in active): continue
        if any(withdrawn.get(p)!=x['horse'] for p,x in original.items() if p not in active): continue
        view['rows'].extend([n,p,original[p]['horse'],original[p]['candidate_level']] for p in active)
        recovered.add(n)
    view['held_fields']=[f for f in view.get('held_fields',[]) if f['race'] not in recovered]
    ledger=rowmap(view);original_holds=holdmap(view)
    reserves={(r['race'],str(r['program'])):r['horse'] for r in conditional_roster if r['status']=='NOT_DRAWN'}
    held=set()
    total=0
    for race in card['races']:
        for e in race['entries']:
            total+=1
            key=(race['race_number'],e['program_number'])
            if key in ledger:
                need(ledger[key][0]==e['horse_name'],'PCI survivor identity changed')
            elif key in original_holds:
                need(original_holds[key]==e['horse_name'],'PCI original held survivor identity changed')
                held.add(key[0])
            else:
                need(key in reserves and reserves[key]==e['horse_name'],'PCI missing survivor without verified reserve identity')
                held.add(key[0])
    meta,report=overlay(compact(card),view)
    need(set(report['held_races'])==held,'PCI unexpected held race')
    need(report['rated']==total-sum(len(r['entries']) for r in card['races'] if r['race_number'] in held),'PCI survivor coverage')
    return meta,report
