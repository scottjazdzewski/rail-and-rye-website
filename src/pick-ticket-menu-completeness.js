import {COMPETITIVE_SCRATCH_POLICY} from './pick-competitive-scratch.js';
import {sequenceKey} from './pick-sequence-legs.js';
import {PICK_QUALITY_POLICY,isPickQualityPolicy} from './pick-quality-gate.js';
import {readListedJsonObject} from "./r2-versioned-json-cache.js";
import {approvedPickStageForTrack} from "./pick-stage-sources.js";
// Preserve the complete approved daily wager menu without rewriting a closed ticket.
// Historical references are never live picks and never fed to the scratch scorer.
import {normalizePickTickets,requireCustomerPickPwin} from "./pick-tickets.js";
export const PICK_MENU_POLICY="FULL_DAILY_MENU_RETAIN_ISSUED_V2";
const key=sequenceKey;
const slug=x=>String(x).normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"");
const hash=async s=>[...new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(s)))].map(x=>x.toString(16).padStart(2,"0")).join("");
function eastern(now){
 const p=Object.fromEntries(new Intl.DateTimeFormat("en-US",{timeZone:"America/New_York",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(new Date(now)).map(x=>[x.type,x.value]));
 return {date:p.year+"-"+p.month+"-"+p.day,minutes:60*Number(p.hour)+Number(p.minute)};
}
function minute(post){
 const m=/^(\d{1,2}):(\d{2})\s*(AM|PM)?(?:\s+ET)?$/i.exec(String(post||"").trim());
 if(!m)return null;const h=Number(m[1]),v=Number(m[2]);if(v>59||h>23||(m[3]&&(h<1||h>12)))return null;
 return 60*(m[3]?h%12+(m[3].toUpperCase()==="PM"?12:0):h)+v;
}
function closure(date,post,now,margin=0){
 const e=eastern(now),m=minute(post);
 if(date<e.date)return "scheduled_post_passed";
 if(date!==e.date||m===null)return null;
 return e.minutes>=m?"scheduled_post_passed":e.minutes>=m-margin?"publication_window_closed":null;
}
export function completePickMenu(card,menu,archives=[],now=Date.now()){
 if(card.date!==menu.date||card.track!==menu.track)throw Error("Pick menu identity mismatch");
 const expected=new Set(menu.sequences.map(key)),current=new Map(card.sequences.map(q=>[key(q),q]));
 if(expected.size!==menu.sequences.length||current.size!==card.sequences.length||[...current.keys()].some(k=>!expected.has(k)))throw Error("Duplicate or unexpected wager menu");
 const sorted=[...archives].filter(a=>a.card.date===card.date&&a.card.track===card.track).sort((a,b)=>b.card.revision-a.card.revision||Date.parse(b.publishedAt)-Date.parse(a.publishedAt));
 let restored=0,missing=[];
 const sequences=[];
 for(const original of menu.sequences){
  const k=key(original),post=card.post_times_by_race?.[String(original.start_race)]||menu.post_times_by_race?.[String(original.start_race)];
  const closed=closure(card.date,post,now);
  if(current.has(k)){
   const q=current.get(k);
   sequences.push((isPickQualityPolicy(card.formula_version)||card.formula_version===COMPETITIVE_SCRATCH_POLICY||card.formula_version==="RR-PICK-1.0-2026-12-05")?q:q.historical_reference?q:closed?{...q,historical_reference:{kind:card.status==="scratch_updated"?"scratch_adjusted_display":"current_issued",reason:closed}}:q);continue;
  }
  if(isPickQualityPolicy(card.formula_version)||card.formula_version===COMPETITIVE_SCRATCH_POLICY)throw Error("Quality edition must contain every approved sequence");
  // Old publisher froze updates 5 minutes before scheduled post. Do not offer
  // an older source as a current recommendation, even in that final window.
  const reason=closure(card.date,post,now,5);
  if(!reason)missing.push({name:original.name,start_race:original.start_race,end_race:original.end_race});
  let chosen=null;
  for(const a of sorted){
   const t=Date.parse(a.publishedAt);
   if(!Number.isFinite(t)||t>now||closure(card.date,post,t))continue;
   const q=a.card.sequences.find(v=>key(v)===k);if(q){chosen={q,kind:"archived_issued",published_at:a.publishedAt};break;}
  }
  if(!chosen)chosen={q:original,kind:"initial_stage_reference"};
  sequences.push({...chosen.q,historical_reference:{kind:chosen.kind,reason:reason||"update_pending",...(chosen.published_at?{published_at:chosen.published_at}:{})}});
  restored++;
 }
 return {...card,sequences,menu_expected_count:expected.size,menu_restored_count:restored,menu_missing_upcoming:missing,menu_policy:PICK_MENU_POLICY};
}
async function readVerifiedArchive(bucket,object){
 try{
  const f=await readListedJsonObject(bucket,object),md=f?.customMetadata;
  if(md?.customer_publish_approved!=="true"||!md.content_sha256||!md.published_at||md.display_only_revision==="true")return null;
  const raw=await f.text();if(await hash(raw)!==md.content_sha256)return null;
  const c=requireCustomerPickPwin(normalizePickTickets(JSON.parse(raw)));
  if(c.publication_mode!=="owner-approved-gpt")return null;
  return {card:c,publishedAt:md.published_at};
 }catch{return null;}
}
export async function restoreDailyPickMenus(env,date,cards,now=Date.now()){
 if(!cards.length||date<"2026-11-28"||!env?.CARDS_BUCKET)return cards;
 const b=env.CARDS_BUCKET,stage=await b.get("pick-tickets/staging/"+date+"/revision-0001.json");
 if(!stage||stage.customMetadata?.stage_only!=="true")return cards;
 const raw=await stage.text();if(await hash(raw)!==stage.customMetadata.sha256)return cards;
 const x=JSON.parse(raw);if(x.date!==date||x.revision!==1||x.prescratch!==true||!Number.isFinite(Date.parse(x.release_at))||Date.parse(x.release_at)>now)return cards;
 const out=[];
 for(const card of cards){
  try{
   const approved=x.tracks.some(r=>r.card?.track===card.track)?x:(await approvedPickStageForTrack(b,date,card.track))?.batch;
   const r=approved?.tracks.find(r=>r.card?.track===card.track);if(!r||Date.parse(approved.release_at)>now){out.push(card);continue;}
   const menu=requireCustomerPickPwin(normalizePickTickets(r.card));
   const preview=completePickMenu(card,menu,[],now);
   if(!preview.menu_restored_count){out.push(preview);continue;}
   const prefix="pick-tickets/customer-revisions/"+date+"/"+slug(card.track)+"/";
   const candidates=await b.list({prefix,limit:1000});
   const archives=(await Promise.all((candidates.objects||[]).filter(o=>o.key.startsWith(prefix)&&o.key.endsWith(".json")).map(o=>readVerifiedArchive(b,o)))).filter(Boolean);
   out.push(completePickMenu(card,menu,archives,now));
  }catch(error){console.warn("Pick daily menu restoration held",card.track,String(error).slice(0,100));out.push(card);}
 }
 return out;
}
