// Public regression: clocks only. No private engine, audit or runner data.
import assert from 'node:assert/strict';import {createHash} from 'node:crypto';import {verifyCompetitiveMorningClock} from './src/pick-competitive-morning.js';
const pin=x=>createHash('sha256').update(JSON.stringify(Object.fromEntries(Object.keys(x).sort().map(k=>[k,x[k]])))).digest('hex');
for(const [date,due] of [['2028-02-29','2028-02-29T08:00:00Z'],['2027-07-04','2027-07-04T07:00:00Z']]){
 const iso=t=>new Date(t).toISOString(),t=Date.parse(due)-4*3600000;const clock={now:iso(t),checked_at:iso(t),valid_until:iso(t+50000),unissued_morning_verified:true};const base={clock,approvedPins:{},date,stagingAt:iso(t+1000),releaseAt:due};assert.equal(await verifyCompetitiveMorningClock(base),true);
 const delayed={...base,stagingAt:iso(t+7200000)};await assert.rejects(()=>verifyCompetitiveMorningClock(delayed));const valid={...delayed,approvedPins:{review_clock_sha256:pin(clock)}};assert.equal(await verifyCompetitiveMorningClock(valid),true);
 for(const args of [{...valid,stagingAt:due},{...valid,stagingAt:iso(t-1)},{...valid,approvedPins:{review_clock_sha256:'0'.repeat(64)}},{...valid,clock:{...clock,checked_at:iso(t-1000)}}])await assert.rejects(()=>verifyCompetitiveMorningClock(args));
 for(const c of [{...clock,checked_at:iso(t-61000)},{...clock,valid_until:iso(t-1)},{...clock,now:iso(t-172800000),checked_at:iso(t-172800000),valid_until:iso(t-172750000)}])await assert.rejects(()=>verifyCompetitiveMorningClock({...valid,clock:c,approvedPins:{review_clock_sha256:pin(c)}}));
}
console.log('IMMUTABLE_MORNING_QUEUE_CLOCK_PASS 20 checks; no scratch freshness changes');
