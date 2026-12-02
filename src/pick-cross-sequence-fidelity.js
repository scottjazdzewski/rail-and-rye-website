// Owner-approved forward construction policy, independent of TRI/F4/SQR coefficients.
import {normalizeV32Legs} from "./pick-tickets-v32.js";
import {sequenceQuality} from "./pick-tickets-sqr.js";
import {assertTicketFloor} from "./pick-ticket-hard-floor.js";
export const PICK_CSF_VERSION="CSF-1.1";
export const PICK_CSF_BUDGET_EFFECTIVE_DATE="2026-12-03";
export const usesCSFBudget=date=>typeof date==="string"&&date>=PICK_CSF_BUDGET_EFFECTIVE_DATE;
export const PICK_CSF_EFFECTIVE_DATE="2026-12-02";
export const usesCSF=date=>typeof date==="string"&&date>=PICK_CSF_EFFECTIVE_DATE;
const eps=1e-12;
const need=(v,m)=>{if(!v)throw Error("PICK_CSF: "+m)};
const ranked=l=>[...l.entries].sort((a,b)=>b.pwin-a.pwin||(a.program<b.program?-1:a.program>b.program?1:0));
const max=x=>Math.max(0,...x);
const spread=t=>Math.max(...t.leg_coverage)-Math.min(...t.leg_coverage);
const objective=(t,scale)=>Math.log(t.hit_probability)-t.total_cents/100/scale;
const signature=x=>JSON.stringify(x.picks);
export function reconcileCrossSequenceFidelity(rows,{allowBudgetFlex=false,protectBaselineCore=false,unrestrictedBudget=false,fieldSizeAware=false}={}){
 const fields=new Map(),core=new Map();
 for(const r of rows){
  const ls=normalizeV32Legs(r.legs),t=r.baseline.ticket;
  need(ls.length===t.picks.length&&r.unit>0,"invalid baseline");
  for(const [i,l] of ls.entries()){
   const a=ranked(l),key=JSON.stringify(a);
   if(fields.has(l.race_number))need(fields.get(l.race_number)===key,"conflicting overlapping field");
   else fields.set(l.race_number,key);
   const old=core.get(l.race_number),n=ls.length,k=t.picks[i].length;
   if(!old||n<old.length||n===old.length&&k>old.count)core.set(l.race_number,{length:n,count:k,programs:t.picks[i]});
  }
 }
 return rows.map(r=>{
  const ls=normalizeV32Legs(r.legs),base=r.baseline.ticket,scale=base.soft_cost_scale_dollars;
  need(Number.isFinite(scale)&&scale>0,"missing cost scale");
  const opts=ls.map((l,i)=>{
   const a=ranked(l),wanted=new Set(core.get(l.race_number).programs);let mass=0;const result=[];
   for(let k=1;k<=a.length;k++){
    mass+=a[k-1].pwin;
    if(mass>=.4&&(!protectBaselineCore||base.picks[i].every(p=>!wanted.has(p)||a.slice(0,k).some(e=>e.program===p))))result.push({picks:a.slice(0,k).map(e=>e.program),mass,missing:a.slice(k).reduce((v,e)=>v+(wanted.has(e.program)?e.pwin:0),0),largest:max(a.slice(k).filter(e=>wanted.has(e.program)).map(e=>e.pwin))});
   }
   return result;
  });
  const omission=t=>ls.reduce((v,l,i)=>v+l.entries.reduce((s,e)=>s+(core.get(l.race_number).programs.includes(e.program)&&!t.picks[i].includes(e.program)?e.pwin:0),0),0);
  const largestOmission=t=>max(ls.flatMap((l,i)=>l.entries.filter(e=>core.get(l.race_number).programs.includes(e.program)&&!t.picks[i].includes(e.program)).map(e=>e.pwin)));
  let best=base,bestMissing=omission(base),bestLargest=largestOmission(base);
  const score0=objective(base,scale);
  // No fixed percentage or dollar limit in CSF 1.3: a candidate must satisfy
  // log(H)-C/S >= score0+log(.90). Since H <= 1, this is a rigorous upper
  // bound on cost, not a discretionary betting cap. Also bound by full field.
  const fullFieldCombos=ls.reduce((n,l)=>n*l.entries.length,1);
  const objectiveBound=Math.min(fullFieldCombos,Math.floor(Math.max(base.combinations,(-score0-Math.log(.90))*scale*100/r.unit)+1e-8));
  const expansionLimit=unrestrictedBudget?objectiveBound:Math.floor(base.combinations*1.25);
  const minimum=opts.map(o=>o[0]?.picks.length??Infinity),suffix=[1];
  for(let i=minimum.length-1;i>=0;i--)suffix.unshift(suffix[0]*minimum[i]);
  let cap=base.combinations,expanded=false,sameBudget=null;
  function visit(i,n,h,missing,largest,picks,cov){
   if(unrestrictedBudget&&expanded&&Math.log(h)-(n*suffix[i]*r.unit/100/scale)<score0+Math.log(.90)-eps)return;
   if(n*suffix[i]>cap||largest>bestLargest+eps||Math.abs(largest-bestLargest)<=eps&&missing>bestMissing+eps)return;
   if(i===ls.length){
    const t={...base,picks,leg_coverage:cov,combinations:n,total_cents:n*r.unit,hit_probability:h};
    if(h<base.hit_probability*.85-eps||objective(t,scale)<score0+Math.log(.90)-eps)return;
    if(protectBaselineCore&&t.total_cents>=base.total_cents&&h<base.hit_probability-eps)return;
    if(expanded&&(largest>=sameBudget.largest-eps||h<sameBudget.ticket.hit_probability-eps))return;
    if(protectBaselineCore&&expanded&&ls.some((l,j)=>sameBudget.ticket.picks[j].some(p=>core.get(l.race_number).programs.includes(p)&&!picks[j].includes(p))))return;
    const better=largest<bestLargest-eps||Math.abs(largest-bestLargest)<=eps&&missing<bestMissing-eps;
    const equal=Math.abs(largest-bestLargest)<=eps&&Math.abs(missing-bestMissing)<=eps;
    // Do not change an already faithful ticket just for cosmetic uniformity.
    if(better||equal&&(bestLargest<largestOmission(base)-eps||bestMissing<omission(base)-eps)&&(spread(t)<spread(best)-eps||Math.abs(spread(t)-spread(best))<=eps&&(objective(t,scale)>objective(best,scale)+eps||Math.abs(objective(t,scale)-objective(best,scale))<=eps&&(t.total_cents<best.total_cents||t.total_cents===best.total_cents&&signature(t)<signature(best))))){
     best=t;bestMissing=missing;bestLargest=largest;
    }
    return;
   }
   for(const o of opts[i])visit(i+1,n*o.picks.length,h*o.mass,missing+o.missing,Math.max(largest,o.largest),[...picks,o.picks],[...cov,o.mass]);
  }
  if(bestMissing>eps)visit(0,1,1,0,0,[],[]);
  sameBudget={ticket:best,largest:bestLargest,missing:bestMissing};
  // Spend extra only to protect a strictly stronger shared connector than the best
  // same-budget result, without losing modeled hit probability versus that result.
  if(allowBudgetFlex&&bestLargest>eps){
   cap=expansionLimit;expanded=true;
   if(cap>base.combinations)visit(0,1,1,0,0,[],[]);
  }
  const changed=signature(best)!==signature(base);
  return {ticket:best,classification:r.baseline.classification==="PASS"?"PASS":sequenceQuality(r.legs,best).classification,
   audit:{version:fieldSizeAware?"CSF-1.4":unrestrictedBudget?"CSF-1.3":protectBaselineCore?"CSF-1.2":allowBudgetFlex?PICK_CSF_VERSION:"CSF-1.0",baseline_core_nonregression:protectBaselineCore,...(fieldSizeAware?{field_size_construction:base.field_size_construction,adjusted_cost_scale_dollars:scale}:{}),changed,budget_flex_used:best.total_cents>base.total_cents,budget_cap_cents:(allowBudgetFlex?expansionLimit:base.combinations)*r.unit,search_bound_basis:unrestrictedBudget?"MATHEMATICAL_OBJECTIVE_FEASIBILITY":"LEGACY_COMBINATION_LIMIT",same_budget_cost_cents:sameBudget.ticket.total_cents,same_budget_hit:sameBudget.ticket.hit_probability,same_budget_largest_connector_omission:sameBudget.largest,core_omission_before:omission(base),core_omission_after:bestMissing,largest_connector_omission_before:largestOmission(base),largest_connector_omission_after:bestLargest,exception:bestMissing>eps?"BUDGET_OR_MODELED_OBJECTIVE_BOUND":null,baseline_cost_cents:base.total_cents,baseline_hit:base.hit_probability}};
 });
}
export function applyFidelityTicket(sequence,legs,result){
 const t=result.ticket,old=sequence.tickets[0],hit=(100*t.hit_probability).toFixed(1)+"%";
 const next={...sequence,play_status:result.classification,hit_rate_display:hit,recommendation:"",tickets:[{...old,notes:"",combinations:t.combinations,total_cents:t.total_cents,hit_rate_display:hit,legs:t.picks.map((programs,i)=>({race_number:legs[i].race_number,programs}))}]};
 assertTicketFloor(next);return next;
}
