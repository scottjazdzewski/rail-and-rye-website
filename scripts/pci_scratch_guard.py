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

def verified_draw_in_overlay(track, conditional_roster, packet, manifest):
    """One-time, independently certified expanded-baseline PCI admission.
    Preserve the original morning ledger, do not change the frozen classifier.
    """
    import hashlib,json
    from pci_card_overlay import rowmap, h64
    raw=packet.get('reserve_pci_receipt_raw')
    if raw is None:return track
    authorized={('2026-12-13','turfway-park'):('bda3aad68f9daf66f597dcaa5f7453a10a31396db2024017493deb61d7709d6f',3),('2026-12-16','charles-town'):('5f112d58fcae7dd2ffef10bec737209ac7b0181ce157c33f936eda5872239c7b',2),('2026-12-16','tampa-bay-downs'):('904f4a60b27b8df45219f3d4068a7262e950eb37a1405ef26df8a15feed9b28f',4),('2026-12-16','turfway-park'):('e7056d3801a31429e9e03bcd58de6c70bc48caf09feddccfec35f876c3928d64',1)}
    pin=authorized.get((packet['date'],packet['slug']))
    if pin is None:
        from timeform_authority import pci_pin
        pin=pci_pin(packet,manifest,raw)
    if packet['date']=='2026-12-16':
        need(packet['proof'].get('roster_derivation',{}).get('kind')=='OWNER_TIMEFORM_ORDERED_AE_V1' and packet['proof']['ssre'].get('exact_source_derived_roster') is True,'Source-derived admission authority')
    need(hashlib.sha256(raw.encode()).hexdigest()==pin[0] and
         manifest.get('reserve_pci_receipt_sha256')==hashlib.sha256(raw.encode()).hexdigest(),
         'Independent certified draw-in PCI receipt')
    r=json.loads(raw);tr=json.loads(packet['tri_receipt_raw'])
    need(r['status']=='VERIFIED_FROZEN_PCI_DRAW_IN_BASELINE' and r['date']==packet['date'] and r['track']==packet['track'] and r['all_fields_ready'] is True and r['rules_sha256']==track['rules_sha256'],'Frozen reserve PCI authority')
    need(r['source_sha256'] in tr['full_source_input_hashes'].values() and r['hashes']['pwin']==tr['prescratch_reference_output_sha256'] and all(h64(v) for v in r['hashes'].values()) and h64(r['ledger_sha256']),'Same verified expanded-field baseline')
    reserves={(x['race'],str(x['program'])):x['horse'] for x in conditional_roster if x['status']=='NOT_DRAWN'}
    draws={(x['race'],str(x['program'])):x['horse'] for x in packet['notice']['draw_ins']}
    official={(x['race_number'],z['program']):z['horse'] for x in packet['proof']['races'] for z in x['official'] if z['status']=='ACTIVE'}
    existing=rowmap(track); rows=r['rows']; keys={(n,p) for n,p,h,l in rows}
    need(len(rows)==len(keys)==pin[1] and keys==set(draws) and not keys.intersection(existing) and all(reserves.get((n,p))==draws[(n,p)]==official.get((n,p))==h and l in ('H','M','L') for n,p,h,l in rows),'Certified admitted runner identity')
    view=deepcopy(track);view['rows'].extend(rows);rowmap(view);return view
