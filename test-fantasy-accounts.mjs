import {validStableName,validatedLogo,moderateStableIdentity} from "./src/fantasy-stable-identity.js";
import {refreshHorseInbox,followKey} from "./src/fantasy-following.js";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {handleFantasyAccount,validateDraft,betaLeaderboard,ownerBetaException,ownerRepairLineup,recoverOwnerBetaLineup} from "./src/fantasy-accounts.js";
import {frozenBetaSlate,betaEntryProblem} from "./src/fantasy-beta-slate.js";
import fs from "node:fs";
// Deterministic pre-rollover fixture clock; advance explicitly for early-opening tests.
Date.now=()=>Date.parse("2026-11-29T16:30:00-05:00");
const db=new DatabaseSync(":memory:");
const STORE_DB={prepare(sql){sql=sql.replaceAll("CAST(strftime('%s','now') AS INTEGER)*1000",String(Math.floor(Date.now()/1000)*1000));let vals=[];return {bind(...v){vals=v;return this},async first(){return db.prepare(sql).get(...vals)||null},async run(){return db.prepare(sql).run(...vals)},async all(){return {results:db.prepare(sql).all(...vals)}}}},async batch(stmts){for(const s of stmts)await s.run()}};
const date="2026-11-29",slate={date,races:[{track:"Test",num:1,horses:[{program:"1"},{program:"2"}]}]};
const env={STORE_DB,RESEND_API_KEY:"re_test_fixture",ASSETS:{fetch:async()=>Response.json(slate)}};
let code="";
globalThis.fetch=async(url,opts)=>{assert.equal(url,"https://api.resend.com/emails");code=JSON.parse(opts.body).text.match(/\b\d{8}\b/)[0];return Response.json({id:"fake-email"});};
const origin="https://railandryeracing.com";
async function call(path,method="GET",data,session,otherOrigin){
 const url=new URL("/api/fantasy/account/"+path,origin),headers={"Origin":otherOrigin||origin,"CF-Connecting-IP":"192.0.2.1"};if(session)headers.Cookie=session;if(data)headers["Content-Type"]="application/json";
 const res=await handleFantasyAccount(new Request(url,{method,headers,...(data?{body:JSON.stringify(data)}:{})}),env,url);return {status:res.status,body:await res.json(),cookie:res.headers.get("Set-Cookie")?.split(";")[0]};
}
const anon=await call("draft");assert.equal(anon.status,401);
assert.equal((await call("code","POST",{email:"test@example.com"},null,"https://evil.example")).status,403);
async function signIn(email){assert.equal((await call("code","POST",{email})).status,200);const actual=code;const v=await call("verify","POST",{email,code:actual});assert.equal(v.status,200);assert.ok(v.cookie.startsWith("__Host-rr_fantasy="));assert.equal((await call("verify","POST",{email,code:actual})).status,403);return v.cookie;}
const a=await signIn("a@example.com"),b=await signIn("b@example.com");
assert.equal((await call("username","POST",{username:"Stable_A"},a)).status,200);
assert.equal((await call("username","POST",{username:"stable_a"},b)).status,409);
assert.equal((await call("me","GET",null,a)).body.account.username,"Stable_A");
assert.equal((await call("draft","PUT",{date,revision:0,selected:["Test-1-1"],watched:["Test-1-2"]},a)).status,200);
assert.deepEqual((await call("draft","GET",null,a)).body.draft.selected,["Test-1-1"]);
assert.deepEqual((await call("draft","GET",null,b)).body.draft.selected,[]);
assert.equal((await call("draft","PUT",{date,revision:0,selected:[],watched:[]},a)).status,409);
assert.equal((await call("draft","PUT",{date,revision:1,selected:["Test-1-1"],watched:["Test-1-1"]},a)).status,400);
assert.equal((await call("draft","PUT",{date,revision:1,selected:["Unknown"],watched:[]},a)).status,400);
assert.equal((await call("draft","PUT",{date,revision:1,selected:[],watched:["Test-1-1"]},a)).status,200);
assert.equal((await call("logout","POST",{},a)).status,200);
assert.equal((await call("draft","GET",null,a)).status,401);
const a2=await signIn("a@example.com");assert.deepEqual((await call("draft","GET",null,a2)).body.draft.watched,["Test-1-1"]);
assert.equal((await call("member","POST",{},b)).status,401);
assert.equal((await call("entry","POST",{},b)).status,404);
console.log("FANTASY_ACCOUNT_ISOLATION_AND_DRAFT_PERSISTENCE_PASS");

