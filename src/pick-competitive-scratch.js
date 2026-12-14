import {verifyCompetitiveMorningWitness,COMPETITIVE_MORNING_AUTHORITY} from './pick-competitive-morning.js';
// Delivery adapter only. The private V0.9.4 selector and frozen scoring are never run here.
// A separate, approved sealed intake supplies independent source and audit pins.
import {COMPETITIVE_REVISION_AUTHORITY,COMPETITIVE_WIRE_POLICY,COMPETITIVE_POLICY_SHA256,verifyCompetitiveAudit} from './pick-competitive-revision.js';
import {preflightReferenceControllerShadow} from './pick-reference-preflight.js';
import {verifyFinishedSequence} from './finished-pick-delivery.js';
import {sequenceRaceNumbers,sequenceKey} from './pick-sequence-legs.js';
import {assertTicketFloor} from './pick-ticket-hard-floor.js';
export const NATIVE_CAD_POLICY_SHA256='7102c4d95e7db0845813f3e121e41fcd420bc54de4e302b862bcbfa1d7475332';
export const COMPETITIVE_SCRATCH_SCOPE='OWNER_AUTHORIZED_FULL_DAY_SCRATCH';
export const COMPETITIVE_SCRATCH_POLICY=COMPETITIVE_REVISION_AUTHORITY;
const need=(v,m)=>{if(!v)throw Error('Competitive scratch release: '+m)};
const hash=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const sha=async raw=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(raw))),x=>x.toString(16).padStart(2,'0')).join('');
const stable=x=>Array.isArray(x)?x.map(stable):x&&typeof x==='object'?Object.fromEntries(Object.keys(x).sort().map(k=>[k,stable(x[k])])):x;
const same=(a,b)=>JSON.stringify(stable(a))===JSON.stringify(stable(b));
const key=s=>JSON.stringify([s.name,sequenceRaceNumbers(s),s.tickets?.[0]?.unit_cents??s.unit_cents]);
// Freshness is established at the original independent qualification. Only a
// separately pinned, immutable clock can survive queue transport, and only
// inside the existing same-day 30-minute official-evidence window.
const utc=x=>typeof x==='string'&&x.endsWith('Z')&&Number.isFinite(Date.parse(x));
const eastern=x=>{const p=Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date(x)).map(z=>[z.type,z.value]));return p.year+'-'+p.month+'-'+p.day;};
export async function verifyCompetitiveScratchClock({clock,approvedPins,date,publishedAt,proof}){
 const t=Date.parse(publishedAt),c=Date.parse(clock?.now);
 need(Number.isFinite(t)&&Number.isFinite(c)&&c<=t,'fresh real qualification clock');
 if(approvedPins.review_clock_sha256===undefined){
  need(t-c<=60000&&t<Date.parse(clock.valid_until),'fresh real qualification clock');
  return true;
 }
 need(hash(approvedPins.review_clock_sha256)&&await sha(JSON.stringify(stable(clock)))===approvedPins.review_clock_sha256,'independent immutable scratch review clock');
 need(utc(publishedAt)&&utc(clock.now)&&utc(clock.checked_at)&&utc(clock.valid_until)&&Date.parse(clock.checked_at)<=c&&c-Date.parse(clock.checked_at)<=60000&&c<Date.parse(clock.valid_until),'fresh original independent scratch qualification clock');
 const verified=Date.parse(proof?.verified_at),notice=Date.parse(proof?.latest_notice_received_at);
 need(utc(proof?.verified_at)&&Number.isFinite(notice)&&notice<=c&&notice<=verified&&verified<=t&&t-verified<=1800000&&t-c<=1800000,'current official evidence and scratch review queue cutoff');
 need(eastern(c)===date&&eastern(t)===date&&eastern(verified)===date&&eastern(notice)===date,'current scratch racing date');
 return true;
}
export async function acceptCompetitiveScratch({review,approvedPins,parentRaw,parentMetadata,priorCardRaw,currentCardRaw,proof,expected,pciMetadata,publishedAt,initialStage,normalizeInitial}){
 const currency=JSON.parse(currentCardRaw).track_name==='Woodbine'?'CAD':'USD',policy=currency==='CAD'?NATIVE_CAD_POLICY_SHA256:COMPETITIVE_POLICY_SHA256;
 need(review?.kind===COMPETITIVE_SCRATCH_POLICY&&review.scope===COMPETITIVE_SCRATCH_SCOPE&&review.policy_sha256===policy,'explicit competitive scratch policy');
 need(approvedPins?.policy_sha256===policy&&approvedPins.scope===COMPETITIVE_SCRATCH_SCOPE,'independent approved scratch control');
 const [parent,card,wire,source]=[parentRaw,currentCardRaw,review.wire_raw,review.source_raw].map(JSON.parse);
 need(parent.date===card.race_date&&parent.track===card.track_name&&wire.mode==='scratch'&&wire.release_scope===COMPETITIVE_SCRATCH_SCOPE&&wire.formula_version===COMPETITIVE_WIRE_POLICY&&wire.policy_sha256===policy&&source.policy_sha256===policy,'current scratch edition identity');
 need(parentMetadata?.customer_publish_approved==='true'&&parentMetadata.content_sha256===await sha(parentRaw),'actual previously approved parent');
 if(parent.formula_version===COMPETITIVE_SCRATCH_POLICY){
  if(parent.status==='initial_current')await verifyCompetitiveInitialParent({parent,parentRaw,parentMetadata,initialStage,normalizeInitial,priorCardRaw,publishedAt});
  else await verifyCompetitiveScratchSeal(parent,parentRaw,parentMetadata);
 }
 need(wire.revision===parent.revision+1&&wire.source_sha256===proof.dashboard_sha256&&wire.parent_sha256===await sha(parentRaw)&&wire.source_sha256===await sha(currentCardRaw)&&parent.source_input_sha256===await sha(priorCardRaw),'exact actual current/parent source');
 need(approvedPins.parent_sha256===wire.parent_sha256&&approvedPins.prior_source_card_sha256===parent.source_input_sha256&&approvedPins.source_card_sha256===wire.source_sha256&&approvedPins.official_changes_sha256===proof.official_changes_sha256&&hash(proof.official_changes_sha256),'approved field and notice identity');
 need(['tri_sha256','f4_sha256'].every(k=>wire[k]===card.model_receipts?.[k]&&approvedPins[k]===wire[k]),'actual frozen receipt pair');
 await verifyCompetitiveScratchClock({clock:review.clock,approvedPins,date:card.race_date,publishedAt,proof});
 for(const [rawKey,pinKey,sourceKey] of [['official_menu_raw','menu_sha256','menu_sha256'],['official_notice_raw','notice_sha256','notice_sha256'],['confidence_raw','pci_sha256','pci_sha256']]){
  need(typeof review[rawKey]==='string'&&hash(approvedPins[pinKey])&&await sha(review[rawKey])===approvedPins[pinKey]&&approvedPins[pinKey]===source.source?.[sourceKey],'independent '+rawKey);
 }
 const [menu,notice,confidence]=[review.official_menu_raw,review.official_notice_raw,review.confidence_raw].map(JSON.parse);
 need([menu,notice,confidence].every(x=>x.date===card.race_date&&x.track===card.track_name&&x.source_card_sha256===wire.source_sha256),'source artifact scope');
 need(menu.status==='VERIFIED_MENU'&&notice.status==='VERIFIED_ROSTER'&&confidence.status==='VERIFIED_CONFIDENCE'&&notice.official_changes_sha256===proof.official_changes_sha256&&notice.parent_sha256===wire.parent_sha256&&notice.prior_source_sha256===parent.source_input_sha256&&same(notice.affected_races,source.affected_races)&&same(notice.started_pool_ids,source.legacy_parent_authority?.started_pool_ids),'official notice and approved menu evidence');
 need(same(confidence.model_receipts,card.model_receipts),'confidence lineage');
 const coupled=menu.coupled_interests??{};
 const proofGroups=Object.fromEntries(proof.races.filter(r=>r.coupled_interests?.length).map(r=>[String(r.race_number),r.coupled_interests]));
 const view=g=>Object.fromEntries(Object.entries(g).map(([r,gs])=>[r,gs.map(({program,members,official_url,official_evidence_sha256})=>({program,members,official_url,official_evidence_sha256}))]));
 need(same(coupled,notice.retained_coupled_interests??{})&&same(view(coupled),view(proofGroups)),'explicit unchanged coupled interest source parity');
 need(currency==='USD'||menu.cost_basis==='NATIVE_CAD_CENTS_SAME_NOMINAL_THRESHOLDS_NO_FX','explicit native CAD cost basis');
 const ratings={};for(const r of card.races){
  const ps=r.entries.map(h=>h.program_number).sort(),conf=confidence.ratings?.[String(r.race_number)];
  need(same(ps,[...(notice.active_programs?.[String(r.race_number)]??[])].sort())&&conf&&same(ps,Object.keys(conf).sort())&&Object.values(conf).every(v=>['H','M','L'].includes(v)),'current roster/confidence parity');
  for(const [p,v] of Object.entries(conf))ratings[r.race_number+'/'+p]=v;
 }
 need(Object.keys(notice.active_programs).length===card.races.length&&Object.keys(confidence.ratings).length===card.races.length,'complete current field');
 need(pciMetadata?.pci_parent_sha256===wire.source_sha256&&typeof pciMetadata.pci_levels==='string'&&await sha(pciMetadata.pci_levels)===pciMetadata.pci_levels_sha256,'frozen PCI metadata');
 const actualRatings=Object.fromEntries(pciMetadata.pci_levels.split(',').filter(Boolean).map(s=>s.split('=')));
 need(same(actualRatings,ratings),'actual customer PCI differs');
 const menus=new Map(menu.pools.map(p=>[p.id,p]));
 const oldMenu=new Map(parent.sequences.map(s=>[key(s),s]));
 need(menus.size===menu.pools.length&&menus.size===wire.sequences.length,'complete independent menu');
 for(const s of wire.sequences){
  const m=menus.get(s.pool_id);
  const prior=oldMenu.get(key(s));
  need(prior&&(prior.minimum_total_cents===undefined||prior.minimum_total_cents===m?.minimum_total_cents)&&(prior.currency===undefined||prior.currency===m?.currency),'issued minimum/currency changed');
  need(m&&m.name===s.name&&same(m.races,sequenceRaceNumbers(s))&&m.unit_cents===s.unit_cents&&m.minimum_total_cents===s.minimum_total_cents&&m.currency===s.currency&&m.currency===currency&&m.post_time_utc===s.post_time_utc&&m.minimum_evidence&&m.currency_evidence,'actual wagering metadata');
 }
 need(review.pins?.private_audit_sha256===wire.private_audit_sha256,'independent audit binding');
 await verifyCompetitiveAudit(review,review.audit_raw,approvedPins,policy);
 const r=await preflightReferenceControllerShadow(review.wire_raw,review.source_raw,review.pins,review.clock,parentRaw,{prior:priorCardRaw,current:currentCardRaw,coupled});
 need(r.legacy_parent_verified&&r.actual_parent_verified&&r.reference_count===expected.length&&r.menu_count===expected.length&&r.publication_eligible===false,'complete independently qualified references');
 const byKey=new Map(wire.sequences.map(s=>[key(s),s]));need(byKey.size===expected.length,'complete finished menu');
 const built=expected.map(e=>{
  const s=byKey.get(key(e));need(s&&s.reference_state==='RECTANGLE'&&s.tickets?.length===1,'source-certified reference required');
  const t=s.tickets[0],out={...e,minimum_total_cents:s.minimum_total_cents,currency:s.currency,play_status:s.play_status,hit_rate_display:t.hit_rate_display,recommendation:s.play_status==='PASS'?'Pass. Reference only.':s.play_status==='CONDITIONAL'?'Conditional.':'Play.',tickets:[{...e.tickets[0],legs:t.legs,combinations:t.combinations,total_cents:t.total_cents,hit_rate_display:t.hit_rate_display,notes:t.combinations+' combinations; '+t.hit_rate_display+' modeled hit.'}]};
  // Existing v1 menu, canonical field order and presentation are retained.
  verifyFinishedSequence(out,e);assertTicketFloor(out);return out;
 });
 return {sequences:built,reviewSha256:await sha(review.audit_raw),parentSha256:wire.parent_sha256};
}
// A competitive morning edition is not a scratch revision. Accept it only
// through the authenticated immutable initial stage supplied by the publisher.
export async function verifyCompetitiveInitialParent({parent,parentRaw,parentMetadata,initialStage,normalizeInitial,priorCardRaw,publishedAt}){
 const md=parentMetadata,stage=initialStage,meta=stage?.file?.customMetadata;
 need(parent.formula_version===COMPETITIVE_MORNING_AUTHORITY&&parent.status==='initial_current'&&parent.revision===1,'initial parent identity');
 need(md?.customer_publish_approved==='true'&&md.content_sha256===await sha(parentRaw)&&md.source_sha256===parent.source_input_sha256&&md.revision==='1','approved initial parent bytes');
 need(typeof stage?.raw==='string'&&meta?.stage_only==='true'&&hash(meta.sha256)&&await sha(stage.raw)===meta.sha256&&md.initial_stage_sha256===meta.sha256,'authenticated immutable initial stage');
 const batch=JSON.parse(stage.raw),rows=batch.tracks?.filter(r=>r.card?.track===parent.track);
 need(batch.date===parent.date&&batch.prescratch===true&&batch.revision===1&&rows?.length===1&&md.staged_release_at===batch.release_at&&Number.isFinite(Date.parse(publishedAt))&&Date.parse(batch.release_at)<=Date.parse(publishedAt),'released initial stage identity');
 const row=rows[0];verifyCompetitiveMorningWitness(row,batch);
 need(typeof normalizeInitial==='function'&&JSON.stringify(normalizeInitial(row.card))===parentRaw,'exact issued stage projection');
 need(typeof priorCardRaw==='string'&&await sha(priorCardRaw)===parent.source_input_sha256,'exact original canonical parent');
 const prior=JSON.parse(priorCardRaw);need(prior.race_date===parent.date&&prior.track_name===parent.track&&prior.projection_status==='prescratch'&&prior.model_receipts?.tri_sha256===row.canonical_source.tri_sha256&&prior.model_receipts?.f4_sha256===row.canonical_source.f4_sha256,'initial parent receipt pair');
 return true;
}
export async function verifyCompetitiveScratchSeal(card,raw,metadata){
 need(card.formula_version===COMPETITIVE_SCRATCH_POLICY&&card.status==='scratch_updated'&&card.publication_mode==='owner-approved-gpt'&&metadata?.pick_competitive_scratch_policy===COMPETITIVE_SCRATCH_SCOPE,'distinct published scratch authority');
 need(hash(metadata.pick_competitive_scratch_review_sha256)&&hash(metadata.pick_competitive_parent_sha256)&&metadata.content_sha256===await sha(raw)&&metadata.source_sha256===card.source_input_sha256&&metadata.revision===String(card.revision)&&Number.isFinite(Date.parse(metadata.published_at)),'published current scratch seal');
 for(const s of card.sequences){need(card.track==='Woodbine'?s.currency==='CAD':s.currency===undefined||s.currency==='USD','published native currency');if(s.minimum_total_cents!==undefined)need(Number.isSafeInteger(s.minimum_total_cents)&&s.minimum_total_cents>=s.tickets[0].unit_cents&&s.minimum_total_cents%s.tickets[0].unit_cents===0&&s.tickets[0].total_cents>=s.minimum_total_cents,'published minimum');verifyFinishedSequence(s,s);assertTicketFloor(s);}
 return true;
}
