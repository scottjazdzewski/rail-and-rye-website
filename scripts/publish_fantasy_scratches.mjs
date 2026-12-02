import fs from "node:fs";
import {mergeScratchNotices,applyScratchOverlay,scratchHash} from "../src/fantasy-scratch-overlay.js";
import {frozenBetaSlate} from "../src/fantasy-beta-slate.js";
import {formatPrice,FORMATS} from "../src/fantasy-formats.js";
import {activeContestDate} from "../src/fantasy-calendar.js";
const x=JSON.parse(fs.readFileSync(0,"utf8")),date=x.notice.date;
if(date!==activeContestDate()||x.notice.schema_version!==1||!Array.isArray(x.notice.notices)||x.notice.notices.length<1||x.notice.notices.length>200)throw Error("Wrong active contest date or scratch packet");
const data=JSON.parse(fs.readFileSync("public/fantasy/slate-"+date+".json","utf8"));
const overlay=mergeScratchNotices(data,x.prior,x.notice.notices);
const next={...data,manualRaceChanges:applyScratchOverlay(data,overlay)};
for(const f of Object.values(FORMATS)){const ledger=d=>JSON.stringify([...formatPrice(d,f).horses.values()].map(h=>[h.id,h.name,h.post,h.salary]));if(ledger(data)!==ledger(next))throw Error("Frozen salaries changed");}
const priced=frozenBetaSlate(next);for(const n of overlay.notices){if(!priced.horses.get(n.track+"-"+n.race+"-"+n.program)?.scratched)throw Error("Scratch not enforced");}
const raw=JSON.stringify(overlay);process.stdout.write(JSON.stringify({raw,sha256:await scratchHash(raw),revision:overlay.revision,count:overlay.notices.length}));
