// Source-verified Race-Day Pulse regression checks. No paid data or secrets.
import assert from 'node:assert/strict';
import fs from 'node:fs';
const src=fs.readFileSync('src/race-day-pulse.js','utf8');
const pulse=await import('./src/race-day-pulse.js');
const fingerprint='a'.repeat(64);
const f4=(win,p2=.15,p3=.15)=>({exact_p1:win/100,exact_p2:p2,exact_p3:p3});
function run(n,pwin,extra={}){
  return {program_number:String(n),horse_name:'Horse '+n,win_probability_exact:pwin,
    f4_probabilities:f4(pwin,...(extra.place||[]))};
}
function prescratch(date='2026-11-26'){
  return {schema_version:1,race_date:date,track_name:'Churchill Downs',projection_status:'prescratch',
    model_receipts:{tri_sha256:fingerprint,f4_sha256:fingerprint},
    races:[{race_number:6,post_time_et:'3:20 PM ET',scratch_count:null,scratches:[],
      entries:[run(1,45),run(2,35),run(3,20)]}]};
}
function final(date='2026-11-26'){
  return {schema_version:1,race_date:date,track_name:'Churchill Downs',projection_status:'scratch_final',
    factor_basis:'verified_scratch_final',
    model_receipts:{tri_sha256:fingerprint,f4_sha256:fingerprint,prescratch_parent_sha256:fingerprint,official_changes_sha256:fingerprint},
    races:[{race_number:6,post_time_et:'3:20 PM ET',scratch_count:1,
      scratches:[{program_number:'3',horse_name:'Horse 3'}],entries:[run(1,35),run(2,65)]}]};
}
class R2 {
  constructor(){this.items=new Map()}
  async head(k){return this.items.has(k)?this.items.get(k):null}
  async put(k,value,meta={}){this.items.set(k,{data:value,customMetadata:meta.customMetadata||{},uploaded:new Date('2026-11-26T13:00:00Z')})}
  async get(k){const v=this.items.get(k);if(!v)return null;return {...v,async json(){return JSON.parse(v.data)},async arrayBuffer(){const b=Buffer.from(v.data);return b.buffer.slice(b.byteOffset,b.byteOffset+b.byteLength)}}}
  async list({prefix}){return {objects:[...this.items.entries()].filter(([k])=>k.startsWith(prefix)).map(([key,metadata])=>({key,uploaded:metadata.uploaded}))}}
}
const fixtureAlerts=[
 ...Array.from({length:6},(_,i)=>({id:'a'+i,date:'2026-11-26',track:'Same Track',priority:100-i})),
 ...Array.from({length:4},(_,i)=>({id:'b'+i,date:'2026-11-26',track:'Other Track',priority:80-i}))
];
const diversified=pulse.choosePulseInsights(fixtureAlerts);
assert.equal(diversified.length,10,'All qualified stories survive selection');
assert.deepEqual(diversified,fixtureAlerts,'Strongest-first input order remains intact');
assert.equal(pulse.choosePulseInsights([...fixtureAlerts,fixtureAlerts[0]]).length,10,'Deduplicate identical revision IDs');
assert.equal(diversified.filter(x=>x.track==='Other Track').length,4);
assert.equal(pulse.choosePulseInsights(fixtureAlerts.slice(0,6)).length,6,'Do not suppress a single track with six genuine stories');
assert.equal(pulse.choosePulseInsights(fixtureAlerts.slice(0,1)).length,1,'Never force six stories');
// Permanent display order is independent of qualification priority. Numeric
// race order (2 before 10), stable same-race ties, no mutation or dropped items.
const unordered=[
 {id:'w10',track:'Woodbine',race_number:10,priority:100},
 {id:'o8',track:'Oaklawn Park',race_number:8,priority:90},
 {id:'w2a',track:'Woodbine',race_number:2,priority:80},
 {id:'b7',track:'Belmont Park',race_number:7,priority:70},
 {id:'o1',track:'Oaklawn Park',race_number:1,priority:60},
 {id:'w2b',track:'Woodbine',race_number:2,priority:50}
];
assert.deepEqual(pulse.orderPulseByTrackAndRace(unordered).map(x=>x.id),['b7','o1','o8','w2a','w2b','w10']);
assert.deepEqual(unordered.map(x=>x.id),['w10','o8','w2a','b7','o1','w2b']);
assert.deepEqual(pulse.orderPulseByTrackAndRace([]),[]);
// Cancellation filtering must occur before selection and display ordering.
assert.match(src,/orderPulseByTrackAndRace\(choosePulseInsights\(items\.filter\(x=>!isCanceledRace\(date,x\.track,x\.race_number\)\)\)\)/);
// Direct-to-R2 production paths sometimes bypass the API prescratch hook.
// The opt-in scheduled safety net may only preserve certified initial fields.
const gateEnv={CARDS_BUCKET:new R2()};
const clock=Date.parse('2026-11-26T08:10:00Z'); // 3:10 AM Eastern on Thanksgiving
assert.equal((await pulse.capturePublishedPulseBaselines(gateEnv,clock)).status,'disabled');
gateEnv.PULSE_CAPTURE_BASELINES_ENABLED='true';
assert.equal((await pulse.capturePublishedPulseBaselines(gateEnv,clock-600000)).status,'outside_snapshot_window');
const initial=prescratch();
initial.model_receipts={tri_sha256:fingerprint,f4_sha256:fingerprint};
await gateEnv.CARDS_BUCKET.put('projections/dashboard/2026-11-26/churchill-downs.json',
 JSON.stringify(initial),{customMetadata:{stage:'prescratch'}});
