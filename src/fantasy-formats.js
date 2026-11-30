import {enrichHistoricalRoster} from "./fantasy-stable-history.js";
import {activeContestDate,contestClose,contestDate,shiftDate,requestContestDate,validDate,FIRST_BETA_DATE} from "./fantasy-calendar.js";
import {fantasyPreviewResponse,frozenBetaSlate,betaEntryProblem} from "./fantasy-beta-slate.js";
import {loadFantasyResults,rankEntries,scoreRoster} from "./fantasy-results.js";
import {buildSettlement,careerAggregate,buildCareerProfile} from "./fantasy-settlement.js";
import {bestLegalEarnings,performanceRating,PERFORMANCE_VERSION} from "./fantasy-performance.js";
import {decorateStableIdentities,privateNameForStable} from "./fantasy-stable-identity.js";

// No existing Master tables or locks are modified. Additional formats use a separate namespace.
export const FORMATS=Object.freeze({sprint:Object.freeze({id:"sprint",name:"Sprint",slots:5,cap:100000}),classic:Object.freeze({id:"classic",name:"Classic",slots:10,cap:100000}),master:Object.freeze({id:"master",name:"Master",slots:15,cap:100000})});
export const multiFormatEnabled=env=>env.FANTASY_MULTI_FORMAT==="true";
export const formatDefinition=id=>Object.hasOwn(FORMATS,id)?FORMATS[id]:null;
export const formatCatalog=env=>Object.values(FORMATS).filter(f=>f.id==="master"||multiFormatEnabled(env));
const tables=[
"CREATE TABLE IF NOT EXISTS fantasy_format_entries (account_id TEXT NOT NULL,contest_date TEXT NOT NULL,format_id TEXT NOT NULL,roster_json TEXT NOT NULL,price_sha TEXT NOT NULL,revision INTEGER NOT NULL,created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL,history_json TEXT NOT NULL,PRIMARY KEY(account_id,contest_date,format_id))",
"CREATE TABLE IF NOT EXISTS fantasy_format_drafts (account_id TEXT NOT NULL,contest_date TEXT NOT NULL,format_id TEXT NOT NULL,selected_json TEXT NOT NULL,watched_json TEXT NOT NULL,revision INTEGER NOT NULL,updated_at INTEGER NOT NULL,PRIMARY KEY(account_id,contest_date,format_id))",
"CREATE TABLE IF NOT EXISTS fantasy_format_draft_history (account_id TEXT NOT NULL,contest_date TEXT NOT NULL,format_id TEXT NOT NULL,revision INTEGER NOT NULL,selected_json TEXT NOT NULL,watched_json TEXT NOT NULL,archived_at INTEGER NOT NULL,PRIMARY KEY(account_id,contest_date,format_id,revision))",
"CREATE TABLE IF NOT EXISTS fantasy_format_prices (contest_date TEXT NOT NULL,format_id TEXT NOT NULL,price_sha TEXT NOT NULL,locked_at INTEGER NOT NULL,PRIMARY KEY(contest_date,format_id))",
"CREATE TABLE IF NOT EXISTS fantasy_format_settlements (contest_date TEXT NOT NULL,format_id TEXT NOT NULL,revision INTEGER NOT NULL,source_hash TEXT NOT NULL,snapshot_json TEXT NOT NULL,settled_at INTEGER NOT NULL,PRIMARY KEY(contest_date,format_id,revision))",
"CREATE INDEX IF NOT EXISTS fantasy_format_entries_day ON fantasy_format_entries(contest_date,format_id)"
];
export async function ensureFormatSchema(db){for(const sql of tables)await db.prepare(sql).run();}
const digest=async s=>Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(s))),b=>b.toString(16).padStart(2,"0")).join("");
const json=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{"Content-Type":"application/json; charset=utf-8","Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff","X-Robots-Tag":"noindex, nofollow"}});
const fail=(error,status=400)=>json({error},status);
async function payload(req){const raw=await req.text();if(raw.length>16000)throw Error("Invalid request");return JSON.parse(raw);}
const entryValue=(r,day,f)=>({date:day,format:f.id,roster:r?JSON.parse(r.roster_json):[],revision:r?.revision||0,submittedAt:r?.updated_at||null,status:r?(JSON.parse(r.roster_json).length?"recorded":"withdrawn"):"not_entered",lateException:false,allowedLateIds:[]});
const draftValue=(r,day,f)=>({date:day,format:f.id,selected:r?JSON.parse(r.selected_json):[],watched:r?JSON.parse(r.watched_json):[],revision:r?.revision||0});
export function formatPrice(data,f){
 const priced=frozenBetaSlate(data,f.slots);
 // Only new formats get a ceiling, computed from the frozen full field, never from live scratches.
 // A premium horse must leave room for the cheapest remaining slots in the original slate.
 if(f.id!=="master"&&priced.horses.size>=f.slots){
  const cheapest=[...priced.horses.values()].map(h=>h.salary).sort((a,b)=>a-b).slice(0,f.slots-1);
  const ceiling=Math.max(100,f.cap-cheapest.reduce((n,x)=>n+x,0));
  for(const h of priced.horses.values())h.salary=Math.min(h.salary,ceiling);
 }
 const available=[...priced.horses.values()].filter(h=>!h.scratched&&!h.held&&h.salary<=f.cap),cheapest=available.map(h=>h.salary).sort((a,b)=>a-b).slice(0,f.slots);
 return {...priced,feasible:cheapest.length===f.slots&&cheapest.reduce((n,x)=>n+x,0)<=f.cap};
}
const hashPrice=(priced,f)=>digest(JSON.stringify([f.id,f.slots,f.cap,"V0.3-size-1",[...priced.horses.values()].map(h=>[h.id,h.name,h.post,h.salary])]));
async function getPrice(env,url,day,f){const response=await fantasyPreviewResponse(env,url,day);if(!response.ok)throw Error("Slate unavailable");return formatPrice(await response.json(),f);}
async function entry(req,env,url,a,day,f){
 const db=env.STORE_DB,keys=[a.id,day,f.id],read=()=>db.prepare("SELECT * FROM fantasy_format_entries WHERE account_id=? AND contest_date=? AND format_id=?").bind(...keys).first();
 const current=await read();if(req.method==="GET")return json({entry:entryValue(current,day,f),history:current?JSON.parse(current.history_json).map(h=>({at:h.at,revision:h.revision,ids:h.roster.map(x=>x.id)})):[]});
 if(req.method!=="PUT")return fail("Method not allowed",405);
 if(!a.username)return fail("Choose a username first.",409);
 if(day!==activeContestDate()||Date.now()>=contestClose(day))return fail("Contest closed.",409);
 const input=await payload(req);if(input.date!==day||input.format!==f.id||!Number.isSafeInteger(input.revision)||input.revision<0)return fail("Invalid contest receipt.");
 if(input.revision!==(current?.revision||0))return json({error:"Entry changed. Reload.",entry:entryValue(current,day,f)},409);
 const priced=await getPrice(env,url,day,f);if(!priced.feasible&&!current)return fail("A full stable cannot be constructed for this format.",409);
 const priceSha=await hashPrice(priced,f),prior=current?JSON.parse(current.roster_json):[],at=Date.now();
 const problem=betaEntryProblem(input.selected,prior.map(h=>h.id),priced.horses,at,f.slots);if(problem)return fail(problem);
 if(current&&current.price_sha!==priceSha)return fail("Frozen price ledger mismatch.",409);
 await db.prepare("INSERT OR IGNORE INTO fantasy_format_prices(contest_date,format_id,price_sha,locked_at) VALUES(?,?,?,?)").bind(day,f.id,priceSha,at).run();
 const lock=await db.prepare("SELECT price_sha FROM fantasy_format_prices WHERE contest_date=? AND format_id=?").bind(day,f.id).first();if(lock?.price_sha!==priceSha)return fail("Frozen price ledger mismatch.",409);
 const roster=input.selected.map(id=>{const {scratched,held,...h}=priced.horses.get(id);return h;});
 const old=new Set(prior.map(h=>h.id)),next=new Set(input.selected);
 const deadline=Math.min(contestClose(day),...roster.filter(h=>!old.has(h.id)).map(h=>h.post),...prior.filter(h=>!next.has(h.id)&&!priced.horses.get(h.id)?.scratched).map(h=>h.post));
 const history=current?JSON.parse(current.history_json):[];if(history.length>=500)return fail("Entry revision limit.",409);
 history.push({at,revision:input.revision+1,roster:roster.map(({id,track,race,program,name,post,salary})=>({id,track,race,program,name,post,salary}))});
 const vals=[JSON.stringify(roster),priceSha,at,JSON.stringify(history)];
 const saved=current?await db.prepare("UPDATE fantasy_format_entries SET roster_json=?,price_sha=?,updated_at=?,history_json=?,revision=revision+1 WHERE account_id=? AND contest_date=? AND format_id=? AND revision=? AND CAST(strftime('%s','now') AS INTEGER)*1000<? RETURNING *").bind(...vals,...keys,input.revision,deadline).first():await db.prepare("INSERT INTO fantasy_format_entries(account_id,contest_date,format_id,roster_json,price_sha,updated_at,history_json,created_at,revision) SELECT ?,?,?,?,?,?,?,?,1 WHERE CAST(strftime('%s','now') AS INTEGER)*1000<? ON CONFLICT(account_id,contest_date,format_id) DO NOTHING RETURNING *").bind(...keys,...vals,at,deadline).first();
 return saved?json({entry:entryValue(saved,day,f)}):json({error:"Entry changed or scheduled post passed. Reload.",entry:entryValue(await read(),day,f)},409);
}
async function draft(req,env,url,a,day,f){
 const db=env.STORE_DB,keys=[a.id,day,f.id],read=()=>db.prepare("SELECT * FROM fantasy_format_drafts WHERE account_id=? AND contest_date=? AND format_id=?").bind(...keys).first(),current=await read();
 if(req.method==="GET")return json({draft:draftValue(current,day,f)});
 if(req.method!=="PUT")return fail("Method not allowed",405);
 if(day!==activeContestDate())return fail("Historical draft is read-only.",409);
 const input=await payload(req);if(input.date!==day||input.format!==f.id||!Number.isSafeInteger(input.revision)||input.revision<0)return fail("Invalid draft receipt.");
 const {horses}=await getPrice(env,url,day,f),s=input.selected,w=input.watched;if(!Array.isArray(s)||!Array.isArray(w)||s.length>f.slots||w.length>horses.size||new Set([...s,...w]).size!==s.length+w.length||[...s,...w].some(id=>!horses.has(id)))return fail("Invalid draft.");
 if(input.revision!==(current?.revision||0))return json({error:"Draft changed. Reload.",draft:draftValue(current,day,f)},409);
 if(current)await db.prepare("INSERT OR IGNORE INTO fantasy_format_draft_history(account_id,contest_date,format_id,revision,selected_json,watched_json,archived_at) VALUES(?,?,?,?,?,?,?)").bind(...keys,current.revision,current.selected_json,current.watched_json,Date.now()).run();
 const vals=[JSON.stringify(s),JSON.stringify(w),Date.now()],saved=current?await db.prepare("UPDATE fantasy_format_drafts SET selected_json=?,watched_json=?,updated_at=?,revision=revision+1 WHERE account_id=? AND contest_date=? AND format_id=? AND revision=? RETURNING *").bind(...vals,...keys,input.revision).first():await db.prepare("INSERT INTO fantasy_format_drafts(account_id,contest_date,format_id,selected_json,watched_json,updated_at,revision) VALUES(?,?,?,?,?,?,1) ON CONFLICT(account_id,contest_date,format_id) DO NOTHING RETURNING *").bind(...keys,...vals).first();
 return saved?json({draft:draftValue(saved,day,f)}):json({error:"Draft changed. Reload.",draft:draftValue(await read(),day,f)},409);
}
const rowsFor=async(db,day,f)=>(await db.prepare("SELECT e.account_id,e.roster_json,e.history_json,e.revision,e.price_sha,a.username FROM fantasy_format_entries e JOIN fantasy_accounts a ON a.id=e.account_id WHERE e.contest_date=? AND e.format_id=? ORDER BY e.account_id").bind(day,f.id).all()).results||[];
const latest=async(db,day,f)=>(await db.prepare("SELECT * FROM fantasy_format_settlements WHERE contest_date=? AND format_id=? ORDER BY revision DESC LIMIT 1").bind(day,f.id).first());
const snapshots=async(db,f)=>(await db.prepare("SELECT s.snapshot_json FROM fantasy_format_settlements s JOIN (SELECT contest_date,MAX(revision) AS revision FROM fantasy_format_settlements WHERE format_id=? GROUP BY contest_date) m ON s.contest_date=m.contest_date AND s.revision=m.revision WHERE s.format_id=?").bind(f.id,f.id).all()).results.map(r=>JSON.parse(r.snapshot_json));
export function formatBoardRows(rows,accountId,at,results,settled=null){
 const entries=rows.filter(r=>JSON.parse(r.roster_json).length).map(r=>({accountId:r.account_id,username:r.username,roster:JSON.parse(r.roster_json)})),counts=new Map();
 for(const e of entries)for(const h of e.roster)if(h.post<=at)counts.set(h.id,(counts.get(h.id)||0)+1);
 return rankEntries(entries,results).map(r=>({username:r.username,own:r.accountId===accountId,rank:r.rank,rosterCount:r.roster.length,lockedCount:r.roster.filter(h=>h.post<=at).length,earnedCents:r.earnedCents,scored:r.scored,pending:r.pending,winners:r.horses.filter(h=>h.result?.finish===1&&h.result.status!=="scratched").length,visible:r.horses.filter(h=>r.accountId===accountId||h.post<=at).map(h=>({...h,locked:h.post<=at,ownership:h.post<=at?100*counts.get(h.id)/entries.length:null})),performanceRating:settled?performanceRating(r.earnedCents,settled.benchmarkCents):null,performanceBenchmarkCents:settled?.benchmarkCents??null}));
}
async function board(env,url,a,day,f){
 const db=env.STORE_DB,rows=await rowsFor(db,day,f),record=await latest(db,day,f),snapshot=record?JSON.parse(record.snapshot_json):null;
 const data=snapshot?{results:new Map(snapshot.entries.flatMap(e=>e.horses.map(h=>[h.id,h.result]))),officialRaces:snapshot.officialRaces,held:[]}:await loadFantasyResults(env,url,day);
 return json({date:day,format:f.id,entries:await decorateStableIdentities(db,formatBoardRows(rows,a.id,Date.now(),data.results,snapshot)),officialRaces:data.officialRaces,heldRaces:data.held.length,status:snapshot?"settled":data.officialRaces?"partial_results":"results_pending",settlementRevision:snapshot?.revision||0});
}
export async function settleFormat(env,url,day,f,at=Date.now(),allowCorrection=false){
 if(!validDate(day)||day<FIRST_BETA_DATE||at<contestClose(day)||!f||f.id==="master")return {status:"not_ready"};
 const db=env.STORE_DB;await ensureFormatSchema(db);const prior=await latest(db,day,f);if(prior&&!allowCorrection)return {status:"already_settled",revision:prior.revision};
 const rows=await rowsFor(db,day,f);if(!rows.some(r=>JSON.parse(r.roster_json).length))return {status:"no_entries"};
 const data=await loadFantasyResults(env,url,day,at);if(data.officialRaces!==data.expectedRaces||data.held.length||data.results.size!==data.expectedHorses)return {status:"awaiting_complete_results"};
 const raw=await env.ASSETS.fetch(new Request(new URL("/fantasy/slate-"+day+".json",url)));if(!raw.ok)return {status:"slate_held"};
 const priced=formatPrice(await raw.json(),f),priceSha=await hashPrice(priced,f);
 if(rows.some(r=>r.price_sha!==priceSha||JSON.parse(r.roster_json).some(h=>priced.horses.get(h.id)?.salary!==h.salary||priced.horses.get(h.id)?.name!==h.name)))return {status:"pricing_held"};
 const revisionMap=Object.fromEntries([...data.results].sort((a,b)=>a[0].localeCompare(b[0])).map(([id,h])=>[id,h.revision])),fingerprint=await digest(JSON.stringify({rows,priceSha,results:[...data.results].sort((a,b)=>a[0].localeCompare(b[0]))}));
 if(prior?.source_hash===fingerprint)return {status:"already_settled",revision:prior.revision};
 if(prior){const old=JSON.parse(prior.snapshot_json);if(Object.keys(old.revisionMap).some(id=>revisionMap[id]<old.revisionMap[id])||!Object.keys(old.revisionMap).some(id=>revisionMap[id]>old.revisionMap[id]))return {status:"correction_held"};}
 const revision=(prior?.revision||0)+1,entries=buildSettlement(rows,data.results,priced.ratio),benchmarkCents=bestLegalEarnings(priced.horses,data.results,f.cap,f.slots),snapshot={date:day,competition:"beta",format:f.id,slots:f.slots,cap:f.cap,revision,sourceHash:fingerprint,officialRaces:data.expectedRaces,settledAt:at,ratio:priced.ratio,revisionMap,entries,performanceVersion:PERFORMANCE_VERSION,benchmarkCents};
 const saved=await db.prepare("INSERT INTO fantasy_format_settlements(contest_date,format_id,revision,source_hash,snapshot_json,settled_at) SELECT ?,?,?,?,?,? WHERE COALESCE((SELECT MAX(revision) FROM fantasy_format_settlements WHERE contest_date=? AND format_id=?),0)=? ON CONFLICT(contest_date,format_id,revision) DO NOTHING RETURNING revision").bind(day,f.id,revision,fingerprint,JSON.stringify(snapshot),at,day,f.id,revision-1).first();return saved?{status:"settled",format:f.id,revision,entries:entries.length}:{status:"concurrent_settlement"};
}
export async function settleRecentFormats(env,url,at=Date.now()){
 if(!multiFormatEnabled(env)||!env.STORE_DB)return [];const db=env.STORE_DB;await ensureFormatSchema(db);const today=contestDate(at),oldest=shiftDate(today,-7),rows=(await db.prepare("SELECT DISTINCT e.contest_date,e.format_id FROM fantasy_format_entries e LEFT JOIN fantasy_format_settlements s ON s.contest_date=e.contest_date AND s.format_id=e.format_id WHERE e.contest_date>=? AND e.contest_date<? AND s.contest_date IS NULL ORDER BY e.contest_date").bind(oldest,today).all()).results||[];const out=[];for(const r of rows){try{out.push({date:r.contest_date,format:r.format_id,...await settleFormat(env,url,r.contest_date,formatDefinition(r.format_id),at)});}catch(e){out.push({date:r.contest_date,format:r.format_id,status:"held",reason:String(e.message).slice(0,100)});}}return out;
}
async function formatHistory(env,url,a,f){
 const db=env.STORE_DB,active=activeContestDate(),day=url.searchParams.get("historyDate");
 if(!day){const before=url.searchParams.get("before")||active;if(!validDate(before)||before>active)return fail("Invalid history cursor.");const rows=(await db.prepare("SELECT contest_date,revision,updated_at,roster_json FROM fantasy_format_entries WHERE account_id=? AND format_id=? AND contest_date<? AND json_array_length(roster_json)>0 ORDER BY contest_date DESC LIMIT 61").bind(a.id,f.id,before).all()).results||[];const dates=rows.slice(0,60).map(r=>({date:r.contest_date,revision:r.revision,savedAt:r.updated_at,rostered:JSON.parse(r.roster_json).length}));return json({dates,nextBefore:rows.length>60?dates.at(-1).date:null});}
 if(!validDate(day)||day<FIRST_BETA_DATE||day>=active)return fail("Choose a previous competition date.");const row=await db.prepare("SELECT * FROM fantasy_format_entries WHERE account_id=? AND contest_date=? AND format_id=?").bind(a.id,day,f.id).first();if(!row||!JSON.parse(row.roster_json).length)return fail("No saved stable.",404);
 const roster=JSON.parse(row.roster_json);let slate=null;try{const r=await env.ASSETS.fetch(new Request(new URL("/fantasy/slate-"+day+".json",url)));if(r.ok)slate=await r.json();}catch{}
 const horses=enrichHistoricalRoster(roster,slate,day),record=await latest(db,day,f),snap=record?JSON.parse(record.snapshot_json):null,e=snap?.entries.find(x=>x.accountId===a.id);let results=new Map(),status="Results unavailable";
 if(snap&&e?.entryRevision===row.revision&&e.horses.length===roster.length&&roster.every(h=>e.horses.some(x=>x.id===h.id&&x.salary===h.salary&&x.name===h.name))){results=new Map(e.horses.map(h=>[h.id,h.result]));status="Settled";}else if(!snap){try{const r=await loadFantasyResults(env,url,day);results=r.results;status=r.officialRaces?"Provisional results":"Results pending";}catch{}}
 const scored=scoreRoster(horses,results),[brand]=await decorateStableIdentities(db,[{username:a.username}]);return json({stable:{...brand,date:day,format:f.id,slots:f.slots,revision:row.revision,savedAt:row.updated_at,status,settlementRevision:status==="Settled"?snap.revision:null,scored:scored.scored,earnedCents:scored.scored?scored.earnedCents:null,winners:scored.horses.filter(h=>h.result?.finish===1&&h.result.status!=="scratched").length,horses:scored.horses.map(h=>({...h,scratched:h.result?.status==="scratched"}))}});
}
export async function handleFormatAccount(req,env,url,a){
 const id=url.searchParams.get("format"),f=formatDefinition(id),action=url.pathname.split("/").at(-1);
 if(!f||f.id==="master"||!multiFormatEnabled(env))return fail("Competition format is not open.",404);
 const day=requestContestDate(url);if(!day)return fail("Invalid contest date.");await ensureFormatSchema(env.STORE_DB);
 if(action==="format-entry")return entry(req,env,url,a,day,f);
 if(action==="format-draft")return draft(req,env,url,a,day,f);
 if(req.method!=="GET")return fail("Method not allowed.",405);
 if(action==="format-board")return board(env,url,a,day,f);
 if(action==="format-history")return formatHistory(env,url,a,f);
 if(action==="format-roster-history"){const archived=(await env.STORE_DB.prepare("SELECT revision,selected_json,watched_json,archived_at FROM fantasy_format_draft_history WHERE account_id=? AND contest_date=? AND format_id=? ORDER BY revision DESC LIMIT 100").bind(a.id,day,f.id).all()).results||[];return json({archived:archived.map(d=>({revision:d.revision,selected:JSON.parse(d.selected_json),watched:JSON.parse(d.watched_json),archivedAt:d.archived_at}))});}
 if(action==="format-career"){const period=url.searchParams.get("period")||"year";if(!["week","month","year","career"].includes(period))return fail("Invalid period.");return json({competition:"beta",format:f.id,period,entries:await decorateStableIdentities(env.STORE_DB,careerAggregate(await snapshots(env.STORE_DB,f),period,day))});}
 if(action==="format-profile"){const id=url.searchParams.get("stable");const name=id?await privateNameForStable(env.STORE_DB,id):a.username;const target=name?await env.STORE_DB.prepare("SELECT id,username FROM fantasy_accounts WHERE username=? COLLATE NOCASE").bind(name).first():null;if(!target)return fail("Stable not found.",404);const profile=buildCareerProfile(await snapshots(env.STORE_DB,f),target.id,target.username);return json({profile:(await decorateStableIdentities(env.STORE_DB,[{...profile,format:f.id,slots:f.slots}]))[0]});}
 return fail("Not found.",404);
}
