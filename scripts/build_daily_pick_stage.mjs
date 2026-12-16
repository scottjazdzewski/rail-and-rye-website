import {acceptCompetitiveMorning,COMPETITIVE_MORNING_SCOPE,COMPETITIVE_MORNING_AUTHORITY,LATE_INITIAL_PICK_MODE} from '../src/pick-competitive-morning.js';
import {sequenceMenu,sequenceRaceNumbers} from '../src/pick-sequence-legs.js';
import {PICK_QUALITY_POLICY,qualityPolicyForDate,isPickQualityPolicy,requiresPickQuality,verifyFinalPickRelease} from '../src/pick-quality-gate.js';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {PICK_V34_ENGINE} from '../src/pick-tickets-v34.js';
import {acceptFinishedPickTrack,FINISHED_PICK_AUTHORITY} from '../src/finished-pick-delivery.js';
import {assertTicketFloor} from '../src/pick-ticket-hard-floor.js';
import {validateStagedPickBatch} from '../src/pick-tickets-staging.js';
import {indexCanonical,auditPick,requireParity} from '../src/production-parity.js';
// Only explicit, independently source-confirmed coupled groups may collapse.
// Canonical cards and F4 keep every runner; this is a Pick betting-interest view only.
function buildBettingInterestFields(c,coupled){
 const need=(ok,msg)=>{if(!ok)throw Error("Coupled interest: "+msg+" / "+c.track_name)};
 need(coupled&&typeof coupled==="object"&&!Array.isArray(coupled),"invalid evidence object");
 const out={};
 for(const r of c.races){
  const by=new Map(r.entries.map(e=>[e.program_number,e])),used=new Set(),merged=new Map();
  const groups=coupled[String(r.race_number)]??[];
  need(Array.isArray(groups),"invalid groups");
  for(const g of groups){
   need(g&&/^\d{1,2}$/.test(g.program)&&Array.isArray(g.members)&&g.members.length>=2&&typeof g.source_evidence==="string"&&g.source_evidence.includes("https://")&&g.members.some(v=>v.program===g.program),"missing source-bound group");
   let mass=0;
   for(const v of g.members){
    const e=by.get(v.program);
    need(e&&!used.has(v.program)&&new RegExp("^"+g.program+"[A-Z]?$").test(v.program)&&typeof v.pwin==="number"&&Number.isFinite(v.pwin)&&Math.abs(v.pwin*100-e.win_probability_exact)<1e-9,"runner/probability mismatch");
    used.add(v.program);mass+=e.win_probability_exact;
   }
   merged.set(g.program,mass);
  }
  need(r.entries.every(e=>/^\d+$/.test(e.program_number)||used.has(e.program_number)),"unverified suffix");
  out[r.race_number]=r.entries.filter(e=>!used.has(e.program_number)||merged.has(e.program_number)).map(e=>merged.has(e.program_number)?{...e,win_probability_exact:merged.get(e.program_number)}:e);
  need(Math.abs(out[r.race_number].reduce((s,e)=>s+e.win_probability_exact,0)-100)<1e-6,"interest mass");
 }
 need(Object.keys(coupled).every(n=>Object.hasOwn(out,n)),"foreign race evidence");
 return out;
}
const {manifest:m,cards,proofs,control,finished,pci,canonical_raws,staging_at}=JSON.parse(fs.readFileSync(0,'utf8'));
const D=m.race_date;const specs=control.pick_specs;
if(Object.keys(specs).length!==cards.length||cards.some(c=>!Array.isArray(specs[c.track_name])))throw Error('Missing independently verified complete wager menu');
const competitive=control.finished_pick?.policy===COMPETITIVE_MORNING_AUTHORITY;
if(competitive){
 if(control.competitive_morning_scope!==COMPETITIVE_MORNING_SCOPE||!canonical_raws||Object.keys(control.competitive_morning_pins??{}).length!==cards.length||Object.keys(canonical_raws).length!==cards.length||finished?.scope!==COMPETITIVE_MORNING_SCOPE||finished?.mode!=='morning'||finished?.date!==D||finished?.schema_version!==1||new Set(finished.tracks?.map(t=>t.track)).size!==cards.length)throw Error('Explicit complete competitive morning control required');
}
const lateInitial=control.mode===LATE_INITIAL_PICK_MODE;
if(lateInitial&&!competitive)throw Error('Late initial requires competitive authority');
const authority=competitive?COMPETITIVE_MORNING_AUTHORITY:requiresPickQuality(D)?qualityPolicyForDate(D):FINISHED_PICK_AUTHORITY;
if(!finished||finished.policy!==authority||finished.tracks?.length!==cards.length)throw Error('Private finished Pick output required');
const batch={finished_output_authority:authority,schema_version:1,product_type:'pick_tickets_scheduled_stage',date:D,release_at:m.release_at,prescratch:true,revision:1,source_archive_sha256:m.source_sha256,tracks:[],...(lateInitial?{initial_release_mode:LATE_INITIAL_PICK_MODE}:{})};
const idx=indexCanonical(cards,D);
for(const c of cards){
 const pr=proofs.find(p=>p.track.name===c.track_name),t=pr.track,r=pr.receipt,f=pr.f4;
 const coupled=control.coupled_interests?.[c.track_name]??{};
 const fields=buildBettingInterestFields(c,coupled);
 const seq=[];const unique=new Set();
 for(const [n,starts,unit] of specs[c.track_name])for(const start of starts){
  const legs=Array.from({length:n},(_,i)=>{const k=start+i;return {race_number:k,programs:fields[k].map(e=>e.program_number)};});
  if(![3,4,5,6].includes(n)||!Number.isSafeInteger(start)||!Number.isSafeInteger(unit)||unit<=0||unique.has(start+'|'+n))throw Error('Invalid or duplicate official menu');unique.add(start+'|'+n);
  const end=start+n-1,source=c.races.find(r=>r.race_number===start).timeform_wagers;
  // Two exact, source-confirmed December 10 menu strings have pace-chart text interleaved by PDF extraction. Keep staged canonical bytes immutable. No general waiver.
  const corrections=control.menu_text_recovery??[];
  const sourceRecovered=D==='2026-12-10'&&m.source_sha256==='269e5861b503c5208e9ee34e0420c9b2094c5316eaa43a6e6208c67a5c15e530'&&typeof source==='string'&&corrections.some(x=>x.date===D&&x.track===c.track_name&&x.start===start&&x.n===n&&x.unit===unit&&x.source_hash===createHash('sha256').update(source).digest('hex')&&((x.track==='Belmont Park'&&start===2&&n===4&&unit===50&&x.source_hash==='389d8d322afc0ebe76403d19e25e5af9d5f17ff433a9f35701035d0ad1c426d8'&&x.evidence==='https://tvg.equibase.com/static/entry/BEL121026USA2-EQB.html')||(x.track==='Remington Park'&&start===1&&n===5&&unit===50&&x.source_hash==='997057bfad4131bebe6e782c6c1b755b843a371dee9851d1d37b96940f01444a'&&x.evidence==='https://tvg.equibase.com/static/entry/RP121026USA1-EQB.html')));
  if(!source||(!sourceRecovered&&!(n===5&&c.track_name==='Parx Racing'&&/\bPhilly\b/i.test(source)&&/\bBIG\s+5\b/i.test(source))&&!new RegExp('(?:Pick\\s*(?:'+n+'|'+({3:'Three',4:'Four',5:'Five',6:'Six'}[n])+')|Bet\\s*'+n+'|PK\\s*'+n+'|Rainbow\\s*'+n+'|Single\\s*'+n+(n===6?'|Ultimate\\s*6':'')+')','i').test(source)))throw Error('Wager menu mismatch '+c.track_name+' '+start+' '+n);
  seq.push({name:'Pick '+n,start_race:start,end_race:end,play_status:'PASS',hit_rate_display:'',recommendation:'',race_fields:legs,review_probabilities:Object.fromEntries(legs.map(l=>[String(l.race_number),Object.fromEntries(fields[l.race_number].map(e=>[e.program_number,e.win_probability_exact]))])),tickets:[{role:'BEST_POSSIBLE',title:'Rail & Rye Ticket',unit_cents:unit,combinations:1,total_cents:unit,legs:legs.map(l=>({race_number:l.race_number,programs:[l.programs[0]]})),hit_rate_display:'',notes:''}]});
 }
 // A named pool with an explicit nonconsecutive list is a distinct win-based
 // Pick-N. Exact name, unit and leg list are parsed from the approved source.
 const explicit=[];
 for(const r of c.races){
  for(const x of (r.timeform_wagers??'').matchAll(/\$([0-9]+(?:\.[0-9]+)?|\.[0-9]+)\s+([A-Za-z][A-Za-z ]*?Pick\s*[3-6])\s*\(\s*Races?\s+(\d+(?:\s*,\s*\d+)+)\s*\)/gi)){
   const rr=x[3].split(',').map(Number),n=Number(x[2].match(/[3-6]$/)[0]),unit=Math.round(Number(x[1])*100),name=x[2].trim();
   if(rr.every((v,j)=>v===rr[0]+j))continue;
   if(rr.length!==n||rr[0]!==r.race_number||rr.some((v,j)=>!fields[v]||j&&v<=rr[j-1])||!Number.isSafeInteger(unit)||unit<=0)throw Error('Invalid official named pool '+c.track_name+' '+name);
   const legs=rr.map(k=>({race_number:k,programs:fields[k].map(e=>e.program_number)}));
   const spec={name,start_race:rr[0],end_race:rr.at(-1),leg_races:rr,play_status:'PASS',hit_rate_display:'',recommendation:'',race_fields:legs,review_probabilities:Object.fromEntries(legs.map(l=>[String(l.race_number),Object.fromEntries(fields[l.race_number].map(e=>[e.program_number,e.win_probability_exact]))])),tickets:[{role:'BEST_POSSIBLE',title:'Rail & Rye Ticket',unit_cents:unit,combinations:1,total_cents:unit,legs:legs.map(l=>({race_number:l.race_number,programs:[l.programs[0]]})),hit_rate_display:'',notes:''}]};
   explicit.push(sequenceMenu(spec));seq.push(spec);
  }
 }
 const advertised=control.explicit_pick_specs?.[c.track_name]??[];
 if(JSON.stringify(explicit)!==JSON.stringify(advertised))throw Error('Official explicit pool inventory differs '+c.track_name);
 seq.sort((a,b)=>a.start_race-b.start_race||a.end_race-b.end_race||a.name.localeCompare(b.name));
 const competitiveResult=competitive?await acceptCompetitiveMorning({review:finished.tracks.find(x=>x.track===c.track_name)?.review,approvedPins:control.competitive_morning_pins[t.slug],cardRaw:canonical_raws[t.slug],expected:seq,ledger:pci?.tracks?.[t.slug],coupled,stagingAt:staging_at,releaseAt:m.release_at,lateInitial}):null;
 if(competitive&&competitiveResult.witness.source_card_sha256!==t.dashboard_sha256)throw Error('Competitive card manifest binding');
 const card={schema_version:1,product_type:'pick_tickets',date:D,track:c.track_name,revision:1,status:'initial_current',formula_version:competitive||isPickQualityPolicy(authority)?authority:PICK_V34_ENGINE,source_input_sha256:t.dashboard_sha256,model_receipts:c.model_receipts,source_receipt:{reference:'CERTIFIED-TRI-F4-'+D+'-'+t.slug,sha256:c.model_receipts.f4_sha256},post_times_by_race:Object.fromEntries(c.races.map(r=>[String(r.race_number),r.post_time_et])),sequences:competitive?competitiveResult.sequences:acceptFinishedPickTrack(finished,{date:D,mode:'morning',track:c.track_name,sourceHash:t.dashboard_sha256,sourceReceipts:c.model_receipts,expected:seq,authority})};
 const qualityAudit=finished.tracks.find(t=>t.track===c.track_name)?.audit;
 const confidenceByRunner={};
 if(D>='2026-12-11'){
  const ledger=pci?.tracks?.[t.slug];
  if(!ledger||ledger.morning_card_sha256!==t.dashboard_sha256||ledger.tri_sha256!==c.model_receipts.tri_sha256||ledger.f4_sha256!==c.model_receipts.f4_sha256)throw Error('Borderline single PCI source binding '+c.track_name);
  for(const [race,program,horse,level] of ledger.rows){
   const r=c.races.find(x=>x.race_number===race);
   if(!r?.entries.some(e=>e.program_number===program&&e.horse_name===horse)||!['H','M','L'].includes(level))throw Error('Borderline single PCI identity');
   if(!Object.keys(coupled).length)confidenceByRunner[race+'/'+program]=level;
  }
 }
 if(!competitive)verifyFinalPickRelease(card.sequences,qualityAudit,authority,D,{requireFamily:D>='2026-12-11',requireSingleReview:D>='2026-12-11',confidenceByRunner,requireConfidence:D>='2026-12-11'});
 for(const q of card.sequences)assertTicketFloor(q);
 requireParity(idx,auditPick(idx,card,coupled),'Pick '+c.track_name);
 batch.tracks.push({...(competitive?{competitive_morning_witness:competitiveResult.witness}:{}),...(control.non_participating_races?.[c.track_name]?.length?{non_participating_races:control.non_participating_races[c.track_name]}:{}),...(Object.keys(coupled).length?{coupled_interests:coupled}:{}),...(isPickQualityPolicy(authority)?{quality_audit:qualityAudit}:{}),races:t.races,runners:t.runners,proof:r.permanent_tj_v4_role_proof,receipt:{tri_status:r.status,f4_status:f.status,unresolved_fields:r.rating_resolution_gate.unresolved_fields,scratch_state:f.scratch_state,f4_p1_equals_tri:true,tri_sha256:c.model_receipts.tri_sha256,f4_sha256:c.model_receipts.f4_sha256,pwin_sha256:r.scored_pwin_output_sha256,source_pdf_sha256:pr.scoring_pdf_sha256},canonical_source:{kind:'APPROVED_PROJECTION_SNAPSHOT_V1',key:'projections/dashboard/'+D+'/'+t.slug+'.json',sha256:t.dashboard_sha256,tri_sha256:c.model_receipts.tri_sha256,f4_sha256:c.model_receipts.f4_sha256,source_archive_sha256:m.source_sha256},runner_pwin:Object.fromEntries(c.races.map(r=>[String(r.race_number),r.entries.map(e=>[e.program_number,e.horse_name,e.win_probability_exact/100,e.f4_probabilities.exact_p1])])),card});
}
validateStagedPickBatch(batch);
process.stdout.write(JSON.stringify(batch));