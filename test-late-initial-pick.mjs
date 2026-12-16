import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {verifyCompetitiveMorningClock,lateInitialFirstPost,lateInitialBeforePost} from './src/pick-competitive-morning.js';
const iso=ms=>new Date(ms).toISOString();const pin=x=>createHash('sha256').update(JSON.stringify(Object.fromEntries(Object.entries(x).sort(([a],[b])=>a.localeCompare(b))))).digest('hex');
let checks=0;
for(const [date,due] of [['2028-02-29','2028-02-29T08:00:00.000Z'],['2027-07-04','2027-07-04T07:00:00.000Z']]){
 const t=Date.parse(due),postTimes={'1':'12:30 PM ET','2':'1:15 PM ET'},first=t+9.5*3600000;assert.equal(lateInitialFirstPost(postTimes,due),first);checks++;
 const clock={now:iso(t+3600000),checked_at:iso(t+3600000-1000),valid_until:iso(t+3600000+60000)};
 const v={clock,approvedPins:{review_clock_sha256:pin(clock),late_initial_recovery:true},date,stagingAt:iso(t+3600000+1000),releaseAt:due,lateInitial:true,postTimes};assert.equal(await verifyCompetitiveMorningClock(v),true);checks++;
 for(const change of [x=>x.lateInitial=false,x=>delete x.approvedPins.late_initial_recovery,x=>delete x.approvedPins.review_clock_sha256,x=>x.approvedPins.review_clock_sha256='0'.repeat(64),x=>x.stagingAt=iso(first-119999),x=>x.stagingAt=iso(t+86400000),x=>{x.clock.checked_at=iso(t);x.approvedPins.review_clock_sha256=pin(x.clock)},x=>{x.clock.now=iso(t-1);x.clock.checked_at=x.clock.now;x.approvedPins.review_clock_sha256=pin(x.clock)},x=>x.postTimes={'1':'bad time'},x=>x.postTimes={}]){const z=structuredClone(v);change(z);await assert.rejects(()=>verifyCompetitiveMorningClock(z));checks++;}
 assert.equal(lateInitialBeforePost(postTimes,due,first-120000),true);assert.equal(lateInitialBeforePost(postTimes,due,first-119999),false);checks+=2;
 const prior={...v,lateInitial:false,clock:{now:iso(t-60000),checked_at:iso(t-61000),valid_until:iso(t-1000)},stagingAt:iso(t-30000)};prior.approvedPins={review_clock_sha256:pin(prior.clock)};assert.equal(await verifyCompetitiveMorningClock(prior),true);checks++;
}
console.log(checks+' late-initial clock and boundary checks PASS');
