import {buildTrophyCase} from "./fantasy-trophies.js";
import {bestLegalEarnings,performanceRating,PERFORMANCE_VERSION} from "./fantasy-performance.js";
import {contestClose,contestDate,shiftDate,validDate,FIRST_BETA_DATE,validStage} from "./fantasy-calendar.js";
// Immutable dated settlement snapshots. Beta is isolated from future ranked seasons.
import {loadFantasyResults,rankEntries} from "./fantasy-results.js";
import {frozenBetaSlate,reconcileDec1MasterPricing} from "./fantasy-beta-slate.js";
export const BETA_DATE="2026-11-29",BETA_CLOSE=Date.parse("2026-11-30T03:00:00-05:00");
const TABLE="CREATE TABLE IF NOT EXISTS fantasy_settlements (race_date TEXT NOT NULL,revision INTEGER NOT NULL,source_hash TEXT NOT NULL,settled_at INTEGER NOT NULL,snapshot_json TEXT NOT NULL,PRIMARY KEY(race_date,revision))";
const digest=async s=>Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(s))),b=>b.toString(16).padStart(2,"0")).join("");
export async function ensureSettlementSchema(db){await db.prepare(TABLE).run();}
export function buildSettlement(rows,results,ratio){
 if(!Number.isFinite(ratio)||ratio<=0)throw Error("Missing frozen pricing ratio");
 return rankEntries(rows.filter(r=>JSON.parse(r.roster_json).length>0).map(r=>({accountId:r.account_id,username:r.username,entryRevision:r.revision,roster:JSON.parse(r.roster_json),lateException:JSON.parse(r.history_json||"[]").some(h=>h.lateException?.length)})),results).map(r=>{
 if(r.pending)throw Error("Unsettled roster");
 const chargedSalary=r.horses.reduce((s,h)=>s+(["scratched","canceled"].includes(h.result.status)?0:h.salary),0);
 const earned=r.earnedCents/100;
 return {accountId:r.accountId,username:r.username,entryRevision:r.entryRevision,rank:r.rank,earnedCents:r.earnedCents,chargedSalary,rostered:r.roster.length,winners:r.horses.filter(h=>!["scratched","canceled"].includes(h.result.status)&&h.result.finish===1).length,lateException:r.lateException,salaryEfficiency:chargedSalary>0?100*earned/(chargedSalary*ratio):null,fullCapEfficiency:100*earned/(100000*ratio),horses:r.horses};
 });
}
export async function settleBeta(env,url,at=Date.now(),allowCorrection=false){return settleContest(env,url,BETA_DATE,at,allowCorrection);}
export async function settleContest(env,url,date,at=Date.now(),allowCorrection=false){
 if(!validDate(date)||date<FIRST_BETA_DATE)return {status:"invalid_date"};
 if(at<contestClose(date))return {status:"contest_open"};
 const db=env.STORE_DB;await ensureSettlementSchema(db);
 const prior=await db.prepare("SELECT revision,source_hash,snapshot_json FROM fantasy_settlements WHERE race_date=? ORDER BY revision DESC LIMIT 1").bind(date).first();
 if(prior&&!allowCorrection)return {status:"already_settled",revision:prior.revision};
 const result=await loadFantasyResults(env,url,date,at);
 if(result.officialRaces!==result.expectedRaces||result.held.length||result.results.size!==result.expectedHorses)return {status:"awaiting_complete_results",officialRaces:result.officialRaces,held:result.held};
 const slateResponse=await env.ASSETS.fetch(new Request(new URL("/fantasy/slate-"+date+".json",url)));
 if(!slateResponse.ok)throw Error("Frozen slate unavailable");
 const slate=await slateResponse.json();if(!validStage(slate,date))return {status:"stage_held"};const {ratio,horses}=frozenBetaSlate(slate);
 await reconcileDec1MasterPricing(env,url,date);
 const rows=(await db.prepare("SELECT e.account_id,a.username,e.roster_json,e.revision,e.history_json FROM fantasy_beta_entries e JOIN fantasy_accounts a ON a.id=e.account_id WHERE e.race_date=? ORDER BY e.account_id").bind(date).all()).results||[];
 const revisionMap=Object.fromEntries([...result.results].sort((a,b)=>a[0].localeCompare(b[0])).map(([id,h])=>[id,h.revision]));
 const fingerprint=await digest(JSON.stringify({results:[...result.results].sort((a,b)=>a[0].localeCompare(b[0])),rows,ratio}));
 if(prior?.source_hash===fingerprint)return {status:"already_settled",revision:prior.revision};
 if(prior){const old=JSON.parse(prior.snapshot_json);if(Object.keys(old.revisionMap).some(id=>revisionMap[id]<old.revisionMap[id]))throw Error("Results revision rollback");if(!Object.keys(old.revisionMap).some(id=>revisionMap[id]>old.revisionMap[id]))throw Error("Correction requires increased official race revision");}
 const entries=buildSettlement(rows,result.results,ratio),revision=(prior?.revision||0)+1;
 const benchmarkCents=bestLegalEarnings(horses,result.results);
 const snapshot={performanceVersion:PERFORMANCE_VERSION,benchmarkCents,date,competition:"beta",officialRaces:result.expectedRaces,revision,sourceHash:fingerprint,settledAt:at,ratio,revisionMap,entries};
 const inserted=await db.prepare("INSERT INTO fantasy_settlements(race_date,revision,source_hash,settled_at,snapshot_json) SELECT ?,?,?,?,? WHERE COALESCE((SELECT MAX(revision) FROM fantasy_settlements WHERE race_date=?),0)=? ON CONFLICT(race_date,revision) DO NOTHING RETURNING revision").bind(date,revision,fingerprint,at,JSON.stringify(snapshot),date,revision-1).first();
 return inserted?{status:"settled",revision,entries:entries.length,sourceHash:fingerprint}:{status:"concurrent_settlement"};
}
export function careerAggregate(snapshots,period,date){
 const start=period==="year"?date.slice(0,4)+"-01-01":period==="month"?date.slice(0,7)+"-01":period==="week"?shiftDate(date,-6):"0000-00-00";
 const map=new Map();
 for(const s of snapshots){if(s.date<start||s.date>date)continue;for(const e of s.entries){const a=map.get(e.accountId)||{username:e.username,days:0,earnedCents:0,chargedSalary:0,rostered:0,winners:0,firsts:0,top10:0,lateTestDays:0,starters:0,effSum:0,effDays:0,capSum:0,dprSum:0,ratedDays:0};a.days++;a.earnedCents+=e.earnedCents;a.chargedSalary+=e.chargedSalary;a.rostered+=e.rostered;a.winners+=e.winners;a.starters+=(e.horses||[]).filter(h=>h.result&&!["scratched","canceled"].includes(h.result.status)).length;const dpr=s.performanceVersion===PERFORMANCE_VERSION?performanceRating(e.earnedCents,s.benchmarkCents):null;if(dpr!=null){a.dprSum+=dpr;a.ratedDays++;}a.firsts+=Number(e.rank===1);a.top10+=Number(e.rank<=10);a.lateTestDays+=Number(e.lateException);if(e.salaryEfficiency!=null){a.effSum+=e.salaryEfficiency;a.effDays++;}a.capSum+=e.fullCapEfficiency;map.set(e.accountId,a);}}
 return [...map.values()].map(({effSum,effDays,capSum,dprSum,...a})=>({...a,horseWinRate:a.starters?100*a.winners/a.starters:null,avgPerformanceRating:a.ratedDays?dprSum/a.ratedDays:null,salaryEfficiency:effDays?effSum/effDays:null,fullCapEfficiency:capSum/a.days,winRate:100*a.firsts/a.days,top10Rate:100*a.top10/a.days})).sort((a,b)=>b.earnedCents-a.earnedCents||a.username.localeCompare(b.username));
}
export async function readLatestBetaSettlement(db,date=BETA_DATE){
 await ensureSettlementSchema(db);
 const r=await db.prepare("SELECT snapshot_json FROM fantasy_settlements WHERE race_date=? ORDER BY revision DESC LIMIT 1").bind(date).first();
 return r?JSON.parse(r.snapshot_json):null;
}
export async function readBetaCareer(db,period,date=BETA_DATE){
 await ensureSettlementSchema(db);
 const r=await db.prepare("SELECT s.snapshot_json FROM fantasy_settlements s JOIN (SELECT race_date,MAX(revision) AS revision FROM fantasy_settlements GROUP BY race_date) latest ON s.race_date=latest.race_date AND s.revision=latest.revision").all();
 return careerAggregate((r.results||[]).map(x=>JSON.parse(x.snapshot_json)).filter(x=>x.competition==="beta"),period,date);
}

