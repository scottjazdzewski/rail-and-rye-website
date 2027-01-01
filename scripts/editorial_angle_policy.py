"""Source-bound handicapping voice policy for independently reviewed morning editions.

Review copy, never change candidate qualification, model values or accepted editions.
"""
import re
from collections import defaultdict

EFFECTIVE_DATE = "2027-01-02"
POLICY_ID = "RR_HANDICAPPING_ANGLE_DIVERSITY_V1"
# A printed pace figure is a different kind of evidence from a final speed figure.
FIGURE = re.compile(
    r"\b(?:speed[- ](?:figures?|ratings?|numbers?|scores?)|"
    r"(?:last(?:[- ]out|[- ]race)?|latest|most recent|recent|"
    r"career[- ]best|top|final|previous|back|prior)\s+(?:speed\s+)?(?:figures?|ratings?)|"
    r"figures?\s+(?:of\s+)?\d{2,3}\b|\d{2,3}\s+(?:speed\s+)?figures?\b|"
    r"(?:last[- ]out|last time|latest start)\s+\d{2,3}\b(?!\s+(?:days?|weeks?|months?|pounds?|lbs?))|"
    r"\d{2,3}\s+(?:last[- ]out|last time(?: out)?|in (?:his|her) (?:last|latest) start)\b|"
    r"(?:earned|posted|recorded|registered|ran)\s+(?:an?\s+)?\d{2,3}\s+"
    r"(?:last time(?: out)?|last[- ]out|in (?:his|her) (?:last|latest) (?:race|start))\b)", re.I)
TRIP = re.compile(r"\b(?:bump\w*|crowd\w*|check(?:ed)?|steadied|blocked|stumbled|slow start|step slow|wide|\d\s*[wp]\b|traffic|tight|rank|hung|pinched|forced|no room|waited|shuffled|troubled|brushed|awkward|lugged)",re.I)
TACTICS = re.compile(r"\b(?:rall\w*|stalk\w*|press\w*|duel\w*|led|pace|command|bid|clos\w*|gain\w*|weaken\w*|faded|yield\w*|drew off|held safe|outfinish\w*|finish\w*)\b",re.I)
CLASS = re.compile(r"\b(?:claiming|maiden|allowance|starteralw|starter allowance|stakes|handicap)\b",re.I)

def has_speed_figure(copy, e):
    # A horse's proper name must not be counted as an angle.
    for role in ("candidate","favorite"):
        name=(e.get(role) or {}).get("entry",{}).get("horse_name")
        if name: copy=re.sub(re.escape(name)," HORSE ",copy,flags=re.I)
    return bool(FIGURE.search(copy))

def source_angles(e, role="candidate"):
    """Return REVIEW OPPORTUNITIES with real source paths, not inferred advantages.

    The reviewer must establish relevance and cite the precise actual values.
    No generic claim that a drop, workout, pace setup, or trip is positive.
    """
    person=e.get(role) or {}; result=defaultdict(list)
    def add(kind,*path):
        result[kind].append([role,*path])
    history=person.get("history") or []
    for i,h in enumerate(history):
        line=h.get("condition_line") or ""
        if TRIP.search(line):add("trip/trouble","history",i,"condition_line")
        if TACTICS.search(line):add("race shape/finishing effort","history",i,"condition_line")
        if CLASS.search(line):add("class/competition","history",i,"condition_line")
        if h.get("surface") and h.get("distance_f"):add("surface/distance","history",i,"surface")
        if h.get("days") is not None:add("form cycle/spacing","history",i,"days")
        if h.get("header"):add("prior result/competition","history",i,"header")
    for i,line in enumerate(person.get("source_lines") or []):
        if re.search(r"\bWORKS?:",line,re.I):add("workout/preparation","source_lines",i)
        if re.search(r"\bRunning Style:\s*\d",line,re.I):add("pace/running style","source_lines",i)
        if re.search(r"\b(?:CLAIMED FROM|TRAINER CHANGE|JOCKEY CHANGE|Equipment:)\b",line,re.I):add("connections/equipment","source_lines",i)
        if re.search(r"\bBreeding:",line,re.I):add("pedigree/debut","source_lines",i)
    return dict(result)

def audit(day, approved):
    """Approved = (review decision, original evidence). Return actionable copy-only edits.

    Figure discussion is allowed where material. At most one in a small slate or
    25% of each product's rows (rounded down) should feature it when there are
    other evidence-based avenues. No cap on picks and no made-up fallback angle.
    """
    if day < EFFECTIVE_DATE:return []
    products=defaultdict(list)
    for d,e in approved:
        if d.get("decision")=="PASS":products[e["product"]].append((d,e))
    issues=[]
    for product,rows in sorted(products.items()):
        budget=max(1,len(rows)//4)
        optional=[]; unavoidable=0
        for d,e in rows:
            if not has_speed_figure(d.get("analysis",""),e):continue
            angles=source_angles(e)
            if e.get("favorite"):
                for category,paths in source_angles(e,"favorite").items():
                    angles.setdefault(category,[]).extend(paths)
            if angles:optional.append((d,e,angles))
            else:unavoidable+=1
        # Do not require a claim unsupported by the source. Prioritize keeping
        # reviewed rows where the fewest alternative categories exist.
        optional.sort(key=lambda row:(len(row[2]),str(row[1]["track"]),row[1]["race"],str(row[1]["program"])))
        for d,e,angles in optional[max(0,budget-unavoidable):]:
            issues.append(dict(product=product,track=e["track"],race=e["race"],program=e["program"],horse=e["horse"],alternatives=angles,budget=budget,figure_rows=unavoidable+len(optional),rows=len(rows)))
    return issues

def require_diversity(day, approved):
    issues=audit(day,approved)
    if issues:
        # Keep logs compact and private. Source paths remain available via audit().
        msg="; ".join(f"{x['product']} {x['track']} R{x['race']} #{x['program']} ({', '.join(x['alternatives'])})" for x in issues)
        raise ValueError("EDITORIAL_COPY_ONLY_REVIEW_REQUIRED: "+msg+
                         ". Rewrite the cited rows using the strongest verified non-figure evidence; keep every disposition and numerical value unchanged. "+POLICY_ID)
    return {"policy":POLICY_ID,"copy_only_review":0}
