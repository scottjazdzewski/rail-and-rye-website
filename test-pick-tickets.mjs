import assert from "node:assert/strict";
import fs from "node:fs";
import {normalizePickTickets,handleAdminPickTickets} from "./src/pick-tickets.js";
import {getNov23ScratchLedger,sourceIsScratchCurrent,officialScratchSequenceCount} from "./src/pick-tickets-scratch-1123.js";
import {PICK_V33_ENGINE} from "./src/pick-tickets-v33.js";
import {PICK_MENU_1123} from "./src/pick-tickets-auto.js";
import {getPickTicketsIntake} from "./src/pick-tickets-intake.js";
import {getPickTicketsPrivateDemo} from "./src/pick-tickets-demo.js";

const receipt={reference:"SYNTHETIC-TEST-ONLY",sha256:"a".repeat(64)};
const ticket=(role="BEST_POSSIBLE")=>({
 role,title:role==="BEST_POSSIBLE"?"Synthetic best":"Synthetic lean",unit_cents:50,
 combinations:2,total_cents:100,
 legs:[{race_number:1,programs:["1","1A"]},{race_number:2,programs:["3"]},{race_number:3,programs:["10"]}],
 notes:"Only test data, never a published recommendation."
});
const card=()=>({
 schema_version:1,product_type:"pick_tickets",date:"2026-11-23",track:"Synthetic QA Track",
 revision:1,status:"initial_current",formula_version:PICK_V33_ENGINE,source_receipt:{...receipt},sequences:[
 {name:"Synthetic Pick 3",start_race:1,end_race:3,play_status:"PASS",
  hit_rate_display:"12.345%",recommendation:"Test only",tickets:[ticket()]}
 ]});
const clone=value=>structuredClone(value);
function invalidChange(change,pattern){
 const copy=card();change(copy);
 assert.throws(()=>normalizePickTickets(copy),pattern);
}
assert.equal(normalizePickTickets(card()).sequences[0].tickets[0].total_cents,100);
invalidChange(c=>{c.sequences[0].tickets[0].total_cents=150},/audit failed/);
invalidChange(c=>{c.sequences[0].tickets[0].combinations=8},/audit failed/);
invalidChange(c=>{c.sequences[0].tickets[0].legs[0].programs=["ALL"]},/explicit saddle number/);
invalidChange(c=>{c.sequences[0].tickets[0].legs[0].programs=["1","1"]},/duplicate/);
invalidChange(c=>{c.sequences[0].tickets[0].legs[2].race_number=5},/official sequence order/);
invalidChange(c=>{c.sequences[0].tickets[0].role="LEAN"},/BEST_POSSIBLE/);
invalidChange(c=>{c.sequences[0].play_status="MAYBE"},/PLAY, CONDITIONAL or PASS/);
invalidChange(c=>{c.source_receipt.sha256="not-a-hash"},/64 hex/);
invalidChange(c=>{c.status="scratch_updated"},/verified scratch timestamp/);
invalidChange(c=>{c.sequences[0].hit_rate_display="125%"},/certified percentage/);
invalidChange(c=>{c.sequences[0].tickets[0].hit_rate_display="112%"},/certified percentage/);
invalidChange(c=>{c.sequences[0].race_fields=[{race_number:1,programs:["1","1A"]}]},/every sequence race/);
invalidChange(c=>{c.sequences[0].race_fields=[{race_number:1,programs:["1"]},{race_number:2,programs:["3"]},{race_number:3,programs:["10"]}]},/not in the certified race_fields/);
const withVerifiedFields=card();
withVerifiedFields.sequences[0].race_fields=[{race_number:1,programs:["1","1A","2"]},{race_number:2,programs:["3","4"]},{race_number:3,programs:["10","11"]}];
withVerifiedFields.sequences[0].tickets[0].hit_rate_display="28.6%";
const verified=normalizePickTickets(withVerifiedFields);
assert.equal(verified.sequences[0].tickets[0].hit_rate_display,"28.6%");
assert.equal(verified.sequences[0].race_fields[0].programs.length,3);

