import '../public/assets/rr-race-titles.js';
// Metadata-only enrichment, downstream of existing entitlement and product validation.
// Does not alter saved scoring, rosters, ticket construction, or scratch revisions.
const normTrack=s=>{const k=String(s??'').toLowerCase().replace(/[^a-z0-9]/g,'');return ({tampabaydowns:'tampabay',samhoustonracepark:'samhouston'})[k]||k;};
const clock=s=>String(s??'').trim().toUpperCase().match(/^\d{1,2}:\d{2} [AP]M/)?.[0];
const fmt=n=>'$'+n.toLocaleString('en-US');
export function verifiedRaceIndex(data,date){
 if(data?.schema!==1||data.date!==date||!Array.isArray(data.races)||data.races.length>500)return new Map();
 const index=new Map();
 for(const r of data.races){
  const k=normTrack(r.track)+'|'+r.race;
  if(!normTrack(r.track)||!Number.isInteger(r.race)||r.race<1||!Number.isSafeInteger(r.purse)||r.purse<=0||typeof r.title!=='string'||!r.title.trim()||r.title.length>200||typeof r.stakes!=='boolean'||!/^\d{1,2}:\d{2} [AP]M ET$/.test(r.post)||!clock(r.originalPost)||typeof r.surface!=='string'||typeof r.distance!=='string'||r.source!=='official-entry-index'||index.has(k))return new Map();
  index.set(k,r);
 }
 return index;
}
function correctedPost(current,m){
 // Never replace an independently revised post time or cancellation.
 return [clock(m.originalPost),clock(m.post)].includes(clock(current))?m.post:current;
}
export function enrichRaceMetadata(content,index){
 const get=(track,num)=>index.get(normTrack(track)+'|'+Number(num));
 if(content.category==='Race Cards'){
  for(const item of content.cards||[])for(const r of item.card?.races||[]){
   const m=get(item.card.track_name||item.track,r.race_number);if(!m)continue;
   r.purse=fmt(m.purse);r.post_time_et=correctedPost(r.post_time_et,m);
   r.conditions=m.stakes?'Stakes':m.title;r.display_race_class=r.conditions;
   if(m.stakes){r.stakes_name=m.title;r.race_name=m.title;r.is_stakes=true;}
  }
 }else if(content.category==='Pick Tickets'){
  for(const c of content.cards||[]){
   for(const [num,time] of Object.entries(c.post_times_by_race||{})){
    const m=get(c.track,num);if(m&&typeof time==='string')c.post_times_by_race[num]=correctedPost(time,m);
   }
   for(const seq of c.sequences||[]){
    const m=get(c.track,seq.start_race);if(!m)continue;
    for(const field of ['post_time_et','post_time','postTime'])if(typeof seq[field]==='string')seq[field]=correctedPost(seq[field],m);
   }
  }
 }else for(const row of content.candidates||content.targets||[]){
  const m=get(row.track,row.race_number);if(!m)continue;
  row.purse=fmt(m.purse);row.post_time_et=correctedPost(row.post_time_et,m);if(m.stakes){row.stakes_name=m.title;row.is_stakes=true;}
 }
 return content;
}

