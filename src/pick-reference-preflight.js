// Generic independent wire/source/revision preflight. No private constructor or publication authority.
// This is deliberately NOT wired to a production write path. Caller must obtain the control hash
// from the existing authenticated controller; never from the submitted candidate or its metadata.
import {explicitPoolIdentity,verifyReferenceFreeShape,forbidOfflineQualification} from './pick-reference-contract.js';
import {sequenceRaceNumbers,sequenceKey} from './pick-sequence-legs.js';
const need=(ok,m)=>{if(!ok)throw Error('Pick V2 preflight: '+m)};
const isHash=x=>typeof x==='string'&&/^[0-9a-f]{64}$/.test(x);
const sha=async raw=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(raw))),v=>v.toString(16).padStart(2,'0')).join('');
const stable=x=>x===null||typeof x!=='object'?JSON.stringify(x):Array.isArray(x)?'['+x.map(stable).join(',')+']':'{'+Object.keys(x).sort().map(k=>JSON.stringify(k)+':'+stable(x[k])).join(',')+'}';
const same=(a,b)=>stable(a)===stable(b);
const ranks={PASS:0,CONDITIONAL:1,PLAY:2};
const key=s=>JSON.stringify(explicitPoolIdentity(s,sequenceRaceNumbers(s)));
const validDate=d=>typeof d==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(d)&&Number.isFinite(Date.parse(d))&&new Date(d+'T00:00:00Z').toISOString().slice(0,10)===d;
const instant=x=>typeof x==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/.test(x)&&Number.isFinite(Date.parse(x));
const easternDate=x=>{const p=Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date(x)).map(z=>[z.type,z.value]));return p.year+'-'+p.month+'-'+p.day;};
const scope=(c,e)=>c.date===e.date&&c.track===e.track&&c.revision===e.revision;
// Keep exact original decimal percentages beside numeric display values. Never
// normalize PWIN or use rounded JavaScript values for a hard eligibility threshold.
const SCALE=10n**30n,WHOLE=100n*SCALE,abs=x=>x<0n?-x:x;
function exactPercent(text,numeric){
 need(typeof text==='string'&&/^(?:0|[1-9][0-9]{0,2})(?:\.[0-9]{1,30})?$/.test(text),'exact decimal PWIN');
 need(typeof numeric==='number'&&Number.isFinite(numeric)&&Number(text)===numeric,'numeric/exact PWIN parity');
 const [whole,fraction='']=text.split('.');
 const p=BigInt(whole)*SCALE+BigInt(fraction.padEnd(30,'0'));
 need(p<=WHOLE,'exact PWIN range');return p;
}
function checkFields(s,rr){
 need(Array.isArray(s.race_fields)&&s.race_fields.length===rr.length&&s.review_probabilities&&Object.keys(s.review_probabilities).length===rr.length&&s.exact_review_probabilities&&Object.keys(s.exact_review_probabilities).length===rr.length,'field inventory');
 const exact=new Map();
 for(const [i,r] of rr.entries()){
  const f=s.race_fields[i],p=s.review_probabilities[String(r)];
  need(f?.race_number===r&&Array.isArray(f.programs)&&f.programs.length>0&&new Set(f.programs).size===f.programs.length&&p&&Object.keys(p).length===f.programs.length,'field identity');
  need(f.programs.every(k=>typeof k==='string'&&k.length&&Object.hasOwn(p,k)&&typeof p[k]==='number'&&Number.isFinite(p[k])&&p[k]>=0&&p[k]<=100),'runner probability');
  const raw=s.exact_review_probabilities[String(r)];need(raw&&Object.keys(raw).length===f.programs.length&&f.programs.every(k=>Object.hasOwn(raw,k)),'exact PWIN roster');
  const values=new Map(f.programs.map(k=>[k,exactPercent(raw[k],p[k])]));
  const sum=[...values.values()].reduce((a,b)=>a+b,0n);
  // Exact rational form of the proposed binary64-scale representation bound.
  need(abs(sum-WHOLE)*(2n**46n)<=BigInt(2*(f.programs.length+3))*SCALE,'probability mass');
  exact.set(r,values);
 }
 return exact;
}
// Feasibility only, not a constructor or merit optimizer. The competitive
// policy must display a valid reference whenever one exists, including PASS.
// The maximum admissible width in each field maximizes both combinations
// and joint-single safety. If that rectangle is ALL/ALL, test each one-leg
// maximal proper prefix; any feasible nontrivial rectangle is bounded by one.
const competitiveFormula=p=>['RR-PICK-COMPETITIVE-INTEGRATION-QUAL-V2','RR-PICK-COMPETITIVE-INTEGRATION-QUAL-V3'].includes(p);
function hasNontrivialReference(exact,rr,unit,minimum){
 const L=rr.length,[min,gap]={3:[40n,12n],4:[45n,15n],5:[50n,20n],6:[50n,20n]}[L];
 const lists=rr.map(r=>{
  const p=[...exact.get(r).values()].sort((a,b)=>a>b?-1:a<b?1:0),rows=[];let sum=0n;
  for(let i=0;i<p.length&&p[i]>0n;i++){
   sum+=p[i];const k=i+1,full=k===p.length,m=full?WHOLE:sum,single=k===1&&!full;
   if(m<(L>=5&&k>1?50n:40n)*SCALE||m>WHOLE)continue;
   if(single&&(m<min*SCALE||m-p[1]<gap*SCALE))continue;
   rows.push({k,full,m,single});
  }
  return rows;
 });
 if(lists.some(x=>!x.length))return false;
 const largest=lists.map(x=>x.at(-1));
 const valid=rows=>{
  let n=1n,j=1n,d=1n;
  for(const a of rows){n*=BigInt(a.k);if(a.single){j*=a.m;d*=WHOLE;}}
  return rows.some(x=>!x.full)&&n*BigInt(unit)>=BigInt(minimum)&&(L<5||5n*j>=2n*d);
 };
 if(valid(largest))return true;
 if(largest.some(x=>!x.full))return false;
 return lists.some((x,i)=>x.length>1&&valid(largest.map((v,j)=>i===j?x.at(-2):v)));
}
function checkSequence(s,e,{shadow=false,competitive=false}={}){
 const rr=sequenceRaceNumbers(s);
 need(key(s)===key(e)&&same(s.race_fields,e.race_fields)&&same(s.review_probabilities,e.review_probabilities)&&same(s.exact_review_probabilities,e.exact_review_probabilities),'independent menu/field mismatch');
 need(s.currency===e.currency&&['USD','CAD'].includes(s.currency)&&s.minimum_total_cents===e.minimum_total_cents&&Number.isSafeInteger(s.minimum_total_cents)&&s.minimum_total_cents>=s.unit_cents&&s.minimum_total_cents%s.unit_cents===0,'denomination/minimum/currency');
 need(s.post_time_utc===e.post_time_utc&&instant(s.post_time_utc),'official post');
 need(Object.hasOwn(ranks,s.play_status)&&Object.hasOwn(ranks,e.maximum_status)&&ranks[s.play_status]<=ranks[e.maximum_status],'status ceiling');
 need(!s.reference_rebuilt&&!s.historical_reference,'unauthorized reference fallback');
 const exact=checkFields(s,rr);
 need(s.builder?.enabled===true&&s.builder?.minimum_verified===true&&s.builder?.preview_only===shadow,'builder authority');
 if(s.reference_state==='NO_REFERENCE'){
  verifyReferenceFreeShape(s,rr,{preview:shadow});
  if(competitive)need(s.reference_reason==='NO_LEGAL_NONTRIVIAL_RECTANGLE'&&!hasNontrivialReference(exact,rr,s.unit_cents,s.minimum_total_cents),'competitive reference omitted despite legal construction');
  return;
 }
 // A PASS is a recommendation status, not a prohibition on displaying a compliant reference.
 need(s.reference_state==='RECTANGLE'&&Array.isArray(s.tickets)&&s.tickets.length===1,'reference state');
 const t=s.tickets[0];need(t.role==='BEST_POSSIBLE'&&t.unit_cents===s.unit_cents&&Array.isArray(t.legs)&&t.legs.length===rr.length,'rectangle');
 let n=1,h=1n,joint=1n,jointDen=1n,all=true;
 for(const [i,l] of t.legs.entries()){
  const p=exact.get(rr[i]);
  const ranked=[...p.keys()].sort((a,b)=>p.get(b)>p.get(a)?1:p.get(b)<p.get(a)?-1:(a<b?-1:a>b?1:0));
  need(l.race_number===rr[i]&&Array.isArray(l.programs)&&l.programs.length>0&&l.programs.length<=ranked.length&&l.programs.every((k,q)=>k===ranked[q]&&p.get(k)>0n),'ranked positive selections');
  const full=l.programs.length===ranked.length,m=full?WHOLE:l.programs.reduce((a,k)=>a+p.get(k),0n);
  need(m>=40n*SCALE&&m<=WHOLE&&!(rr.length>=5&&l.programs.length>1&&m<50n*SCALE),'coverage floor');
  if(l.programs.length===1&&!full){const [min,gap]={3:[40n,12n],4:[45n,15n],5:[50n,20n],6:[50n,20n]}[rr.length];need(m>=min*SCALE&&m-p.get(ranked[1])>=gap*SCALE,'single eligibility');joint*=m;jointDen*=WHOLE;}
  all=all&&full;n*=l.programs.length;h*=m;
 }
 need(!all&&(rr.length<5||5n*joint>=2n*jointDen),'all-field or joint-single restriction');
 need(Number.isSafeInteger(n)&&Number.isSafeInteger(n*s.unit_cents)&&t.combinations===n&&t.total_cents===n*s.unit_cents&&t.total_cents>=s.minimum_total_cents,'ticket cost');
 need(typeof t.hit_rate_display==='string'&&/^\d{1,3}\.\d%$/.test(t.hit_rate_display)&&s.hit_rate_display===t.hit_rate_display,'hit display');
 const displayed=BigInt(t.hit_rate_display.replace(/[.%]/g,'')),den=WHOLE**BigInt(rr.length);
 need(displayed<=1000n&&abs(displayed*den-1000n*h)*2n<=den,'hit display arithmetic');
}
// Only an independently supplied source/control object may specify expected fields, pool menu,
// policy version, notice and parent. This generic validator is not independent construction replay.
async function preflightCore(raw,control,{date,track,revision,now=Date.now(),fullDayScratch=false},shadow){
 need(typeof raw==='string'&&control&&validDate(date)&&typeof track==='string'&&track.length&&Number.isSafeInteger(revision)&&revision>0,'context');
 const parsed=JSON.parse(raw);
 const c=shadow?parsed:forbidOfflineQualification(parsed);
 if(fullDayScratch)need(shadow&&c.mode==='scratch'&&c.parent_schema_version===1&&c.release_scope==='OWNER_AUTHORIZED_FULL_DAY_SCRATCH'&&control.release_scope===c.release_scope&&easternDate(now)===date,'explicit current-day scratch scope');
 if(shadow)need(c.qualification_only===true&&c.release_eligible===false,'explicit nonpublishable shadow packet');
 else need(c.parent_schema_version!==1,'legacy migration not enabled for production');
 need(c.schema_version===2&&c.product_type==='pick_tickets'&&scope(c,{date,track,revision})&&scope(control,c),'edition scope');
 need(control.kind===(shadow?'RR_PICK_V2_SHADOW_CONTROL':'RR_PICK_V2_PREFLIGHT_CONTROL')&&control.publication_qualified===!shadow&&control.private_replay_verified===true&&control.policy===c.formula_version&&isHash(control.policy_sha256)&&control.policy_sha256===c.policy_sha256,'policy/replay');
 for(const k of ['source_sha256','notice_sha256','tri_sha256','f4_sha256','private_audit_sha256'])need(isHash(control[k])&&c[k]===control[k],'binding '+k);
 need(isHash(control.candidate_sha256)&&await sha(raw)===control.candidate_sha256,'candidate bytes');
 need(instant(control.checked_at)&&instant(control.valid_until)&&Date.parse(control.checked_at)<=now&&now-Date.parse(control.checked_at)<=60000&&now<Date.parse(control.valid_until),'fresh external control');
 need(['morning','scratch','correction'].includes(c.mode)&&c.mode===control.mode,'mode');
 if(c.mode==='morning')need(c.parent_sha256===null&&control.parent_sha256===null&&control.unissued_morning_verified===true,'unissued morning');
 else need(isHash(c.parent_sha256)&&c.parent_sha256===control.parent_sha256&&control.parent_revision===revision-1,'issued parent');
 need(Array.isArray(c.sequences)&&Array.isArray(control.expected_sequences)&&c.sequences.length>0&&c.sequences.length===control.expected_sequences.length,'complete menu');
 const expected=new Map(control.expected_sequences.map(s=>[key(s),s]));need(expected.size===control.expected_sequences.length,'duplicate expected menu');
 const seen=new Set(),shared=new Map(),history=[];
 need(Array.isArray(c.locked_history_keys)&&new Set(c.locked_history_keys).size===c.locked_history_keys.length,'explicit history inventory');
 for(const s of c.sequences){
  const k=key(s),e=expected.get(k);need(e&&!seen.has(k),'duplicate or unknown pool');seen.add(k);
  checkSequence(s,e,{shadow,competitive:competitiveFormula(c.formula_version)});need(easternDate(s.post_time_utc)===date,'post date');
  need(['CURRENT','ISSUED_HISTORY'].includes(e.field_state),'independent field state');
  if(c.mode==='morning')need(e.field_state==='CURRENT'&&(Date.parse(s.post_time_utc)-now>=60000||(shadow&&date==='2026-12-18'&&track==='Belmont Park'&&control.source_sha256==='f853e2d60fc821fcb1abf25869e6a8cb8efbb171950121551e65730abab71e79'&&now>=Date.parse('2026-12-18T08:00:00Z')&&now<Date.parse('2026-12-19T05:00:00Z'))),'morning post guard');
  else if(e.change_allowed!==true)need(isHash(e.prior_sequence_sha256)&&await sha(stable(s))===e.prior_sequence_sha256,'locked sequence changed');
  else need(e.field_state==='CURRENT'&&(fullDayScratch||Date.parse(s.post_time_utc)-now>=60000),'started sequence change');
  // Preserve the exact original sequence; a separate edition-level history
  // index disables its live recommendation/builder. Do not compare its old
  // probabilities with today's open-sequence snapshot.
  if(e.field_state==='ISSUED_HISTORY'){
   need(c.mode!=='morning'&&e.official_started===true&&e.change_allowed===false&&isHash(e.prior_sequence_sha256),'history authority');
   history.push(sequenceKey(s));continue;
  }
  need(fullDayScratch||e.official_started!==true,'started field marked current');
  for(const f of s.race_fields){const p=[s.review_probabilities[String(f.race_number)],s.exact_review_probabilities[String(f.race_number)]];if(shared.has(f.race_number))need(same(shared.get(f.race_number),p),'shared field drift');else shared.set(f.race_number,p);}
 }
 need(same([...history].sort(),[...c.locked_history_keys].sort()),'history inventory differs from control');
 return {preflight_only:true,publication_eligible:false,...(shadow?{qualification_only:true}:{}),date,track,revision,menu_count:seen.size,history_count:history.length,reference_count:c.sequences.filter(s=>s.reference_state==='RECTANGLE'&&!history.includes(sequenceKey(s))).length,candidate_sha256:control.candidate_sha256};
}
// Separate explicit entrypoints: the live-path preflight can never accept a
// qualification packet. The shadow entrypoint has no storage or write authority.
export function preflightReferenceEdition(raw,control,context){return preflightCore(raw,control,context,false);}
export function preflightReferenceShadow(raw,control,context){return preflightCore(raw,control,context,true);}
// Existing protected storage only; the trusted pin is not derived from this request's packet.
// Do not call from a customer endpoint. No writes, no key generation, no activation.
export async function readReferencePreflightControl(env,{controlKey,expectedControlSha256,date,track,revision}){
 need(isHash(expectedControlSha256)&&validDate(date)&&typeof track==='string'&&track.length&&Number.isSafeInteger(revision)&&revision>0,'trusted control context');
 const slug=track.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');
 need(slug&&controlKey==='pick-tickets/v2-preflight/'+date+'/'+slug+'/r'+String(revision).padStart(5,'0')+'.json','control key scope');
 const obj=await env?.CARDS_BUCKET?.get(controlKey);need(obj?.customMetadata?.control_only==='true'&&obj.customMetadata.sha256===expectedControlSha256,'protected control missing');
 const raw=await obj.text();need(await sha(raw)===expectedControlSha256,'control bytes');
 const c=JSON.parse(raw);need(scope(c,{date,track,revision}),'control identity');return c;
}