class FakeR2{
 constructor(){this.objects=new Map();}
 async list({prefix}){return {objects:[...this.objects.keys()].filter(key=>key.startsWith(prefix)).map(key=>({key}))};}
 async get(key){const record=this.objects.get(key);return record?{text:async()=>record.text,customMetadata:record.customMetadata}:null;}
 async put(key,value,options){this.objects.set(key,{text:String(value),customMetadata:options.customMetadata});}
}
const env={CARDS_BUCKET:new FakeR2()};
const request=(body,method="POST")=>new Request("https://railandryeracing.com/api/admin/pick-tickets",{method,headers:{"content-type":"application/json"},body:JSON.stringify(body)});
async function post(body){const response=await handleAdminPickTickets(request(body),env);return {response,body:await response.json()};}
let result=await post(card());
assert.equal(result.response.status,200);
assert.equal(result.body.updated.length,1);
assert.equal(env.CARDS_BUCKET.objects.size,2,"current and private immutable revision");
assert.equal(result.response.headers.get("X-Robots-Tag"),"noindex, nofollow, noarchive");
result=await post(card());
assert.equal(result.body.unchanged,1);
assert.equal(env.CARDS_BUCKET.objects.size,2,"idempotence");
const changed=card();changed.sequences[0].recommendation="Changed without revision";
result=await post(changed);assert.equal(result.response.status,409);
assert.match(result.body.error,/Increment the certified revision/);
const updated=card();updated.revision=2;updated.status="scratch_updated";updated.scratch_verified_at="2026-11-23T18:20:00Z";
result=await post(updated);
assert.equal(result.response.status,200);
assert.equal(env.CARDS_BUCKET.objects.size,4,"two immutable private revisions, latest private pointer, and customer edition");
const publishedKey=[...env.CARDS_BUCKET.objects.keys()].filter(k=>k.startsWith("racing-intelligence/product-tabs/pick-tickets/"));
assert.equal(publishedKey.length,1);
assert.equal(JSON.parse(env.CARDS_BUCKET.objects.get(publishedKey[0]).text).revision,2);
assert.equal(env.CARDS_BUCKET.objects.get(publishedKey[0]).customMetadata.customer_publish_approved,"true");
result=await post(card());assert.equal(result.response.status,409);
assert.match(result.body.error,/revision rollback/);
const newInitial=clone(updated);newInitial.revision=3;newInitial.status="initial_current";newInitial.scratch_verified_at="";
result=await post(newInitial);assert.equal(result.response.status,409);
assert.match(result.body.error,/scratch-updated/);
const listing=await handleAdminPickTickets(new Request("https://railandryeracing.com/api/admin/pick-tickets"),env);
const data=await listing.json();
assert.equal(data.cards.length,1);
assert.equal(data.intake.date,"2026-11-24");
assert.equal(data.scratch_update.date,"2026-11-23");
assert.equal(data.scratch_update.tracks.reduce((n,t)=>n+t.scratch_count,0),50);
assert.equal(data.scratch_update.tracks.reduce((n,t)=>n+t.affected_races.length,0),35);
assert.equal(data.scratch_update.dependent_sequences.reduce((n,t)=>n+t.impacted,0),42);
assert.equal(data.scratch_update.dependent_sequences.length,5);
assert.equal(data.scratch_update.tracks.find(t=>t.name==="Mountaineer").scratch_count,21);
assert.equal(data.scratch_update.tracks.find(t=>t.name==="Parx Racing").scratches["9"].length,4);
assert.equal(data.scratch_update.tracks.find(t=>t.name==="Finger Lakes").score_input_changes.some(x=>x.type==="jockey"&&x.race===7),true);
const stale={date:"2026-11-23",track:"Finger Lakes",revision:1,status:"initial_current"};
assert.equal(sourceIsScratchCurrent(stale),false,"old prescratch cards must not be shown after real scratch changes");
// V3.2 release must not carry forward stale prescratch horses or hit estimates.
const ticketApi=fs.readFileSync("./src/pick-tickets.js","utf8");
assert.doesNotMatch(ticketApi,/\.map\(restoreInterimSelection\)/,"V3.2 never uses scratch-only filtered old picks");
const revision={...stale,status:"scratch_updated",revision:2,scratch_verified_at:"2026-11-23T17:30:00Z",sequences:[
 {name:"Pick 3",start_race:1,end_race:3,tickets:[{legs:[{race_number:1,programs:["2"]},{race_number:2,programs:["1"]},{race_number:3,programs:["1"]}]}],race_fields:[]}
]};
assert.equal(sourceIsScratchCurrent(revision),false,"a scratch-final revision can never select withdrawn #2 from Race 1");
revision.sequences[0].tickets[0].legs[0].programs=["1"];
assert.equal(sourceIsScratchCurrent(revision),true,"a properly timestamped revision without scratched entries is allowed");
revision.sequences[0].race_fields=[{race_number:3,programs:["2"]}];
assert.equal(sourceIsScratchCurrent(revision),false,"scratch-final eligible fields cannot include withdrawn runner");
assert.equal(officialScratchSequenceCount(PICK_MENU_1123).every(t=>t.impacted>0),true);
assert.equal(data.intake.tracks.length,6);
assert.equal(data.intake.tracks.reduce((n,t)=>n+t.race_count,0),51);
assert.equal(data.intake.analysis_rows,null,"No November 24 scorer result may be invented");
assert.equal(data.intake.official_horizontal_sequence_count,50);
assert.equal(data.intake.status,"SOURCE_CARDS_RECEIVED__TRI_F4_SCORES_REQUIRED");
assert.match(data.intake.missing_gate,/Fresh exact TRI\/F4/);
assert.equal(getPickTicketsIntake().analysis_rows,367,
 "Historical November 23 source audit must remain available");
