import assert from "node:assert/strict";
import fs from "node:fs";
import {contestDate,activeContestDate,EARLY_BETA_OPEN,contestClose,requestContestDate,validStage,easternPostTime} from "./src/fantasy-calendar.js";
import {frozenBetaSlate,fantasyPreviewResponse,dec1PricingCorrection,matchesCorrectionRoster} from "./src/fantasy-beta-slate.js";
const at=s=>Date.parse(s);
assert.equal(contestDate(at("2026-11-30T07:59:59Z")),"2026-11-29");
assert.equal(contestDate(at("2026-11-30T08:00:00Z")),"2026-11-30");
assert.equal(contestClose("2026-11-29"),at("2026-11-30T08:00:00Z"));
assert.equal(contestClose("2027-03-13"),at("2027-03-14T07:00:00Z"));
assert.equal(contestClose("2027-11-06"),at("2027-11-07T08:00:00Z"));
assert.equal(requestContestDate(new URL("https://test/?date=2026-11-30"),EARLY_BETA_OPEN-1),null);
assert.equal(activeContestDate(EARLY_BETA_OPEN-1),"2026-11-29");
assert.equal(activeContestDate(EARLY_BETA_OPEN),"2026-11-30");
assert.equal(requestContestDate(new URL("https://test"),EARLY_BETA_OPEN),"2026-11-30");
assert.equal(requestContestDate(new URL("https://test/?date=2026-11-29"),EARLY_BETA_OPEN),"2026-11-29");
assert.equal(contestDate(EARLY_BETA_OPEN),"2026-11-29");
assert.equal(activeContestDate(at("2026-12-01T07:59:59Z")),"2026-11-30");
assert.equal(activeContestDate(at("2026-12-01T08:00:00Z")),"2026-12-01");
assert.equal(requestContestDate(new URL("https://test/?date=2026-11-29"),at("2026-11-30T08:00:00Z")),"2026-11-29");
const old=JSON.parse(fs.readFileSync("public/fantasy/slate-2026-11-29.json","utf8"));
const p=frozenBetaSlate(old);assert.equal(p.horses.size,697);assert.equal(p.horses.get("Belmont Park-1-2").salary,12000);
assert.equal(p.horses.get("Churchill Downs-11-4").salary,23500);
const next={date:"2026-11-30",complete:true,sourceManifest:{expectedRaces:1,expectedHorses:2,tracks:[{track:"Test",races:1}],sourceSha256:"a".repeat(64),pricingVersion:"V0.3"},races:[{track:"Test",num:1,post:at("2026-11-30T18:00:00Z"),currency:"USD",purse:10000,horses:[{program:"1",name:"A",ml:"2-1"},{program:"2",name:"B",ml:"3-1"}]}]};
assert.ok(validStage(next,next.date));assert.equal(frozenBetaSlate(next).horses.size,2);
assert.equal(validStage({...next,sourceManifest:{...next.sourceManifest,expectedRaces:2}},next.date),false);
assert.equal(validStage({...next,races:[{...next.races[0],currency:"CAD"}]},next.date),false);
const missing=await fantasyPreviewResponse({ASSETS:{fetch:async()=>new Response("",{status:404})}},new URL("https://test"),next.date);
assert.equal((await missing.json()).status,"awaiting_stage");
const staged=await fantasyPreviewResponse({ASSETS:{fetch:async()=>Response.json(next)},CARDS_BUCKET:{list:async()=>({objects:[]})}},new URL("https://test"),next.date);
const d=await staged.json();assert.ok(d.complete);assert.equal(frozenBetaSlate(d).horses.size,2);assert.ok(d.pricing.salaries["Test-1-1"]>0);
console.log("FANTASY_3AM_DST_DATE_ISOLATION_COMPLETE_STAGE_AND_SALARY_PASS");

