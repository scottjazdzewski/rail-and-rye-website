"""Reject false debut flags without manufacturing historical speed ratings.
Independent source evidence check; never edits model inputs or frozen coefficients.
"""
import re,json,datetime
from collections import Counter
from pathlib import Path
def key(name):
    return re.sub(r"[^a-z0-9]","",re.sub(r"\s*\([A-Z]{2,3}\)\s*$","",str(name),flags=re.I).casefold())
MARGIN=r"(?:\d+(?:\s+\d+/\d+|/\d+)?|nose|head|neck|hd|nk|dh)"
PODIUM=re.compile(r"\bP\s*\d+\s+1\s+([A-Z][\w .’'()&-]*?)\s+"+MARGIN+r"\s+2\s+([A-Z][\w .’'()&-]*?)\s+"+MARGIN+r"\s+3\s+([A-Z][\w .’'()&-]*?)\s+"+MARGIN+r"(?:\s|$)",re.I)
def inspect_blocks(blocks):
    counts=Counter(key(b["name"]) for b in blocks)
    refs={}
    for b in blocks:
        for i,line in enumerate(b["lines"]):
            if not re.match(r"^\d+\s+Days\b",line,re.I):continue
            m=PODIUM.search(line)
            if not m:continue
            for place,name in enumerate(m.groups(),1):
                k=key(name)
                if k!=key(b["name"]):
                    refs.setdefault(k,[]).append({"reporting_program":str(b["num"]),"reporting_horse":b["name"],"finish_position":place,"source_lines":b["lines"][max(0,i-1):i+5]})
    issues=[]
    for b in blocks:
        k=key(b["name"]);lines=b["lines"]
        unraced=any(re.fullmatch(r"\s*Unraced Horse\s*",x,re.I) for x in lines)
        career=[int(m.group(1)) for x in lines[:18] if (m:=re.match(r"^Career\s+(\d+)\s+\d+\s+\d+\s+\d+\b",x,re.I))]
        own=any(re.match(r"^\d+\s+Days\b",x,re.I) for x in lines)
        if (unraced or career==[0]) and (any(v>0 for v in career) or own or (counts[k]==1 and bool(refs.get(k)))):
            issues.append({"program":str(b["num"]),"horse":b["name"],"unraced_label":unraced,"career_counts":career,"own_pp_present":own,"prior_result_refs":refs.get(k,[]),"reason":"FALSE_DEBUT_OR_CONFLICTING_HISTORY"})
    return issues
def enforce(input_dir,parent,scratches,final=None):
    from tri_blank_ml_roster_guard import load_parsers
    _,parser=load_parsers(parent)
    files=sorted(Path(input_dir).glob("*.pdf"))
    if not files:raise RuntimeError("No current-card PDFs for history integrity gate")
    scratched={k:set(map(str,v)) for k,v in scratches.items()}
    for k,v in (final or {}).items():
        if isinstance(v,dict):scratched.setdefault(k,set()).update(map(str,v.get("scratches") or []))
    issues=[];active=[]
    for pdf in files:
        track=re.search(r"TFUS([A-Z]+)",pdf.name,re.I)
        if not track:raise RuntimeError("Unknown source track")
        date=datetime.datetime.strptime(pdf.name[:8],"%m%d%Y").strftime("%Y%m%d")
        for c in parser.split_timeform_races(parser.extract_pdf_text_runtime_equivalent(pdf),"",pdf.name):
            race_key=date+"|"+track.group(1).upper()+"|"+str(int(c["raceNo"]))
            for issue in inspect_blocks(parser.split_horse_blocks(c["lines"],c["track"])):
                row={**issue,"race_key":race_key}
                issues.append(row)
                if issue["program"] not in scratched.get(race_key,set()):active.append(row)
    # A scratched horse is still consumed by the same-card prescratch reference.
    # Both active and scratched contradictions require source repair, not invented figures.
    if issues:raise RuntimeError("TRI_HISTORY_INTEGRITY_HOLD: "+json.dumps(issues,ensure_ascii=False))
    return issues
