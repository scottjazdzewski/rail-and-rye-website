/* Headless browser QA only: synthetic source fixtures never leave CI or reach customer endpoints. */
import assert from "node:assert/strict";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import {chromium} from "playwright";
import {getPickTicketsPrivateDemo} from "./src/pick-tickets-demo.js";
import {getPickTicketsIntake} from "./src/pick-tickets-intake.js";
import {getNov23ScratchLedger,officialScratchSequenceCount} from "./src/pick-tickets-scratch-1123.js";
import {PICK_MENU_1123} from "./src/pick-tickets-auto.js";

const fixture=getPickTicketsPrivateDemo();
assert.equal(fixture.cards.length,5,"five QA track fixtures are present");
const synthetic={cards:fixture.cards.map(x=>({...x,card:{
 ...x.card,status:"initial_current",is_demo:false,revision:1,
 source_receipt:{reference:"CI-SYNTHETIC-NOT-A-RACING-SELECTION",sha256:"a".repeat(64)}
}})),demo:false};
 // Regression fixture for a scratch-day source receipt carrying old wording.
 for(const entry of synthetic.cards)for(const sequence of entry.card.sequences){
  sequence.upload_change={selections_changed:true,cost_changed:true,hit_changed:true,
   previous_ticket:{
    combinations:sequence.tickets[0].combinations,
    cost_cents:sequence.tickets[0].total_cents,
    hit_rate:sequence.tickets[0].hit_rate_display,
    legs:sequence.tickets[0].legs.map(x=>({
     race_number:x.race_number,programs:[...x.programs]
    }))
   }
  };
  sequence.review_meta={
   method:"V3.3-TRI-ONLY-SINGLE-RECTANGLE-COVER50",
   soft_cost_scale_dollars:30,minimum_leg_coverage:.5,
   selected_leg_coverage:sequence.tickets[0].legs.map((_,i)=>.62+i*.04),
   marginal_opportunity_cost:[{
    race_number:sequence.tickets[0].legs[0].race_number,
    program:sequence.tickets[0].legs[0].programs[0],
    status:"ADDITIONAL_COVERAGE",additional_cost_cents:100,
    additional_sequence_hit_probability:.004
   }]
  };
 }
 // Native source terminology must never leak into plain sequence labels.
 const nativeAlias=synthetic.cards[0].card.sequences[0];
 nativeAlias.name="Bet 3";
 nativeAlias.leg_races=nativeAlias.tickets[0].legs.map(l=>l.race_number);
 synthetic.cards[0].card.source_receipt.reference="CI-RIDER_CHANGES_PENDING";
 synthetic.cards[0].card.score_verification_status="CURRENT_FIELD_COMPLETE_SCORING_AND_MANIFEST_PENDING";
 synthetic.cards[0].card.sequences[0].tickets[0].title="Rail & Rye Interim Focused Ticket";
 synthetic.cards[0].card.sequences[0].tickets[0].notes=
  "Interim focused ticket: lean: $4.00 / 25.0%; former_balanced: $12.00 / 32.0%. No prediction of return; prescratch model review.";
 synthetic.cards[0].card.sequences[0].recommendation=
  "Focused interim construction. lean: $4.00 / 25.0%; focused: $6.00 / 28.0%.";
