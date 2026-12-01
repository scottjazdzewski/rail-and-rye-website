import {buildTrophyCase} from "./src/fantasy-trophies.js";
import {bestLegalEarnings,performanceRating} from "./src/fantasy-performance.js";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import fs from "node:fs";
import {settleBeta,readBetaCareer,BETA_CLOSE,readCareerProfile,buildCareerProfile,careerAggregate,settleRecentContests} from "./src/fantasy-settlement.js";
import {frozenBetaSlate} from "./src/fantasy-beta-slate.js";
const db=new DatabaseSync(":memory:");
const STORE_DB={prepare(sql){let vals=[];return {bind(...v){vals=v;return this},async first(){return db.prepare(sql).get(...vals)||null},async run(){return db.prepare(sql).run(...vals)},async all(){return {results:db.prepare(sql).all(...vals)}}}}};
db.exec("CREATE TABLE fantasy_accounts (id TEXT,username TEXT); CREATE TABLE fantasy_beta_entries (account_id TEXT,race_date TEXT,roster_json TEXT,revision INTEGER,history_json TEXT); INSERT INTO fantasy_accounts VALUES ('test','Test Stable');");
const slate=JSON.parse(fs.readFileSync("public/fantasy/slate-2026-11-29.json","utf8")),date=slate.date;
const horse=frozenBetaSlate(slate).horses.get("Belmont Park-1-2");
db.prepare("INSERT INTO fantasy_beta_entries VALUES (?,?,?,?,?)").run("test",date,JSON.stringify([horse]),1,JSON.stringify([{lateException:[horse.id]}]));
// Synthetic complete-field ledger for exercising settlement only; never published.
const races=slate.races.map(r=>({track:r.track,race:r.num,status:"official",revision:1,sourceSha256:"a".repeat(64),sourceRef:"synthetic-fixture",currency:r.currency,fxUsdPerCad:r.currency==="CAD"?.72:undefined,distributedCents:100000,runners:r.horses.map((h,i)=>({program:h.program,name:h.name,status:"finished",finish:i+1,earningsCents:i===0?100000:0}))}));
let feed={schemaVersion:1,date,races:races.slice(0,1)};
const env={STORE_DB,ASSETS:{fetch:async req=>Response.json(new URL(req.url).pathname.includes("/results-")?feed:slate)}};
const url=new URL("https://example.test");
assert.equal((await settleBeta(env,url,BETA_CLOSE-1)).status,"contest_open");
assert.equal((await settleBeta(env,url,BETA_CLOSE)).status,"awaiting_complete_results");
assert.equal((await readBetaCareer(STORE_DB,"year")).length,0);
feed={...feed,races};
assert.equal((await settleRecentContests(env,url,BETA_CLOSE,1))[0].status,"settled");
assert.equal((await settleBeta(env,url,BETA_CLOSE+1)).status,"already_settled");
let career=await readBetaCareer(STORE_DB,"year");assert.equal(career.length,1);assert.equal(career[0].days,1);assert.equal(career[0].lateTestDays,1);assert.equal(career[0].earnedCents,0);
const first=races.find(r=>r.track==="Belmont Park"&&r.race===1);
feed={...feed,races:races.map(r=>r===first?{...r,revision:2,runners:r.runners.map(h=>({...h,earningsCents:h.program==="2"?100000:0,finish:h.program==="2"?1:h.program==="1"?2:h.finish}))}:r)};
assert.equal((await settleBeta(env,url,BETA_CLOSE+1000,true)).revision,2);
career=await readBetaCareer(STORE_DB,"year");assert.equal(career[0].days,1);assert.equal(career[0].earnedCents,100000);assert.equal(career[0].winners,1);
assert.equal(db.prepare("SELECT COUNT(*) AS n FROM fantasy_settlements").get().n,2);
console.log("BETA_SETTLEMENT_FULL_DAY_IDEMPOTENCE_CORRECTION_CAREER_PASS");

const profile=await readCareerProfile(STORE_DB,"Test Stable");assert.equal(profile.days,1);assert.equal(profile.earnedCents,100000);assert.equal(profile.starters,1);assert.equal(profile.winners,1);assert.equal(profile.horseWinRate,100);assert.equal(profile.history[0].revision,2);assert.equal(profile.history[0].horses[0].name,"Cassiar");assert.equal(profile.lateTestDays,1);assert.equal(profile.bestDay.earnedCents,100000);assert.ok(!("accountId" in profile));assert.ok(!("email" in profile));
const empty=buildCareerProfile([],"new","New Stable");assert.equal(empty.days,0);assert.equal(empty.horseWinRate,null);assert.equal(empty.avgDailyCents,null);assert.equal(empty.bestDay,null);
console.log("CAREER_PROFILE_LATEST_REVISION_AND_PRIVACY_PASS");

