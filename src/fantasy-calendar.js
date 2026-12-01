// Date authority: 03:00 America/New_York, including DST. No browser clock used on server.
export const FIRST_BETA_DATE="2026-11-29";
const et=new Intl.DateTimeFormat("en-US",{timeZone:"America/New_York",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"});
const parts=at=>Object.fromEntries(et.formatToParts(new Date(at)).filter(p=>p.type!=="literal").map(p=>[p.type,p.value]));
export function shiftDate(date,days){const d=new Date(date+"T00:00:00Z");d.setUTCDate(d.getUTCDate()+days);return d.toISOString().slice(0,10);}
export function contestDate(at=Date.now()){const p=parts(at),date=p.year+"-"+p.month+"-"+p.day;return +p.hour<3?shiftDate(date,-1):date;}
export function contestClose(date){const next=shiftDate(date,1),target=Date.parse(next+"T03:00:00Z");let guess=target+5*3600000;for(let i=0;i<3;i++){const p=parts(guess),local=Date.parse(p.year+"-"+p.month+"-"+p.day+"T"+p.hour+":"+p.minute+":00Z");guess+=target-local;}return guess;}
export function validDate(date){return typeof date==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(date)&&Number.isFinite(Date.parse(date+"T00:00:00Z"))&&new Date(date+"T00:00:00Z").toISOString().slice(0,10)===date;}
// One-time owner-directed private beta early opening. The settlement clock and normal 03:00 boundary remain unchanged.
export const EARLY_BETA_OPEN=Date.parse("2026-11-29T20:44:00-05:00");
export function activeContestDate(at=Date.now()){
 const normal=contestDate(at);
 return normal===FIRST_BETA_DATE&&at>=EARLY_BETA_OPEN?"2026-11-30":normal;
}
export function requestContestDate(url,at=Date.now()){const active=activeContestDate(at),requested=url.searchParams.get("date")||active;if(!validDate(requested)||requested<FIRST_BETA_DATE||requested>active)return null;return requested;}
export const hexSha=s=>typeof s==="string"&&/^[a-f0-9]{64}$/i.test(s);
export function validStage(data,date){
 if(!data||data.date!==date||data.complete!==true||!Array.isArray(data.races)||!data.races.length)return false;
 const count=data.races.reduce((n,r)=>n+(Array.isArray(r.horses)?r.horses.length:0),0);
 if(date===FIRST_BETA_DATE)return data.races.length===76&&count===697;
 const m=data.sourceManifest;if(!m||m.expectedRaces!==data.races.length||m.expectedHorses!==count||!hexSha(m.sourceSha256)||!Array.isArray(m.tracks)||!(m.pricingVersion==="V0.3"||m.pricingVersion==="V0.4"&&date>="2026-12-01"))return false;
 if(m.postTimeZone!=null&&m.postTimeZone!=="America/New_York")return false;
 const tracks=new Map(),ids=new Set();
 for(const r of data.races){
  if(typeof r.track!=="string"||!r.track.trim()||!Number.isSafeInteger(r.num)||r.num<1||!Number.isFinite(r.post)||contestDate(r.post)!==date||!Number.isFinite(r.purse)||r.purse<=0||!["USD","CAD"].includes(r.currency)||!r.horses?.length||r.horses.length>30)return false;
  if(m.postTimeZone==="America/New_York"&&r.time!==easternPostTime(r.post))return false;
  const key=r.track+"-"+r.num;if(ids.has(key))return false;ids.add(key);tracks.set(r.track,(tracks.get(r.track)||0)+1);
  const programs=new Set();for(const h of r.horses){if(typeof h.program!=="string"||!/^\d{1,2}[A-Z]?$/.test(h.program)||programs.has(h.program)||typeof h.name!=="string"||!h.name.trim()||typeof h.ml!=="string")return false;programs.add(h.program);}
 }
 if(m.tracks.length!==tracks.size||new Set(m.tracks.map(t=>t.track)).size!==tracks.size||m.tracks.some(t=>tracks.get(t.track)!==t.races))return false;
 if(data.races.some(r=>r.currency==="CAD")&&(!Number.isFinite(m.fxUsdPerCad)||m.fxUsdPerCad<=0||m.fxUsdPerCad>2||!m.fxSource||!m.fxAsOf))return false;
 return true;
}

// Display authority: derive Eastern wall time from the same absolute timestamp used by entry locks.
const postFormatter=new Intl.DateTimeFormat("en-US",{timeZone:"America/New_York",hour:"numeric",minute:"2-digit",hour12:true});
export function easternPostTime(post){return Number.isFinite(post)?postFormatter.format(new Date(post)):"Pending";}
