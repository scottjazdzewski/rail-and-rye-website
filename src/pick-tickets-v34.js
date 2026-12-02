import {usesCSF,usesCSFBudget,reconcileCrossSequenceFidelity,applyFidelityTicket} from "./pick-cross-sequence-fidelity.js";
// Owner-approved engineering lock effective 2026-11-24. Private production review only.
// V3.3 remains a reproducible baseline; scoring and customer release gates stay unchanged.
import {exactV32Frontier,normalizeV32Legs} from "./pick-tickets-v32.js";
import {sequenceQuality} from "./pick-tickets-sqr.js";
import {enforceTicketFloor,PICK_CONSTRUCTION_LOCK} from "./pick-ticket-hard-floor.js";
export const PICK_V34_ENGINE="V3.4-TRI-ONLY-LENGTH-SENSITIVE-TRIAL-A";
export const PICK_V34_TRIAL_SCALES=Object.freeze({3:15,4:30,5:60,6:120});
export const PICK_V34_EFFECTIVE_DATE="2026-11-24";
export const usesV34=date=>typeof date==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(date)&&date>=PICK_V34_EFFECTIVE_DATE;
export const hasV34ReceiptPair=card=>["tri_sha256","f4_sha256"].every(k=>/^[0-9a-f]{64}$/i.test(String(card?.model_receipts?.[k]||"")));
export function fieldSizeConstructionScale(legs){
 const normalized=normalizeV32Legs(legs),base=PICK_V34_TRIAL_SCALES[normalized.length];
 if(!base)throw Error("Unsupported wager length");
 const geometricMean=Math.exp(normalized.reduce((s,l)=>s+Math.log(l.entries.length),0)/normalized.length);
 return {base,geometricMean,multiplier:Math.max(1,geometricMean/8),referenceFieldSize:8};
}
export function chooseV34(legs,unit,{fieldSizeAware=false}={}){
 const fieldScale=fieldSizeAware?fieldSizeConstructionScale(legs):null;
 const scale=fieldScale?fieldScale.base*fieldScale.multiplier:PICK_V34_TRIAL_SCALES[legs.length];
 if(!scale)throw Error("Unsupported wager length");
 const frontier=exactV32Frontier(legs,unit);
 let best=null,objective=-Infinity;
 for(const x of frontier){
  const score=Math.log(x.hit_probability)-x.total_cents/100/scale;
  if(best===null||score>objective||(score===objective&&x.total_cents<best.total_cents)){
   best=x;objective=score;
  }
 }
 if(!best||!Number.isFinite(objective))throw Error("No feasible ticket");
 const normalized=normalizeV32Legs(legs);
 const marginal_opportunity_cost=[];
 for(let i=0;i<normalized.length;i++){
  const leg=normalized[i],picks=best.picks[i],mass=best.leg_coverage[i];
  const otherCombos=best.combinations/picks.length;
  const otherMass=best.leg_coverage.reduce((p,m,j)=>i===j?p:p*m,1);
  const byProgram=new Map(leg.entries.map(x=>[x.program,x.pwin]));
  let cumulative=0;
  for(const [j,program] of picks.entries()){
   const p=byProgram.get(program),before=cumulative;
   cumulative+=p;
   marginal_opportunity_cost.push({race_number:leg.race_number,program,
    status:j===0?"BASE_SELECTION":"ADDITIONAL_COVERAGE",
    additional_combinations:otherCombos,additional_cost_cents:otherCombos*unit,
    additional_sequence_hit_probability:p*otherMass,
    additional_objective_score:before>0?Math.log(cumulative/before)-otherCombos*unit/100/scale:null});
  }
 }
 return {...best,engine:PICK_V34_ENGINE,soft_cost_scale_dollars:scale,
  minimum_leg_coverage:null,frontier_points:frontier.length,marginal_opportunity_cost,
  ...(fieldScale?{field_size_construction:fieldScale}:{}),
  qualified_for_publication:false};
}
export const PICK_BALANCED_EFFECTIVE_DATE="2026-11-29";
export function chooseProductionTicket(legs,unit,{fieldSizeAware=false}={}){
 const base=chooseV34(legs,unit,{fieldSizeAware});
 let classification=sequenceQuality(legs,base).classification;
 if(fieldSizeAware&&base.field_size_construction.multiplier>1){
  const legacy=chooseProductionTicket(legs,unit);if(legacy.classification==="PASS")classification="PASS";
 }
 return {...enforceTicketFloor(legs,unit,base,classification),baseline:base};
}
const pct=x=>(x*100).toFixed(1)+"%";
// One production constructor for initial editions, fresh scratch revisions and
// construction-only corrections. The original V3.4 remains research-only.
export function constructProductionSequence(sequence,legs,{mode="fresh",fieldSizeAware=false}={}){
 const old=sequence.tickets?.[0],unit=old?.unit_cents;
 if(!Number.isSafeInteger(unit)||unit<=0||![3,4,5,6].includes(legs.length)||legs.length!==sequence.end_race-sequence.start_race+1||legs.some((l,i)=>l.race_number!==sequence.start_race+i))throw Error("Incomplete sequence menu");
 normalizeV32Legs(legs);
 let base,locked;
 if(mode==="correction"){
  const picks=old.legs.map(l=>l.programs);
  const coverage=legs.map((l,i)=>picks[i].reduce((v,k)=>v+l.entries.find(e=>e.program_number===k).pwin,0));
  base={picks,leg_coverage:coverage,combinations:old.combinations,total_cents:old.total_cents,hit_probability:coverage.reduce((a,b)=>a*b,1),soft_cost_scale_dollars:PICK_V34_TRIAL_SCALES[legs.length]};
  locked=enforceTicketFloor(legs,unit,base,sequence.play_status);
 }else if(mode==="fresh"){
  locked=chooseProductionTicket(legs,unit,{fieldSizeAware});base=locked.baseline;
 }else throw Error("Unsupported production construction mode");
 const a=locked.ticket;
 if(a.leg_coverage.some(v=>v<.4)||a.total_cents>base.total_cents&&locked.classification!=="PASS")throw Error("Production construction lock failed");
 const hit=pct(a.hit_probability);
 return {sequence:{...sequence,play_status:locked.classification,recommendation:"",hit_rate_display:hit,race_fields:legs.map(l=>({race_number:l.race_number,programs:l.entries.map(e=>e.program_number)})),review_probabilities:Object.fromEntries(legs.map(l=>[String(l.race_number),Object.fromEntries(l.entries.map(e=>[e.program_number,e.pwin*100]))])),tickets:[{...old,notes:"",combinations:a.combinations,total_cents:a.total_cents,hit_rate_display:hit,legs:a.picks.map((programs,i)=>({race_number:legs[i].race_number,programs}))}]},ticket:a,baseline:base,classification:locked.classification};
}
export function buildV34TrialCard(review){
 if(!review?.review_only||!usesV34(review.date)||
    review.formula_version!=="V3.3-TRI-ONLY-SINGLE-RECTANGLE-COVER50")
  throw Error("Only a current-date audited source review is eligible for V3.4");
 const cardwide=usesCSF(review.date)?constructProductionCard(review.sequences,{date:review.date}):null;
 const sequences=review.sequences.map((s,index)=>{
  const old=s.tickets?.[0];
  if(s.tickets?.length!==1||!old||!s.race_fields||!s.review_probabilities)throw Error("Complete audited V3.3 source required");
  const legs=s.race_fields.map(l=>({race_number:l.race_number,entries:l.programs.map(program=>({
   program_number:program,pwin:s.review_probabilities[String(l.race_number)]?.[program]/100
  }))}));
  if(legs.length!==s.end_race-s.start_race+1||legs[0].race_number!==s.start_race)throw Error("Wrong sequence field");
  const production=review.date>=PICK_BALANCED_EFFECTIVE_DATE?(cardwide?.[index]??constructProductionSequence(s,legs)):null;
  const base=production?production.baseline:chooseV34(legs,old.unit_cents);
  const locked=production??{ticket:base,classification:sequenceQuality(legs,base).classification};
  const x=locked.ticket,quality={...sequenceQuality(legs,x),classification:locked.classification};
  const ticket={...old,combinations:x.combinations,total_cents:x.total_cents,
   legs:x.picks.map((programs,i)=>({race_number:legs[i].race_number,programs})),
   hit_rate_display:pct(x.hit_probability),notes:""};
  return {...s,play_status:quality.classification,recommendation:"",
   hit_rate_display:ticket.hit_rate_display,tickets:[ticket],upload_change:null,
   review_meta:{method:PICK_V34_ENGINE,soft_cost_scale_dollars:x.soft_cost_scale_dollars,
    minimum_leg_coverage:review.date>=PICK_BALANCED_EFFECTIVE_DATE?.4:null,construction_lock:review.date>=PICK_BALANCED_EFFECTIVE_DATE?PICK_CONSTRUCTION_LOCK:null,selected_leg_coverage:x.leg_coverage,
    marginal_opportunity_cost:x.marginal_opportunity_cost,frontier_points:x.frontier_points,
    stage:s.review_meta?.stage,publication_qualified:false,
    profitability_validation:"NOT_PERFORMED",sequence_quality:quality,
    comparison_v33:{combinations:old.combinations,total_cents:old.total_cents,
      hit_rate_display:old.hit_rate_display,legs:old.legs}}
  };
 });
 return {...review,formula_version:PICK_V34_ENGINE,optimizer_basis:PICK_V34_ENGINE,
  review_only:true,sequences,source_type:"PRIVATE_AUDITED_TRI_V34_ENGINEERING_LOCK"};
}

