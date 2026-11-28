"""Independent roster check for explicit blank Timeform ML fields.

Do not change the owner-pinned runtime. The candidate parser adjustment is used
ONLY to enumerate source profiles, never to generate scoring features.
Compare recovered identities with supplied card evidence before scoring.
"""
import hashlib, re, types, zipfile
from pathlib import Path
PARENT="bd8c38de63a4c6d055f654347e7eaabe9c7fdbedfd3ea75885b20b46a163158b"
ANCHOR="    flags['score']=3*flags['hasBreeding']"
FIX=r"    flags['hasMl']=flags['hasMl'] or bool(re.search(r'\bML\s*:\s*\|\s*\|\s*WT\s*:\s*\d{2,3}\s*lbs?\b',s,re.I))"+"\n"
def load_parsers(parent):
    parent=Path(parent)
    if hashlib.sha256(parent.read_bytes()).hexdigest()!=PARENT:raise RuntimeError("Wrong frozen parent")
    with zipfile.ZipFile(parent) as z:
        names=[n for n in z.namelist() if n.endswith("/INTL001_PATCH/production_timeform_parser_step69b.py")]
        if len(names)!=1:raise RuntimeError("Parser identity")
        source=z.read(names[0]).decode()
    if source.count(ANCHOR)!=1:raise RuntimeError("Parser anchor changed")
    old=types.ModuleType("frozen_roster_parser")
    new=types.ModuleType("blank_ml_roster_only")
    exec(compile(source,names[0],"exec"),old.__dict__)
    exec(compile(source.replace(ANCHOR,FIX+ANCHOR),names[0],"exec"),new.__dict__)
    return old,new
def recover_blank_ml_profiles(pdf,old,new):
    t=old.extract_pdf_text_runtime_equivalent(pdf)
    chunks=old.split_timeform_races(t,"",pdf.name)
    recovered=[]
    for ch in chunks:
        a={x["num"]:x["name"] for x in old.split_horse_blocks(ch["lines"],ch["track"])}
        b={x["num"]:x["name"] for x in new.split_horse_blocks(ch["lines"],ch["track"])}
        if any(b.get(k)!=v for k,v in a.items()):raise RuntimeError("Blank ML candidate changes existing runner identities")
        recovered.extend((int(ch["raceNo"]),k,v) for k,v in b.items() if k not in a)
    return recovered
def guard_inputs(input_dir,parent,card):
    old,new=load_parsers(parent)
    norm=lambda x:re.sub(r"\s+"," ",str(x)).strip().casefold()
    expected={(str(x["race_track"]),int(x["race"]),str(x["program"]),norm(x["horse"])) for x in card}
    recovered=[]
    for pdf in sorted(Path(input_dir).glob("*.pdf")):
        m=re.search(r"TFUS([A-Z]+)",pdf.name,re.I)
        if not m:raise RuntimeError("Unknown source track")
        for race,program,horse in recover_blank_ml_profiles(pdf,old,new):
            k=(m.group(1).upper(),race,program,norm(horse))
            if k not in expected:raise RuntimeError("BLANK_ML_PROFILE_MISSING_FROM_SOURCE_ROSTER: "+str(k))
            recovered.append(k)
    return recovered
