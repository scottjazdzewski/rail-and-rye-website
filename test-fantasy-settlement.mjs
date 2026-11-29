import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import fs from "node:fs";
import {settleBeta,readBetaCareer,BETA_CLOSE,readCareerProfile,buildCareerProfile,careerAggregate} from "./src/fantasy-settlement.js";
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
assert.equal((await settleBeta(env,url,BETA_CLOSE)).status,"settled");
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
assert.equal(careerAggregate(snapshots,"week","2026-11-30")[0].days,1);
assert.equal(careerAggregate(snapshots,"month","2026-12-01")[0].days,1);
console.log("HISTORICAL_WEEK_MONTH_YEAR_ALL_TIME_BOUNDARIES_PASS");
