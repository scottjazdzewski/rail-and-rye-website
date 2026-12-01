import assert from "node:assert/strict";
import fs from "node:fs";
import {validateResults} from "./src/fantasy-results.js";
import {buildSettlement,careerAggregate,buildCareerProfile} from "./src/fantasy-settlement.js";
const read=(kind,date)=>JSON.parse(fs.readFileSync(`public/fantasy/${kind}-${date}.json`,"utf8"));
const date="2026-11-30",at=Date.parse("2026-12-01T07:28:00-05:00"),feed=read("results",date),slate=read("slate",date),v=validateResults(feed,slate,at);
assert.equal(v.officialRaces,35);assert.equal(v.results.size,282);assert.equal(v.held.length,0);
const prior=validateResults(read("results","2026-11-29"),read("slate","2026-11-29"),at);assert.equal(prior.officialRaces,76);assert.equal(prior.results.size,697);assert.equal(prior.held.length,0);
const c=feed.races.find(r=>r.status==="canceled");assert.equal(feed.races.filter(r=>r.status==="canceled").length,3);
for(const bad of [{...c,cancellationReason:""},{...c,distributedCents:1},{...c,runners:c.runners.slice(1)},{...c,runners:c.runners.map((h,i)=>i===0?{...h,finish:1}:h)},{...c,runners:c.runners.map((h,i)=>i===0?{...h,status:"scratched"}:h)},{...c,status:"official"}]){const z=validateResults({schemaVersion:1,date,races:[bad]},slate,at);assert.equal(z.held.length,1);assert.equal(z.results.size,0);}
const race=feed.races.find(r=>r.status==="official"),w=race.runners.find(h=>h.finish===1),h=c.runners[0];const roster=[{id:`${race.track}-${race.race}-${w.program}`,salary:1000,name:w.name},{id:`${c.track}-${c.race}-${h.program}`,salary:5000,name:h.name}];const e=buildSettlement([{account_id:"test",username:"Test",revision:1,roster_json:JSON.stringify(roster),history_json:"[]"}],v.results,1)[0];assert.equal(e.chargedSalary,1000);assert.equal(e.rostered,2);assert.equal(e.winners,1);assert.equal(e.earnedCents,w.earningsCents);const snap={date,competition:"beta",revision:1,entries:[e]};assert.equal(careerAggregate([snap],"career",date)[0].starters,1);assert.equal(buildCareerProfile([snap],"test","Test").starters,1);
console.log("CANCELLATION_POLICY_FULL_DAY_VALIDATION_AND_SALARY_STARTER_REGRESSION_PASS");