let captured=await pulse.capturePublishedPulseBaselines(gateEnv,clock);
assert.equal(captured.status,'checked');
assert.equal(captured.captured,1,'Official prescratch model is privately captured once');
assert.equal((await pulse.capturePublishedPulseBaselines(gateEnv,clock)).existing,1,'Existing baseline is immutable');
const stored=await gateEnv.CARDS_BUCKET.get('race-day-pulse/prescratch/2026-11-26/churchill-downs.json');
assert.equal((await stored.json()).projection_status,'prescratch');
const finals=final();
await gateEnv.CARDS_BUCKET.put('projections/dashboard/2026-11-26/churchill-downs.json',
 JSON.stringify(finals),{customMetadata:{stage:'SCRATCH_FINAL'}});
assert.equal((await pulse.capturePublishedPulseBaselines(gateEnv,Date.parse('2026-11-26T13:50:00Z'))).captured,0,
 'Never manufacture an original from a scratch-final field');
assert.equal((await stored.json()).projection_status,'prescratch');
const staleEnv={CARDS_BUCKET:new R2(),PULSE_CAPTURE_BASELINES_ENABLED:'true'};
await staleEnv.CARDS_BUCKET.put('projections/dashboard/2026-11-26/churchill-downs.json',
 JSON.stringify(initial),{customMetadata:{stage:'prescratch',release_at:'2026-11-27T08:00:00Z'}});
assert.equal((await pulse.capturePublishedPulseBaselines(staleEnv,clock)).captured,0,
 'Never snapshot a future-staged card');
const noReceipts={...initial,model_receipts:{}};
await staleEnv.CARDS_BUCKET.put('projections/dashboard/2026-11-26/churchill-downs.json',
 JSON.stringify(noReceipts),{customMetadata:{stage:'prescratch'}});
assert.equal((await pulse.capturePublishedPulseBaselines(staleEnv,clock)).captured,0,
 'Missing certified model receipts suppress baseline safety net');
const env={CARDS_BUCKET:new R2()};
const before=prescratch(),after=final();
const event=pulse.insightForRace(before.race_date,before.track_name,before.races[0],after.races[0],'2026-11-26T13:00:00Z');
const firstRevision=pulse.insightForRace(before.race_date,before.track_name,before.races[0],
 after.races[0],'2026-11-26T13:00:00Z',fingerprint+'|'+fingerprint);
const secondRevision=pulse.insightForRace(before.race_date,before.track_name,before.races[0],
 after.races[0],'2026-11-26T13:15:00Z','b'.repeat(64)+'|'+fingerprint);
assert.notEqual(firstRevision.id,secondRevision.id,'A newly certified revision gets a fresh, share-stable URL');
assert.match(firstRevision.id,/race-6-rev-[0-9a-f]{8}$/,'Opaque public revision marker, no raw 64-digit receipt');
const withExcludedAE={...after.races[0],scratch_count:2,
 scratches:[...after.races[0].scratches,{program_number:'13',horse_name:'Excluded Also Eligible'}]};
