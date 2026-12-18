// Initial staging compatibility for reviewed V0.9.4 references. No constructor.
// The protected daily release supplies separately approved pins and actual card bytes.
import {COMPETITIVE_REVISION_AUTHORITY,COMPETITIVE_WIRE_POLICY,COMPETITIVE_POLICY_SHA256,verifyCompetitiveAudit} from './pick-competitive-revision.js';
import {preflightReferenceControllerShadow} from './pick-reference-preflight.js';
import {verifyFinishedSequence} from './finished-pick-delivery.js';
import {sequenceRaceNumbers} from './pick-sequence-legs.js';
import {approvedLowField,OWNER_LOW_CONFIDENCE_FALLBACK} from './pci-owner-low-fallback.js';
import {assertTicketFloor} from './pick-ticket-hard-floor.js';
export const COMPETITIVE_MORNING_SCOPE='OWNER_AUTHORIZED_INITIAL_MORNING_V1';
export const COMPETITIVE_MORNING_AUTHORITY=COMPETITIVE_REVISION_AUTHORITY;
const CAD_POLICY='7102c4d95e7db0845813f3e121e41fcd420bc54de4e302b862bcbfa1d7475332';
const currencyFor=track=>track==='Woodbine'?'CAD':'USD';
const policyFor=track=>currencyFor(track)==='CAD'?CAD_POLICY:COMPETITIVE_POLICY_SHA256;
const need=(x,m)=>{if(!x)throw Error('Competitive morning: '+m)};
const hash=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const sha=async raw=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(raw))),v=>v.toString(16).padStart(2,'0')).join('');
const stable=x=>Array.isArray(x)?x.map(stable):x&&typeof x==='object'?Object.fromEntries(Object.keys(x).sort().map(k=>[k,stable(x[k])])):x;
const same=(a,b)=>JSON.stringify(stable(a))===JSON.stringify(stable(b));
const key=s=>JSON.stringify([s.name,sequenceRaceNumbers(s),s.tickets?.[0]?.unit_cents??s.unit_cents]);
const sorted=x=>[...x].sort();
const utc=x=>typeof x==='string'&&x.endsWith('Z')&&Number.isFinite(Date.parse(x));
export const LATE_INITIAL_PICK_MODE='late_initial_pick_only';
// The date's 03:00 ET rollover has the same UTC offset as all subsequent
// scheduled posts on that racing date (US DST changes before 03:00 ET).
export function lateInitialFirstPost(postTimes,releaseAt){
 const due=Date.parse(releaseAt);need(utc(releaseAt)&&Object.keys(postTimes??{}).length>0,'late initial post inventory');
 const posts=Object.values(postTimes).map(v=>{const m=typeof v==='string'&&v.match(/^(1[0-2]|[1-9]):([0-5][0-9]) (AM|PM) ET$/);need(m,'late initial canonical post time');const minutes=(Number(m[1])%12+(m[3]==='PM'?12:0))*60+Number(m[2]);need(minutes>=180,'late initial same-day post');return due+(minutes-180)*60000;});
 return Math.min(...posts);
}
export function lateInitialBeforePost(postTimes,releaseAt,at){return Number.isFinite(at)&&at>=Date.parse(releaseAt)&&at+120000<=lateInitialFirstPost(postTimes,releaseAt);}

