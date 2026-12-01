import {handleFormatAccount,formatCatalog} from "./fantasy-formats.js";
import {stableHistory} from "./fantasy-stable-history.js";
import {decorateStableIdentities,handleStableIdentity,publicStableLogo,validStableName,privateNameForStable} from "./fantasy-stable-identity.js";
import {performanceRating,PERFORMANCE_VERSION} from "./fantasy-performance.js";
import {handleHorseFollowing} from "./fantasy-following.js";
import {requestContestDate,activeContestDate,contestClose,FIRST_BETA_DATE,EARLY_BETA_OPEN} from "./fantasy-calendar.js";
import {BETA_CLOSE,readBetaCareer,readLatestBetaSettlement,readCareerProfile,settleRecentContests} from "./fantasy-settlement.js";
import {loadFantasyResults,rankEntries} from "./fantasy-results.js";
// Free Fantasy beta identity, private drafts, dated beta entries and authenticated standings. No membership entitlement.
import {verifiedFantasyMemberEmail} from "./memberships.js";
import {fantasyPreviewResponse,frozenBetaSlate,betaEntryProblem,reconcileDec1MasterPricing,matchesCorrectionRoster} from "./fantasy-beta-slate.js";
const SCHEMA=["CREATE TABLE IF NOT EXISTS fantasy_accounts (id TEXT PRIMARY KEY,email TEXT NOT NULL UNIQUE,username TEXT COLLATE NOCASE UNIQUE,created_at INTEGER NOT NULL)","CREATE TABLE IF NOT EXISTS fantasy_sessions (token_hash TEXT PRIMARY KEY,account_id TEXT NOT NULL REFERENCES fantasy_accounts(id),expires_at INTEGER NOT NULL)","CREATE TABLE IF NOT EXISTS fantasy_codes (email TEXT PRIMARY KEY,salt TEXT NOT NULL,code_hash TEXT NOT NULL,expires_at INTEGER NOT NULL,attempts INTEGER NOT NULL DEFAULT 0)","CREATE TABLE IF NOT EXISTS fantasy_rate_limits (key TEXT PRIMARY KEY,window_start INTEGER NOT NULL,count INTEGER NOT NULL)","CREATE TABLE IF NOT EXISTS fantasy_drafts (account_id TEXT NOT NULL REFERENCES fantasy_accounts(id),race_date TEXT NOT NULL,selected_json TEXT NOT NULL,watched_json TEXT NOT NULL,revision INTEGER NOT NULL,updated_at INTEGER NOT NULL,PRIMARY KEY(account_id,race_date))","CREATE TABLE IF NOT EXISTS fantasy_beta_entries (account_id TEXT NOT NULL REFERENCES fantasy_accounts(id),race_date TEXT NOT NULL,roster_json TEXT NOT NULL,price_sha TEXT NOT NULL,revision INTEGER NOT NULL,created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL,history_json TEXT NOT NULL,PRIMARY KEY(account_id,race_date))","CREATE INDEX IF NOT EXISTS fantasy_session_expiry ON fantasy_sessions(expires_at)"];
const COOKIE="__Host-rr_fantasy",TTL=30*86400;
const headers={"Content-Type":"application/json; charset=utf-8","Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff","X-Robots-Tag":"noindex, nofollow"};
const json=(data,status=200,extra={})=>new Response(JSON.stringify(data),{status,headers:{...headers,...extra}});
const fail=(error,status)=>json({error},status);
const now=()=>Math.floor(Date.now()/1000);
const emailOf=s=>String(s||"").trim().toLowerCase();
const validEmail=s=>s.length<=254&&/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);
const randomHex=()=>Array.from(crypto.getRandomValues(new Uint8Array(32)),b=>b.toString(16).padStart(2,"0")).join("");
const digest=async s=>Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(s))),b=>b.toString(16).padStart(2,"0")).join("");
const cookie=(token,age)=>COOKIE+"="+token+"; Path=/; Max-Age="+age+"; Secure; HttpOnly; SameSite=Lax";
const rawCookie=req=>(req.headers.get("cookie")||"").match(/(?:^|;\s*)__Host-rr_fantasy=([a-f0-9]{64})(?:;|$)/)?.[1];
const originOK=req=>req.headers.get("origin")===new URL(req.url).origin;
async function body(req){const t=await req.text();if(t.length>16000)throw Error("Invalid request");return JSON.parse(t);}
async function schema(db){await db.batch(SCHEMA.map(s=>db.prepare(s)));}
async function account(db,email){await db.prepare("INSERT OR IGNORE INTO fantasy_accounts(id,email,created_at) VALUES(?,?,?)").bind(crypto.randomUUID(),email,now()).run();return db.prepare("SELECT id,username FROM fantasy_accounts WHERE email=?").bind(email).first();}
async function user(req,env){
 const token=rawCookie(req);
 if(token){const row=await env.STORE_DB.prepare("SELECT a.id,a.username FROM fantasy_sessions s JOIN fantasy_accounts a ON a.id=s.account_id WHERE s.token_hash=? AND s.expires_at>?").bind(await digest(token),now()).first();if(row)return row;}
 return null;
}
async function throttle(db,key,limit){
 const t=now(),row=await db.prepare("INSERT INTO fantasy_rate_limits(key,window_start,count) VALUES(?,?,1) ON CONFLICT(key) DO UPDATE SET count=CASE WHEN window_start<=? THEN 1 ELSE count+1 END,window_start=CASE WHEN window_start<=? THEN excluded.window_start ELSE window_start END RETURNING count").bind(key,t,t-900,t-900).first();
 return Number(row?.count)<=limit;
}
async function issue(req,env){
 const {email:input}=await body(req),email=emailOf(input);
 if(!validEmail(email))return fail("Enter a valid email address.",400);
 const db=env.STORE_DB,ip=req.headers.get("CF-Connecting-IP")||"unknown";
 if(!await throttle(db,"ip:"+await digest(ip),12)||!await throttle(db,"email:"+await digest(email),3))return json({sent:true});
 if(!env.RESEND_API_KEY?.startsWith("re_"))return fail("Email sign-in temporarily unavailable.",503);
 // Uniform eight-digit code; single use and a maximum of five attempts per issue.
 let n;do{n=crypto.getRandomValues(new Uint32Array(1))[0];}while(n>=4200000000);
 const code=String(n%100000000).padStart(8,"0"),salt=randomHex(),hash=await digest(salt+":"+code);
 await db.prepare("INSERT INTO fantasy_codes(email,salt,code_hash,expires_at,attempts) VALUES(?,?,?,?,0) ON CONFLICT(email) DO UPDATE SET salt=excluded.salt,code_hash=excluded.code_hash,expires_at=excluded.expires_at,attempts=0").bind(email,salt,hash,now()+600).run();
 const result=await fetch("https://api.resend.com/emails",{method:"POST",headers:{Authorization:"Bearer "+env.RESEND_API_KEY,"Content-Type":"application/json","Idempotency-Key":"rr-fantasy-"+salt},body:JSON.stringify({from:"Rail & Rye Racing <orders@railandryeracing.com>",to:[email],subject:"Rail & Rye Fantasy sign-in code",text:"Your Rail & Rye Fantasy sign-in code is "+code+". It expires in 10 minutes. If you did not request this, ignore this message."})});
 if(!result.ok){await db.prepare("DELETE FROM fantasy_codes WHERE email=? AND salt=?").bind(email,salt).run();return fail("Unable to send code. Try again later.",503);}
 return json({sent:true});
}
async function verify(req,env){
 const input=await body(req),email=emailOf(input.email),code=String(input.code||"");
 if(!validEmail(email)||!/^\d{8}$/.test(code))return fail("Invalid or expired code.",403);
 const db=env.STORE_DB,t=now();
 const row=await db.prepare("UPDATE fantasy_codes SET attempts=attempts+1 WHERE email=? AND expires_at>? AND attempts<5 RETURNING salt,code_hash").bind(email,t).first();
 if(!row||await digest(row.salt+":"+code)!==row.code_hash)return fail("Invalid or expired code.",403);
 const claimed=await db.prepare("DELETE FROM fantasy_codes WHERE email=? AND salt=? AND code_hash=? AND expires_at>? RETURNING email").bind(email,row.salt,row.code_hash,t).first();
 if(!claimed)return fail("Invalid or expired code.",403);
 const a=await account(db,email),token=randomHex();
 await db.prepare("INSERT INTO fantasy_sessions(token_hash,account_id,expires_at) VALUES(?,?,?)").bind(await digest(token),a.id,t+TTL).run();
 return json({account:a},200,{"Set-Cookie":cookie(token,TTL)});
}
export function validateDraft(input,allowed){
 const s=input.selected,w=input.watched;
 if(!Array.isArray(s)||!Array.isArray(w)||s.length>15||w.length>allowed.size||!Number.isSafeInteger(input.revision)||input.revision<0)return false;
 if([...s,...w].some(id=>typeof id!=="string"||!allowed.has(id)))return false;
 return new Set([...s,...w]).size===s.length+w.length;
}
async function draft(req,env,a,DAY){
 const db=env.STORE_DB;
 const read=()=>db.prepare("SELECT selected_json,watched_json,revision FROM fantasy_drafts WHERE account_id=? AND race_date=?").bind(a.id,DAY).first();
 const current=await read();
 const unpack=r=>({selected:r?JSON.parse(r.selected_json):[],watched:r?JSON.parse(r.watched_json):[],revision:r?.revision||0,date:DAY});
 if(req.method==="GET")return json({draft:unpack(current)});
 const input=await body(req);
 if(input.date!==DAY)return fail("Wrong contest date.",400);
 const asset=await env.ASSETS.fetch(new Request(new URL("/fantasy/slate-"+DAY+".json",req.url)));
 if(!asset.ok)return fail("Slate unavailable.",503);
 const slate=await asset.json(),allowed=new Set(slate.races.flatMap(r=>r.horses.map(h=>r.track+"-"+r.num+"-"+h.program)));
 if(slate.date!==DAY||!validateDraft(input,allowed))return fail("Invalid draft.",400);
 if(input.revision!==(current?.revision||0))return json({error:"Draft changed on another device.",draft:unpack(current)},409);
 // Preserve the exact previous draft before any replacement. No destructive history cleanup.
 await db.prepare("CREATE TABLE IF NOT EXISTS fantasy_draft_history (account_id TEXT NOT NULL,race_date TEXT NOT NULL,revision INTEGER NOT NULL,selected_json TEXT NOT NULL,watched_json TEXT NOT NULL,archived_at INTEGER NOT NULL,PRIMARY KEY(account_id,race_date,revision))").run();
 if(current)await db.prepare("INSERT OR IGNORE INTO fantasy_draft_history(account_id,race_date,revision,selected_json,watched_json,archived_at) VALUES(?,?,?,?,?,?)").bind(a.id,DAY,current.revision,current.selected_json,current.watched_json,now()).run();
 const vals=[JSON.stringify(input.selected),JSON.stringify(input.watched),now()];
 const result=current?await db.prepare("UPDATE fantasy_drafts SET selected_json=?,watched_json=?,updated_at=?,revision=revision+1 WHERE account_id=? AND race_date=? AND revision=? RETURNING revision").bind(...vals,a.id,DAY,input.revision).first():await db.prepare("INSERT INTO fantasy_drafts(account_id,race_date,selected_json,watched_json,updated_at,revision) VALUES(?,?,?,?,?,1) ON CONFLICT(account_id,race_date) DO NOTHING RETURNING revision").bind(a.id,DAY,...vals).first();
 if(!result)return json({error:"Draft changed on another device.",draft:unpack(await read())},409);
 return json({draft:{selected:input.selected,watched:input.watched,revision:result.revision,date:DAY}});
}
// Private dated beta entry, not a public leaderboard or a settled score.
// Owner-authorized one-time development exception. Not available to any other account or horse.
export function ownerBetaException(account,revision,at){
 return account?.username==="Rail_Rye"&&revision===0&&at>=Date.parse("2026-11-29T11:40:00-05:00")&&at<Date.parse("2026-11-30T00:00:00-05:00")?["Belmont Park-1-2"]:[];
}
// Explicitly confirmed private-beta repair: only these four IDs may change.
export const OWNER_REPAIR_V2="2026-11-29-confirmed-two-substitutions";
export function ownerRepairLineup(prior){
 const remove=new Set(["Belmont Park-6-6","Churchill Downs-6-11"]),add=["Laurel Park-6-9","Del Mar-7-3"];
 return [...prior.filter(id=>!remove.has(id)),...add.filter(id=>!prior.includes(id))];
}
async function betaEntry(req,env,a,url,DAY){
 const db=env.STORE_DB;const correction=await reconcileDec1MasterPricing(env,url,DAY);
 const read=()=>db.prepare("SELECT roster_json,price_sha,revision,created_at,updated_at,history_json FROM fantasy_beta_entries WHERE account_id=? AND race_date=?").bind(a.id,DAY).first();
 const unpack=r=>({date:DAY,roster:r?JSON.parse(r.roster_json):[],revision:r?.revision||0,submittedAt:r?.updated_at||null,status:r?(JSON.parse(r.roster_json).length?"recorded":"withdrawn"):"not_entered",lateException:r?JSON.parse(r.history_json||"[]").some(h=>h.lateException?.length):false,confirmedRepairApplied:r?JSON.parse(r.history_json||"[]").some(h=>h.repairId===OWNER_REPAIR_V2):false,allowedLateIds:(DAY===FIRST_BETA_DATE?ownerBetaException(a,r?.revision||0,Date.now()):[])});
 const current=await read();
 if(req.method==="GET")return json({entry:unpack(current),history:current?JSON.parse(current.history_json||"[]").map(h=>({at:h.at,revision:h.revision,ids:(h.roster||[]).map(r=>r.id)})):[]});
 if(DAY!==activeContestDate()||Date.now()>=contestClose(DAY))return fail("Contest closed.",409);
 if(!a.username)return fail("Save your public username first.",400);
 const input=await body(req);
 if(input.date!==DAY||!Number.isSafeInteger(input.revision)||input.revision<0)return fail("Invalid beta entry revision.",400);
 if(input.revision!==(current?.revision||0))return json({error:"Entry changed on another device. Reload before submitting.",entry:unpack(current)},409);
 const response=await fantasyPreviewResponse(env,url,DAY);
 if(!response.ok)return fail("Current slate unavailable.",503);
 const {horses}=frozenBetaSlate(await response.json());
 const priceSha=await digest(JSON.stringify([...horses.values()].map(h=>[h.id,h.name,h.post,h.salary])));
 // Pin the first submitted dated pricing ledger across all accounts, not just this entry.
 await db.prepare("CREATE TABLE IF NOT EXISTS fantasy_price_locks (race_date TEXT PRIMARY KEY,price_sha TEXT NOT NULL,locked_at INTEGER NOT NULL)").run();
 await db.prepare("INSERT INTO fantasy_price_locks(race_date,price_sha,locked_at) VALUES(?,?,?) ON CONFLICT(race_date) DO NOTHING").bind(DAY,priceSha,Date.now()).run();
 const priceLock=await db.prepare("SELECT price_sha FROM fantasy_price_locks WHERE race_date=?").bind(DAY).first();
 if(priceLock?.price_sha!==priceSha)return fail("Frozen daily salary ledger mismatch. Entry held.",409);
 if(current&&current.price_sha!==priceSha&&!(correction&&priceSha===correction.newSha&&current.price_sha===correction.oldSha&&matchesCorrectionRoster(JSON.parse(current.roster_json),correction.before)))return fail("Frozen slate differs from saved entry. Manual reconciliation required.",409);
 const prior=current?JSON.parse(current.roster_json).map(h=>h.id):[];
 const at=Date.now(),allowedLateIds=DAY===FIRST_BETA_DATE?ownerBetaException(a,current?.revision||0,at):[];
 const recoveryId="Laurel Park-6-9",recoveryHistory=current?JSON.parse(current.history_json):[];
 const restoreLineup=input.restoreConfirmedLineup===true;
 const repairRemovals=restoreLineup?prior.filter(id=>["Belmont Park-6-6","Churchill Downs-6-11"].includes(id)):[];
 const repairAdds=restoreLineup?["Laurel Park-6-9","Del Mar-7-3"].filter(id=>!prior.includes(id)):[];
 if(restoreLineup){
  if(DAY!==FIRST_BETA_DATE||a.username!=="Rail_Rye"||!current||at>=contestClose(DAY))return fail("Lineup repair not authorized.",403);
  if(recoveryHistory.some(h=>h.repairId===OWNER_REPAIR_V2))return json({entry:unpack(current),repairApplied:true,alreadyApplied:true});
  const expected=[["Belmont Park-6-6","Arkhipov",7300],["Churchill Downs-6-11","Mister Punch",5100],["Laurel Park-6-9","Overspent",3000],["Del Mar-7-3","And One More Time",8800]];
  if(expected.some(([id,name,salary])=>horses.get(id)?.name!==name||horses.get(id)?.salary!==salary))return fail("Repair identities or frozen salaries differ.",409);
  if(repairAdds.some(id=>horses.get(id).scratched||horses.get(id).held))return fail("Repair horse unavailable.",409);
  input.selected=ownerRepairLineup(prior);
 }
 const recovery= !restoreLineup&&input.restoreOverspent===true;
 if(recovery){
  if(DAY!==FIRST_BETA_DATE||a.username!=="Rail_Rye"||!current||at>=contestClose(DAY)||horses.get(recoveryId)?.name!=="Overspent"||horses.get(recoveryId)?.salary!==3000)return fail("Recovery not authorized.",403);
  if(prior.includes(recoveryId))return json({entry:unpack(current)});
  if(recoveryHistory.some(x=>x.lateException?.includes(recoveryId)))return fail("Recovery already used.",409);
  // Explicit owner authorization and screenshot supplied during today's private beta.
  if(horses.get(recoveryId).scratched||horses.get(recoveryId).held)return fail("Overspent is unavailable.",409);
  input.selected=[...prior,recoveryId];allowedLateIds.push(recoveryId);
 }
 const lateIds=allowedLateIds.filter(id=>input.selected?.includes(id)&&!prior.includes(id)&&(id===recoveryId?recovery:horses.get(id)?.name==="Cassiar"));
 const problem=betaEntryProblem(input.selected,[...prior.filter(id=>!repairRemovals.includes(id)),...lateIds,...repairAdds],horses,at);
 if(problem)return fail(problem,400);
 const roster=input.selected.map(id=>{const h=horses.get(id);return {id:h.id,track:h.track,race:h.race,program:h.program,name:h.name,post:h.post,salary:h.salary,ml:h.ml,jockey:h.jockey,trainer:h.trainer,time:h.time,purse:h.purse};});
 const deadline=Math.min(DAY===FIRST_BETA_DATE?EARLY_BETA_OPEN:contestClose(DAY),...input.selected.filter(id=>!prior.includes(id)&&!lateIds.includes(id)&&!repairAdds.includes(id)).map(id=>horses.get(id).post),...prior.filter(id=>!input.selected.includes(id)&&!horses.get(id).scratched&&!repairRemovals.includes(id)).map(id=>horses.get(id).post));
 const history=current?JSON.parse(current.history_json):[];
 if(history.length>=500)return fail("Beta entry update limit reached.",409);
 history.push({at,revision:input.revision+1,roster:roster.map(({id,track,race,program,name,post,salary})=>({id,track,race,program,name,post,salary})),lateException:restoreLineup?[...repairAdds,...repairRemovals]:lateIds,...(restoreLineup?{repairId:OWNER_REPAIR_V2,repairAdds,repairRemovals}:{}),exceptionReason:restoreLineup?"Owner-confirmed private beta lineup restoration after autosave defect":lateIds.length?(recovery?"Owner-authorized Overspent beta recovery; screenshot evidence, post already passed":"Owner-authorized first-day development test; post already passed"):null});
 const vals=[JSON.stringify(roster),priceSha,at,JSON.stringify(history)];
 const result=current?await db.prepare("UPDATE fantasy_beta_entries SET roster_json=?,price_sha=?,updated_at=?,history_json=?,revision=revision+1 WHERE account_id=? AND race_date=? AND revision=? AND CAST(strftime('%s','now') AS INTEGER)*1000<? RETURNING revision,roster_json,created_at,updated_at,history_json").bind(...vals,a.id,DAY,input.revision,deadline).first():await db.prepare("INSERT INTO fantasy_beta_entries(account_id,race_date,roster_json,price_sha,updated_at,history_json,created_at,revision) SELECT ?,?,?,?,?,?,?,1 WHERE CAST(strftime('%s','now') AS INTEGER)*1000<? ON CONFLICT(account_id,race_date) DO NOTHING RETURNING revision,roster_json,created_at,updated_at,history_json").bind(a.id,DAY,...vals,at,deadline).first();
 if(!result)return json({error:"Entry changed or a scheduled post passed. Reload and review your roster.",entry:unpack(await read())},409);
 return json({entry:unpack(result),...(restoreLineup?{repairApplied:true}: {})});
}
// Owner authorized exact private-beta correction. Internal scheduled execution only; no public admin bypass.
export async function recoverOwnerBetaLineup(env,url,at=Date.now()){
 const day=FIRST_BETA_DATE;
 if(!env.STORE_DB||activeContestDate(at)!==day||at>=contestClose(day))return {status:"outside_beta"};
 const db=env.STORE_DB;await schema(db);
 const a=await db.prepare("SELECT id,username FROM fantasy_accounts WHERE username=? COLLATE NOCASE").bind("Rail_Rye").first();
 if(!a||a.username!=="Rail_Rye")return {status:"account_missing"};
 const current=await db.prepare("SELECT roster_json,revision,history_json FROM fantasy_beta_entries WHERE account_id=? AND race_date=?").bind(a.id,day).first();
 if(!current)return {status:"entry_missing"};
 let entry;
 if(JSON.parse(current.history_json||"[]").some(h=>h.repairId===OWNER_REPAIR_V2)){entry={roster:JSON.parse(current.roster_json),revision:current.revision};}
 else{
  const target=new URL("/api/fantasy/account/beta-entry?date="+day,url);
  const req=new Request(target,{method:"PUT",headers:{"Content-Type":"application/json"},body:JSON.stringify({date:day,revision:current.revision,restoreConfirmedLineup:true})});
  const response=await betaEntry(req,env,a,target,day),data=await response.json();
  if(!response.ok||!data.repairApplied)return {status:"repair_held",reason:data.error||"Missing repair receipt"};
  entry=data.entry;
 }
 const ids=entry.roster.map(h=>h.id);
 const targetIds=["Laurel Park-6-9","Del Mar-7-3"],removed=["Belmont Park-6-6","Churchill Downs-6-11"];
 if(!targetIds.every(id=>ids.includes(id))||removed.some(id=>ids.includes(id)))return {status:"later_owner_edit",revision:entry.revision};
 const saved=await db.prepare("SELECT revision,selected_json,watched_json FROM fantasy_drafts WHERE account_id=? AND race_date=?").bind(a.id,day).first();
 if(saved){
  const original=JSON.parse(saved.selected_json),candidate=ownerRepairLineup(original);
  const same=(x,y)=>x.length===y.length&&x.every(id=>y.includes(id));
  if(!same(original,ids)&&same(candidate,ids)){
   const target=new URL("/api/fantasy/account/draft?date="+day,url);
   const req=new Request(target,{method:"PUT",headers:{"Content-Type":"application/json"},body:JSON.stringify({date:day,revision:saved.revision,selected:candidate,watched:JSON.parse(saved.watched_json).filter(id=>!candidate.includes(id))})});
   const response=await draft(req,env,a,day);
   return {status:response.ok?"restored_and_synced":"official_restored_draft_sync_held",revision:entry.revision};
  }
  if(!same(original,ids))return {status:"official_restored_separate_draft_preserved",revision:entry.revision};
 }
 return {status:"official_restored",revision:entry.revision};
}
// Only committed beta entrants. Server clock determines which opponent horses may be revealed.
export function betaLeaderboard(rows,accountId,at,results=new Map()){
 const all=rows.filter(r=>JSON.parse(r.roster_json).length>0).map(r=>({accountId:r.account_id,username:r.username,roster:JSON.parse(r.roster_json),lateException:JSON.parse(r.history_json||"[]").some(h=>h.lateException?.length)}));
 const counts=new Map();
 for(const r of all)for(const id of new Set(r.roster.filter(h=>Number.isFinite(h.post)&&h.post<=at).map(h=>h.id)))counts.set(id,(counts.get(id)||0)+1);
 return rankEntries(all,results).map(r=>({username:r.username,lateException:r.lateException,own:r.accountId===accountId,rosterCount:r.roster.length,lockedCount:r.roster.filter(h=>Number.isFinite(h.post)&&h.post<=at).length,rank:r.rank,earnedCents:r.earnedCents,scored:r.scored,pending:r.pending,visible:r.horses.filter(h=>r.accountId===accountId||Number.isFinite(h.post)&&h.post<=at).map(h=>({...h,locked:h.post<=at,ownership:h.post<=at?100*(counts.get(h.id)||0)/all.length:null}))}));
}
async function betaBoard(env,a,url,DAY){
 await reconcileDec1MasterPricing(env,url,DAY);
 const r=await env.STORE_DB.prepare("SELECT e.account_id,a.username,e.roster_json,e.history_json FROM fantasy_beta_entries e JOIN fantasy_accounts a ON a.id=e.account_id WHERE e.race_date=? AND a.username IS NOT NULL ORDER BY a.username COLLATE NOCASE").bind(DAY).all();
 const settled=await readLatestBetaSettlement(env.STORE_DB,DAY);
 if(settled){const results=new Map(settled.entries.flatMap(e=>e.horses.map(h=>[h.id,h.result])));return json({date:DAY,entries:(await decorateStableIdentities(env.STORE_DB,betaLeaderboard(r.results||[],a.id,Date.now(),results))).map(e=>({...e,performanceRating:settled.performanceVersion===PERFORMANCE_VERSION?performanceRating(e.earnedCents,settled.benchmarkCents):null,performanceBenchmarkCents:settled.performanceVersion===PERFORMANCE_VERSION?settled.benchmarkCents:null})),officialRaces:settled.officialRaces??76,heldRaces:0,status:"settled",settlementRevision:settled.revision});}
 const data=await loadFantasyResults(env,url,DAY);
 return json({date:DAY,entries:await decorateStableIdentities(env.STORE_DB,betaLeaderboard(r.results||[],a.id,Date.now(),data.results)),officialRaces:data.officialRaces,heldRaces:data.held.length,status:data.officialRaces?"partial_results":"results_pending"});
}
// Authenticated catch-up: reuse the same immutable, complete-day settlement gate.
async function catchUpMasterSettlement(env,url){
 try{const outcomes=await settleRecentContests(env,url,Date.now(),1);for(const o of outcomes)console.info("Fantasy settlement catch-up",o.date,o.status,o.reason||"");return outcomes.map(({date,status})=>({date,status}));}
 catch(e){console.warn("Fantasy settlement catch-up deferred",String(e.message||e).slice(0,140));return [];}
}
export async function handleFantasyAccount(req,env,url){
 if(!env.STORE_DB)return fail("Fantasy accounts unavailable.",503);
 if(req.method!=="GET"&&!originOK(req))return fail("Same-origin request required.",403);
 try{
  const p=url.pathname,m=req.method,db=env.STORE_DB;
  await schema(db);
  if(p.endsWith("/code")&&m==="POST")return await issue(req,env);
  if(p.endsWith("/verify")&&m==="POST")return await verify(req,env);
  if(p.endsWith("/member")&&m==="POST"){const email=await verifiedFantasyMemberEmail(req,env);if(!email)return fail("No active member session. Use email sign-in.",401);const a=await account(db,emailOf(email)),token=randomHex();await db.prepare("INSERT INTO fantasy_sessions(token_hash,account_id,expires_at) VALUES(?,?,?)").bind(await digest(token),a.id,now()+TTL).run();return json({account:a},200,{"Set-Cookie":cookie(token,TTL)});}
  if(p.endsWith("/logout")&&m==="POST"){const token=rawCookie(req);if(token)await db.prepare("DELETE FROM fantasy_sessions WHERE token_hash=?").bind(await digest(token)).run();return json({ok:true},200,{"Set-Cookie":cookie("",0)});}
  // Public link exposes a small allowlist of settled career aggregates only. No session, roster, email or daily history.
  if(p==="/api/fantasy/account/stable-logo"&&m==="GET")return await publicStableLogo(db,url);
  if(p==="/api/fantasy/account/public-profile"&&m==="GET"){
   const name=await privateNameForStable(db,url.searchParams.get("stable"));if(!name)return fail("Stable not found.",404);
   const profile=await readCareerProfile(db,name);if(!profile)return fail("Stable not found.",404);
   const {username,competition,days,earnedCents,rostered,starters,winners,horseWinRate,firsts,top10,contestWinRate,avgDailyCents,salaryEfficiency,fullCapEfficiency,lateTestDays,bestDay,trophyCase}=profile;
   const [safe]=await decorateStableIdentities(db,[{username,competition,days,earnedCents,rostered,starters,winners,horseWinRate,firsts,top10,contestWinRate,avgDailyCents,salaryEfficiency,fullCapEfficiency,lateTestDays,bestDayCents:bestDay?.earnedCents??null,trophyCase}]);return json({profile:safe});
  }
  const a=await user(req,env);
  if(p.endsWith("/me")&&m==="GET")return json({account:a,formats:formatCatalog(env)});
  if(!a)return fail("Sign in to Fantasy.",401);
  if(p.startsWith("/api/fantasy/account/format-"))return await handleFormatAccount(req,env,url,a);
  if(p==="/api/fantasy/account/stable-history"){if(m==="GET"&&url.searchParams.has("historyDate"))await catchUpMasterSettlement(env,url);return await stableHistory(req,env,url,a);}
  if(p==="/api/fantasy/account/stable-identity"){if(m==="POST"&&!await throttle(db,"stable-identity:"+a.id,20))return fail("Too many changes. Try again shortly.",429);return await handleStableIdentity(req,db,a);}
  if(["/api/fantasy/account/horse-following","/api/fantasy/account/horse-inbox"].includes(p))return await handleHorseFollowing(req,env,url,a);
  if(p.endsWith("/username")&&m==="POST"){
   const input=await body(req),name=String(input.username||"").trim();
   if(!/^[A-Za-z0-9_]{3,24}$/.test(name)||!validStableName(name.replaceAll("_"," "))||/^(admin|support|rail_?and_?rye|moderator)/i.test(name))return fail("Choose 3–24 letters, digits or underscores.",400);
   if(a.username)return fail("Username already set.",409);
   try{const r=await db.prepare("UPDATE fantasy_accounts SET username=? WHERE id=? AND username IS NULL RETURNING id,username").bind(name,a.id).first();return r?json({account:r}):fail("Username already set.",409);}catch{return fail("Username unavailable.",409);}
  }
  if(p.endsWith("/profile")&&m==="GET"){const id=url.searchParams.get("stable");if(url.searchParams.has("username"))return fail("Use a stable profile link.",400);const name=id?await privateNameForStable(db,id):a.username;if(!name)return fail("Stable not found.",404);await catchUpMasterSettlement(env,url);const profile=await readCareerProfile(db,name);return profile?json({profile:(await decorateStableIdentities(db,[profile]))[0]}):fail("Stable not found.",404);}
  const DAY=requestContestDate(url);if(!DAY)return fail("Invalid contest date.",400);
  if(p.endsWith("/draft")&&["GET","PUT"].includes(m)){if(m==="PUT"&&DAY!==activeContestDate())return fail("Historical draft is read-only.",409);return await draft(req,env,a,DAY);}
  if(p.endsWith("/roster-history")&&m==="GET"){
   const entry=await db.prepare("SELECT roster_json,revision,history_json FROM fantasy_beta_entries WHERE account_id=? AND race_date=?").bind(a.id,DAY).first();
   const draft=await db.prepare("SELECT selected_json,watched_json,revision FROM fantasy_drafts WHERE account_id=? AND race_date=?").bind(a.id,DAY).first();
   const table=await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='fantasy_draft_history'").first();
   const archived=table?(await db.prepare("SELECT revision,selected_json,watched_json,archived_at FROM fantasy_draft_history WHERE account_id=? AND race_date=? ORDER BY revision DESC LIMIT 100").bind(a.id,DAY).all()).results||[]:[];
   return json({date:DAY,entry:entry?{revision:entry.revision,roster:JSON.parse(entry.roster_json),history:JSON.parse(entry.history_json)}:null,draft:draft?{revision:draft.revision,selected:JSON.parse(draft.selected_json),watched:JSON.parse(draft.watched_json)}:null,archived:archived.map(d=>({revision:d.revision,selected:JSON.parse(d.selected_json),watched:JSON.parse(d.watched_json),archivedAt:d.archived_at}))});
  }
  if(p.endsWith("/beta-entry")&&["GET","PUT"].includes(m))return await betaEntry(req,env,a,url,DAY);
  if(p.endsWith("/beta-leaderboard")&&m==="GET")return await betaBoard(env,a,url,DAY);
  if(p.endsWith("/beta-career")&&m==="GET"){const period=url.searchParams.get("period")||"year";if(!["week","month","year","career"].includes(period))return fail("Unknown period.",400);const settlement=await catchUpMasterSettlement(env,url);return json({competition:"beta",period,settlement,entries:await decorateStableIdentities(db,await readBetaCareer(db,period,DAY))});}
  return fail("Not found.",404);
 }catch(e){console.warn("Fantasy account request failed",String(e).slice(0,100));return fail("Fantasy account service unavailable or invalid request.",503);}
}