assert.equal(Object.keys(getPickTicketsIntake()).some(k=>/selections|pwin|win_probability|tickets/i.test(k)),false,"intake must not leak paid runner selections or probabilities");
assert.equal(data.cards[0].card.revision,2);
assert.equal(data.cards[0].card.status,"scratch_updated");
assert.equal(data.cards[0].card.formula_version,PICK_V33_ENGINE);
assert.equal(data.engine,"V3.4-TRI-ONLY-LENGTH-SENSITIVE-TRIAL-A");
assert.deepEqual(data.cost_scale_by_length,{3:15,4:30,5:60,6:120});
assert.equal(listing.headers.get("Cache-Control"),"private, no-store");
const beforeInvalidBatch=structuredClone([...env.CARDS_BUCKET.objects]);
const wrongBatch=[card(),({...card(),date:"2026-11-24",revision:3,sequences:[{...card().sequences[0],tickets:[]} ]})];
result=await post({cards:wrongBatch});assert.equal(result.response.status,400);
assert.deepEqual([...env.CARDS_BUCKET.objects],beforeInvalidBatch,"a bad batch writes nothing, including customer and archived records");
// Test-only synthetic records must never be served through a production endpoint or written to R2.
const demoResponse=await handleAdminPickTickets(new Request("https://railandryeracing.com/api/admin/pick-tickets?demo=1"),env);
const protectedListing=await demoResponse.json();
assert.equal(protectedListing.demo,false,"demo URL parameter cannot select fictional cards");
assert.equal(protectedListing.cards.length,1,"GET always returns real R2 records only");

const previewOwner=getNov23ScratchLedger().tracks.find(t=>t.name==="Finger Lakes");
const previewSource={
 race_date:"2026-11-23",track_name:"Finger Lakes",
 projection_status:"scratch_final",factor_basis:"verified_prescratch",
 races:Array.from({length:8},(_,i)=>{
  const race=i+1,size=i<7?7:6;
  const scratched=previewOwner.scratches[String(race)]||[];
  const allowed=Array.from({length:25},(_,j)=>String(j+1))
   .filter(p=>!scratched.includes(p)).slice(0,size);
  return {race_number:race,scratch_count:scratched.length,scratches:scratched,
   entries:allowed.map(program=>({
    program_number:program,win_probability_exact:100/size,
    f4_probabilities:{exact_p1:1/size}
   }))};
 })
};
const liveEnv={CARDS_BUCKET:new FakeR2()};
liveEnv.CARDS_BUCKET.objects.set("projections/dashboard/2026-11-23/finger-lakes.json",
 {text:JSON.stringify(previewSource),customMetadata:{uploaded_at:"2026-11-23T19:56:00Z"}});
const sourcePreview=await handleAdminPickTickets(
 new Request("https://railandryeracing.com/api/admin/pick-tickets"),liveEnv);
const sourcePayload=await sourcePreview.json();
assert.equal(sourcePayload.engine,"V3.4-TRI-ONLY-LENGTH-SENSITIVE-TRIAL-A");
assert.equal(sourcePayload.soft_cost_scale_dollars,null);
assert.equal(sourcePayload.minimum_leg_coverage,null);
assert.equal(sourcePayload.private_review_only,true);
assert.equal(sourcePayload.review_count,0,
 "scratch-adjusted field with verified PRESCRATCH scores must not appear as verified tickets");
assert.equal(sourcePayload.cards.length,0,
 "no old or new picks may display before TRI/F4 postscratch rerun");
assert.equal(sourcePayload.latest_field_versions.length,1);
assert.equal(sourcePayload.latest_field_versions[0].sequence_count,7,
 "all 7 sequences are independently optimized internally for QA");
assert.equal(sourcePayload.latest_field_versions[0].review_status,
 "AWAITING_CERTIFIED_CURRENT_SCORING");
assert.ok(sourcePayload.source_rejections.some(x=>
 x.reason.includes("Fresh certified postscratch TRI/F4 scores")));
assert.equal(liveEnv.CARDS_BUCKET.objects.size,1,"review never writes certified tickets to R2");
const badSource=structuredClone(previewSource);
badSource.races[0].entries[0].win_probability_exact=25;
liveEnv.CARDS_BUCKET.objects.set("projections/dashboard/2026-11-23/finger-lakes.json",
 {text:JSON.stringify(badSource),customMetadata:{}});