const real=JSON.parse(fs.readFileSync("public/fantasy/slate-2026-11-29.json","utf8"));
const future=Date.now()+3600000;for(const r of real.races)r.post=future;
env.ASSETS.fetch=async(req)=>Response.json(new URL(req.url).pathname.includes("/results-")?{schemaVersion:1,date,races:[]}:real);env.CARDS_BUCKET={list:async()=>({objects:[]})};
const {horses}=frozenBetaSlate(real);
assert.equal(horses.size,697);
const valid=[...horses.values()].filter(h=>!h.scratched&&!h.held&&h.salary<10000).slice(0,3).map(h=>h.id);
assert.equal(betaEntryProblem(valid,[],horses,Date.now()),"");
assert.notEqual(betaEntryProblem(valid,[],horses,future),"");
assert.notEqual(betaEntryProblem([valid[0],valid[0]],[],horses,Date.now()),"");
assert.notEqual(betaEntryProblem([],[],horses,Date.now()),"");
assert.equal((await call("beta-entry","GET",null,a2)).body.entry.status,"not_entered");
const entry=await call("beta-entry","PUT",{date,revision:0,selected:valid},a2);
assert.equal(entry.status,200,JSON.stringify(entry.body));
assert.equal(entry.body.entry.roster.length,3);
assert.equal((await call("beta-entry","GET",null,a2)).body.entry.revision,1);
const board=await call("beta-leaderboard","GET",null,a2);
assert.equal(board.status,200);assert.ok(!("username" in board.body.entries[0]));assert.match(board.body.entries[0].stableId,/^[a-f0-9]{32}$/);assert.match(board.body.entries[0].stableName,/^Stable [A-F0-9]{8}$/);assert.equal(board.body.entries[0].visible.length,3);
const other=await call("beta-leaderboard","GET",null,b);
assert.equal(other.body.entries[0].visible.length,0);
assert.equal(other.body.entries[0].own,false);
assert.equal((await call("beta-entry","PUT",{date,revision:0,selected:valid},a2)).status,409);
assert.equal((await call("beta-entry","PUT",{date,revision:1,selected:valid.slice(0,2)},a2)).status,200);
assert.equal((await call("beta-leaderboard","GET")).status,401);
console.log("BETA_ENTRY_AND_REAL_LEADERBOARD_PASS");

const exceptionAt=Date.parse("2026-11-29T11:59:00-05:00");
assert.deepEqual(ownerBetaException({username:"Rail_Rye"},0,exceptionAt),["Belmont Park-1-2"]);
assert.deepEqual(ownerBetaException({username:"Rail_Rye"},1,exceptionAt),[]);
assert.deepEqual(ownerBetaException({username:"Stable_A"},0,exceptionAt),[]);
assert.deepEqual(ownerBetaException({username:"Rail_Rye"},0,Date.parse("2026-11-30T00:00:00-05:00")),[]);
const cass=horses.get("Belmont Park-1-2");assert.equal(cass.name,"Cassiar");
assert.equal(betaEntryProblem([cass.id],[cass.id],horses,future),"");
assert.notEqual(betaEntryProblem([cass.id],[],horses,future),"");
console.log("ONE_TIME_OWNER_LATE_TEST_EXCEPTION_PASS");

const over=horses.get("Laurel Park-6-9");assert.equal(over.name,"Overspent");assert.equal(over.salary,3000);
assert.equal((await call("beta-entry","PUT",{date,revision:2,selected:valid.slice(0,2),restoreOverspent:true},a2)).status,403);
assert.equal((await call("username","POST",{username:"Rail_Rye"},b)).status,200);
const ownBase=await call("beta-entry","PUT",{date,revision:0,selected:valid.slice(0,1)},b);assert.equal(ownBase.status,200);
const recovered=await call("beta-entry","PUT",{date,revision:1,selected:valid.slice(0,1),restoreOverspent:true},b);assert.equal(recovered.status,200,JSON.stringify(recovered.body));assert.ok(recovered.body.entry.roster.some(h=>h.id===over.id));assert.ok(recovered.body.entry.lateException);
const again=await call("beta-entry","PUT",{date,revision:2,selected:[],restoreOverspent:true},b);assert.equal(again.status,200);assert.equal(again.body.entry.revision,2);
assert.equal(betaEntryProblem([],valid.slice(0,1),horses,Date.now()),"");
assert.notEqual(betaEntryProblem([],valid.slice(0,1),horses,future),"");
const scratch=new Map(horses);scratch.set(valid[0],{...horses.get(valid[0]),scratched:true});assert.equal(betaEntryProblem([],valid.slice(0,1),scratch,future),"");
assert.equal(betaEntryProblem(valid.slice(0,1),valid.slice(0,1),scratch,future),"");
assert.notEqual(betaEntryProblem(valid.slice(0,1),[],scratch,Date.now()),"");
console.log("OWNER_OVERSPENT_RECOVERY_AND_COMMITTED_ROSTER_LOCK_PASS");