const aeFinding=pulse.insightForRace(before.race_date,before.track_name,before.races[0],
 withExcludedAE,'2026-11-26T13:00:00Z');
assert.equal(aeFinding.kind,'NEW_FAVORITE','Legitimate scratch analysis survives separate also-eligible listing');
assert.equal(aeFinding.scratches.length,1,'Only active-field removals are publicly credited');
assert.equal(aeFinding.scratches[0].program,'3');
assert.ok(!aeFinding.message.includes('#13'),'Excluded also-eligible is never described as a pace driver');
const onlyExcluded={...before.races[0],scratch_count:1,
 scratches:[{program_number:'13',horse_name:'Excluded Also Eligible'}]};
assert.equal(pulse.insightForRace(before.race_date,before.track_name,before.races[0],
 onlyExcluded,'2026-11-26T13:00:00Z'),null,
 'An also-eligible scratched outside the active field alone cannot create an insight');
const originalTurf={...before.races[0],surface:'Turf'};
const updatedDirt={...after.races[0],surface:'Dirt'};
const courseAlert=pulse.insightForRace(before.race_date,before.track_name,originalTurf,
 updatedDirt,'2026-11-26T15:00:00Z');
assert.equal(courseAlert,null,'Mixed surface and scratch changes remain on hold');
const nonMaterial={...updatedDirt,entries:[run(1,45),run(2,55)]};
assert.equal(pulse.insightForRace(before.race_date,before.track_name,originalTurf,
 nonMaterial,'2026-11-26T15:00:00Z'),null);
