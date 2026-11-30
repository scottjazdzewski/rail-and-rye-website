import {activeContestDate,validDate,validStage,FIRST_BETA_DATE} from "./fantasy-calendar.js";
import {readLatestBetaSettlement} from "./fantasy-settlement.js";
import {loadFantasyResults,scoreRoster} from "./fantasy-results.js";
import {decorateStableIdentities} from "./fantasy-stable-identity.js";
const reply=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{"Content-Type":"application/json; charset=utf-8","Cache-Control":"private, no-store","X-Robots-Tag":"noindex, nofollow"}});
export function enrichHistoricalRoster(roster,slate,date){
 const source=slate&&validStage(slate,date)?slate:null,lookup=new Map();
 if(source)for(const r of source.races)for(const h of r.horses)lookup.set(r.track+"-"+r.num+"-"+h.program,{h,r});
 return roster.map(h=>{const match=lookup.get(h.id),verified=match&&match.h.name===h.name&&match.r.track===h.track&&match.r.num===h.race&&match.h.program===h.program&&match.r.post===h.post;const fx=source?.date===FIRST_BETA_DATE?.72:source?.sourceManifest?.fxUsdPerCad;const purse=verified?match.r.purse*(match.r.currency==="CAD"?fx:1):null;return {id:h.id,program:h.program,name:h.name,track:h.track,race:h.race,post:h.post,salary:h.salary,ml:h.ml??(verified?match.h.ml:null),jockey:h.jockey??(verified?match.h.jockey||null:null),trainer:h.trainer??(verified?match.h.trainer||null:null),time:h.time??(verified?match.r.time:null),purse:Number.isFinite(h.purse)?h.purse:Number.isFinite(purse)?purse:null};});
}
export async function stableHistory(req,env,url,a){
 if(req.method!=="GET")return reply({error:"Read-only history."},405);
 const db=env.STORE_DB,active=activeContestDate(),day=url.searchParams.get("historyDate");
 if(!day){
  const before=url.searchParams.get("before")||active;if(!validDate(before)||before>active)return reply({error:"Invalid history cursor."},400);
  const rows=(await db.prepare("SELECT race_date,revision,updated_at,roster_json FROM fantasy_beta_entries WHERE account_id=? AND race_date<? AND json_array_length(roster_json)>0 ORDER BY race_date DESC LIMIT 61").bind(a.id,before).all()).results||[];
  const dates=rows.slice(0,60).map(r=>({date:r.race_date,revision:r.revision,savedAt:r.updated_at,rostered:JSON.parse(r.roster_json).length}));
  return reply({dates,nextBefore:rows.length>60?dates.at(-1).date:null});
 }
 if(!validDate(day)||day<FIRST_BETA_DATE||day>=active)return reply({error:"Choose a previous competition date."},400);
 const row=await db.prepare("SELECT roster_json,revision,updated_at,history_json FROM fantasy_beta_entries WHERE account_id=? AND race_date=?").bind(a.id,day).first();
 if(!row)return reply({error:"No saved stable on this date."},404);
 const roster=JSON.parse(row.roster_json);if(!roster.length)return reply({error:"No saved stable on this date."},404);
 let slate=null;try{const r=await env.ASSETS.fetch(new Request(new URL("/fantasy/slate-"+day+".json",url)));if(r.ok)slate=await r.json();}catch{}
 const horses=enrichHistoricalRoster(roster,slate,day);
 let results=new Map(),status="Results unavailable",settlementRevision=null;
 const settled=await readLatestBetaSettlement(db,day),entry=settled?.entries.find(e=>e.accountId===a.id);
 if(settled&&entry?.entryRevision===row.revision&&entry.horses.length===roster.length&&roster.every(h=>entry.horses.some(x=>x.id===h.id&&x.name===h.name&&x.salary===h.salary))){
  results=new Map(entry.horses.map(h=>[h.id,h.result]));status="Settled";settlementRevision=settled.revision;
 }else if(!settled){try{const data=await loadFantasyResults(env,url,day);results=data.results;status=data.officialRaces?"Provisional results":"Results pending";}catch{}}
 const scored=scoreRoster(horses,results),[brand]=await decorateStableIdentities(db,[{username:a.username}]);
 return reply({stable:{...brand,date:day,revision:row.revision,savedAt:row.updated_at,status,settlementRevision,lateException:JSON.parse(row.history_json||"[]").some(h=>h.lateException?.length),earnedCents:scored.scored?scored.earnedCents:null,scored:scored.scored,winners:scored.horses.filter(h=>h.result?.finish===1&&h.result.status!=="scratched").length,horses:scored.horses.map(h=>({...h,scratched:h.result?.status==="scratched"}))}});
}
