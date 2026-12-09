import {sequenceRaceNumbers,sequenceKey} from './pick-sequence-legs.js';
// Generic finished-product delivery contract. This module never constructs or ranks selections.
const need=(ok,msg)=>{if(!ok)throw Error("Finished Pick output: "+msg);};
const hash=x=>typeof x==="string"&&/^[a-f0-9]{64}$/.test(x);
const menu=sequenceKey;
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
export const FINISHED_PICK_AUTHORITY="CSF-1.4";
export const RR_PICK_FINISHED_AUTHORITY="RR-PICK-1.0-2026-12-05";
export const QUALITY_FINISHED_AUTHORITY="RR-PICK-1.1-QUALITY-2026-12-05";
export const CORE_PASS_FINISHED_AUTHORITY="RR-PICK-1.1-CORE-PASS-2026-12-06";
export function verifyFinishedSequence(s,expected){
 need(s&&expected&&menu(s)===menu(expected),"menu identity");
 need(s.tickets?.length===1&&s.tickets[0].role==="BEST_POSSIBLE"&&["PLAY","CONDITIONAL","PASS"].includes(s.play_status),"ticket presentation");
 const rr=sequenceRaceNumbers(s);
 need(Array.isArray(s.race_fields)&&s.race_fields.length===rr.length&&same(s.race_fields,expected.race_fields)&&same(s.review_probabilities,expected.review_probabilities),"canonical field identity");
 const t=s.tickets[0];need(Array.isArray(t.legs)&&t.legs.length===s.race_fields.length,"leg inventory");
 let n=1,h=1;
 for(const [i,l] of t.legs.entries()){
  const f=s.race_fields[i],v=s.review_probabilities[String(f.race_number)];
  need(f.race_number===rr[i]&&l.race_number===f.race_number&&Array.isArray(l.programs)&&l.programs.length>0&&new Set(l.programs).size===l.programs.length&&v&&Object.keys(v).length===f.programs.length,"field inventory");
  need(f.programs.every(k=>Object.hasOwn(v,k)&&typeof v[k]==="number"&&Number.isFinite(v[k])&&v[k]>=0&&v[k]<=100)&&Math.abs(Object.values(v).reduce((a,b)=>a+b,0)-100)<1e-5,"field mass");
  need(l.programs.every(k=>f.programs.includes(k)),"unavailable selection");
  n*=l.programs.length;h*=l.programs.reduce((a,k)=>a+v[k],0)/100;
 }
 need(Number.isSafeInteger(n)&&Number.isSafeInteger(t.unit_cents)&&t.unit_cents>0&&t.combinations===n&&t.total_cents===n*t.unit_cents&&Number.isSafeInteger(t.total_cents),"ticket arithmetic");
 need(typeof t.hit_rate_display==="string"&&/^\d{1,3}\.\d%$/.test(t.hit_rate_display)&&Math.abs(parseFloat(t.hit_rate_display)-h*100)<=.050000001&&s.hit_rate_display===t.hit_rate_display,"hit arithmetic");
 return s;
}
export function acceptFinishedPickTrack(packet,{date,mode,track,sourceHash,sourceReceipts,expected,parentHash=null,authority=FINISHED_PICK_AUTHORITY}){
 need(packet?.schema_version===1&&packet.date===date&&packet.mode===mode&&packet.policy===authority&&[FINISHED_PICK_AUTHORITY,RR_PICK_FINISHED_AUTHORITY,QUALITY_FINISHED_AUTHORITY,CORE_PASS_FINISHED_AUTHORITY].includes(authority)&&(authority!==RR_PICK_FINISHED_AUTHORITY||mode==="scratch")&&Array.isArray(packet.tracks),"authority or date");
 const matches=packet.tracks.filter(r=>r.track===track);
 need(matches.length===1&&new Set(packet.tracks.map(t=>t.track)).size===packet.tracks.length,"track inventory");
 const r=matches[0];
 need(hash(sourceHash)&&r.source_hash===sourceHash&&["tri_sha256","f4_sha256"].every(k=>hash(sourceReceipts?.[k])&&r.source_receipts?.[k]===sourceReceipts[k]),"source receipt mismatch");
 if(mode==="scratch")need(hash(parentHash)&&r.parent_sha256===parentHash,"issued parent mismatch");
 need(Array.isArray(expected)&&Array.isArray(r.sequences)&&expected.length===r.sequences.length&&new Set(expected.map(menu)).size===expected.length,"complete menu");
 const rows=new Map(r.sequences.map(s=>[menu(s),s]));
 need(rows.size===expected.length,"duplicate or missing menu");
 return expected.map(s=>verifyFinishedSequence(rows.get(menu(s)),s));
}