// The approved DFS slates already carry independently verified, date-specific
// race identity. Use only their named-stakes metadata; never take odds, horses,
// prices, post times, distances, surfaces, or scoring from the DFS display.
export function verifiedSlateStakesIndex(data,date){
 const m=data?.sourceManifest;
 if(data?.date!==date||data.complete!==true||!m||
  m.postTimeZone!=='America/New_York'||!/^[a-f0-9]{64}$/i.test(m.sourceSha256||'')||
  typeof m.raceMetadataBasis!=='string'||!m.raceMetadataBasis.trim()||
  !Array.isArray(m.raceMetadataSources)||!m.raceMetadataSources.length||
  !Array.isArray(data.races)||data.races.length===0||data.races.length>500||
  data.races.length!==m.expectedRaces||data.races.length!==m.preparedRaces||
  !Array.isArray(m.tracks))return new Map();
 const seen=new Set(),counts=new Map(),index=new Map();
 for(const r of data.races){
  const track=normTrack(r.track),k=track+'|'+r.num;
  if(!track||!Number.isInteger(r.num)||r.num<1||seen.has(k)||
   typeof r.condition!=='string'||!r.condition.trim()||r.condition.length>240)return new Map();
  seen.add(k);counts.set(track,(counts.get(track)||0)+1);
  const grade=globalThis.RRRaceTitles.numericGrade(r.grade);
  if(r.grade&&!grade)continue;
  // The grade is a distinct source field. Strip only the matching suffix
  // and the explicit class annotation before using the locked title helper.
  const title=r.condition.replace(/\s*\((?:listed |restricted |ungraded )?stakes?\)\s*$/i,'')
   .replace(/\s+G[123]\s*$/i,match=>grade===globalThis.RRRaceTitles.numericGrade(match.trim())?'':match)
   .trim();
  if(!grade&&!/\b(?:stakes?|stks?\.?|S\.|H\.)\s*(?:\(|$)|\((?:listed |restricted |ungraded )?stakes?\)/i.test(r.condition))continue;
  const named=globalThis.RRRaceTitles.describe({stakes_name:title,stakes_grade:grade,is_stakes:true,race_number:r.num});
  if(!named.stakes||named.missingStakesName||!named.title||named.grade!==grade)continue;
  index.set(k,{stakes_name:named.title,stakes_grade:grade,is_stakes:true});
 }
 const tracks=new Set();
 for(const t of m.tracks){
  const key=normTrack(t.track);
  if(!key||tracks.has(key)||counts.get(key)!==t.races)return new Map();
  tracks.add(key);
 }
 if(tracks.size!==counts.size)return new Map();
 return index;
}
export function enrichVerifiedStakes(content,index){
 const get=(track,num)=>index.get(normTrack(track)+'|'+Number(num));
 const apply=(row,meta)=>{
  if(!meta)return;
  // A conflicting explicit grade must not silently be overwritten.
  const current=globalThis.RRRaceTitles.describe(row);
  const explicit=globalThis.RRRaceTitles.numericGrade(row.stakes_grade??row.grade);
  if((explicit&&explicit!==meta.stakes_grade)||(current.grade&&current.grade!==meta.stakes_grade))return;
  Object.assign(row,meta);
  row.race_name=meta.stakes_name;
 };
 if(content.category==='Race Cards'){
  for(const item of content.cards||[])for(const r of item.card?.races||[])
   apply(r,get(item.card.track_name||item.track,r.race_number));
 }else if(content.category==='Pick Tickets'){
  for(const c of content.cards||[]){
   const races=new Set((c.sequences||[]).flatMap(s=>[
    ...(Array.isArray(s.leg_races)?s.leg_races:[]),
    ...(s.tickets||[]).flatMap(t=>(t.legs||[]).map(l=>l.race_number))
   ]));
   for(const num of races){
    const meta=get(c.track,num);if(!meta)continue;
    c.stakes_by_race??={};
    const row=c.stakes_by_race[String(num)]??{};
    apply(row,meta);c.stakes_by_race[String(num)]=row;
   }
  }
 }else for(const row of content.candidates||content.targets||[])apply(row,get(row.track,row.race_number));
 return content;
}
export async function withVerifiedRaceMetadata(response,env,url){
 if(!response.ok||url.pathname!=='/api/product-tabs/edition')return response;
 const date=url.searchParams.get('date')||'';if(!/^\d{4}-\d{2}-\d{2}$/.test(date))return response;
 try{
  const body=await response.clone().json();if(body.race_date!==date)return response;
  const read=async path=>{
   try{
    const asset=await env.ASSETS.fetch(new Request(new URL(path,url)));
    return asset.ok&&asset.headers.get('content-type')?.includes('json')?await asset.json():null;
   }catch{return null;}
  };
  const [official,slate]=await Promise.all([read('/race-metadata/'+date+'.json'),read('/fantasy/slate-'+date+'.json')]);
  const index=verifiedRaceIndex(official,date),stakes=verifiedSlateStakesIndex(slate,date);
  if(!index.size&&!stakes.size)return response;
  if(index.size)enrichRaceMetadata(body,index);
  if(stakes.size)enrichVerifiedStakes(body,stakes);
  const headers=new Headers(response.headers);headers.delete('Content-Length');headers.delete('ETag');
  return new Response(JSON.stringify(body),{status:response.status,headers});
 }catch(error){console.warn('Verified race metadata unavailable',String(error).slice(0,160));return response;}
}