const original=["Belmont Park-6-6","Churchill Downs-6-11","other-horse"];
const repaired=ownerRepairLineup(original);
assert.deepEqual(repaired,["other-horse","Laurel Park-6-9","Del Mar-7-3"]);
assert.deepEqual(ownerRepairLineup(repaired),repaired);
assert.deepEqual(ownerRepairLineup(["other-horse","Laurel Park-6-9","Churchill Downs-6-11"]),repaired);
assert.equal((await call("beta-entry","PUT",{date,revision:2,selected:valid.slice(0,2),restoreConfirmedLineup:true},a2)).status,403);
const repair=await call("beta-entry","PUT",{date,revision:2,selected:[],restoreConfirmedLineup:true},b);
assert.equal(repair.status,200,JSON.stringify(repair.body));assert.ok(repair.body.repairApplied);assert.ok(repair.body.entry.confirmedRepairApplied);
assert.ok(repair.body.entry.roster.some(h=>h.id==="Del Mar-7-3"));
assert.ok(repair.body.entry.roster.some(h=>h.id==="Laurel Park-6-9"));
assert.ok(repair.body.entry.roster.some(h=>h.id===valid[0]));
const repeat=await call("beta-entry","PUT",{date,revision:3,selected:[],restoreConfirmedLineup:true},b);assert.equal(repeat.status,200);assert.ok(repeat.body.alreadyApplied);assert.equal(repeat.body.entry.revision,3);
console.log("CONFIRMED_TWO_SUBSTITUTIONS_IDEMPOTENT_ACCOUNT_SCOPED_PASS");

const railAccount=db.prepare("SELECT id FROM fantasy_accounts WHERE username=?").get("Rail_Rye");
const priorIds=[valid[0],"Belmont Park-6-6","Churchill Downs-6-11"];
// Simulate the pre-repair database state, including an independently saved draft.
const originalRoster=priorIds.map(id=>horses.get(id));
db.prepare("UPDATE fantasy_beta_entries SET roster_json=?,history_json=?,revision=3 WHERE account_id=? AND race_date=?").run(JSON.stringify(originalRoster),JSON.stringify([{revision:3,at:Date.now(),roster:originalRoster}]),railAccount.id,date);
const d0=await call("draft","PUT",{date,revision:0,selected:priorIds,watched:[]},b);assert.equal(d0.status,200,JSON.stringify(d0.body));
const auto=await recoverOwnerBetaLineup(env,new URL(origin));assert.equal(auto.status,"restored_and_synced",JSON.stringify(auto));
const recoveredIds=[valid[0],"Laurel Park-6-9","Del Mar-7-3"];
assert.deepEqual((await call("beta-entry","GET",null,b)).body.entry.roster.map(h=>h.id),recoveredIds);
assert.deepEqual((await call("draft","GET",null,b)).body.draft.selected,recoveredIds);
const audit=await call("roster-history","GET",null,b);assert.ok(audit.body.archived.some(h=>JSON.stringify(h.selected)===JSON.stringify(priorIds)));
assert.equal((await recoverOwnerBetaLineup(env,new URL(origin))).status,"official_restored");
assert.equal((await call("beta-entry","GET",null,b)).body.entry.revision,4);
assert.equal((await recoverOwnerBetaLineup(env,new URL(origin),Date.parse("2026-11-30T04:00:00-05:00"))).status,"outside_beta");
console.log("SCHEDULED_OWNER_REPAIR_AND_ARCHIVED_DRAFT_PASS");