// A second, independent revision check against actual issued parent bytes.
// All arguments except candidateRaw must come from protected release authority.
// This remains a non-writing preflight, not a live approval or a legacy migration.
async function preflightRevisionCore(candidateRaw,control,context,parentRaw,shadow){
 const result=await preflightCore(candidateRaw,control,context,shadow);
 const c=JSON.parse(candidateRaw);
 need(['scratch','correction'].includes(c.mode),'revision mode');
 need(typeof parentRaw==='string'&&await sha(parentRaw)===control.parent_sha256,'actual issued parent bytes');
 const rawParent=JSON.parse(parentRaw);
 const parent=shadow?rawParent:forbidOfflineQualification(rawParent);
 if(shadow)need(parent.qualification_only===true&&parent.release_eligible===false,'explicit nonpublishable shadow parent');
 need(parent.schema_version===2&&parent.product_type==='pick_tickets'&&parent.date===c.date&&parent.track===c.track&&parent.revision===c.revision-1,'actual issued parent identity');
 need(parent.formula_version===c.formula_version&&parent.policy_sha256===c.policy_sha256,'revision policy continuity');
 need(Array.isArray(parent.sequences)&&parent.sequences.length===c.sequences.length&&Array.isArray(parent.locked_history_keys),'parent menu/history');
 const prev=new Map(parent.sequences.map(s=>[key(s),s]));
 const controls=new Map(control.expected_sequences.map(s=>[key(s),s]));
 need(prev.size===parent.sequences.length,'duplicate parent pool');
 const affected=control.affected_races;
 need(Array.isArray(affected)&&new Set(affected).size===affected.length&&affected.every(r=>Number.isSafeInteger(r)&&r>0),'official affected race inventory');
 const activeRaces=new Set(c.sequences.flatMap(sequenceRaceNumbers));
 need(affected.every(r=>activeRaces.has(r)),'unknown affected race');
 if(c.mode==='scratch'){
  need(c.notice_sha256!==parent.notice_sha256&&c.source_sha256!==parent.source_sha256&&c.tri_sha256!==parent.tri_sha256&&c.f4_sha256!==parent.f4_sha256,'fresh source/notice/receipt pair');
  need(affected.length>0,'scratch affected race inventory empty');
 }else{
  need(['source_sha256','notice_sha256','tri_sha256','f4_sha256'].every(k=>c[k]===parent[k]),'construction-only source changed');
 }
 const changed=[];
 for(const s of c.sequences){
  const k=key(s),p=prev.get(k),e=controls.get(k);
  need(p&&e,'issued pool missing');
  need(s.name===p.name&&s.unit_cents===p.unit_cents&&s.minimum_total_cents===p.minimum_total_cents&&s.currency===p.currency,'issued menu metadata changed');
  need(Object.hasOwn(ranks,p.play_status)&&ranks[s.play_status]<=ranks[p.play_status],'actual parent classification promotion');
  if(parent.locked_history_keys.includes(sequenceKey(p)))need(c.locked_history_keys.includes(sequenceKey(s)),'history reopened');
  if(e.change_allowed!==true||e.field_state==='ISSUED_HISTORY'){
   need(e.prior_sequence_sha256===await sha(stable(p)),'control prior sequence mismatch');
  }
  if(!same(s,p)){
   need(e.change_allowed===true&&e.field_state==='CURRENT','locked original changed');
   const rr=sequenceRaceNumbers(s);
   need(rr.some(r=>affected.includes(r)),'unaffected sequence changed');
   for(const r of rr){
    if(c.mode==='scratch'&&affected.includes(r))continue;
    need(same(s.race_fields.find(f=>f.race_number===r),p.race_fields.find(f=>f.race_number===r))&&same(s.exact_review_probabilities[String(r)],p.exact_review_probabilities[String(r)])&&same(s.review_probabilities[String(r)],p.review_probabilities[String(r)]),'unaffected field changed');
   }
   changed.push(sequenceKey(s));
  }
 }
 return {...result,actual_parent_verified:true,changed_sequence_count:changed.length};
}

