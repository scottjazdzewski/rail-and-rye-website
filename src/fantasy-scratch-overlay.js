// Official withdrawal overlay: independent of TRI and the frozen daily salary ledger.
import {validStage} from "./fantasy-calendar.js";
const norm=s=>String(s??"").normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase().replace(/[^a-z0-9]/g,"");
const track=s=>{const t=norm(s);return t==="tampabaydowns"?"tampabay":["mountaineerpark","mountaineercasinoracetrackresort"].includes(t)?"mountaineer":t==="mahoningvalleyracecourse"?"mahoningvalley":t;};
const identity=(p,n)=>String(p).trim().toUpperCase()+"|"+norm(n);
const need=(ok,msg)=>{if(!ok)throw Error("DFS scratch overlay: "+msg);};
const iso=s=>typeof s==="string"&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(s)&&Number.isFinite(Date.parse(s));
const sourceOK=s=>{if(s==="OWNER_SUPPLIED_OFFICIAL_NOTICE")return true;try{const u=new URL(s);return u.protocol==="https:"&&(u.hostname==="equibase.com"||u.hostname.endsWith(".equibase.com"));}catch{return false;}};
export const fantasyScratchKey=date=>"fantasy/scratches/"+date+".json";
export const scratchHash=async raw=>Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(raw))),b=>b.toString(16).padStart(2,"0")).join("");
export function validateScratchNotices(data,notices){
 need(validStage(data,data.date)&&Array.isArray(notices)&&notices.length<=1000,"invalid frozen slate or notice count");
 const seen=new Set();
 return notices.map(n=>{
  need(n&&Object.keys(n).every(k=>["track","race","program","horse","observed_at","source"].includes(k))&&typeof n.track==="string"&&Number.isInteger(n.race)&&typeof n.program==="string"&&typeof n.horse==="string"&&iso(n.observed_at)&&sourceOK(n.source),"invalid official notice");
  const races=data.races.filter(r=>track(r.track)===track(n.track)&&r.num===n.race);
  need(races.length===1,"unknown or ambiguous track/race");
  const r=races[0],h=r.horses.filter(h=>identity(h.program,h.name)===identity(n.program,n.horse));
  need(h.length===1,"program and horse do not match frozen roster");
  const k=r.track+"|"+r.num+"|"+h[0].program;need(!seen.has(k),"duplicate scratch identity");seen.add(k);
  return {track:r.track,race:r.num,program:h[0].program,horse:h[0].name,observed_at:n.observed_at,source:n.source};
 }).sort((a,b)=>a.track.localeCompare(b.track)||a.race-b.race||a.program.localeCompare(b.program));
}
export function mergeScratchNotices(data,prior,notices,at=Date.now()){
 if(prior)applyScratchOverlay(data,prior);
 const incoming=validateScratchNotices(data,notices),before=validateScratchNotices(data,prior?.notices||[]);
 need(incoming.length>0&&incoming.every(n=>Date.parse(n.observed_at)<=at+60000),"empty or future notice");
 const keyed=new Map(before.map(n=>[n.track+"|"+n.race+"|"+n.program,n]));
 for(const n of incoming){const k=n.track+"|"+n.race+"|"+n.program,o=keyed.get(k);if(!o||Date.parse(n.observed_at)>Date.parse(o.observed_at))keyed.set(k,n);}
 const next=validateScratchNotices(data,[...keyed.values()]);
 if(prior&&JSON.stringify(before)===JSON.stringify(next))return prior;
 return {schema_version:1,date:data.date,revision:(prior?.revision||0)+1,updated_at:new Date(at).toISOString(),notices:next};
}
export function applyScratchOverlay(data,overlay){
 const manual={...data.manualRaceChanges};if(!overlay)return manual;
 need(overlay.schema_version===1&&overlay.date===data.date&&Number.isSafeInteger(overlay.revision)&&overlay.revision>=1&&iso(overlay.updated_at),"invalid stored revision");
 const notices=validateScratchNotices(data,overlay.notices),fmt=new Intl.DateTimeFormat("en-US",{timeZone:"America/New_York",hour:"numeric",minute:"2-digit",hour12:true});
 for(const n of notices){const id=n.track+"-"+n.race,p=manual[id]||{},scratches=new Map((p.scratches||[]).map(h=>[identity(h.program,h.name),h]));
  scratches.set(identity(n.program,n.horse),{program:n.program,name:n.horse});
  const latest=Math.max(Date.parse(n.observed_at),Date.parse(p.officialObservedAt||n.observed_at));
  manual[id]={...p,scratches:[...scratches.values()],officialObservedAt:new Date(latest).toISOString(),asOf:fmt.format(new Date(latest))+" ET"};
 }
 return manual;
}
export async function readFantasyScratchOverlay(env,data){
 if(!env.CARDS_BUCKET?.get)return null;
 const file=await env.CARDS_BUCKET.get(fantasyScratchKey(data.date));if(!file)return null;
 const raw=await file.text();need(raw.length<=256000&&file.customMetadata?.official_scratch_only==="true"&&file.customMetadata.sha256===await scratchHash(raw),"stored checksum or approval invalid");
 const overlay=JSON.parse(raw);applyScratchOverlay(data,overlay);return overlay;
}