// Owner-authorized Dec 18 Belmont initial edition only; all other deadlines unchanged.
export function ownerLateBelmontInitial(date,sourceHash,releaseAt,at){return date==='2026-12-18'&&sourceHash==='f853e2d60fc821fcb1abf25869e6a8cb8efbb171950121551e65730abab71e79'&&releaseAt==='2026-12-18T08:00:00Z'&&Number.isFinite(at)&&at>=Date.parse(releaseAt)&&at<Date.parse('2026-12-19T05:00:00Z');}
export async function verifyCompetitiveMorningClock({clock,approvedPins,date,stagingAt,releaseAt,lateInitial=false,postTimes}){
 // The short review validity window is a requirement at review time, not
 // a GitHub queue SLA. An independently pinned immutable morning clock can
 // survive transport delay; scratch and correction clocks are untouched.
 const reviewed=Date.parse(clock?.now),staged=Date.parse(stagingAt),due=Date.parse(releaseAt);
 need(utc(stagingAt)&&utc(releaseAt)&&utc(clock?.now)&&reviewed<=staged,'genuine review and staging clock');
 if(lateInitial){need(approvedPins.late_initial_recovery===true&&hash(approvedPins.review_clock_sha256)&&reviewed>=due&&(lateInitialBeforePost(postTimes,releaseAt,staged)||ownerLateBelmontInitial(date,approvedPins.source_card_sha256,releaseAt,staged)),'explicit same-day late initial approval and pre-post window');}
 else need(staged<due&&approvedPins.late_initial_recovery!==true,'current pre-rollover staging clock');
 if(approvedPins.review_clock_sha256!==undefined){
  need(hash(approvedPins.review_clock_sha256)&&await sha(JSON.stringify(stable(clock)))===approvedPins.review_clock_sha256,'independent immutable review clock');
  const eastern=x=>{const p=Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date(x)).map(z=>[z.type,z.value]));return p.year+'-'+p.month+'-'+p.day;};
  const previous=new Date(Date.parse(date+'T00:00:00Z')-86400000).toISOString().slice(0,10);
  need([previous,date].includes(eastern(reviewed))&&[previous,date].includes(eastern(staged))&&eastern(due)===date,'review and stage date window');
  need(utc(clock.checked_at)&&utc(clock.valid_until)&&Date.parse(clock.checked_at)<=reviewed&&reviewed-Date.parse(clock.checked_at)<=60000&&reviewed<Date.parse(clock.valid_until),'fresh original independent qualification clock');
 }else need(staged-reviewed<=60000&&staged<Date.parse(clock.valid_until),'current pre-rollover qualification clock');
 return true;
}
export async function acceptCompetitiveMorning({review,approvedPins,cardRaw,expected,ledger,coupled={},stagingAt,releaseAt,lateInitial=false}){
 const currency=currencyFor(JSON.parse(cardRaw).track_name),policy=policyFor(JSON.parse(cardRaw).track_name);
 need(review?.kind===COMPETITIVE_MORNING_AUTHORITY&&review.scope===COMPETITIVE_MORNING_SCOPE&&review.policy_sha256===policy,'explicit reviewed initial authority');
 need(approvedPins?.scope===COMPETITIVE_MORNING_SCOPE&&approvedPins.policy_sha256===policy&&approvedPins.parent_sha256===null,'independent initial approval');
 const [card,wire,source]=[cardRaw,review.wire_raw,review.source_raw].map(JSON.parse);
 const cardHash=await sha(cardRaw);
 need(wire.mode==='morning'&&wire.revision===1&&wire.parent_sha256===null&&wire.formula_version===COMPETITIVE_WIRE_POLICY&&wire.policy_sha256===policy&&source.mode==='morning'&&source.policy_sha256===policy,'initial-only wire and source');
 need(card.projection_status==='prescratch'&&wire.date===card.race_date&&wire.track===card.track_name&&source.date===wire.date&&source.track===wire.track&&cardHash===wire.source_sha256&&approvedPins.source_card_sha256===cardHash,'exact prescratch canonical identity');
 need(['tri_sha256','f4_sha256'].every(k=>hash(card.model_receipts?.[k])&&wire[k]===card.model_receipts[k]&&approvedPins[k]===wire[k]&&source.source?.[k]===wire[k]),'frozen receipt pair');
 const postTimes=Object.fromEntries(card.races.map(r=>[String(r.race_number),r.post_time_et]));
 await verifyCompetitiveMorningClock({clock:review.clock,approvedPins,date:wire.date,stagingAt,releaseAt,lateInitial,postTimes});
 for(const [rawKey,pinKey] of [['official_menu_raw','menu_sha256'],['official_notice_raw','notice_sha256'],['confidence_raw','pci_sha256']]){
  need(typeof review[rawKey]==='string'&&hash(approvedPins[pinKey])&&await sha(review[rawKey])===approvedPins[pinKey]&&approvedPins[pinKey]===source.source?.[pinKey],'independent '+rawKey);
 }
 const [menu,notice,confidence]=[review.official_menu_raw,review.official_notice_raw,review.confidence_raw].map(JSON.parse);
 need(currency==='USD'||menu.cost_basis==='NATIVE_CAD_CENTS_SAME_NOMINAL_THRESHOLDS_NO_FX','explicit native CAD cost basis');
 need([menu,notice,confidence].every(x=>x.date===card.race_date&&x.track===card.track_name&&x.source_card_sha256===cardHash),'artifact scope');
 need(menu.status==='VERIFIED_MENU'&&notice.status==='VERIFIED_ROSTER'&&confidence.status==='VERIFIED_CONFIDENCE'&&wire.notice_sha256===approvedPins.notice_sha256&&same(confidence.model_receipts,card.model_receipts),'source status/lineage');
 // Same exact runner-level identities as the frozen PCI overlay; a held field
 // is never assigned an invented rating for compatibility with the selector.
 need(ledger?.morning_card_sha256===cardHash&&ledger.tri_sha256===wire.tri_sha256&&ledger.f4_sha256===wire.f4_sha256,'frozen PCI source required');
 const fallback=ledger.held_fields??[];
 if(fallback.length){
  const field=approvedLowField(card,cardHash);
  need(lateInitial&&field&&approvedPins.fallback_policy===OWNER_LOW_CONFIDENCE_FALLBACK&&confidence.fallback_policy===OWNER_LOW_CONFIDENCE_FALLBACK&&same(fallback,confidence.fallback_fields)&&same(fallback,field.entries.map(e=>[3,e.program_number,e.horse_name])),'explicit exact owner Low fallback');
 }else need(!approvedPins.fallback_policy&&!confidence.fallback_policy,'unexpected fallback policy');
 const byRunner=new Map(),ratingRows=new Map();
 for(const r of card.races){
  const k=String(r.race_number),programs=r.entries.map(e=>e.program_number),values=confidence.ratings?.[k];
  need(programs.length&&new Set(programs).size===programs.length&&same(sorted(programs),sorted(notice.active_programs?.[k]??[]))&&values&&same(sorted(programs),sorted(Object.keys(values)))&&Object.values(values).every(v=>['H','M','L'].includes(v)),'official full roster/confidence');
  for(const e of r.entries){const id=k+'/'+e.program_number;need(!byRunner.has(id),'duplicate runner');byRunner.set(id,e.horse_name);ratingRows.set(id,values[e.program_number]);}
 }
 need(Object.keys(notice.active_programs).length===card.races.length&&Object.keys(confidence.ratings).length===card.races.length,'complete track scope');
 const seen=new Set();
 for(const [r,p,h,l] of ledger.rows){const k=r+'/'+p;need(!seen.has(k)&&byRunner.get(k)===h&&ratingRows.get(k)===l,'exact frozen PCI runner');seen.add(k);}
 for(const [r,p,h] of fallback){const k=r+'/'+p;need(!seen.has(k)&&byRunner.get(k)===h&&ratingRows.get(k)==='L','exact held runner Low fallback');seen.add(k);}
 need(seen.size===byRunner.size,'PCI coverage');
 const groups=menu.coupled_interests??{};
 const members=g=>Object.fromEntries(Object.entries(g).map(([r,a])=>[r,a.map(v=>({program:v.program,members:sorted(v.members.map(m=>typeof m==='string'?m:m.program))}))]));
 need(same(members(groups),members(coupled)),'independent coupled interest identity');
 const menus=new Map(menu.pools.map(m=>[m.id,m]));
 need(menus.size===menu.pools.length&&menus.size===wire.sequences.length&&menus.size===expected.length,'complete independent wagering menu');
 for(const s of wire.sequences){const m=menus.get(s.pool_id);need(m&&m.name===s.name&&same(m.races,sequenceRaceNumbers(s))&&m.unit_cents===s.unit_cents&&m.minimum_total_cents===s.minimum_total_cents&&m.currency===s.currency&&m.currency===currency&&m.post_time_utc===s.post_time_utc&&m.minimum_evidence&&m.currency_evidence,'official wagering metadata');}
 await verifyCompetitiveAudit(review,review.audit_raw,approvedPins,policy);
 const proof=await preflightReferenceControllerShadow(review.wire_raw,review.source_raw,review.pins,review.clock);
 need(proof.publication_eligible===false&&proof.menu_count===expected.length&&proof.reference_count===expected.length,'complete mathematical references; legacy customer schema cannot represent a missing reference');
 const refs=new Map(wire.sequences.map(s=>[key(s),s]));need(refs.size===expected.length,'unique finished menu');
 const sequences=expected.map(e=>{
  const s=refs.get(key(e));need(s&&s.reference_state==='RECTANGLE'&&s.tickets?.length===1,'complete reference');
  const rr=sequenceRaceNumbers(e);need(s.race_fields.length===rr.length&&Object.keys(s.review_probabilities).length===rr.length,'canonical fields');
  for(const [i,r] of rr.entries()){
   const f=e.race_fields[i],g=s.race_fields[i],p=e.review_probabilities[String(r)],q=s.review_probabilities[String(r)];
   need(f.race_number===r&&g.race_number===r&&same(sorted(f.programs),sorted(g.programs))&&Object.keys(p).length===Object.keys(q).length&&f.programs.every(k=>typeof q[k]==='number'&&Math.abs(q[k]-p[k])<1e-9),'exact canonical PWIN field');
  }
  const t=s.tickets[0],hit=t.hit_rate_display;
  if(fallback.length)need(t.legs.every(l=>l.race_number!==3||l.programs.length>=2),'no single in Low fallback field');
  const out={...e,minimum_total_cents:s.minimum_total_cents,currency:s.currency,play_status:s.play_status,hit_rate_display:hit,recommendation:s.play_status==='PASS'?'Pass. Reference only.':s.play_status==='CONDITIONAL'?'Conditional.':'Play.',tickets:[{...e.tickets[0],legs:t.legs,combinations:t.combinations,total_cents:t.total_cents,hit_rate_display:hit,notes:t.combinations+' combinations; '+hit+' modeled hit.'}]};
  need(t.total_cents>=s.minimum_total_cents,'official minimum');verifyFinishedSequence(out,e);assertTicketFloor(out);return out;
 });
 // This witness contains no private selection audit. It is generated only
 // after exact independent review of the sealed artifacts by this receiver.
 return {sequences,witness:{kind:COMPETITIVE_MORNING_SCOPE,policy_sha256:policy,source_card_sha256:cardHash,tri_sha256:wire.tri_sha256,f4_sha256:wire.f4_sha256,candidate_sha256:approvedPins.candidate_sha256,source_expectation_sha256:approvedPins.source_expectation_sha256,audit_file_sha256:approvedPins.audit_file_sha256,menu_sha256:approvedPins.menu_sha256,notice_sha256:approvedPins.notice_sha256,pci_sha256:approvedPins.pci_sha256,sequence_count:sequences.length,...(fallback.length?{confidence_fallback:OWNER_LOW_CONFIDENCE_FALLBACK,confidence_fallback_races:[3]}:{}),verified_at:review.clock.now,...(lateInitial?{late_initial_recovery:true,staged_at:stagingAt,first_post_utc:new Date(lateInitialFirstPost(postTimes,releaseAt)).toISOString()}: {})}};
}