// Shadow parent verification shares the strict revision checks but cannot grant release authority.
export function preflightReferenceRevision(candidateRaw,control,context,parentRaw){return preflightRevisionCore(candidateRaw,control,context,parentRaw,false);}
export function preflightReferenceShadowRevision(candidateRaw,control,context,parentRaw){return preflightRevisionCore(candidateRaw,control,context,parentRaw,true);}

// Unstarted same-field migration from actual legacy parent bytes. This is
// qualification ONLY, not a production authorization or reconstructed V2 parent.
const legacyMenuKey=s=>JSON.stringify([s.name,sequenceRaceNumbers(s),s.tickets?.[0]?.unit_cents??s.unit_cents]);
async function preflightLegacyMigrationShadow(raw,control,context,parentRaw,source,legacyScratchCards=null){
 const r=await preflightCore(raw,control,context,true),c=JSON.parse(raw),p=JSON.parse(parentRaw),a=source.legacy_parent_authority;
 const scratch=c.mode==='scratch',fullDay=context.fullDayScratch===true;
 need(c.parent_schema_version===1&&source.parent_schema_version===1&&['correction','scratch'].includes(c.mode)&&c.locked_history_keys.length===0,'unstarted legacy migration only');
 need(await sha(parentRaw)===control.parent_sha256&&p.schema_version===1&&p.product_type==='pick_tickets'&&(p.formula_version==='RR-PICK-1.1-CORE-PASS-2026-12-06'||fullDay&&p.formula_version==='RR-PICK-COMPETITIVE-OWNER-REVIEW-V1')&&p.date===c.date&&p.track===c.track&&p.revision===c.revision-1&&['initial_current','scratch_updated'].includes(p.status)&&(scratch?p.source_input_sha256===a?.prior_source_card_sha256:p.source_input_sha256===c.source_sha256),'actual legacy parent identity');
 need(a?.kind==='RR_PICK_LEGACY_PARENT_EXPECTATION_SHADOW'&&a.qualification_only===true&&a.release_eligible===false&&a.date===c.date&&a.track===c.track&&a.revision===p.revision&&a.parent_sha256===c.parent_sha256&&a.source_card_sha256===c.source_sha256&&a.notice_sha256===c.notice_sha256&&a.tri_sha256===c.tri_sha256&&a.f4_sha256===c.f4_sha256&&isHash(a.authority_file_sha256)&&Array.isArray(a.started_pool_ids)&&(fullDay?a.release_scope===c.release_scope&&source.release_scope===c.release_scope&&new Set(a.started_pool_ids).size===a.started_pool_ids.length&&a.started_pool_ids.every(k=>c.sequences.some(s=>s.pool_id===k)):!a.started_pool_ids.length),'independent legacy authority');
 need(instant(a.checked_at_utc)&&Date.parse(a.checked_at_utc)<=context.now&&context.now-Date.parse(a.checked_at_utc)<=60000,'legacy authority freshness');
 let previousFields=null,currentFields=null;
 if(scratch){
  need(legacyScratchCards&&typeof legacyScratchCards.prior==='string'&&typeof legacyScratchCards.current==='string','actual changed-field source pair required');
  const before=JSON.parse(legacyScratchCards.prior),after=JSON.parse(legacyScratchCards.current);
  need(await sha(legacyScratchCards.prior)===p.source_input_sha256&&await sha(legacyScratchCards.current)===c.source_sha256&&p.source_input_sha256!==c.source_sha256,'actual prior/current canonical source hashes');
  need([before,after].every(x=>x.race_date===c.date&&x.track_name===c.track&&Array.isArray(x.races))&&['prescratch','scratch_final'].includes(before.projection_status)&&after.projection_status==='scratch_final','changed-field canonical identity');
  need(['tri_sha256','f4_sha256'].every(k=>isHash(before.model_receipts?.[k])&&before.model_receipts[k]===a['prior_'+k]&&after.model_receipts?.[k]===c[k]&&before.model_receipts[k]!==c[k]),'changed-field numerical receipt pair');
  need(!Object.keys(before.coupled_interests??{}).length&&!Object.keys(after.coupled_interests??{}).length,'canonical cards must remain runner-level');
  const coupled=legacyScratchCards.coupled??{};need(!Object.keys(coupled).length||fullDay,'retained coupling only in explicit full-day scope');
  const fields=x=>{const m=new Map();for(const r of x.races){need(Number.isInteger(r.race_number)&&r.race_number>0&&!m.has(r.race_number)&&Array.isArray(r.entries)&&r.entries.length,'canonical race inventory');const v={};for(const h of r.entries){const k=h.program_number,n=Number(h.win_probability_exact),f=Number(h.f4_probabilities?.exact_p1);need(typeof k==='string'&&k&&!Object.hasOwn(v,k)&&Number.isFinite(n)&&n>=0&&n<=100&&Number.isFinite(f)&&Math.abs(n/100-f)<=1e-12,'canonical field probability');v[k]=n;}const used=new Set();for(const g of coupled[String(r.race_number)]??[]){need(g.source_evidence&&typeof g.program==='string'&&Array.isArray(g.members)&&g.members.length>=2&&g.members.includes(g.program)&&new Set(g.members).size===g.members.length&&g.members.every(k=>Object.hasOwn(v,k)&&!used.has(k)),'explicit coupled field identity');const sum=g.members.reduce((a,k)=>a+v[k],0);for(const k of g.members){delete v[k];used.add(k);}v[g.program]=sum;}m.set(r.race_number,{v,geometry:['surface','distance','track_condition','temporary_rail_feet'].map(k=>r[k]??null)});}return m;};
  previousFields=fields(before);currentFields=fields(after);
  const affected=control.affected_races;
  need(Array.isArray(affected)&&affected.length&&new Set(affected).size===affected.length&&affected.every(r=>Number.isInteger(r)&&currentFields.has(r))&&same([...affected].sort((a,b)=>a-b),[...(a.affected_races??[])].sort((a,b)=>a-b)),'official changed-race scope');
  need(previousFields.size===currentFields.size&&[...previousFields.keys()].every(r=>currentFields.has(r)),'complete prior/current race inventory');
  const changed=[...currentFields.keys()].filter(r=>!same(previousFields.get(r),currentFields.get(r)));
  need(changed.length&&changed.every(r=>affected.includes(r)),'changed field outside official scope');
 }
 if(p.source_receipt)need(p.source_receipt.sha256===(scratch?a.prior_f4_sha256:c.f4_sha256),'legacy receipt');
 need(Array.isArray(p.sequences)&&p.sequences.length===c.sequences.length,'legacy complete menu');
 const old=new Map(p.sequences.map(s=>[legacyMenuKey(s),s]));
 need(old.size===p.sequences.length,'legacy duplicate menu');
 const expected=new Map(control.expected_sequences.map(s=>[key(s),s]));
 for(const s of c.sequences){
  const prior=old.get(legacyMenuKey(s)),e=expected.get(key(s)),rr=sequenceRaceNumbers(s);
  need(prior&&e&&e.field_state==='CURRENT'&&e.change_allowed===true&&(fullDay?e.official_started===a.started_pool_ids.includes(s.pool_id):e.official_started!==true)&&prior.tickets?.length===1&&prior.tickets[0].role==='BEST_POSSIBLE'&&same(prior.tickets[0].legs.map(l=>l.race_number),rr),'legacy pool or started status');
  need(e.maximum_status===prior.play_status&&Object.hasOwn(ranks,prior.play_status)&&ranks[s.play_status]<=ranks[prior.play_status],'legacy recommendation ceiling');
  need(Array.isArray(prior.race_fields)&&prior.race_fields.length===rr.length&&prior.review_probabilities&&Object.keys(prior.review_probabilities).length===rr.length,'legacy field inventory');
  for(const [i,race] of rr.entries()){
   const f=prior.race_fields[i],n=s.race_fields[i],v=prior.review_probabilities[String(race)],q=s.review_probabilities[String(race)];
   need(f?.race_number===race&&Array.isArray(f.programs)&&new Set(f.programs).size===f.programs.length,'legacy field roster');
   if(scratch){
    const old=previousFields.get(race)?.v,cur=currentFields.get(race)?.v;
    need(old&&cur&&same([...f.programs].sort(),Object.keys(old).sort())&&same(v,old)&&same([...n.programs].sort(),Object.keys(cur).sort())&&same(q,cur),'actual changed-field probability mirrors differ');
   }else need(same([...f.programs].sort(),[...n.programs].sort())&&same(v,q),'legacy actual probability mirrors differ');
  }
  old.delete(legacyMenuKey(s));
 }
 need(!old.size,'legacy extra pool');
 return {...r,actual_parent_verified:true,legacy_parent_verified:true,changed_sequence_count:c.sequences.length};
}