const privateIdentity=(await call("stable-identity","GET",null,b)).body.identity;const stableId=privateIdentity.stableId,defaultName=privateIdentity.stableName,publicPath="public-profile?stable="+stableId;assert.match(stableId,/^[a-f0-9]{32}$/);assert.match(defaultName,/^Stable [A-F0-9]{8}$/);const pub=await call(publicPath);assert.equal(pub.status,200,JSON.stringify(pub.body));assert.ok(!("username" in pub.body.profile));assert.equal(pub.body.profile.days,0);
assert.deepEqual(Object.keys(pub.body.profile).sort(),["stableId","competition","days","earnedCents","rostered","starters","winners","horseWinRate","firsts","top10","contestWinRate","avgDailyCents","salaryEfficiency","fullCapEfficiency","lateTestDays","bestDayCents","stableName","stableLogoUrl","trophyCase"].sort());
assert.ok(pub.body.profile.trophyCase&&typeof pub.body.profile.trophyCase==="object");
assert.equal((await call("public-profile?username=Unknown_Stable")).status,404);
assert.equal((await call("public-profile?username=bad%40example.com")).status,404);assert.equal((await call("public-profile?username=Rail_Rye")).status,404);assert.equal((await call("profile?username=Rail_Rye","GET",null,b)).status,400);
assert.equal((await call("profile?username=Rail_Rye")).status,401);
assert.equal((await call("beta-entry")).status,401);
assert.equal((await call("roster-history")).status,401);
console.log("PUBLIC_AGGREGATE_PROFILE_AND_PRIVATE_ROSTER_BOUNDARY_PASS");

const oldEntry=(await call("beta-entry?date=2026-11-29","GET",null,b)).body.entry;
Date.now=()=>Date.parse("2026-11-29T20:45:00-05:00");
const nextSlate=JSON.parse(fs.readFileSync("public/fantasy/slate-2026-11-30.json","utf8"));
env.ASSETS.fetch=async req=>Response.json(new URL(req.url).pathname.includes("/results-")?{schemaVersion:1,date:nextSlate.date,races:[]}:new URL(req.url).pathname.includes("2026-11-29")?real:nextSlate);
assert.equal((await call("beta-entry?date=2026-11-29","PUT",{date,revision:oldEntry.revision,selected:[]},b)).status,409);
assert.equal((await call("draft?date=2026-11-29","PUT",{date,revision:1,selected:[],watched:[]},b)).status,409);
const fresh=(await call("beta-entry","GET",null,b)).body.entry;assert.equal(fresh.date,nextSlate.date);assert.equal(fresh.roster.length,0);
const nextHorse=[...frozenBetaSlate(nextSlate).horses.values()].find(h=>!h.scratched&&!h.held);
const nextEntry=await call("beta-entry","PUT",{date:nextSlate.date,revision:0,selected:[nextHorse.id]},b);
assert.equal(nextEntry.status,200,JSON.stringify(nextEntry.body));assert.equal(nextEntry.body.entry.date,nextSlate.date);
assert.deepEqual((await call("beta-entry?date=2026-11-29","GET",null,b)).body.entry.roster,oldEntry.roster);
console.log("EARLY_BETA_OPEN_NEW_ENTRY_PRIOR_ENTRY_PRESERVED_PASS");