// Pace Advantage is based on actual changed Pace Fit, not a PWIN threshold.
const paceMeta=(shape,n,fast)=>({pace_shape:shape,field_size:n,early_evidence_n:n,early_coverage:1,fast_early_n:fast});
const paceBefore={...before.races[0],surface:'Dirt',pace:'Strong',pace_meta:paceMeta('Strong',4,2),entries:[run(1,40),run(2,30),run(3,20),run(4,10)].map(e=>({...e,metrics:[{label:'Pace Fit',value:'gray'}]}))};
const paceAfter={...after.races[0],surface:'Dirt',pace:'Strong',pace_meta:paceMeta('Strong',3,2),entries:[run(1,35),run(2,50),run(4,15)].map(e=>({...e,metrics:[{label:'Pace Fit',value:e.program_number==='2'?'green':'gray'}]}))};
const pace=pulse.paceInsightsForRace(before.race_date,before.track_name,paceBefore,paceAfter,'2026-11-26T15:00:00Z',fingerprint);
assert.equal(pace.length,1);
assert.equal(pace[0].kind,'PACE_ADVANTAGE');
assert.equal(pace[0].chip,'2');
assert.deepEqual(pace[0].pace_fit,{before:'gray',after:'green'});
assert.match(pace[0].message,/Pace Fit changes from neutral to positive/);
assert.equal(pulse.paceInsightsForRace(before.race_date,before.track_name,paceBefore,{...paceAfter,surface:'Turf'},null).length,0);
assert.equal(pulse.paceInsightsForRace(before.race_date,before.track_name,paceBefore,{...paceAfter,entries:paceAfter.entries.map(e=>({...e,metrics:[]}))},null).length,0);
assert.equal(pulse.paceInsightsForRace(before.race_date,before.track_name,paceBefore,{...paceAfter,pace:'Moderate',pace_meta:undefined},null).length,0,'Display fallback is not pace evidence');
assert.equal(pulse.paceInsightsForRace(before.race_date,before.track_name,paceBefore,{...paceAfter,pace:'Moderate',pace_meta:paceMeta('Insufficient',3,0)},null).length,0,'Unknown pace is not Moderate');
// No second/third-only feed alerts; archived links remain readable.
const underneathOnly={...after.races[0],entries:[run(1,56,{place:[.25,.2]}),run(2,44)]};
const quietBefore={...before.races[0],entries:[run(1,55),run(2,43),run(3,2)]};
assert.equal(pulse.insightForRace(before.race_date,before.track_name,quietBefore,underneathOnly,null),null);
const racePace=pulse.paceInsightsForRace(before.race_date,before.track_name,paceBefore,{...paceAfter,pace:'Weak',pace_meta:paceMeta('Weak',3,1)},null);
assert.equal(racePace.length,1);
assert.deepEqual(racePace[0].race_pace,{before:'Strong',after:'Weak'});
assert.match(racePace[0].message,/projected race pace changes from strong to weak/);
// Owner screenshot: new leader can lose win probability when former favorite scratches.
const legacy={kind:'FAVORITE_SCRATCHED',metric:{label:'WIN',before:22.94,after:22.27},message:'The revised win chance is 22.3%, up from 22.9% on the original card.'};
assert.match(pulse.correctPulseNarrative(legacy).message,/22.3%, down from 22.9%/);
assert.match(pulse.correctPulseNarrative({...legacy,metric:{label:'WIN',before:22.94,after:22.94}}).message,/unchanged/);
const actualBefore={...before.races[0],entries:[run(1,22.94),run(2,27),run(3,20),run(4,15),run(5,10),run(6,5.06)]};
const actualAfter={...after.races[0],scratch_count:1,scratches:[{program_number:'2',horse_name:'Horse 2'}],entries:[run(1,22.27),run(3,20),run(4,20),run(5,20),run(6,17.73)]};
const falling=pulse.insightForRace(before.race_date,before.track_name,actualBefore,actualAfter,null);
assert.equal(falling.kind,'FAVORITE_SCRATCHED');assert.equal(falling.chip,'1');assert.match(falling.message,/22.3%, down from 22.9%/);
assert.equal(event.kind,'NEW_FAVORITE');
assert.equal(event.chip,'2');
assert.equal(event.metric.label,'WIN');
assert.equal(event.metric.after,65);
assert.match(event.message,/#3 Horse 3 out/);
assert.match(event.message,/#2 Horse 2/);
assert.match(event.message,/65\.0%/);
assert.ok(!event.message.includes('pace'),'Never invent unverified pace explanations');
assert.ok(!/TRI|\bF4\b|synthetic|systematic|critical development|reshuffling|pecking order/i.test(event.message),
  'Customer copy should not sound like an internal engine explanation or padded AI prose');
assert.ok(event.message.trim().split(/\s+/).length<=65,
  'Automated update should explain the evidence and stop without forced length');
assert.equal(event.hub_url,'/intelligence/race-cards/?date=2026-11-26&track=Churchill%20Downs&race=6',
  'Pulse directs prospective buyer to the actual entitled race and fallback store flow');
const reader=fs.readFileSync('public/assets/projections-dashboard.js','utf8');
assert.ok(reader.includes('requestedTrack=links.get("track")'),
  'Entitlement-gated reader honors the featured exact track');
assert.ok(reader.includes('requestedRace=Number(links.get("race"))'),
  'Entitlement-gated reader honors the featured exact race');
assert.ok(fs.readFileSync('public/assets/rr-customer-reader.js','utf8').includes('location.replace("/store/?"+query)'),
  'Non-entitled visitors still use purchase flow rather than viewing private projections');
assert.equal(pulse.insightForRace(before.race_date,before.track_name,before.races[0],
  {...after.races[0],scratch_count:0},null),null,'Reject scratch count mismatch');
assert.equal(pulse.insightForRace(before.race_date,before.track_name,before.races[0],
  {...after.races[0],scratches:[{program_number:'3',horse_name:'WRONG HORSE'}]},null),null,
  'Never show a saddle chip with mismatched scratch horse identity');
assert.equal(pulse.insightForRace(before.race_date,before.track_name,before.races[0],
  {...after.races[0],entries:[run(1,35),{...run(2,65),horse_name:'WRONG RUNNER'}]},null),null,
  'Never show affected saddle chip for a mismatched active horse');
assert.equal(await pulse.captureInitialPulseSnapshot(env,before),true);
assert.equal(await pulse.captureInitialPulseSnapshot(env,before),false,'Immutable prescratch first-write wins');
await env.CARDS_BUCKET.put('projections/dashboard/2026-11-26/churchill-downs.json',JSON.stringify(after),
  {customMetadata:{customer_publish_approved:'true',uploaded_at:'2026-11-26T13:00:00Z'}});
let feed=await pulse.readRaceDayPulse(env,Date.parse('2026-11-26T18:00:00Z'));
assert.equal(feed.items.length,1);
assert.equal(feed.items[0].kind,'NEW_FAVORITE');
assert.ok(!JSON.stringify(feed).includes('model_receipts'),'Never expose private scoring receipts');
assert.ok(!JSON.stringify(feed).includes('f4_probabilities'),'Never expose full F4 vectors');
const disabledResponse=await pulse.handlePulseApi(new Request('https://railandryeracing.com/api/race-day-pulse'),env);
const disabledData=await disabledResponse.json();
assert.equal(disabledData.status,'disabled','Public feed must remain hidden before owner release');
assert.equal(disabledData.items.length,0,'Disabled public API cannot expose source-backed prelaunch findings');
const unpublished=await pulse.handlePulsePage(new Request('https://railandryeracing.com/pulse/2026-11-26/churchill-downs-race-6'),
 env,[null,'2026-11-26','churchill-downs-race-6']);
assert.equal(unpublished.status,404,'Share URLs must be hidden until explicit owner publication approval');
const historical=await env.CARDS_BUCKET.get('race-day-pulse/public/2026-11-26.json');
assert.ok(historical,'Share-safe public archive exists for selected published insights');
assert.equal(historical.customMetadata.public_safe_derived,'true');
const historicalBody=await historical.json();
assert.equal(historicalBody.items.length,1);
assert.ok(!JSON.stringify(historicalBody).includes('model_receipts'),'Historical share never stores model receipts');
assert.ok(!JSON.stringify(historicalBody).includes('f4_probabilities'),'Historical share never stores full F4');

// Existing private direct-R2 scratch publishers set uppercase SCRATCH_FINAL metadata.
await env.CARDS_BUCKET.put('projections/dashboard/2026-11-26/churchill-downs.json',JSON.stringify(after),
  {customMetadata:{stage:'SCRATCH_FINAL',uploaded_at:'2026-11-26T13:00:00Z'}});
assert.equal((await pulse.readRaceDayPulse(env,Date.parse('2026-11-26T18:00:00Z'))).items.length,1,
  'Certified direct-R2 scratch-final stage must publish Pulse without a website API upload');
const mismatchedParent=prescratch();
mismatchedParent.model_receipts={tri_sha256:'c'.repeat(64),f4_sha256:'b'.repeat(64)};
const falseSource={CARDS_BUCKET:new R2()};
await pulse.captureInitialPulseSnapshot(falseSource,mismatchedParent);
await falseSource.CARDS_BUCKET.put('projections/dashboard/2026-11-26/churchill-downs.json',JSON.stringify(after),
  {customMetadata:{stage:'SCRATCH_FINAL'}});
assert.equal((await pulse.readRaceDayPulse(falseSource,Date.parse('2026-11-26T18:00:00Z'))).items.length,0,
  'Do not publish a snapshot with conflicting certified parent F4 receipt');
const validReplay={...after,parent_replay_proof:{
  stored_parent_receipts:{...mismatchedParent.model_receipts},
  replay_tri_sha256:'d'.repeat(64),
  replay_f4_sha256:after.model_receipts.prescratch_parent_sha256
}};
await falseSource.CARDS_BUCKET.put('projections/dashboard/2026-11-26/churchill-downs.json',
 JSON.stringify(validReplay),{customMetadata:{stage:'SCRATCH_FINAL'}});
assert.equal((await pulse.readRaceDayPulse(falseSource,Date.parse('2026-11-26T18:00:00Z'))).items.length,1,
  'Certified source-linked replay lineage may validly differ from stored original F4 receipt');
const forgedReplay={...validReplay,parent_replay_proof:{
 ...validReplay.parent_replay_proof,
 stored_parent_receipts:{...mismatchedParent.model_receipts,f4_sha256:'e'.repeat(64)}
}};
await falseSource.CARDS_BUCKET.put('projections/dashboard/2026-11-26/churchill-downs.json',
 JSON.stringify(forgedReplay),{customMetadata:{stage:'SCRATCH_FINAL'}});
assert.equal((await pulse.readRaceDayPulse(falseSource,Date.parse('2026-11-26T18:00:00Z'))).items.length,0,
  'Forged replay link cannot authorize customer-facing Pulse insight');
// Published dashboard alone is insufficient.
const unapproved={CARDS_BUCKET:new R2()};
await pulse.captureInitialPulseSnapshot(unapproved,before);
await unapproved.CARDS_BUCKET.put('projections/dashboard/2026-11-26/churchill-downs.json',JSON.stringify(after));
assert.equal((await pulse.readRaceDayPulse(unapproved,Date.parse('2026-11-26T18:00:00Z'))).items.length,0);
// Certified scratch final without immutable initial cannot be compared.
const noBase={CARDS_BUCKET:new R2()};
await noBase.CARDS_BUCKET.put('projections/dashboard/2026-11-26/churchill-downs.json',JSON.stringify(after),
  {customMetadata:{customer_publish_approved:'true'}});
assert.equal((await pulse.readRaceDayPulse(noBase,Date.parse('2026-11-26T18:00:00Z'))).items.length,0);
// Missing source proof must fail closed.
const noProof={...after,factor_basis:'verified_prescratch'};
await env.CARDS_BUCKET.put('projections/dashboard/2026-11-26/churchill-downs.json',JSON.stringify(noProof),
  {customMetadata:{customer_publish_approved:'true'}});
assert.equal((await pulse.readRaceDayPulse(env,Date.parse('2026-11-26T18:00:00Z'))).items.length,0);
// Source can be uploaded for tomorrow but cannot appear before 3 AM Eastern.
const tomorrow=prescratch('2026-11-27'),tomorrowFinal=final('2026-11-27');
await pulse.captureInitialPulseSnapshot(env,tomorrow);
await env.CARDS_BUCKET.put('projections/dashboard/2026-11-27/churchill-downs.json',JSON.stringify(tomorrowFinal),
  {customMetadata:{customer_publish_approved:'true'}});
assert.equal((await pulse.readRaceDayPulse(env,Date.parse('2026-11-27T07:59:00Z'))).date,'2026-11-26');
assert.equal((await pulse.readRaceDayPulse(env,Date.parse('2026-11-27T08:01:00Z'))).date,'2026-11-27');
assert.equal((await pulse.readRaceDayPulse(env,Date.parse('2026-11-27T08:01:00Z'))).items.length,1);
env.PULSE_PUBLICATION_ENABLED='true';
// A release may be deployed the prior evening without exposing anything early.
const launchEnv={...env,PULSE_PUBLICATION_START_DATE:'2026-11-28'};
assert.equal(pulse.pulseReleaseEnabled(launchEnv,Date.parse('2026-11-28T07:59:59Z')),false);
assert.equal(pulse.pulseReleaseEnabled(launchEnv,Date.parse('2026-11-28T08:00:00Z')),true);
assert.equal(pulse.pulseReleaseEnabled({...launchEnv,PULSE_PUBLICATION_ENABLED:'false'},Date.parse('2026-11-28T08:00:00Z')),false);
assert.equal(pulse.pulseReleaseEnabled({...launchEnv,PULSE_PUBLICATION_START_DATE:'invalid'},Date.parse('2026-11-28T08:00:00Z')),false);
const clockBeforeLaunch=Date.now;Date.now=()=>Date.parse('2026-11-28T07:59:59Z');
try{
 const early=await pulse.handlePulseApi(new Request('https://railandryeracing.com/api/race-day-pulse'),launchEnv);
 assert.equal((await early.json()).status,'disabled');
 assert.equal((await pulse.handlePulsePage(new Request('https://railandryeracing.com/pulse/2026-11-26/example'),launchEnv,[null,'2026-11-26','example'])).status,404);
 assert.equal((await pulse.handlePulseImage(new Request('https://railandryeracing.com/pulse/2026-11-26/example/card-v1.png'),launchEnv,[null,'2026-11-26','example'])).status,404);
}finally{Date.now=clockBeforeLaunch;}

// Public page displays specific source-backed fact and escapes untrusted text.
feed=await pulse.readRaceDayPulse(env,Date.parse('2026-11-27T08:01:00Z'));
const originalNow=Date.now;Date.now=()=>Date.parse('2026-11-26T18:00:00Z');
try{
 const page=await pulse.handlePulsePage(new Request('https://railandryeracing.com/pulse/2026-11-27/'+feed.items[0].id),env,[null,'2026-11-27',feed.items[0].id]);
 assert.equal(page.status,404,'Share pages cannot expose tomorrow before scheduled release');
}finally{Date.now=originalNow;}
const originalClock=Date.now;
Date.now=()=>Date.parse('2026-11-27T16:00:00Z');
try{
 const preserved=await pulse.handlePulsePage(new Request('https://railandryeracing.com/pulse/2026-11-26/'+historicalBody.items[0].id),env,[null,'2026-11-26',historicalBody.items[0].id]);
 assert.equal(preserved.status,200,'Prior racing-day share URL survives 3AM rollover');
 const html=await preserved.text();
 assert.match(html,/New Projected Favorite/);
 assert.match(html,/Horse 2/);
 assert.match(html,/Explore Today’s Intelligence Hub/,'Expired old race links should route to current Hub');
 assert.match(html,/href="\/store\/"/);
 assert.ok(!html.includes('model_receipts'));
 assert.doesNotMatch(html,/og:image/,'No unrelated hero image when social PNG is missing');
 const id=historicalBody.items[0].id,route=[null,'2026-11-26',id];
 const imageURL='https://railandryeracing.com/pulse/2026-11-26/'+id+'/card-v1.png';
 assert.equal((await pulse.handlePulseImage(new Request(imageURL),env,route)).status,404);
 const png=Buffer.alloc(33);png.writeUInt32BE(0x89504e47,0);png.writeUInt32BE(0x0d0a1a0a,4);png.writeUInt32BE(13,8);png.writeUInt32BE(0x49484452,12);png.writeUInt32BE(1200,16);png.writeUInt32BE(675,20);
 await env.CARDS_BUCKET.put('race-day-pulse/social/v1/2026-11-26/'+id+'.png',png);
 const image=await pulse.handlePulseImage(new Request(imageURL),env,route);
 assert.equal(image.status,200);assert.equal(image.headers.get('Content-Type'),'image/png');
 const ready=await pulse.handlePulsePage(new Request(imageURL.replace('/card-v1.png','')),env,route);
 const readyHtml=await ready.text();assert.match(readyHtml,/summary_large_image/);assert.ok(readyHtml.includes(imageURL));assert.match(readyHtml,/twitter:image/);assert.doesNotMatch(readyHtml,/<img class="rr-pulse-social-image"/);assert.doesNotMatch(readyHtml,/class="rr-pulse-download"/);assert.match(readyHtml,/rr-pulse-detail-fallback/);assert.match(readyHtml,/Back to Pulse/);
 assert.equal((await pulse.handlePulseImage(new Request(imageURL),{...env,PULSE_PUBLICATION_ENABLED:'false'},route)).status,404);
}finally{Date.now=originalClock;}
assert.ok(fs.readFileSync('public/index.html','utf8').includes('id="rr-pulse"'));
assert.ok(fs.readFileSync('public/assets/race-day-pulse.js','utf8').includes('x.com/intent/tweet'));
assert.ok(fs.readFileSync('public/assets/race-day-pulse.js','utf8').includes('Download Card'));
assert.ok(!fs.readFileSync('src/race-day-pulse.js','utf8').includes('Equibase'));
console.log('RACE-DAY PULSE TESTS PASS: certified feed, no-leak, cutoff, share controls, immutable snapshot');

// A certified revised field must feature the replacement, never the scratched horse.
const replacement=pulse.insightForRace(before.race_date,before.track_name,{...before.races[0],surface:'Turf',entries:[run(1,45),run(2,35),run(3,20)]},{...after.races[0],surface:'Dirt',scratches:[{program_number:'1',horse_name:'Horse 1'}],scratch_count:1,entries:[run(2,65),run(3,35)]},null,'',true);
assert.equal(replacement.kind,'FAVORITE_SCRATCHED');assert.equal(replacement.chip,'2');assert.equal(replacement.metric.before,35);assert.equal(replacement.metric.after,65);assert.match(replacement.message,/surface change from Turf to Dirt/);

const drawn=pulse.insightForRace(before.race_date,before.track_name,{...before.races[0],entries:[run(1,45),run(2,35),run(3,20)]},{...after.races[0],scratch_count:1,scratches:[{program_number:'1',horse_name:'Horse 1'}],entries:[run(2,20),run(3,20),run(4,60)]},null,'',true);
assert.equal(drawn.kind,'FAVORITE_SCRATCHED');assert.equal(drawn.chip,'4');assert.equal(drawn.metric.before,null);assert.equal(drawn.metric.after,60);assert.match(drawn.message,/no original active-field projection/);

// Owner-directed 1.4.1 cutover: stale run and its prior public archive must
// remain inaccessible even when the old archive and dashboard still exist.
{
 const day='2026-11-28',clock=Date.now,stale=final(day);
 stale.ssre_version='1.4.0';
 const staleEnv={CARDS_BUCKET:new R2(),PULSE_PUBLICATION_ENABLED:'true'};
 await staleEnv.CARDS_BUCKET.put('race-day-pulse/prescratch/'+day+'/churchill-downs.json',JSON.stringify(prescratch(day)),{customMetadata:{customer_publish_approved:'true'}});
 await staleEnv.CARDS_BUCKET.put('projections/dashboard/'+day+'/churchill-downs.json',JSON.stringify(stale),{customMetadata:{customer_publish_approved:'true',engine_version:'1.4.0'}});
 const oldItem={...historicalBody.items[0],date:day};
 await staleEnv.CARDS_BUCKET.put('race-day-pulse/public/'+day+'.json',JSON.stringify({schema_version:1,date:day,items:[oldItem]}),{customMetadata:{public_safe_derived:'true'}});
 try{
  Date.now=()=>Date.parse(day+'T18:00:00Z');
  assert.equal((await pulse.readRaceDayPulse(staleEnv)).items.length,0,'Superseded 1.4.0 cannot create current Pulse stories');
  const url='https://railandryeracing.com/pulse/'+day+'/'+oldItem.id,route=[null,day,oldItem.id];
  assert.equal((await pulse.handlePulsePage(new Request(url),staleEnv,route)).status,404,'Legacy shared page revoked');
  assert.equal((await pulse.handlePulseImage(new Request(url+'/card-v1.png'),staleEnv,route)).status,404,'Legacy social image revoked');
  Date.now=()=>Date.parse('2026-11-29T18:00:00Z');
  assert.equal((await pulse.handlePulsePage(new Request(url),staleEnv,route)).status,404,'Rollover does not resurrect superseded archive');
 }finally{Date.now=clock;}
}
console.log('PULSE_SSRE141_STALE_REVOCATION_REGRESSION_PASS');


 // Downloaded PNGs must use the same weight and family as Race Cards rows.
 {
   const css=fs.readFileSync('public/assets/projections-dashboard.css','utf8');
   const renderer=fs.readFileSync('public/assets/race-day-pulse.js','utf8');
   const row=css.match(/\.rr-dash-horse-name\{[^}]*?font:\s*(\d+)\s+[\d.]+px\/[\d.]+\s+([^;}]+)/);
   assert.ok(row,'Canonical horse-name row typography must be present');
   const family=renderer.match(/const horseFamily='([^']+)',horseWeight=(\d+)/);
   assert.ok(family,'Canvas horse typography must be explicit');
   assert.equal(family[1].replace(/\s/g,''),row[2].replace(/\s/g,''));
   assert.equal(family[2],row[1]);
   assert.match(renderer,/document\.fonts\.load\(horseWeight\+' '\+horseSize\+'px '\+horseFamily/);
   assert.match(renderer,/txt\(item\.horse\|\|item\.headline,[^\n]+horseSize,ivory,horseWeight,[^\n]+horseFamily\)/);
   const home=fs.readFileSync('public/index.html','utf8');
   const version=home.match(/race-day-pulse\.js\?v=(\d+)/)?.[1];
   assert.ok(version&&src.includes('race-day-pulse.js?v='+version),'Homepage and share detail must load the same renderer version');
 }
 console.log('PULSE_DOWNLOAD_HORSE_TYPOGRAPHY_PARITY_PASS');