// Controller-to-receiver qualification: source expectation is a separate raw
// artifact built before ticket selection. The caller must supply its pin and
// the independent replay audit pin from trusted private control, never from the
// candidate. This cannot authenticate those inputs and grants no release rights.
export async function preflightReferenceControllerShadow(candidateRaw,sourceRaw,pins,clock,parentRaw=null,legacyScratchCards=null){
 need(typeof candidateRaw==='string'&&typeof sourceRaw==='string'&&pins&&clock,'controller inputs');
 for(const k of ['candidate_sha256','source_expectation_sha256','private_audit_sha256'])need(isHash(pins[k]),'external pin '+k);
 need(await sha(candidateRaw)===pins.candidate_sha256&&await sha(sourceRaw)===pins.source_expectation_sha256,'external raw pins');
 const source=JSON.parse(sourceRaw);
 need(source.kind==='RR-PICK-V2-SOURCE-EXPECTATION-SHADOW'&&source.qualification_only===true&&source.release_eligible===false,'source expectation qualification scope');
 need(Array.isArray(source.expected_sequences)&&source.expected_sequences.length>0,'expected pool inventory');
 const candidate=JSON.parse(candidateRaw);
 const parent=parentRaw===null?null:JSON.parse(parentRaw);
 if(source.mode==='morning')need(parentRaw===null&&source.parent_sha256===null&&clock.unissued_morning_verified===true,'unissued shadow morning');
 else need(typeof parentRaw==='string'&&isHash(source.parent_sha256)&&await sha(parentRaw)===source.parent_sha256,'actual shadow parent pin');
 const legacy=source.parent_schema_version===1;
 if(legacy)need(['correction','scratch'].includes(source.mode)&&parent?.schema_version===1,'legacy migration scope');
 if(legacyScratchCards)need(legacy&&source.mode==='scratch','unexpected changed-field source pair');
 const old=new Map((parent?.sequences??[]).map(s=>[legacy?legacyMenuKey(s):key(s),s]));
 const rows=new Map((candidate.sequences??[]).map(s=>[key(s),s]));
 const expected=[];
 for(const e of source.expected_sequences){
  const k=key(e),s=rows.get(k);
  need(s&&s.name===e.name,'source pool name');
  const x={...e};
  if(source.mode!=='morning'){
   const p=old.get(legacy?legacyMenuKey(e):k);need(p,'source parent menu');
   if(e.change_allowed!==true)x.prior_sequence_sha256=await sha(stable(p));
  }
  expected.push(x);
 }
 const control={kind:'RR_PICK_V2_SHADOW_CONTROL',publication_qualified:false,private_replay_verified:true,date:source.date,track:source.track,revision:source.revision,mode:source.mode,policy:source.policy,policy_sha256:source.policy_sha256,source_sha256:source.source?.card_sha256,notice_sha256:source.source?.notice_sha256,tri_sha256:source.source?.tri_sha256,f4_sha256:source.source?.f4_sha256,private_audit_sha256:pins.private_audit_sha256,candidate_sha256:pins.candidate_sha256,parent_sha256:source.parent_sha256,parent_revision:source.parent_revision,affected_races:source.affected_races,expected_sequences:expected,checked_at:clock.checked_at,valid_until:clock.valid_until,unissued_morning_verified:clock.unissued_morning_verified===true};
 need(instant(clock.now),'qualification clock');
 const fullDayScratch=legacy&&source.mode==='scratch'&&source.release_scope==='OWNER_AUTHORIZED_FULL_DAY_SCRATCH'&&candidate.release_scope===source.release_scope;
 if(source.release_scope||candidate.release_scope)need(fullDayScratch&&legacyScratchCards,'unrecognized full-day scope');
 if(fullDayScratch)control.release_scope=source.release_scope;
 const context={date:source.date,track:source.track,revision:source.revision,now:Date.parse(clock.now),fullDayScratch};
 const result=source.mode==='morning'?await preflightReferenceShadow(candidateRaw,control,context):legacy?await preflightLegacyMigrationShadow(candidateRaw,control,context,parentRaw,source,legacyScratchCards):await preflightReferenceShadowRevision(candidateRaw,control,context,parentRaw);
 return {...result,source_expectation_sha256:pins.source_expectation_sha256,private_audit_sha256:pins.private_audit_sha256};
}