const nov30=JSON.parse(fs.readFileSync("public/fantasy/slate-2026-11-30.json","utf8"));
assert.ok(validStage(nov30,nov30.date));
assert.equal(nov30.sourceManifest.sourceSha256,"60021a9621fda24a748802c16cad0d55f75070e3d0d5eb0a4edb68ee669050a1");
assert.equal(nov30.races.length,35);
assert.equal(nov30.races.reduce((sum,r)=>sum+r.horses.length,0),282);
assert.equal(nov30.races.reduce((sum,r)=>sum+r.purse,0),932100);
let fingerprint=2166136261;
for(const r of nov30.races)for(const h of r.horses){
 const row=[r.track,r.num,r.time,h.program,h.name,h.ml].join("|")+"\n";
 for(let i=0;i<row.length;i++)fingerprint=Math.imul(fingerprint^row.charCodeAt(i),16777619)>>>0;
}
assert.equal(fingerprint.toString(16),"e4c2019e");
const np=frozenBetaSlate(nov30);assert.equal(np.horses.size,282);
assert.ok(Math.abs(np.ratio-0.892436170212766)<1e-12);
const prices=[...np.horses.values()].map(h=>h.salary);
assert.equal(Math.min(...prices),300);assert.equal(Math.max(...prices),16800);
const noCards=await fantasyPreviewResponse({ASSETS:{fetch:async()=>Response.json(nov30)},CARDS_BUCKET:{list:async()=>({objects:[]})}},new URL("https://test"),nov30.date);
const preview=await noCards.json();assert.equal(preview.complete,true);assert.equal(preview.races.length,35);assert.equal(Object.keys(preview.pricing.salaries).length,282);
assert.equal(Object.keys(preview.raceMetadata).length,0);
console.log("NOV30_FANTASY_STAGE_PASS_WITHOUT_OTHER_PRODUCTS");

const dec1=JSON.parse(fs.readFileSync("public/fantasy/slate-2026-12-01.json","utf8"));
assert.ok(validStage(dec1,dec1.date));
const {before,after}=dec1PricingCorrection(dec1);
assert.equal(before.horses.size,249);assert.equal(after.horses.size,303);
assert.equal(dec1.races.length,41);assert.equal(dec1.races.reduce((s,r)=>s+r.purse,0),968100);
assert.equal([...before.horses].filter(([id,h])=>h.salary!==after.horses.get(id).salary).length,4);
for(const id of ["Parx Racing-4-1","Parx Racing-4-6","Parx Racing-6-5","Zia Park-8-7"])assert.equal(after.horses.get(id).salary,before.horses.get(id).salary+100);
assert.ok(matchesCorrectionRoster([before.horses.get("Parx Racing-4-1")],before));assert.ok(!matchesCorrectionRoster([before.horses.get("Parx Racing-4-1")],after));
assert.equal(dec1PricingCorrection(nov30),null);
console.log("DEC1_SOURCE_CORRECTION_FULL_REPRICE_AND_LEGACY_LEDGER_PASS");

// Eastern post display follows the absolute entry-lock instant, including DST.
assert.equal(easternPostTime(Date.parse("2026-12-02T13:27:00-07:00")),"3:27 PM");
assert.equal(easternPostTime(Date.parse("2027-07-01T13:27:00-07:00")),"4:27 PM");
assert.equal(easternPostTime(Date.parse("2026-12-02T18:30:00-06:00")),"7:30 PM");
const etStage=JSON.parse(fs.readFileSync("public/fantasy/slate-2026-12-02.json","utf8"));
assert.ok(validStage(etStage,etStage.date));
assert.ok(etStage.races.every(r=>r.time===easternPostTime(r.post)));
assert.equal(validStage({...etStage,races:etStage.races.map((r,i)=>i===0?{...r,time:"1:00 AM"}:r)},etStage.date),false);
console.log("FANTASY_EASTERN_POST_TIME_LOCK_ALIGNMENT_PASS");

const tampaConnections=JSON.parse(fs.readFileSync("public/fantasy/slate-2026-12-02.json","utf8")).races.filter(r=>r.track==="Tampa Bay").flatMap(r=>r.horses);
assert.equal(tampaConnections.length,69);assert.ok(tampaConnections.every(h=>h.jockey&&h.trainer));
console.log("TAMPA_BAY_SOURCE_CONNECTIONS_COMPLETE_PASS");

const supplement=JSON.parse(fs.readFileSync("public/fantasy/slate-2026-12-02.json","utf8"));
const {dec2SlateAddition}=await import("./src/fantasy-beta-slate.js");
const added=dec2SlateAddition(supplement);assert.ok(added);assert.equal(added.before.horses.size,570);assert.equal(added.after.horses.size,633);assert.equal(added.before.ratio,added.after.ratio);assert.ok([...added.before.horses].every(([id,h])=>h.salary===added.after.horses.get(id).salary&&h.post===added.after.horses.get(id).post));assert.ok(added.after.horses.get("Mahoning Valley-6-1").scratched);
console.log("DEC2_MAHONING_SUPPLEMENT_FROZEN_EXISTING_SALARIES_PASS");
