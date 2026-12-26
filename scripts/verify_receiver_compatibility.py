"""Check repository-owned exact compatibility pins before a receiver change is approved."""
import hashlib
import json
from pathlib import Path

for filename in (".github/rr-scratch-receiver-compatibility.json",
                 ".github/rr-morning-receiver-compatibility.json"):
    contract=json.loads(Path(filename).read_bytes())
    mismatches=[]
    for path, expected in contract["blobs"].items():
        data=Path(path).read_bytes()
        actual=hashlib.sha1(b"blob "+str(len(data)).encode()+bytes([0])+data).hexdigest()
        if actual!=expected:
            mismatches.append(path)
    if mismatches:
        raise SystemExit(filename+": pinned receiver source differs: "+", ".join(mismatches))
    print(filename+": exact receiver compatibility verified")