// A daily watch/unwatch round trip never mutates the official stable or its salary.
const watchedHorse=[...frozenBetaSlate(nextSlate).horses.values()].find(h=>h.id!==nextHorse.id&&!h.scratched&&!h.held);
const draftBefore=(await call("draft","GET",null,b)).body.draft;
const officialBefore=(await call("beta-entry","GET",null,b)).body.entry;
const watchPut=await call("draft","PUT",{date:nextSlate.date,revision:draftBefore.revision,selected:[nextHorse.id],watched:[watchedHorse.id]},b);
assert.equal(watchPut.status,200,JSON.stringify(watchPut.body));assert.deepEqual((await call("draft","GET",null,b)).body.draft.watched,[watchedHorse.id]);
const unwatchPut=await call("draft","PUT",{date:nextSlate.date,revision:watchPut.body.draft.revision,selected:[nextHorse.id],watched:[]},b);
assert.equal(unwatchPut.status,200,JSON.stringify(unwatchPut.body));assert.deepEqual((await call("draft","GET",null,b)).body.draft.watched,[]);
assert.deepEqual((await call("beta-entry","GET",null,b)).body.entry,officialBefore);
console.log("DAILY_WATCH_UNWATCH_PERSISTENCE_WITHOUT_ENTRY_MUTATION_PASS");
const follow=await call("horse-following","POST",{action:"follow",id:nextHorse.id},b);
assert.equal(follow.status,200,JSON.stringify(follow.body));assert.equal(follow.body.following[0].name,nextHorse.name);assert.equal(follow.body.unread,1);
assert.equal((await call("horse-following","GET",null,a2)).body.following.length,0);
assert.equal((await call("horse-following")).status,401);
assert.equal((await call("horse-inbox","POST",{action:"read-all"},b,"https://evil.example")).status,403);
await refreshHorseInbox(env,new URL(origin));await refreshHorseInbox(env,new URL(origin));
assert.equal((await call("horse-inbox","GET",null,b)).body.notices.length,1);
assert.equal((await call("horse-inbox","POST",{action:"read-all"},b)).body.unread,0);
assert.equal((await call("horse-following","POST",{action:"follow",id:nextHorse.id},b)).body.notices.length,1);
const laterSlate=structuredClone(nextSlate);laterSlate.date="2026-12-01";for(const r of laterSlate.races)r.post+=86400000;
Date.now=()=>Date.parse("2026-12-01T04:00:00-05:00");env.ASSETS.fetch=async()=>Response.json(laterSlate);
await refreshHorseInbox(env,new URL(origin));
const later=await call("horse-following","GET",null,b);assert.equal(later.body.following.length,1);assert.equal(later.body.notices.length,2);assert.equal(later.body.unread,1);
assert.equal((await call("horse-following","POST",{action:"unfollow",key:followKey(nextHorse.name)},b)).body.following.length,0);
assert.equal((await call("horse-following","POST",{action:"follow",id:"invalid"},b)).status,400);
assert.equal(followKey("Example (GB)"),"example (gb)");assert.notEqual(followKey("Example (GB)"),followKey("Example"));
assert.equal(db.prepare("SELECT COUNT(*) AS n FROM fantasy_beta_entries").get().n,3);
console.log("PERMANENT_FOLLOWING_INBOX_ROLLOVER_DEDUPLICATION_PRIVACY_PASS");

const logo="/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAAQABADASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDyiiiivVPPP//Z";
assert.equal(validStableName("Rail Birds Stable"),"Rail Birds Stable");assert.equal(validStableName("F U C K"),null);assert.equal(validStableName("https://example.com"),null);
assert.equal(validatedLogo(logo),logo);assert.equal(validatedLogo(btoa("<svg onload='alert(1)'/>")),null);
assert.equal((await call("stable-identity")).status,401);
assert.equal((await call("stable-identity","POST",{action:"name",name:"F U C K"},b)).status,400);
const submitName=await call("stable-identity","POST",{action:"name",name:"Rail Birds Stable"},b);assert.equal(submitName.status,200);assert.equal(submitName.body.identity.nameStatus,"approved");assert.equal(submitName.body.identity.stableName,"Rail Birds Stable");assert.equal(submitName.body.identity.pendingName,null);assert.equal((await call(publicPath)).body.profile.stableName,"Rail Birds Stable");
const submitLogo=await call("stable-identity","POST",{action:"logo",logo},b);assert.equal(submitLogo.status,200);assert.equal(submitLogo.body.identity.logoStatus,"pending");
assert.equal((await call(publicPath)).body.profile.stableLogoUrl,null);
assert.equal((await call(publicPath)).body.profile.stableName,"Rail Birds Stable");
assert.equal((await call("stable-identity","GET",null,a2)).body.identity.hasPendingLogo,false);
const review=async(field,decision,revision)=>moderateStableIdentity(new Request(origin+"/api/admin/fantasy-stable-identity",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({username:"Rail_Rye",field,decision,revision})}),STORE_DB);
assert.equal((await review("name","approve",submitName.body.identity.revision)).status,409);
const acceptedLogo=await review("logo","approve",submitLogo.body.identity.revision);assert.equal(acceptedLogo.status,200);
const publicBrand=(await call(publicPath)).body.profile;assert.equal(publicBrand.stableName,"Rail Birds Stable");assert.ok(publicBrand.stableLogoUrl);
const logoRequest=new URL(publicBrand.stableLogoUrl,origin);const served=await handleFantasyAccount(new Request(logoRequest),env,logoRequest);assert.equal(served.headers.get("Content-Type"),"image/jpeg");assert.equal(Buffer.from(await served.arrayBuffer()).toString("base64"),logo);
assert.equal((await call("stable-identity","POST",{action:"remove-logo"},b)).body.identity.stableLogoUrl,null);
assert.equal((await call(publicPath)).body.profile.stableLogoUrl,null);
assert.equal((await call("stable-identity","POST",{action:"reset-name"},b)).body.identity.stableName,defaultName);
assert.deepEqual((await call("beta-entry?date=2026-11-30","GET",null,b)).body.entry.roster,nextEntry.body.entry.roster);
console.log("MODERATED_STABLE_IDENTITY_PRIVATE_PENDING_APPROVED_PUBLIC_LOGO_AND_ROSTER_SAFETY_PASS");

