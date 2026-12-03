import assert from 'node:assert/strict';
import {acceptFinishedPickTrack} from './src/finished-pick-delivery.js';
const h='1'.repeat(64),f='2'.repeat(64),p='3'.repeat(64);
const race_fields=[1,2,3].map(race_number=>({race_number,programs:['1','2']}));
const review_probabilities=Object.fromEntries(race_fields.map(r=>[String(r.race_number),{'1':60,'2':40}]));
const s={name:'Pick 3',start_race:1,end_race:3,play_status:'PASS',race_fields,review_probabilities,hit_rate_display:'21.6%',tickets:[{role:'BEST_POSSIBLE',unit_cents:50,combinations:1,total_cents:50,legs:race_fields.map(r=>({race_number:r.race_number,programs:['1']})),hit_rate_display:'21.6%'}]};
const opts={date:'2026-12-04',mode:'morning',track:'Test',sourceHash:h,sourceReceipts:{tri_sha256:f,f4_sha256:p},expected:[s]};
const packet={schema_version:1,date:opts.date,mode:opts.mode,policy:'CSF-1.4',tracks:[{track:'Test',source_hash:h,source_receipts:opts.sourceReceipts,sequences:[s]}]};
assert.deepEqual(acceptFinishedPickTrack(packet,opts),[s]);
for(const change of [x=>x.policy='CSF-1.2',x=>x.tracks[0].source_hash=f,x=>x.tracks[0].sequences=[],x=>x.tracks[0].sequences[0].tickets[0].total_cents=100,x=>x.tracks[0].sequences[0].tickets[0].legs[0].programs=['3'],x=>x.tracks[0].sequences[0].review_probabilities['1']['1']=50,x=>x.tracks.push(x.tracks[0])]){const x=structuredClone(packet);change(x);assert.throws(()=>acceptFinishedPickTrack(x,opts));}
const sx=structuredClone(packet);sx.mode='scratch';sx.tracks[0].parent_sha256=p;assert.deepEqual(acceptFinishedPickTrack(sx,{...opts,mode:'scratch',parentHash:p}),[s]);assert.throws(()=>acceptFinishedPickTrack(sx,{...opts,mode:'scratch',parentHash:h}));
console.log('FINISHED_DELIVERY_CONTRACT_PASS 2 valid 8 rejected');
