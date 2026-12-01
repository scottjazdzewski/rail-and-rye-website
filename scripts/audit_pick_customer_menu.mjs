import fs from "node:fs";
import {readPublishedPickTicketCards} from "../src/pick-tickets.js";
import {restoreDailyPickMenus} from "../src/pick-ticket-menu-completeness.js";
import {publicPick} from "../src/product-tab-content.js";
import {assertTicketFloor} from "../src/pick-ticket-hard-floor.js";
import {validateStagedPickBatch} from "../src/pick-tickets-staging.js";
import {digest} from "../src/pick-final-field-gate.js";
const {date,objects}=JSON.parse(fs.readFileSync(0,"utf8"));
const stage=objects["pick-tickets/staging/"+date+"/revision-0001.json"];
if(!stage||stage.md.stage_only!=="true"||await digest(stage.raw)!==stage.md.sha256)throw Error("Approved stage identity mismatch");
const expected=validateStagedPickBatch(JSON.parse(stage.raw));
for(const [key,extra] of Object.entries(objects))if(key.startsWith("pick-tickets/staging/"+date+"/supplements/")){if(extra.md.stage_only!=="true"||extra.md.source_kind!=="OWNER_APPROVED_LATE_TRACK_V1"||await digest(extra.raw)!==extra.md.sha256)throw Error("Supplemental stage identity");const [card]=validateStagedPickBatch(JSON.parse(extra.raw));if(!card||expected.some(c=>c.track===card.track))throw Error("Duplicate supplemental track");expected.push(card);}
const env={CARDS_BUCKET:{get:async k=>{if(!objects[k])return null;let consumed=false;return {customMetadata:objects[k].md,text:async()=>{if(consumed)throw Error("R2 body already consumed");consumed=true;return objects[k].raw;}}},list:async({prefix})=>({objects:Object.keys(objects).filter(k=>k.startsWith(prefix)).map(key=>({key})),truncated:false})}};
const cards=await readPublishedPickTicketCards(env,date);
const views=(await restoreDailyPickMenus(env,date,cards)).map(publicPick).filter(Boolean);
const key=q=>JSON.stringify([q.name,q.start_race,q.end_race,q.tickets[0].unit_cents]);
let total=0,shown=0,restored=0,fail=0;
for(const c of expected){
 const view=views.find(v=>v.track===c.track),exp=new Set(c.sequences.map(key)),act=new Set(view?.sequences.map(key)||[]);
 const missing=[...exp].filter(k=>!act.has(k)),extra=[...act].filter(k=>!exp.has(k));
 for(const q of view?.sequences||[])assertTicketFloor(q);
 total+=exp.size;shown+=act.size;restored+=view?.menu_restored_count||0;
 const ok=!missing.length&&!extra.length&&view?.sequences.length===exp.size&&!view?.construction_hold_count;
 if(!ok)fail++;
 console.log("CUSTOMER_MENU_AUDIT",JSON.stringify({track:c.track,expected:exp.size,displayable:act.size,restored:view?.menu_restored_count||0,reference:!!view?.last_published_reference,missing,extra,ok}));
}
if(views.length!==expected.length)fail++;
console.log("CUSTOMER_MENU_TOTAL",expected.length,total,shown,restored,"failed_tracks",fail);
if(fail)process.exitCode=1;
