"""Fail closed on accidental confidence loss for current scratch releases."""
from pci_card_overlay import overlay,compact,rowmap,need
from pci_morning_field_hold import holdmap

def verified_scratch_overlay(card,track,conditional_roster):
    ledger=rowmap(track);original_holds=holdmap(track)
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
    meta,report=overlay(compact(card),track)
    need(set(report['held_races'])==held,'PCI unexpected held race')
    need(report['rated']==total-sum(len(r['entries']) for r in card['races'] if r['race_number'] in held),'PCI survivor coverage')
    return meta,report
