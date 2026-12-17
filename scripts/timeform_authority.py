"""Permanent scope for source-derived AE release, bound to protected manifest pins.
The publisher must call validate() with immutable stored bytes, never packet copies.
"""
import hashlib,json,re
from datetime import datetime
from zoneinfo import ZoneInfo
KIND='OWNER_TIMEFORM_ORDERED_AE_MANIFEST_V1'
HEX=re.compile(r'[a-f0-9]{64}')

def require(ok,msg):
    if not ok: raise ValueError('TIMEFORM_AUTHORITY_HOLD: '+msg)

def digest(raw):
    return hashlib.sha256(raw.encode('utf-8') if isinstance(raw,str) else raw).hexdigest()

def pin(morning,conditional,notice,authority):
    """Check scope, notice and original source identity against independent manifest."""
    require(isinstance(authority,dict),'independent manifest authority missing')
    date,track=morning['race_date'],morning['track_name']
    expected={'kind','date','track','source_pdf_sha256','notice_image_sha256','received_at','morning_sha256','conditional_sha256'}
    if notice.get('reserve_source_supplement') is not None:
        expected.add('reserve_supplement_sha256')
        require(HEX.fullmatch(str(authority.get('reserve_supplement_sha256',''))) is not None and digest(json.dumps(notice['reserve_source_supplement'],separators=(',',':'),ensure_ascii=False,allow_nan=False))==authority['reserve_supplement_sha256'],'separately pinned reserve supplement')
    require(set(authority)==expected,'authority schema')
    require(authority['kind']==KIND and authority['date']==date==conditional['race_date']==notice['race_date'] and authority['track']==track==conditional['track']==notice['track'],'authority scope')
    require(all(isinstance(authority[k],str) and HEX.fullmatch(authority[k]) for k in ('source_pdf_sha256','notice_image_sha256','morning_sha256','conditional_sha256')),'authority digests')
    pdf,image,received=(authority[k] for k in ('source_pdf_sha256','notice_image_sha256','received_at'))
    require(conditional['original_pdf_sha256']==pdf and notice['notice_image_sha256']==image and notice['latest_notice_received_at']==notice['observed_at']==received and notice.get('owner_notice_as_of') is True,'source/notice identity')
    t=datetime.fromisoformat(received.replace('Z','+00:00'))
    require(t.tzinfo is not None and t.astimezone(ZoneInfo('America/New_York')).date().isoformat()==date,'notice date')
    return pdf,image,received

def validate(morning_raw,conditional_raw,notice,authority):
    """Verify actual authenticated immutable morning and conditional bytes once."""
    morning,conditional=json.loads(morning_raw),json.loads(conditional_raw)
    result=pin(morning,conditional,notice,authority)
    require(digest(morning_raw)==authority['morning_sha256'] and digest(conditional_raw)==authority['conditional_sha256'],'immutable parent bytes differ from independent pins')
    return result

def pci_pin(packet,manifest,raw):
    """For future dates, preserve the exact independent PCI receipt pin and count."""
    a=manifest.get('owner_timeform_roster_authority');p=manifest.get('reserve_pci_authority')
    require(isinstance(a,dict) and isinstance(p,dict),'independent roster/PCI authority missing')
    ev=packet['proof'].get('roster_derivation',{})
    require(a.get('kind')==KIND and a.get('date')==packet['date'] and a.get('track')==packet['track'] and a.get('source_pdf_sha256')==ev.get('source_pdf_sha256') and a.get('notice_image_sha256')==ev.get('notice_image_sha256') and a.get('received_at')==ev.get('received_at'),'PCI source scope')
    require(ev.get('kind')=='OWNER_TIMEFORM_ORDERED_AE_V1' and packet['proof']['ssre'].get('exact_source_derived_roster') is True and packet['proof']['ssre'].get('exact_official_roster') is False,'source-derived admission authority')
    require(set(p)=={'date','slug','receipt_sha256','draw_count','notice_image_sha256'} and p['date']==packet['date'] and p['slug']==packet['slug'] and p['notice_image_sha256']==a['notice_image_sha256'],'PCI pin scope')
    require(isinstance(p['receipt_sha256'],str) and HEX.fullmatch(p['receipt_sha256']) and digest(raw)==p['receipt_sha256']==manifest.get('reserve_pci_receipt_sha256'),'independent PCI receipt digest')
    require(type(p['draw_count']) is int and p['draw_count']>0 and p['draw_count']==len(packet['notice']['draw_ins']),'independent PCI count')
    return p['receipt_sha256'],p['draw_count']