// The scheduler only attempts dates with recorded entries; bounded rolling lookback.
export async function settleRecentContests(env,url,at=Date.now(),limit=7){
 const active=contestDate(at),oldest=shiftDate(active,-7);if(!env.STORE_DB)return [];
 const db=env.STORE_DB;await ensureSettlementSchema(db);
 const table=await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='fantasy_beta_entries'").first();if(!table)return [];
 const dates=(await db.prepare("SELECT DISTINCT e.race_date FROM fantasy_beta_entries e LEFT JOIN fantasy_settlements s ON s.race_date=e.race_date WHERE e.race_date>=? AND e.race_date<? AND s.race_date IS NULL ORDER BY e.race_date DESC LIMIT ?").bind(oldest,active,limit).all()).results||[];
 const out=[];for(const row of dates){try{out.push({date:row.race_date,...await settleContest(env,url,row.race_date,at)});}catch(e){out.push({date:row.race_date,status:"held",reason:String(e.message||e).slice(0,120)});}}return out;
}

export function buildCareerProfile(snapshots,accountId,username,asOf=contestDate(),pendingDates=[]){
 const latest=new Map();
 for(const s of snapshots){if(s.competition!=="beta")continue;const old=latest.get(s.date);if(!old||s.revision>old.revision)latest.set(s.date,s);}
 const days=[...latest.values()].sort((a,b)=>b.date.localeCompare(a.date)).flatMap(s=>{const e=s.entries.find(x=>x.accountId===accountId);if(!e)return [];const starters=e.horses.filter(h=>h.result&&!["scratched","canceled"].includes(h.result.status)).length;return [{date:s.date,revision:s.revision,rank:e.rank,fieldSize:s.entries.length,earnedCents:e.earnedCents,chargedSalary:e.chargedSalary,rostered:e.rostered,starters,winners:e.winners,lateException:e.lateException,salaryEfficiency:e.salaryEfficiency,fullCapEfficiency:e.fullCapEfficiency,performanceRating:s.performanceVersion===PERFORMANCE_VERSION?performanceRating(e.earnedCents,s.benchmarkCents):null,performanceBenchmarkCents:s.performanceVersion===PERFORMANCE_VERSION?s.benchmarkCents:null,horses:e.horses.map(h=>({track:h.track,race:h.race,program:h.program,name:h.name,salary:h.salary,finish:h.result?.finish??null,status:h.result?.status,usdCents:h.result?.usdCents??null}))}];});
 const sum=k=>days.reduce((s,d)=>s+d[k],0),avg=k=>{const vals=days.map(d=>d[k]).filter(Number.isFinite);return vals.length?vals.reduce((a,b)=>a+b,0)/vals.length:null;};
 const rated=days.filter(d=>Number.isFinite(d.performanceRating)),bestRating=rated.reduce((b,d)=>!b||d.performanceRating>b.performanceRating?d:b,null);
 const starters=sum("starters"),winners=sum("winners"),best=days.reduce((b,d)=>!b||d.earnedCents>b.earnedCents?d:b,null),firsts=days.filter(d=>d.rank===1).length;
 const profile={username,competition:"beta",days:days.length,earnedCents:sum("earnedCents"),chargedSalary:sum("chargedSalary"),rostered:sum("rostered"),starters,winners,horseWinRate:starters?100*winners/starters:null,firsts,top10:days.filter(d=>d.rank<=10).length,contestWinRate:days.length?100*firsts/days.length:null,avgDailyCents:avg("earnedCents"),avgPerformanceRating:avg("performanceRating"),ratedDays:rated.length,bestPerformanceRating:bestRating?{date:bestRating.date,value:bestRating.performanceRating}:null,salaryEfficiency:avg("salaryEfficiency"),fullCapEfficiency:avg("fullCapEfficiency"),lateTestDays:days.filter(d=>d.lateException).length,bestDay:best?{date:best.date,earnedCents:best.earnedCents}:null,history:days};
 return {...profile,trophyCase:buildTrophyCase(profile,[...latest.values()],accountId,asOf,pendingDates)};
}
export async function readCareerProfile(db,username){
 const a=await db.prepare("SELECT id,username FROM fantasy_accounts WHERE username=? COLLATE NOCASE").bind(username).first();
 if(!a)return null;
 await ensureSettlementSchema(db);
 const r=await db.prepare("SELECT s.snapshot_json FROM fantasy_settlements s JOIN (SELECT race_date,MAX(revision) AS revision FROM fantasy_settlements GROUP BY race_date) latest ON s.race_date=latest.race_date AND s.revision=latest.revision").all();
 const asOf=contestDate();
 const table=await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='fantasy_beta_entries'").first();
 const pending=table?(await db.prepare("SELECT DISTINCT e.race_date FROM fantasy_beta_entries e LEFT JOIN fantasy_settlements s ON s.race_date=e.race_date WHERE e.race_date<? AND s.race_date IS NULL AND e.roster_json<>'[]'").bind(asOf).all()).results||[]:[];
 return buildCareerProfile((r.results||[]).map(x=>JSON.parse(x.snapshot_json)),a.id,a.username,asOf,pending.map(x=>x.race_date));
}
