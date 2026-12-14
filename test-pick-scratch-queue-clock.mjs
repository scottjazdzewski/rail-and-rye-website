import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {verifyCompetitiveScratchClock as verify} from './src/pick-competitive-scratch.js';
const stable=x=>Array.isArray(x)?x.map(stable):x&&typeof x==='object'?Object.fromEntries(Object.keys(x).sort().map(k=>[k,stable(x[k])])):x;
const pin=x=>({review_clock_sha256:createHash('sha256').update(JSON.stringify(stable(x))).digest('hex')});
let tests=0;
const pass=async x=>{assert.equal(await verify(x),true);tests++};
const reject=async x=>{await assert.rejects(()=>verify(x));tests++};
for(const [date,at] of [['2028-02-29','2028-02-29T17:30:00Z'],['2027-07-04','2027-07-04T16:30:00Z']]){
 const t=Date.parse(at),iso=x=>new Date(x).toISOString(),clock={now:iso(t),checked_at:iso(t-1000),valid_until:iso(t+50000)};
 const proof={verified_at:iso(t-2000),latest_notice_received_at:iso(t-5000)};
 const base={clock,approvedPins:{},proof,date,publishedAt:iso(t+1000)};
 await pass(base);await reject({...base,publishedAt:iso(t+61000)});
 const pinned={...base,approvedPins:pin(clock)};
 for(const delay of [0,61000,300000,900000,1798000])await pass({...pinned,publishedAt:iso(t+delay)});
 for(const delay of [-1,1798001,1800001])await reject({...pinned,publishedAt:iso(t+delay)});
 for(const changed of [{...clock,checked_at:iso(t-61000)},{...clock,checked_at:iso(t+1)},{...clock,valid_until:iso(t)},{...clock,valid_until:'not-a-date'}]){
  await reject({...pinned,clock:changed,approvedPins:pin(changed)});
 }
 await reject({...pinned,clock:{...clock,checked_at:iso(t-2000)}});
 await reject({...pinned,approvedPins:{review_clock_sha256:null}});
 await reject({...pinned,proof:{...proof,verified_at:iso(t+2000)}});
 await reject({...pinned,proof:{...proof,latest_notice_received_at:iso(t+1000)}});
 await reject({...pinned,proof:{...proof,verified_at:iso(t-1810000)}});
 await reject({...pinned,date:'2026-12-14'});
}
const t=Date.parse('2027-07-05T03:59:00Z'),iso=x=>new Date(x).toISOString(),clock={now:iso(t),checked_at:iso(t),valid_until:iso(t+50000)};
await reject({clock,approvedPins:pin(clock),proof:{verified_at:iso(t),latest_notice_received_at:iso(t)},date:'2027-07-04',publishedAt:iso(t+120000)});
console.log('IMMUTABLE_SCRATCH_QUEUE_CLOCK_PASS',tests,'checks');