const example={accountId:"test",username:"Test Stable",earnedCents:10000,chargedSalary:1000,rostered:1,winners:1,rank:1,lateException:false,salaryEfficiency:100,fullCapEfficiency:1};
const dates=["2025-12-31","2026-10-31","2026-11-22","2026-11-23","2026-11-29","2026-11-30","2026-12-01"];
const snapshots=dates.map(date=>({date,entries:[example]}));
for(const [period,days] of [["week",2],["month",3],["year",4],["career",5]]){const result=careerAggregate(snapshots,period,"2026-11-29");assert.equal(result[0].days,days);assert.equal(result[0].earnedCents,days*10000);}
assert.equal(careerAggregate(snapshots,"week","2026-11-30")[0].days,2);
assert.equal(careerAggregate(snapshots,"month","2026-12-01")[0].days,1);
console.log("HISTORICAL_WEEK_MONTH_YEAR_ALL_TIME_BOUNDARIES_PASS");

const prices=new Map([["A",{salary:60000}],["B",{salary:50000}],["C",{salary:50000}],["D",{salary:100}],["E",{salary:100}]]);
const outcomes=new Map([["A",{status:"finished",usdCents:90000}],["B",{status:"finished",usdCents:80000}],["C",{status:"finished",usdCents:80000}],["D",{status:"scratched",usdCents:0}],["E",{status:"finished",usdCents:100}]]);
assert.equal(bestLegalEarnings(prices,outcomes),160000);
assert.equal(bestLegalEarnings(prices,outcomes,100000,1),90000);
assert.equal(bestLegalEarnings(prices,new Map()),null);
assert.equal(performanceRating(80000,160000),50);
assert.equal(performanceRating(160000,160000),100);
assert.equal(performanceRating(0,160000),0);
assert.equal(performanceRating(200000,160000),null);
assert.equal(performanceRating(0,0),null);
assert.equal(profile.ratedDays,1);
assert.ok(profile.history[0].performanceBenchmarkCents>0);
assert.equal(profile.avgPerformanceRating,100*profile.earnedCents/profile.history[0].performanceBenchmarkCents);
assert.equal(profile.bestPerformanceRating.date,date);
assert.equal(empty.ratedDays,0);
assert.equal(empty.avgPerformanceRating,null);
// Exhaustive subset parity for a small fixture, including same-race legal choices.
for(let cap=100;cap<=1000;cap+=100)for(let slots=1;slots<=4;slots++){
 const h=new Map(Array.from({length:8},(_,i)=>[String(i),{salary:(i%4+1)*100}]));
 const r=new Map(Array.from({length:8},(_,i)=>[String(i),{status:"finished",usdCents:(i*7+3)%19*100}]));
 let best=0;for(let mask=0;mask<256;mask++){let cost=0,n=0,earn=0;for(let i=0;i<8;i++)if(mask&(1<<i)){cost+=h.get(String(i)).salary;n++;earn+=r.get(String(i)).usdCents;}if(cost<=cap&&n<=slots)best=Math.max(best,earn);}
 assert.equal(bestLegalEarnings(h,r,cap,slots),best);
}
console.log("DPR_EXACT_CAP_AND_SLOT_BENCHMARK_CORRECTION_AND_CAREER_PASS");

const updatedCareer=await readBetaCareer(STORE_DB,"year");assert.equal(updatedCareer[0].starters,1);assert.equal(updatedCareer[0].horseWinRate,100);assert.equal(updatedCareer[0].ratedDays,1);assert.equal(updatedCareer[0].avgPerformanceRating,profile.avgPerformanceRating);
console.log("CUMULATIVE_LEADERBOARD_STARTER_WIN_RATE_AND_DPR_PASS");

const early=buildTrophyCase({winners:14,earnedCents:70000000,history:[{date:"2026-11-29",winners:7},{date:"2026-11-30",winners:7}]},[],"test","2026-12-01");
assert.equal(early.earnedCount,0);assert.equal(early.winnerCircle,true);
const high=buildTrophyCase({winners:1000,earnedCents:10000000000,history:[{date:"2026-11-29",winners:15}]},[],"test","2026-12-01");
assert.equal(high.earnedCount,3);assert.equal(high.categories[0].tier,"Diamond");
const streak=buildTrophyCase({history:[5,5,4,5,5].map((w,i)=>({date:"2026-12-0"+(i+1),winners:w}))},[],"test","2026-12-08");assert.equal(streak.categories[2].value,2);
const titleFixtures=[1,2,3].map(n=>({date:"2026-12-0"+n,competition:"beta",revision:1,entries:Array.from({length:10},(_,i)=>({accountId:String(i),rostered:15,earnedCents:i===0?10000:5000,lateException:false}))}));
assert.equal(buildTrophyCase({},titleFixtures,"0","2026-12-07").championships[0].count,1);
assert.equal(buildTrophyCase({},titleFixtures,"0","2026-12-06").championships[0].count,0);
assert.equal(buildTrophyCase({},titleFixtures,"0","2026-12-07",["2026-12-04"]).championships[0].count,0);
assert.equal(buildTrophyCase({},titleFixtures.map(s=>({...s,entries:s.entries.slice(0,9)})),"0","2026-12-07").championships[0].count,0);
assert.equal(buildTrophyCase({},titleFixtures.map(s=>({...s,entries:s.entries.map(e=>e.accountId==="0"?{...e,lateException:true}:e)})),"0","2026-12-07").championships[0].count,0);

assert.equal(profile.trophyCase.earnedCount,0);
console.log("TROPHY_V2_PASS");
