import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import fs from "node:fs";
import {FORMATS,formatPrice,ensureFormatSchema,handleFormatAccount,settleFormat,formatBoardRows} from "./src/fantasy-formats.js";
import {frozenBetaSlate} from "./src/fantasy-beta-slate.js";
import {contestClose} from "./src/fantasy-calendar.js";
const db=new DatabaseSync(":memory:");
const STORE_DB={prepare(sql){let vals=[];return {bind(...v){vals=v;return this},async first(){return db.prepare(sql).get(...vals)||null},async run(){return db.prepare(sql).run(...vals)},async all(){return {results:db.prepare(sql).all(...vals)}}}}};
db.exec("CREATE TABLE fantasy_accounts(id TEXT PRIMARY KEY,username TEXT);INSERT INTO fantasy_accounts VALUES ('test','Test_Stable');");
await ensureFormatSchema(STORE_DB);
const slate=JSON.parse(fs.readFileSync("public/fantasy/slate-2026-11-29.json","utf8")),date=slate.date,close=contestClose(date);
const races=slate.races.map(r=>({track:r.track,race:r.num,status:"official",revision:1,sourceSha256:"a".repeat(64),sourceRef:"synthetic-fixture",currency:r.currency,fxUsdPerCad:r.currency==="CAD"?.72:undefined,distributedCents:100000,runners:r.horses.map((h,i)=>({program:h.program,name:h.name,status:"finished",finish:i+1,earningsCents:i===0?100000:0}))}));
let feed={schemaVersion:1,date,races:races.slice(0,1)};
const env={STORE_DB,FANTASY_MULTI_FORMAT:"true",ASSETS:{fetch:async req=>Response.json(new URL(req.url).pathname.includes("/results-")?feed:slate)}},url=new URL("https://example.test");
const digest=async s=>Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(s))),b=>b.toString(16).padStart(2,"0")).join("");
for(const f of [FORMATS.sprint,FORMATS.classic]){
 const priced=formatPrice(slate,f),id=[...priced.horses.keys()][0],h=priced.horses.get(id),hash=await digest(JSON.stringify([f.id,f.slots,f.cap,"V0.3-size-1",[...priced.horses.values()].map(h=>[h.id,h.name,h.post,h.salary])]));
 const roster=[h];db.prepare("INSERT INTO fantasy_format_entries VALUES(?,?,?,?,?,?,?,?,?)").run("test",date,f.id,JSON.stringify(roster),hash,1,0,0,"[]");
 assert.equal((await settleFormat(env,url,date,f,close-1)).status,"not_ready");
 assert.equal((await settleFormat(env,url,date,f,close)).status,"awaiting_complete_results");
}
feed={...feed,races};
for(const f of [FORMATS.sprint,FORMATS.classic]){
 assert.equal((await settleFormat(env,url,date,f,close)).status,"settled");
 assert.equal((await settleFormat(env,url,date,f,close+1)).status,"already_settled");
 const snap=JSON.parse(db.prepare("SELECT snapshot_json FROM fantasy_format_settlements WHERE format_id=?").get(f.id).snapshot_json);
 assert.equal(snap.slots,f.slots);assert.equal(snap.entries.length,1);assert.ok(snap.benchmarkCents>0);
}
const first=races[0];feed={...feed,races:races.map(r=>r===first?{...r,revision:2}:r)};
assert.equal((await settleFormat(env,url,date,FORMATS.sprint,close+1000,true)).revision,2);
assert.equal(db.prepare("SELECT COUNT(*) AS n FROM fantasy_format_settlements WHERE format_id='classic'").get().n,1);
assert.equal(db.prepare("SELECT COUNT(*) AS n FROM fantasy_format_settlements WHERE format_id='sprint'").get().n,2);
console.log("FORMAT_SETTLEMENT_COMPLETE_RESULTS_IDEMPOTENCE_CORRECTION_ISOLATION_PASS");
// Published dates only, no historical performance claim. Full-size roster budget feasibility and top-price concentration.
for(const day of ["2026-11-29","2026-11-30"]){const s=JSON.parse(fs.readFileSync("public/fantasy/slate-"+day+".json","utf8"));for(const f of Object.values(FORMATS)){const p=formatPrice(s,f),costs=[...p.horses.values()].filter(h=>!h.scratched&&!h.held).map(h=>h.salary).sort((a,b)=>b-a),affordable=costs.filter(x=>x<=f.cap);assert.ok(p.feasible);if(f.id!=='master')assert.equal(costs.length,affordable.length);const revised=structuredClone(s);revised.manualRaceChanges={[revised.races[0].track+'-'+revised.races[0].num]:{scratches:[revised.races[0].horses[0]]}};assert.deepEqual([...formatPrice(revised,f).horses.values()].map(h=>h.salary),[...p.horses.values()].map(h=>h.salary));console.log(JSON.stringify({day,format:f.id,horses:costs.length,unaffordable:costs.length-affordable.length,maxSalary:costs[0],medianSalary:costs[Math.floor(costs.length/2)],topFive:costs.slice(0,5).reduce((a,b)=>a+b,0),cheapestFullStable:costs.slice(-f.slots).reduce((a,b)=>a+b,0)}));}}

// V0.4 track payout schedule must never rewrite prior frozen salary receipts.
const {chartPurseProfile}=await import("./src/fantasy-purse-profiles.js");
assert.equal(chartPurseProfile("Parx Racing").races,474);assert.equal(chartPurseProfile("Woodbine").races,662);assert.equal(chartPurseProfile("Zia Park"),null);
const priorSlate=JSON.parse(fs.readFileSync("public/fantasy/slate-2026-11-30.json","utf8"));
const future=structuredClone(priorSlate);future.date="2026-12-01";future.sourceManifest.pricingVersion="V0.4";for(const r of future.races)r.post+=86400000;
const baseline=structuredClone(future);baseline.sourceManifest.pricingVersion="V0.3";
for(const f of Object.values(FORMATS)){const prior=formatPrice(priorSlate,f),old=formatPrice(baseline,f),next=formatPrice(future,f);assert.deepEqual([...prior.horses.values()].map(h=>h.salary),[...old.horses.values()].map(h=>h.salary));assert.ok(next.feasible);assert.ok([...next.horses.values()].every(h=>Number.isInteger(h.salary)&&h.salary>=100));assert.ok([...next.horses].some(([id,h])=>h.salary!==old.horses.get(id).salary));}
const invalid=structuredClone(priorSlate);invalid.sourceManifest.pricingVersion="V0.4";assert.throws(()=>frozenBetaSlate(invalid));
console.log("EQUIBASE_PAYOUT_V04_FUTURE_ONLY_MASTER_CLASSIC_SPRINT_PASS");