const mime={".html":"text/html; charset=utf-8",".css":"text/css; charset=utf-8",".js":"text/javascript; charset=utf-8",".png":"image/png",".webp":"image/webp"};
const root=path.resolve("public");
let sourceHoldMode=false,scratchBuilderMode=false,scoredMode=false,referenceFreeMode=false;
const referenceRaces=[1,3,5];
const referenceFree={cards:[{card:{date:"2026-12-12",track:"Synthetic QA Track",status:"initial_current",sequences:[{
 name:"Synthetic Named Pick 3",start_race:1,end_race:5,leg_races:referenceRaces,pool_id:"synthetic-named",reference_state:"NO_REFERENCE",play_status:"PASS",unit_cents:50,minimum_total_cents:100,currency:"USD",tickets:[],
 race_fields:referenceRaces.map(race_number=>({race_number,programs:["1","2"]})),
 review_probabilities:Object.fromEntries(referenceRaces.map(r=>[r,{"1":60,"2":40}])),
 builder:{enabled:true,minimum_verified:true,preview_only:false}
}]},scratches_by_race:{"3":["4"]},post_times_by_race:{"1":"12:10 PM ET"}}],demo:false};
const scored=structuredClone(synthetic);
for(const item of scored.cards)item.post_times_by_race={"1":"12:10 PM ET","4":"1:34 PM ET"};
for(const entry of scored.cards)entry.card.formula_version="V3.4-TRI-ONLY-LENGTH-SENSITIVE-TRIAL-A";
for(const entry of scored.cards)for(const seq of entry.card.sequences){
 seq.review_probabilities=Object.fromEntries(seq.race_fields.map(f=>[String(f.race_number),Object.fromEntries(f.programs.map((p,i)=>[p,[24,18,14,10,8,6,5,4,3,3,3,2][i]]))]));
}
const server=http.createServer((request,response)=>{
 const url=new URL(request.url,"http://127.0.0.1");
 if(url.pathname==="/api/admin/pick-tickets"){
  response.writeHead(200,{"content-type":"application/json","cache-control":"private, no-store"});
  response.end(JSON.stringify(sourceHoldMode?{cards:[],intake:getPickTicketsIntake(),
    scratch_update:{...getNov23ScratchLedger(),dependent_sequences:officialScratchSequenceCount(PICK_MENU_1123)},
    demo:false}:referenceFreeMode?referenceFree:scratchBuilderMode?{...synthetic,scratch_update:getNov23ScratchLedger()}:scoredMode?scored:synthetic));return;
 }
 const raw=url.pathname==="/admin/pick-tickets-preview/"?"admin/pick-tickets-preview.html":url.pathname.replace(/^\/+/,"");
 const full=path.resolve(root,raw);
 if(!full.startsWith(root+path.sep)){response.writeHead(403);response.end();return;}
 try{const buf=fs.readFileSync(full);response.writeHead(200,{"content-type":mime[path.extname(full)]||"application/octet-stream"});response.end(buf)}
 catch{response.writeHead(404);response.end();}
});
await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
const addr="http://127.0.0.1:"+server.address().port+"/admin/pick-tickets-preview/";
let browser;
try{
 browser=await chromium.launch({headless:true,args:["--no-sandbox"]});
 fs.mkdirSync("test-artifacts",{recursive:true});
 for(const width of [320,375,390,430,768,1280]){
  const page=await browser.newPage({viewport:{width,height:880},deviceScaleFactor:1});
  await page.route(/https:\/\/fonts\.googleapis\.com\/.*/,route=>route.abort());
  await page.route(/https:\/\/fonts\.gstatic\.com\/.*/,route=>route.abort());
  await page.goto(addr,{waitUntil:"domcontentloaded"});
  await page.locator(".rr-pt-ticket-screen").waitFor();
  assert.equal(await page.locator("#rr-pt-mock, #rr-pt-file, #rr-pt-upload").count(),0,"No staging controls.");
  assert.equal(await page.locator(".rr-pt-sequence-tab").count(),3,"one Pick 3 tab per available sequence");
  assert.equal(await page.locator(".rr-pt-seq-range").allTextContents().then(x=>x.join("|")),"Races 1–3|Races 4–6|Races 7–9");
  assert.equal(await page.locator(".rr-pt-ticket-header h2").innerText(),"Pick 3 · Races 1–3","Native Bet 3 is displayed as Pick 3");
  assert.equal(await page.locator(".rr-pt-race-row").count(),3,"Pick 3 has three complete race legs");
  assert.deepEqual(await page.locator(".rr-pt-pwin-value").allTextContents(),["—","—","—"],"missing PWIN is not fabricated");
  assert.equal(await page.locator(".rr-pt-interim-model-label").count(),0,"scratch-day status banner is not customer-facing");
  assert.equal(await page.locator(".rr-pt-source-check").count(),0,"internal source verification notice stays off the user interface");
  assert.doesNotMatch(await page.locator("#rr-pt-current").innerText(),/SOURCE CHECK.*Customer access remains disabled/i);
  assert.equal(await page.locator(".rr-pt-wager-name").innerText(),"Rail & Rye Ticket","legacy interim title normalized for customers");
  assert.doesNotMatch(await page.locator("#rr-pt-current").innerText(),/interim|changed-jockey scoring still pending/i);

  assert.equal(await page.locator(".rr-pt-chip img").count(),6,"actual approved saddlecloth PNGs used");
  assert.equal(await page.locator(".rr-pt-ticket-stats strong").count(),4,"model hit, combos, base and total slots shown");
  assert.equal(await page.locator(".rr-pt-wager-meta .rr-pt-probability").count(),0,"no duplicate hit probability near ticket title");
  const statLabels=await page.locator(".rr-pt-ticket-stats .rr-pt-stat span").allTextContents();
  assert.deepEqual(statLabels,["PROJECTED HIT","COMBINATIONS","BASE WAGER","TOTAL COST"]);
  const textSizes=await page.locator(".rr-pt-ticket-stats .rr-pt-stat span").evaluateAll(items=>items.map(x=>getComputedStyle(x).fontSize));
  assert.equal(new Set(textSizes).size,1,"all four metric labels use exactly the same font size at "+width);
  const numberSizes=await page.locator(".rr-pt-ticket-stats .rr-pt-stat strong").evaluateAll(items=>items.map(x=>getComputedStyle(x).fontSize));
  assert.equal(new Set(numberSizes).size,1,"all four numeric metrics use exactly the same font size at "+width);
  assert.equal(await page.locator(".rr-pt-ticket-stats strong").first().innerText(),"—","mock predictions are never fabricated");
  assert.equal(await page.locator(".rr-pt-brand-rail").count(),0,"No duplicate Pick Tickets masthead.");
   assert.equal(await page.locator(".rr-intel-header__nav a").count(),5,"Five unified product links.");
  assert.equal(await page.locator("#rr-pt-track-logo,.rr-pt-track-mark").count(),0,
 "Track badge no longer reserves space in the mobile header.");
  const headerHeight=await page.locator(".rr-intel-header").evaluate(n=>n.getBoundingClientRect().height);
   const sitewideHeight=await page.evaluate(()=>parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--rr-header-height")));
   assert.ok(headerHeight>=64&&headerHeight<=sitewideHeight+1,"Unified masthead matches the public-site header height at "+width);
   if(width<=1080){
    await page.locator(".rr-intel-header__mobile summary").click();
    assert.equal(await page.locator(".rr-intel-header__mobile-links a:visible").count(),5,"Mobile dropdown contains five destinations.");
    await page.locator(".rr-intel-header__mobile summary").click();
   }
  const size=await page.evaluate(()=>({inner:innerWidth,doc:document.documentElement.scrollWidth,body:document.body.scrollWidth}));
  assert.ok(size.doc<=size.inner+1&&size.body<=size.inner+1,"page horizontal overflow at "+width+": "+JSON.stringify(size));
  await page.screenshot({path:"test-artifacts/pick-tickets-"+width+".png",fullPage:true});

  // Sequence tabs represent the three available Pick 3 ranges, not individual race legs.
  await page.getByRole("button",{name:/Pick 3: 3 available sequences/}).click();
  await page.locator(".rr-pt-sequence-tab").nth(1).click();
  assert.match(await page.locator(".rr-pt-ticket-header h2").innerText(),/Races 4–6/);
  assert.equal(await page.locator(".rr-pt-race-row").count(),3);
  await page.locator(".rr-pt-sequence-tab").nth(2).click();
  assert.match(await page.locator(".rr-pt-ticket-header h2").innerText(),/Races 7–9/);
  // The legacy PASS still has its source-supplied reference. The old CSS note
  // class was retired; assert visible status, actual selections and metrics.
  assert.equal(await page.locator(".rr-pt-ticket-header .rr-pt-state").innerText(),"PASS");
  assert.equal(await page.locator(".rr-pt-race-row").count(),3,"Legacy PASS reference remains visible");
  assert.equal(await page.locator(".rr-pt-ticket-stats strong").count(),4,"Legacy reference metrics remain visible");
  assert.equal(await page.locator(".rr-pt-ticket-screen .rr-pt-tier").count(),0,"PASS shows one best possible ticket");

  // A wager-type change updates available sequence tabs and complete ticket legs.
  await page.getByRole("button",{name:/Pick 4: 2 available sequences/}).click();
  assert.equal(await page.locator(".rr-pt-sequence-tab").count(),2,"Pick 4 shows only its two sequences");
  assert.equal(await page.locator(".rr-pt-race-row").count(),4);
  assert.equal(await page.locator(".rr-pt-tier").count(),2);
  await page.getByRole("button",{name:"Full Coverage"}).first().click();
  assert.equal(await page.locator(".rr-pt-race-row").count(),4,"coverage switch preserves all four legs");
  assert.match(await page.locator(".rr-pt-wager-name").innerText(),/coverage/i);
  const foot=await page.locator(".rr-pt-chip").evaluateAll(nodes=>nodes.map(n=>Math.round(n.getBoundingClientRect().width)));
  assert.equal(new Set(foot).size,1,"horse saddlecloth chips remain identical at "+width);

  // Customer may choose a custom field; cost/combinations update but probability remains unavailable.
  const recommendedCost=await page.locator(".rr-pt-ticket-stats strong").last().innerText();
  await page.getByRole("button",{name:"Build My Ticket"}).click();
  assert.equal(await page.locator(".rr-pt-builder-row").count(),4);
  assert.equal(await page.locator(".rr-pt-compare-table tbody tr").count(),5);
  assert.equal(await page.locator(".rr-pt-compare-table tbody tr").last().locator("th").innerText(),"COST CHANGE","the comparison must show exact cost change, not payout or expected value");
  assert.equal(await page.locator(".rr-pt-compare-table tbody tr").last().locator("td").last().innerText(),"$0.00","no selections changed yet");
  assert.equal(await page.locator("#rr-pt-current").innerText().then(t=>/PAYOUT|VALUE ESTIMATE|POOL SIZE|ROI/i.test(t)),false,"never show payout or return estimates");
  assert.equal(await page.locator(".rr-pt-compare-table tbody tr").first().locator("td").last().innerText(),"—");
  assert.equal(await page.locator(".rr-pt-field-grid").count(),0,"extra runners stay collapsed by default");
  await page.getByRole("button",{name:"Add runners for Race 2"}).click();
  assert.equal(await page.locator(".rr-pt-field-grid").count(),1);
  await page.getByRole("button",{name:/Race 2 horse 12 not selected/}).click();
  const newCost=await page.locator(".rr-pt-compare-table tbody tr").nth(3).locator("td").last().innerText();
  assert.notEqual(newCost,recommendedCost,"changing ticket field changes live total");
  const change=await page.locator(".rr-pt-compare-table tbody tr").last().locator("td").last().innerText();
  assert.ok(change.startsWith("+$"),"adding a runner must display increased cost, not theoretical winnings");
  assert.equal(Number.parseFloat(change.replace(/[^0-9.]/g,"")),Number.parseFloat(newCost.replace("$",""))-Number.parseFloat(recommendedCost.replace("$","")));
  const builderSize=await page.evaluate(()=>({w:innerWidth,doc:document.documentElement.scrollWidth,body:document.body.scrollWidth}));
  assert.ok(builderSize.doc<=builderSize.w+1&&builderSize.body<=builderSize.w+1,"builder must not overflow at "+width);
  await page.screenshot({path:"test-artifacts/pick-tickets-builder-"+width+".png",fullPage:true});
  await page.getByRole("button",{name:"Reset to Rail & Rye Selections"}).click();
  const resetCost=await page.locator(".rr-pt-compare-table tbody tr").nth(3).locator("td").last().innerText();
  assert.equal(resetCost,recommendedCost,"reset restores original selections");
  assert.equal(await page.locator(".rr-pt-compare-table tbody tr").last().locator("td").last().innerText(),"$0.00");
  await page.getByRole("button",{name:"Rail & Rye Ticket"}).click();
  assert.equal(await page.locator(".rr-pt-race-row").count(),4);

  assert.equal(await page.locator(".rr-pt-analysis-button,#rr-pt-dialog,.rr-pt-ticket-actions").count(),0,"Retired insights controls and modal are removed");
  assert.doesNotMatch(await page.locator("#rr-pt-app").innerText(),/Ticket Insights|V3\.4|V3\.3/,"No internal version labels or retired insights");
  assert.equal(await page.locator("#rr-pt-current .rr-pt-pwin-value").count(),4,"Coverage remains inline on each leg");

  // All five track names select independently and remain grouped by available wager.
  await page.selectOption("#rr-pt-track","Zia Park");
  assert.equal(await page.locator(".rr-pt-sequence-tab").count(),3);
  assert.equal(await page.locator("#rr-pt-current .rr-pt-race-row").count(),3,"new track updates the active ticket, not hidden dialog history");
  assert.equal(await page.locator("#rr-pt-track").inputValue(),"Zia Park",
 "Track selection still works correctly without its logo.");
  await page.close();
 }

 // Independently verify exact current PWIN on narrow and wide viewports.
 scoredMode=true;
 for(const width of [320,375,390,430,768,1280]){
  const page=await browser.newPage({viewport:{width,height:880}});
  await page.goto(addr,{waitUntil:"domcontentloaded"});
  await page.locator(".rr-pt-ticket-screen").waitFor();
  assert.deepEqual(await page.locator(".rr-pt-pwin-value").allTextContents(),["32.0%","32.0%","15.0%"]);
  assert.equal(await page.locator(".rr-pt-sequence-post").innerText(),"POST TIME · 12:10 PM ET");
  await page.locator(".rr-pt-sequence-tab").nth(1).click();
  assert.equal(await page.locator(".rr-pt-sequence-post").innerText(),"POST TIME · 1:34 PM ET");
  await page.locator(".rr-pt-sequence-tab").nth(2).click();
  assert.equal(await page.locator(".rr-pt-sequence-post").count(),0,"missing post time never invented");
  await page.locator(".rr-pt-sequence-tab").first().click();
  const redCells=page.locator(".rr-pt-pwin-cell");
  assert.deepEqual(await redCells.evaluateAll(nodes=>nodes.map(n=>n.dataset.coverageBand)),["red","red","red"]);
  const reds=await redCells.evaluateAll(nodes=>nodes.map(n=>getComputedStyle(n.querySelector(".rr-pt-pwin-value")).color));
  assert.notEqual(reds[0],reds[2],"different red intensity");
  const channels=color=>color.match(/\d+/g).map(Number);
  assert.ok(channels(reds[2])[0]>channels(reds[0])[0],"lower PWIN means brighter red, not darker red");
  assert.equal(await redCells.first().locator(".rr-pt-pwin-fill").evaluate(n=>getComputedStyle(n).backgroundColor),reds[0]);
  assert.doesNotMatch(await page.locator("#rr-pt-app").innerText(),/V3\.4|Ticket Insights/);
  assert.equal(await page.locator(".rr-pt-analysis-button,#rr-pt-dialog").count(),0);
  const align=await page.locator(".rr-pt-pwin-value").evaluateAll(nodes=>nodes.map(n=>Math.round(n.getBoundingClientRect().right)));
  assert.equal(new Set(align).size,1,"right aligned coverage column");
  await page.getByRole("button",{name:"Build My Ticket"}).click();
  assert.equal(await page.locator(".rr-pt-compare-table tbody tr").first().locator("td").last().innerText(),"1.5%");
  await page.getByRole("button",{name:"Add runners for Race 1"}).click();
  const add=page.getByRole("button",{name:/Race 1 horse 2 not selected/});
  assert.equal(await add.locator(".rr-pt-runner-pwin").innerText(),"+18.0%");
  await add.click();
  const row=page.locator(".rr-pt-builder-row").first();
  assert.equal(await row.locator(".rr-pt-pwin-value").innerText(),"50.0%");
  assert.equal(await row.locator(".rr-pt-pwin-cell").getAttribute("data-coverage-band"),"gray");
  assert.equal(await row.locator(".rr-pt-pwin-delta").innerText(),"+18.0 pp");
  assert.equal(await page.locator(".rr-pt-compare-table tbody tr").first().locator("td").last().innerText(),"2.4%");
  assert.equal(await page.locator(".rr-pt-compare-table tbody tr").nth(1).locator("td").last().innerText(),"12");
  assert.equal(await page.locator(".rr-pt-compare-table tbody tr").nth(3).locator("td").last().innerText(),"$6.00");
  const bounds=await page.evaluate(()=>({w:innerWidth,doc:document.documentElement.scrollWidth,body:document.body.scrollWidth}));
  assert.ok(bounds.doc<=bounds.w+1&&bounds.body<=bounds.w+1,"PWIN builder overflow at "+width);
  await row.getByRole("button",{name:/Race 1 horse 3 not selected/}).click();
  assert.equal(await row.locator(".rr-pt-pwin-value").innerText(),"64.0%");
  assert.equal(await row.locator(".rr-pt-pwin-cell").getAttribute("data-coverage-band"),"green");
  const green=await row.locator(".rr-pt-pwin-value").evaluate(n=>getComputedStyle(n).color);
  assert.equal(await row.locator(".rr-pt-pwin-fill").evaluate(n=>getComputedStyle(n).backgroundColor),green);
  await row.getByRole("button",{name:/Race 1 horse 4 not selected/}).click();
  assert.equal(await row.locator(".rr-pt-pwin-value").innerText(),"74.0%");
  const strongerGreen=await row.locator(".rr-pt-pwin-value").evaluate(n=>getComputedStyle(n).color);
  assert.ok(channels(strongerGreen)[1]>channels(green)[1],"higher PWIN means brighter green, not darker green");
  assert.ok(channels(strongerGreen)[0]<channels(green)[0],"stronger green remains saturated, not lime");
  await page.screenshot({path:"test-artifacts/pick-tickets-pwin-"+width+".png",fullPage:true});
  await row.getByRole("button",{name:/Race 1 horse 4 selected/}).click();
  await row.getByRole("button",{name:/Race 1 horse 3 selected/}).click();
  await row.getByRole("button",{name:/Race 1 horse 2 selected/}).click();
  assert.equal(await row.locator(".rr-pt-pwin-value").innerText(),"32.0%");
  await page.getByRole("button",{name:"Reset to Rail & Rye Selections"}).click();
  assert.equal(await page.locator(".rr-pt-pwin-delta").count(),0);
  await page.close();
 }
 scoredMode=false;
 // The owner wants scratches ONLY inside the ticket builder, as gray disabled chips.
 scratchBuilderMode=true;
 const builderPage=await browser.newPage({viewport:{width:375,height:800}});
 await builderPage.goto(addr,{waitUntil:"domcontentloaded"});
 await builderPage.locator(".rr-pt-ticket-screen").waitFor();
 await builderPage.selectOption("#rr-pt-track","Finger Lakes");
 await builderPage.locator(".rr-pt-mode-button").filter({hasText:"Build My Ticket"}).click();
 await builderPage.locator(".rr-pt-builder").waitFor();
 await builderPage.locator(".rr-pt-add-trigger").first().click();
 assert.ok(await builderPage.locator(".rr-pt-builder .rr-pt-scratched").count()>=1,
  "officially scratched horse remains visibly present in the ticket builder");
 assert.equal(await builderPage.locator(".rr-pt-builder .rr-pt-scratched:disabled").count(),
  await builderPage.locator(".rr-pt-builder .rr-pt-scratched").count(),
  "withdrawn horse selection is disabled");
 assert.equal(await builderPage.locator("#rr-pt-intake .rr-pt-scratch-list").count(),0,
  "no standalone scratches panel");
 await builderPage.close();

 scratchBuilderMode=false;
 // Explicit v2 PASS fixture: no fabricated recommendation, independent
 // denomination, named legs and actual interactive custom builder.
 referenceFreeMode=true;
 for(const width of [320,1280]){
  const page=await browser.newPage({viewport:{width,height:880}});
  await page.goto(addr,{waitUntil:"domcontentloaded"});
  await page.locator(".rr-pt-ticket-screen").waitFor();
  assert.match(await page.locator(".rr-pt-ticket-header h2").innerText(),/Races 1, 3, 5/);
  assert.match(await page.locator("#rr-pt-current").innerText(),/No Rail & Rye ticket recommended/);
  assert.equal(await page.locator(".rr-pt-ticket-stats,.rr-pt-race-row").count(),0);
  await page.getByRole("button",{name:"Build My Ticket"}).click();
  assert.equal(await page.locator(".rr-pt-builder-row").count(),3);
  for(const race of referenceRaces){
   await page.getByRole("button",{name:"Add runners for Race "+race}).click();
   await page.getByRole("button",{name:new RegExp("Race "+race+" horse 1 not selected")}).click();
  }
  const rows=page.locator(".rr-pt-compare-table tbody tr");
  assert.equal(await rows.nth(0).locator("td").last().innerText(),"21.6%");
  assert.equal(await rows.nth(1).locator("td").last().innerText(),"1");
  assert.equal(await rows.nth(2).locator("td").last().innerText(),"$0.50");
  assert.equal(await rows.nth(3).locator("td").last().innerText(),"$0.50");
  assert.equal(await rows.nth(3).locator("td").first().innerText(),"—");
  assert.match(await page.locator(".rr-pt-builder-error").innerText(),/Below the official ticket minimum/);
  assert.equal(await page.getByRole("button",{name:/Race 3 horse 4 scratched.*unavailable/}).isDisabled(),true);
  await page.getByRole("button",{name:/Race 3 horse 2 not selected/}).click();
  assert.equal(await rows.nth(3).locator("td").last().innerText(),"$1.00");
  assert.equal(await page.locator(".rr-pt-builder-error").count(),0);
  const size=await page.evaluate(()=>({w:innerWidth,doc:document.documentElement.scrollWidth,body:document.body.scrollWidth}));
  assert.ok(size.doc<=size.w+1&&size.body<=size.w+1,"reference-free builder overflow at "+width);
  await page.getByRole("button",{name:"Clear selections"}).click();
  assert.equal(await rows.nth(1).locator("td").last().innerText(),"0");
  await page.close();
 }
 referenceFreeMode=false;
 // If the private model source is absent, the page does not fabricate tickets
 // or display a standalone scratches table.
 sourceHoldMode=true;
 const hold=await browser.newPage({viewport:{width:375,height:800}});
 await hold.goto(addr,{waitUntil:"domcontentloaded"});
 await hold.locator("#rr-pt-intake .rr-pt-intake-warning").waitFor();
 assert.equal(await hold.locator(".rr-pt-ticket-screen").count(),0);
 assert.equal(await hold.locator(".rr-pt-scratch-list").count(),0);
 assert.equal(await hold.locator("#rr-pt-track option").count(),5);
 assert.match(await hold.locator("#rr-pt-intake").innerText(),/Suggested tickets.*updated/);
 await hold.selectOption("#rr-pt-track","Zia Park");
 assert.equal(await hold.locator(".rr-pt-scratch-list").count(),0);
 await hold.close();
 console.log("PASS: certified-data preview only, no payout/value metrics, precise cost change, track/range/tier switching and six responsive widths.");
}finally{
 if(browser)await browser.close();
 await new Promise(resolve=>server.close(resolve));
}
