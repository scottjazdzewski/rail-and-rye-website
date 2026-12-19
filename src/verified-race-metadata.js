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
  if(!normTrack(r.track)||!Number.isInteger(r.race)||r.race<1||!Number.isSafeInteger(r.purse)||r.purse<=0||typeof r.title!=='string'||!r.title.trim()||r.title.length>200||typeof r.stakes!=='boolean'||!/^\d{1,2}:\d{2} [AP]M ET$/.test(r.post)||!clock(r.originalPost)||typeof r.surface!=='string'||typeof r.distance!=='string'||!/^https:\/\/www\.equibase\.com\/static\/entry\/RaceCardIndex[A-Z]+\d{6}USA-EQB\.html$/.test(r.source)||index.has(k))return new Map();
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
export async function withVerifiedRaceMetadata(response,env,url){
 if(!response.ok||url.pathname!=='/api/product-tabs/edition')return response;
 const date=url.searchParams.get('date')||'';if(!/^\d{4}-\d{2}-\d{2}$/.test(date))return response;
 try{
  const asset=await env.ASSETS.fetch(new Request(new URL('/race-metadata/'+date+'.json',url)));
  if(!asset.ok||!asset.headers.get('content-type')?.includes('json'))return response;
  const index=verifiedRaceIndex(await asset.json(),date);if(!index.size)return response;
  const body=await response.clone().json();if(body.race_date!==date)return response;
  const headers=new Headers(response.headers);headers.delete('Content-Length');headers.delete('ETag');
  return new Response(JSON.stringify(enrichRaceMetadata(body,index)),{status:response.status,headers});
 }catch(error){console.warn('Verified race metadata unavailable',String(error).slice(0,160));return response;}
}