const excluded=await handleAdminPickTickets(
 new Request("https://railandryeracing.com/api/admin/pick-tickets"),liveEnv);
assert.equal((await excluded.json()).review_count,0,"invalid current-field PWIN is excluded");
const mock=getPickTicketsPrivateDemo();
assert.equal(mock.cards.length,5);
result=await post({cards:mock.cards.map(x=>x.card)});
assert.equal(result.response.status,400,"synthetic test records cannot be saved as certified tickets");
assert.match(result.body.error,/Mock layout selections cannot be uploaded/);
assert.deepEqual([...env.CARDS_BUCKET.objects],beforeInvalidBatch,"synthetic QA data never alters paid R2 storage");
const route=fs.readFileSync("./src/index.js","utf8");
const page=fs.readFileSync("./public/admin/pick-tickets-preview.html","utf8");
const css=fs.readFileSync("./public/assets/pick-tickets-dashboard.css","utf8");
const js=fs.readFileSync("./public/assets/pick-tickets-dashboard.js","utf8");
assert.match(route,/verifyAdmin\(request,env\)/,"admin routes must verify signed Access JWT");
assert.match(route,/if\(path==="\/api\/admin\/pick-tickets"\)/);
assert.match(route,/trustedOrigin\(request\)/);
assert.ok(route.includes('["/admin/pick-tickets-preview","/admin/pick-tickets-preview.html"]'),"Pick Tickets preview must remain on the existing protected admin router.");
assert.doesNotMatch(page,/PRIVATE PREVIEW|CUSTOMER ACCESS OFF|<input[^>]+type="file"|JSON/,"No manual file input or review labels.");
assert.doesNotMatch(page,/application\/pdf|\.pdf"/i);
assert.match(css,/@media\(max-width:800px\)/);
assert.match(css,/minmax\(0,1fr\)/);
assert.match(js,/\/assets\/approved\/saddlecloths\//);
assert.match(js,/rr-pt-builder/);
assert.match(js,/matchingSourceTicket/);
assert.match(js,/Not available/,"Unavailable probabilities are clearly marked without production-stage labels.");
assert.match(page,/rr-intel-header__brand/,"Pick Tickets shares the canonical homepage-style header.");
assert.doesNotMatch(page,/rr-pt-brand-rail/,"Remove the duplicate Rail & Rye masthead.");
assert.doesNotMatch(page,/rr-pt-track-logo|rr-pt-track-mark|rr-pt-brand-track/,"No mobile track logo badge remains.");
assert.doesNotMatch(js,/TRACK_LOGOS|approved\/track-logos\//,"Do not fetch track-logo images in Pick Tickets.");
assert.doesNotMatch(page,/Mock layout preview|VALUE ESTIMATE|PAYOUT|ROI/i);
assert.doesNotMatch(js,/VALUE ESTIMATE|PAYOUT|POOL SIZE|ROI/i);
assert.match(js,/COST CHANGE/);
assert.doesNotMatch(js,/rr-pt-upload|rr-pt-file|PRESCRATCH MODEL REVIEW|PRIVATE MOCK DISPLAY/,"No upload controls or model-review labels.");
assert.doesNotMatch(js,/call\("\/api\/admin\/pick-tickets\?demo=1"\)/);

for(const slug of ["finger-lakes","mahoning-valley","mountaineer","parx-racing","zia-park"]){
 assert.ok(fs.existsSync("./public/assets/approved/track-logos/"+slug+".webp"),"verified original artwork present for "+slug);
}
assert.doesNotMatch(js,/localStorage|sessionStorage|\/api\/products/);
// No later date's V3.3 ticket may enter the verified dashboard on status
// alone when no current source audit and official wager menu are configured.
const nextDayEdition={...card(),date:"2026-11-24",revision:1};
await env.CARDS_BUCKET.put("pick-tickets/dashboard/2026-11-24/synthetic-qa-track.json",
 JSON.stringify(normalizePickTickets(nextDayEdition)),{customMetadata:{}});
const nextDayListing=await handleAdminPickTickets(new Request(
 "https://railandryeracing.com/api/admin/pick-tickets"),env);
const nextDayData=await nextDayListing.json();
assert.equal(nextDayData.cards.some(c=>c.card.date==="2026-11-24"),false,
 "future V3.3 results cannot bypass the dated official menu/source gate");
assert.ok(nextDayData.stale_revisions.some(c=>c.date==="2026-11-24"));

console.log("Pick Tickets schema, source fidelity, private R2, idempotence, revision safety, auth route and static UI checks PASS.");
