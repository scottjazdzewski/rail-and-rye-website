import {verifyFinishedSequence} from './finished-pick-delivery.js';
export const CT_AUTH='RR-PICK-charles-town-core-owner-2026-12-09',CT_POLICY='RR-PICK-CT-CORE-REVIEW-2026-12-09',CT_SCOPE='OWNER_AUTHORIZED_CHARLES_TOWN_REPLACEMENT',CT_PIN='52b700a58b76fb5cd90e6db1c88f5365b9744de370cb29b0c6187a060eea21b2';
const need=(x,m)=>{if(!x)throw Error('CT_CORE_REVIEW: '+m)},eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b),close=(a,b)=>Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<1e-10;
export function verifyCT(parent,next,row){
 verifyFinishedSequence(next,parent);
 const o=parent.tickets[0],t=next.tickets[0],target=parent.name==='Pick 3'&&[1,3,5].includes(parent.start_race);
 const prior=o.legs.map(l=>l.programs),expected=prior.map((l,j)=>target&&j===1?l.slice(0,3):l);
 const hit=legs=>legs.reduce((h,l)=>h*l.programs.reduce((a,k)=>a+parent.review_probabilities[String(l.race_number)][k],0)/100,1);
 need(row&&eq(row.menu,[parent.name,parent.start_race,parent.end_race,o.unit_cents])&&row.status===parent.play_status&&next.play_status===parent.play_status&&o.role===t.role&&o.title===t.title&&eq(row.prior_path,prior)&&row.prior_N===o.combinations&&close(row.prior_H,hit(o.legs)),'issued parent');
 need(eq(row.path,expected)&&eq(t.legs.map(l=>l.programs),expected)&&row.N===t.combinations&&close(row.H,hit(t.legs))&&t.total_cents<=o.total_cents,'review outcome');
 if(target){
  need(o.legs[1].programs.length===(parent.start_race===5?4:5)&&t.legs[1].programs.length===3&&row.reason==='OWNER_CORE_TAIL_TRIM','specific authorized trim');
  const p=parent.review_probabilities[String(t.legs[1].race_number)],rank=Object.keys(p).sort((a,b)=>p[b]-p[a]||(a<b?-1:a>b?1:0));
  need(eq(t.legs[1].programs,rank.slice(0,3))&&t.legs[1].programs.reduce((a,k)=>a+p[k],0)>=65,'natural three-contender coverage');
 }else need(eq(parent,next)&&row.reason==='RETAIN_CURRENT_REVIEWED_CONSTRUCTION','untargeted sequence changed');
 return true;
}