const finalPublic=(await call(publicPath)).body.profile;assert.equal(finalPublic.stableId,stableId);assert.ok(!JSON.stringify(finalPublic).includes("Rail_Rye"));const ownProfile=(await call("profile","GET",null,b)).body.profile;assert.equal(ownProfile.stableId,stableId);assert.ok(!("username" in ownProfile));assert.equal((await call("stable-identity","POST",{action:"name",name:"Rail_Rye"},b)).status,400);assert.equal((await call("stable-logo?username=Rail_Rye")).status,404);console.log("PRIVATE_USERNAME_PUBLIC_STABLE_ID_BOUNDARY_PASS");

for(const bad of ["F U C K","Fukk Racing","Sh1t Stable","White Power","P0rn Racing","XXX Stable","Admin Racing"])assert.equal(validStableName(bad),null,bad);
for(const good of ["Bluegrass Stable","Cocktail Racing","Grape Vine Stable","Stretch Drive","Rail & Rye Racing"])assert.equal(validStableName(good),good);
const ownId=(await call("me","GET",null,b)).body.account.id;db.prepare("UPDATE fantasy_stable_identity SET pending_name=?,name_status='pending' WHERE account_id=?").run("Morning Glory Stable",ownId);assert.equal((await call("stable-identity","GET",null,b)).body.identity.stableName,"Morning Glory Stable");db.prepare("UPDATE fantasy_stable_identity SET pending_name=?,name_status='pending' WHERE account_id=?").run("F U C K",ownId);const rejected=(await call("stable-identity","GET",null,b)).body.identity;assert.equal(rejected.stableName,"Morning Glory Stable");assert.equal(rejected.nameStatus,"rejected");console.log("AUTOMATIC_STABLE_NAME_SCREENING_AND_LEGACY_PENDING_MIGRATION_PASS");

// The personal archive reads only the authenticated owner's previous saved entries.
const previousAsset=env.ASSETS.fetch;env.ASSETS.fetch=async req=>{const path=new URL(req.url).pathname;const dateMatch=path.match(/2026-11-(29|30)/);if(!dateMatch)return new Response(null,{status:404});const day="2026-11-"+dateMatch[1];return Response.json(path.includes("/results-")?{schemaVersion:1,date:day,races:[]}:day==="2026-11-29"?real:nextSlate);};
assert.equal((await call("stable-history")).status,401);
const archived=await call("stable-history","GET",null,b);assert.equal(archived.status,200,JSON.stringify(archived.body));assert.deepEqual(archived.body.dates.map(d=>d.date),["2026-11-30","2026-11-29"]);
const historyPath="stable-history?historyDate=2026-11-29";const saved=await call(historyPath,"GET",null,b);assert.equal(saved.status,200,JSON.stringify(saved.body));assert.deepEqual(saved.body.stable.horses.map(h=>[h.id,h.salary]),oldEntry.roster.map(h=>[h.id,h.salary]));assert.equal(saved.body.stable.revision,oldEntry.revision);assert.equal(saved.body.stable.earnedCents,null);assert.equal(saved.body.stable.scored,0);assert.ok(saved.body.stable.horses.every(h=>h.ml&&h.purse>0));assert.ok(!("username" in saved.body.stable));
const opponentArchive=await call(historyPath,"GET",null,a2);assert.ok(opponentArchive.status===404||JSON.stringify(opponentArchive.body.stable.horses.map(h=>h.id))!==JSON.stringify(saved.body.stable.horses.map(h=>h.id)));
assert.equal((await call(historyPath,"POST",{},b)).status,405);
assert.equal((await call("stable-history?historyDate=2026-12-01","GET",null,b)).status,400);
assert.deepEqual((await call("beta-entry?date=2026-11-29","GET",null,b)).body.entry.roster,oldEntry.roster);env.ASSETS.fetch=previousAsset;
console.log("PRIVATE_PAST_STABLE_ARCHIVE_FROZEN_ROSTER_AND_PENDING_RESULTS_PASS");

