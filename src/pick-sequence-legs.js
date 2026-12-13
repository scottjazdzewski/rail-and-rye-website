import {explicitPoolIdentity} from './pick-reference-contract.js';
// Official ordered win-based sequence legs. No implicit inclusion of intervening races.
// Legacy consecutive sequences retain their original wire format.
export function sequenceRaceNumbers(s){
 const a=s?.start_race,b=s?.end_race;
 if(!Number.isSafeInteger(a)||!Number.isSafeInteger(b)||a<1||b<a||b>99)throw Error("Invalid sequence bounds");
 if(s.leg_races===undefined)return Array.from({length:b-a+1},(_,i)=>a+i);
 const r=s.leg_races;
 if(!Array.isArray(r)||r.length<3||r.length>6||r[0]!==a||r.at(-1)!==b||r.some((v,i)=>!Number.isSafeInteger(v)||v<1||v>99||i>0&&v<=r[i-1]))throw Error("Invalid explicit official sequence legs");
 return [...r];
}
export function sequenceMenu(s){
 const r=sequenceRaceNumbers(s);
 if(s.reference_state!==undefined)return ['EXPLICIT_POOL_V2',...explicitPoolIdentity(s,r)];
 return [s.name,s.start_race,s.end_race,s.tickets?.[0]?.unit_cents,...(s.leg_races!==undefined?[r]:[])];
}
export const sequenceKey=s=>JSON.stringify(sequenceMenu(s));
export function virtualSequence(s){
 const rr=sequenceRaceNumbers(s);
 if(s.leg_races===undefined)throw Error("Explicit sequence required");
 const map=new Map(rr.map((r,i)=>[r,i+1]));
 const {leg_races,...q}=s;
 return {...q,name:"Pick "+rr.length,start_race:1,end_race:rr.length,race_fields:s.race_fields.map(f=>({...f,race_number:map.get(f.race_number)})),review_probabilities:Object.fromEntries(rr.map((r,i)=>[String(i+1),s.review_probabilities[String(r)]])),tickets:s.tickets.map(t=>({...t,legs:t.legs.map(l=>({...l,race_number:map.get(l.race_number)}))}))};
}
