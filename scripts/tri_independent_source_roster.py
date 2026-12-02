#!/usr/bin/env python3
"""Independent printed roster / morning-line audit. No scoring or publishing.

Use native PDF geometry (not the frozen feature parser) to enumerate every
printed horse header. Unknown layout, incomplete enumeration, or ambiguous
identity is a HOLD. This does not certify historical features, ratings,
official draw-ins/exclusions, or model calculations.
"""
from __future__ import annotations
import argparse, hashlib, json, re
from pathlib import Path
from datetime import datetime
import fitz

FILENAME = re.compile(r"(\d{8})TFUS([A-Z]{2,3})99\.pdf$")
PROGRAM = re.compile(r"\d{1,2}[A-Za-z]?")
def norm(s):
    return re.sub(r"\s+", " ", str(s)).strip().casefold()
def sha(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()
def spans(page):
    return [s for b in page.get_text("dict")["blocks"] for l in b.get("lines", []) for s in l["spans"]]
def identity(r):
    return (int(r["race"]),str(r["program"]).upper(),norm(r["horse"]))
def printed_roster(pdf, day):
    pdf=Path(pdf);match=FILENAME.fullmatch(pdf.name)
    if not match or datetime.strptime(match[1],"%m%d%Y").date().isoformat()!=day:
        raise ValueError("Source filename date/track mismatch")
    rows=[];race=None;race_headers=set()
    with fitz.open(pdf) as doc:
        for pi,page in enumerate(doc):
            ss=spans(page)
            # Use the layout's distinct race-number and saddlecloth fonts,
            # independent of the flattened-text feature parser.
            headers=[s for s in ss if s["bbox"][0]<25 and abs(s["size"]-11.2)<.2 and re.fullmatch(r"\d{1,2}",s["text"].strip())]
            if len(headers)>1:raise ValueError("Ambiguous race header page "+str(pi+1))
            if headers:
                race=int(headers[0]["text"])
                if race in race_headers:raise ValueError("Duplicate race header")
                race_headers.add(race)
                printed_dates=[s for s in ss if 30<s["bbox"][0]<100 and s["bbox"][1]<80 and re.search(r"\d{1,2}/\d{1,2}/\d{4}\s+\d{1,2}:\d{2}\s+[AP]M",s["text"])]
                if len(printed_dates)!=1:raise ValueError("Missing dated race post header")
                date_text=re.search(r"\d{1,2}/\d{1,2}/\d{4}",printed_dates[0]["text"])[0]
                if datetime.strptime(date_text,"%m/%d/%Y").date().isoformat()!=day:raise ValueError("Printed race date differs")
            labels=[s for s in ss if 10<s["bbox"][0]<26 and 11.6<s["size"]<12 and PROGRAM.fullmatch(s["text"].strip())]
            rating_headers=[s for s in ss if 467<=s["bbox"][0]<=500 and s["text"].strip().startswith("Ratings")]
            ml_headers=[s for s in ss if s["bbox"][0]<35 and s["text"].strip().startswith("ML:")]
            if len(labels)!=len(rating_headers) or len(labels)!=len(ml_headers):
                raise ValueError("Independent program/ratings/ML header counts differ on page "+str(pi+1))
            for s in labels:
                if race is None:raise ValueError("Runner lacks race header")
                y=s["bbox"][1]
                names=[n for n in ss if 24<n["bbox"][0]<45 and abs(n["bbox"][1]-(y+2.2))<1 and n["text"].strip()]
                mls=[n for n in ml_headers if abs(n["bbox"][1]-(y+16))<2]
                if len(names)!=1 or len(mls)!=1:raise ValueError("Ambiguous horse/ML geometry page "+str(pi+1))
                raw=mls[0]["text"].strip()
                m=re.match(r"ML:\s*(\d+[-/]\d+)",raw)
                if m:
                    a,b=map(int,re.split("[-/]",m[1]))
                    if b<=0:raise ValueError("Invalid morning line")
                    ml=f"{a}-{b}"
                elif re.match(r"ML:\s*(?:\||$)",raw):ml=None
                else:raise ValueError("Unknown printed morning line")
                rows.append(dict(race=race,program=s["text"].strip().upper(),horse=names[0]["text"].strip(),morning_line=ml,page=pi))
    keys=[identity(r) for r in rows]
    if not rows or len(keys)!=len(set(keys)) or {r["race"] for r in rows}!=race_headers:raise ValueError("Incomplete or duplicated printed roster")
    if len({(r["race"],r["program"]) for r in rows})!=len(rows):raise ValueError("Duplicate printed saddlecloth")
    return dict(track=match[2],race_date=day,source_pdf_sha256=sha(pdf),races=len(race_headers),runners=len(rows),rows=rows)
def compare_roster(printed,parsed):
    expected={identity(r):r for r in printed["rows"]}
    seen={}
    for race in parsed:
        for h in race.get("runners",[]):
            r=dict(race=race["race_no"],program=h["number"],horse=h["name"],page=h["page"])
            k=identity(r)
            if k in seen:raise ValueError("Duplicate parser identity")
            seen[k]=r
    missing=set(expected)-set(seen);extra=set(seen)-set(expected)
    page_mismatches=[k for k in expected.keys()&seen.keys() if expected[k]["page"]!=seen[k]["page"]]
    if missing or extra or page_mismatches:
        raise ValueError(f"Printed/parser roster mismatch: missing={len(missing)} extra={len(extra)} wrong_page={len(page_mismatches)}")
    return dict(status="PASS_PRINTED_ROSTER_IDENTITY",races=printed["races"],runners=printed["runners"],source_pdf_sha256=printed["source_pdf_sha256"],scope="Exact scoring-PDF roster/page identity only; original exclusions, facts, model features and output require separate evidence")
def verify_scoring_roster(roster_path,source_dir,day):
    roster=json.loads(Path(roster_path).read_text())
    if not isinstance(roster,list) or not roster:raise ValueError("Missing parser roster")
    source_dir=Path(source_dir);groups={}
    for r in roster:groups.setdefault(r["filename"],[]).append(r)
    files={p.name:p for p in source_dir.glob("*.pdf")}
    if set(files)!=set(groups):raise ValueError("Source PDF/parser inventory differs")
    out={}
    for name,pdf in sorted(files.items()):
        m=FILENAME.fullmatch(name)
        if not m:raise ValueError("Unsupported PDF filename")
        try:out[m[2]]=compare_roster(printed_roster(pdf,day),groups[name])
        except (ValueError,KeyError,TypeError) as e:out[m[2]]=dict(status="HOLD",reason=str(e))
    return dict(race_date=day,policy="RR_INDEPENDENT_PRINTED_ROSTER_V1",tracks=out)
def main():
    p=argparse.ArgumentParser()
    p.add_argument("--source-dir",type=Path,required=True);p.add_argument("--race-date",required=True)
    p.add_argument("--roster",type=Path);p.add_argument("--out",type=Path,required=True)
    a=p.parse_args()
    if a.roster:out=verify_scoring_roster(a.roster,a.source_dir,a.race_date)
    else:out=dict(race_date=a.race_date,scope="Independent original printed roster inventory only",tracks={x["track"]:x for x in (printed_roster(f,a.race_date) for f in sorted(a.source_dir.glob("*.pdf")))})
    if not out["tracks"]:raise ValueError("No source tracks")
    a.out.parent.mkdir(parents=True,exist_ok=True);a.out.write_text(json.dumps(out,indent=2,ensure_ascii=False)+"\n")
    for t,r in out["tracks"].items():print(t,r.get("status","INVENTORIED"),r.get("races"),r.get("runners"))
    return 2 if any(r.get("status")=="HOLD" for r in out["tracks"].values()) else 0
if __name__=="__main__":raise SystemExit(main())
