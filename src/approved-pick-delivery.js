import {sequenceRaceNumbers,sequenceKey} from './pick-sequence-legs.js';
// Generic finished-output verification only. No proprietary selection logic.
// Authorization and rawHash MUST originate from independently authenticated
// controls and actual decrypted bytes, never fields supplied by the packet.
import {verifyFinishedSequence} from './finished-pick-delivery.js';
export const POLICY='RR-PICK-1.0-2026-12-05';
const need=(x,m)=>{if(!x)throw Error('Approved Pick: '+m)};
const hash=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const menu=sequenceKey;
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const order={PASS:0,CONDITIONAL:1,PLAY:2};
export function acceptApprovedPickTrack(packet,{date,mode,track,sourceHash,sourceReceipts,expected,parentHash=null,parent=null,rawHash,authorization,officialStatus=null}){
 const now=Date.now();need(packet?.schema_version===1&&packet.date===date&&packet.mode===mode&&['morning','scratch'].includes(mode)&&packet.policy===POLICY,'policy/date/mode');
 need(authorization?.publication_qualified===true&&authorization.policy===POLICY&&authorization.scope==='PROBABILITY_PARTITION_NOT_PAYOUT_CALIBRATED'&&authorization.date===date&&authorization.mode===mode&&hash(rawHash)&&authorization.raw_sha256===rawHash&&hash(authorization.report_sha256)&&hash(authorization.authority_sha256)&&Number.isFinite(Date.parse(authorization.valid_until_utc))&&now<Date.parse(authorization.valid_until_utc),'authorization/expiry');
 need(Array.isArray(packet.tracks)&&new Set(packet.tracks.map(x=>x.track)).size===packet.tracks.length,'track inventory');const row=packet.tracks.find(x=>x.track===track),pin=authorization.track_hashes?.[track];
 need(row&&pin&&hash(sourceHash)&&row.source_hash===sourceHash&&pin.source_hash===sourceHash&&['tri_sha256','f4_sha256'].every(k=>hash(sourceReceipts?.[k])&&row.source_receipts?.[k]===sourceReceipts[k]&&pin.source_receipts?.[k]===sourceReceipts[k]),'source receipts');
 need(Array.isArray(expected)&&Array.isArray(row.sequences)&&expected.length===row.sequences.length&&new Set(expected.map(menu)).size===expected.length&&new Set(row.sequences.map(menu)).size===row.sequences.length,'complete menu');
 let old=null;const open=new Set(officialStatus?.openStarts??[]);
 if(mode==='scratch'){
  need(hash(parentHash)&&row.parent_sha256===parentHash&&pin.parent_sha256===parentHash&&parent?.date===date&&parent.track===track&&Array.isArray(parent.sequences)&&parent.sequences.length===expected.length,'issued parent');old=parent.sequences;
  need(officialStatus?.date===date&&officialStatus.track===track&&officialStatus.parentHash===parentHash&&officialStatus.sourceHash===sourceHash&&officialStatus.authoritySha256===authorization.authority_sha256&&Number.isFinite(Date.parse(officialStatus.checkedAtUtc))&&now>=Date.parse(officialStatus.checkedAtUtc)&&now-Date.parse(officialStatus.checkedAtUtc)<=60000,'fresh status');
 }else need(officialStatus?.unissuedMorningVerified===true&&officialStatus.date===date&&officialStatus.track===track&&officialStatus.sourceHash===sourceHash&&officialStatus.authoritySha256===authorization.authority_sha256&&Number.isFinite(Date.parse(officialStatus.firstPostUtc))&&Date.parse(officialStatus.firstPostUtc)-now>=60000,'unissued morning / post guard');
 const all=row.sequences.map((s,i)=>{
  const e=expected[i];verifyFinishedSequence(s,e);need(order[s.play_status]<=order[e.play_status],'classification promotion');
  for(const l of s.tickets[0].legs){const p=s.review_probabilities[String(l.race_number)];need(l.programs.reduce((a,k)=>a+p[k],0)>=40-1e-9,'coverage floor');}
  if(old){const prev=old[i];need(menu(prev)===menu(s)&&order[s.play_status]<=order[prev.play_status],'parent menu/classification');if(!same(prev,s)){need(open.has(s.start_race)&&Array.isArray(officialStatus.affectedRaces)&&officialStatus.affectedRaces.some(r=>sequenceRaceNumbers(s).includes(r))&&Number.isFinite(Date.parse(officialStatus.postUtcByStart?.[s.start_race]))&&Date.parse(officialStatus.postUtcByStart[s.start_race])-now>=60000,'locked/started/unaffected');}}
  return s;
 });
 const seen=new Map();for(const s of all)for(const l of s.tickets[0].legs){for(const p of seen.get(l.race_number)||[])need(p.every(x=>l.programs.includes(x))||l.programs.every(x=>p.includes(x)),'continuity');seen.set(l.race_number,[...(seen.get(l.race_number)||[]),l.programs]);}return all;
}