// Multi-format beta gate and complete namespace isolation from legacy Master.
const masterBefore=(await call("beta-entry?date=2026-11-30","GET",null,b)).body.entry;
assert.equal((await call("format-entry?format=sprint&date=2026-11-30","GET",null,b)).status,404);
env.FANTASY_MULTI_FORMAT="true";Date.now=()=>Date.parse("2026-11-29T20:45:00-05:00");
const originalFetch=env.ASSETS.fetch;env.ASSETS.fetch=async req=>Response.json(new URL(req.url).pathname.includes("/results-")?{schemaVersion:1,date:nextSlate.date,races:[]}:nextSlate);
const {formatPrice,FORMATS}=await import("./src/fantasy-formats.js");const sprint=formatPrice(nextSlate,FORMATS.sprint),classic=formatPrice(nextSlate,FORMATS.classic),master=formatPrice(nextSlate,FORMATS.master);
assert.ok(sprint.feasible&&classic.feasible&&master.feasible);assert.equal(master.ratio,frozenBetaSlate(nextSlate).ratio);assert.ok(Math.abs(sprint.ratio*3-master.ratio)<1e-9);assert.ok(Math.abs(classic.ratio*1.5-master.ratio)<1e-9);
const choices=[...sprint.horses.values()].filter(h=>!h.scratched&&!h.held&&h.post>Date.now()).sort((a,b)=>a.salary-b.salary);const ids=choices.slice(0,5).map(h=>h.id);
for(const format of ["sprint","classic"]){const path="format-entry?format="+format+"&date=2026-11-30";assert.equal((await call(path,"GET",null,b)).body.entry.revision,0);const saved=await call(path,"PUT",{date:nextSlate.date,format,revision:0,selected:ids},b);assert.equal(saved.status,200,JSON.stringify(saved.body));assert.deepEqual(saved.body.entry.roster.map(h=>h.salary),ids.map(id=>(format==="sprint"?sprint:classic).horses.get(id).salary));assert.equal((await call(path,"PUT",{date:nextSlate.date,format,revision:0,selected:ids},b)).status,409);const draftPath="format-draft?format="+format+"&date=2026-11-30";assert.equal((await call(draftPath,"PUT",{date:nextSlate.date,format,revision:0,selected:ids,watched:[]},b)).status,200);assert.equal((await call(path,"GET",null,a2)).body.entry.roster.length,0);const board=await call("format-board?format="+format+"&date=2026-11-30","GET",null,a2);assert.equal(board.status,200,JSON.stringify(board.body));assert.equal(board.body.entries[0].visible.length,0);assert.ok(!("username" in board.body.entries[0]));}
assert.equal((await call("format-entry?format=sprint&date=2026-11-30","PUT",{date:nextSlate.date,format:"sprint",revision:1,selected:choices.slice(0,6).map(h=>h.id)},b)).status,400);
assert.equal((await call("format-entry?format=sprint&date=2026-11-30","PUT",{date:nextSlate.date,format:"classic",revision:1,selected:ids},b)).status,400);
assert.deepEqual((await call("beta-entry?date=2026-11-30","GET",null,b)).body.entry.roster,masterBefore.roster);
Date.now=()=>Date.parse("2026-12-01T04:00:00-05:00");assert.equal((await call("format-entry?format=sprint&date=2026-11-30","PUT",{date:nextSlate.date,format:"sprint",revision:1,selected:[]},b)).status,409);
const oldSprint=await call("format-history?format=sprint&historyDate=2026-11-30","GET",null,b);assert.equal(oldSprint.status,200,JSON.stringify(oldSprint.body));assert.equal(oldSprint.body.stable.slots,5);assert.deepEqual(oldSprint.body.stable.horses.map(h=>h.id),ids);assert.equal((await call("format-history?format=sprint&historyDate=2026-11-30","GET",null,a2)).status,404);
assert.equal((await call("format-profile?format=sprint","GET",null,b)).body.profile.format,"sprint");assert.equal((await call("format-entry?format=sprint")).status,401);env.ASSETS.fetch=originalFetch;delete env.FANTASY_MULTI_FORMAT;
console.log("SPRINT_CLASSIC_MASTER_PRICE_ENTRY_DRAFT_BOARD_ARCHIVE_ISOLATION_PASS");