// Card-wide constructor: future initial stages and fresh scratch revisions use
// exactly the same baseline + connector reconciliation. Historical corrections
// and previously issued dates retain the prior construction rules.
export function constructProductionCard(sequences,{date="",mode="fresh",fieldFor=null,csfVersion=null}={}){
 if(csfVersion!==null&&!["CSF-1.0","CSF-1.1","CSF-1.2","CSF-1.3","CSF-1.4"].includes(csfVersion))throw Error("Unknown CSF version");
 const version=csfVersion??(usesCSFBudget(date)?"CSF-1.2":"CSF-1.0");
 const rows=sequences.map(s=>{
  const legs=fieldFor?fieldFor(s):s.race_fields.map(f=>({race_number:f.race_number,entries:f.programs.map(program_number=>({program_number,pwin:s.review_probabilities[String(f.race_number)][program_number]/100}))}));
  const built=constructProductionSequence(s,legs,{mode,fieldSizeAware:usesCSF(date)&&version==="CSF-1.4"&&mode==="fresh"});
  return {legs,built,unit:s.tickets[0].unit_cents,baseline:{ticket:built.ticket,classification:built.classification}};
 });
 if(!usesCSF(date)||mode!=="fresh")return rows.map(r=>r.built);
 const results=reconcileCrossSequenceFidelity(rows,{allowBudgetFlex:version!=="CSF-1.0",protectBaselineCore:["CSF-1.2","CSF-1.3","CSF-1.4"].includes(version),unrestrictedBudget:["CSF-1.3","CSF-1.4"].includes(version),fieldSizeAware:version==="CSF-1.4"});
 return rows.map((r,i)=>({...r.built,...results[i],sequence:applyFidelityTicket(r.built.sequence,r.legs,results[i])}));
}