// The immutable private stage is authenticated by the existing stage checksum.
// Recheck witness structure and projected source/menu bindings on every stage read.
export function verifyCompetitiveMorningWitness(row,batch){
 const w=row.competitive_morning_witness,c=row.card,policy=policyFor(c.track);
 need(batch.finished_output_authority===COMPETITIVE_MORNING_AUTHORITY&&c.formula_version===COMPETITIVE_MORNING_AUTHORITY&&c.status==='initial_current'&&c.revision===1&&w?.kind===COMPETITIVE_MORNING_SCOPE&&w.policy_sha256===policy,'verified initial stage witness');
 need(row.canonical_source&&w.source_card_sha256===row.canonical_source.sha256&&w.source_card_sha256===c.source_input_sha256&&w.tri_sha256===row.canonical_source.tri_sha256&&w.f4_sha256===row.canonical_source.f4_sha256,'witness canonical lineage');
 need(['candidate_sha256','source_expectation_sha256','audit_file_sha256','menu_sha256','notice_sha256','pci_sha256'].every(k=>hash(w[k]))&&w.sequence_count===c.sequences.length&&utc(w.verified_at),'complete initial review witness');
 if(batch.initial_release_mode===LATE_INITIAL_PICK_MODE){need(w.late_initial_recovery===true&&utc(w.staged_at)&&Date.parse(w.verified_at)>=Date.parse(batch.release_at)&&Date.parse(w.verified_at)<=Date.parse(w.staged_at)&&w.first_post_utc===new Date(lateInitialFirstPost(c.post_times_by_race,batch.release_at)).toISOString()&&(lateInitialBeforePost(c.post_times_by_race,batch.release_at,Date.parse(w.staged_at))||ownerLateBelmontInitial(batch.date,w.source_card_sha256,batch.release_at,Date.parse(w.staged_at))),'late initial witness clock');}
 else need(batch.initial_release_mode===undefined&&w.late_initial_recovery===undefined&&Date.parse(w.verified_at)<Date.parse(batch.release_at),'normal initial witness clock');
 for(const s of c.sequences){need(s.currency===currencyFor(c.track)&&Number.isSafeInteger(s.minimum_total_cents)&&s.minimum_total_cents>=s.tickets[0].unit_cents&&s.minimum_total_cents%s.tickets[0].unit_cents===0&&s.tickets.every(t=>t.total_cents>=s.minimum_total_cents),'verified official minimum');verifyFinishedSequence(s,s);assertTicketFloor(s);}
 return true;
}

