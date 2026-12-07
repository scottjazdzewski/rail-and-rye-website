import fs from 'node:fs';import assert from 'node:assert/strict';
import {verifyQualityTrack,verifyReasonablenessTrack,CORE_PASS_POLICY,EFFICIENCY_POLICY} from './src/pick-quality-gate.js';
const x=JSON.parse(fs.readFileSync('tests/fixtures/pick-efficiency-synthetic-20261208.json','utf8'));
assert.equal(x.synthetic,true);
assert.equal(verifyQualityTrack(x.baseline,x.baseline_audit,CORE_PASS_POLICY,'2026-12-07').sequences,4);
assert.throws(()=>verifyQualityTrack(x.baseline,x.baseline_audit,CORE_PASS_POLICY,'2026-12-08'),/efficiency/);
assert.throws(()=>verifyQualityTrack(x.sequences,x.audit,CORE_PASS_POLICY,'2026-12-07'),/prospective/);
const res=verifyQualityTrack(x.sequences,x.audit,CORE_PASS_POLICY,'2026-12-08');
assert.equal(res.efficiency_policy,EFFICIENCY_POLICY);assert.equal(res.refined,1);
assert.equal(verifyReasonablenessTrack(x.sequences,x.audit,'2026-12-08').sequences,4);
assert.equal(x.sequences[3].tickets[0].combinations,54);assert.equal(x.baseline[3].tickets[0].combinations,72);
for(const mutate of [a=>delete a[3].efficiency,a=>a[3].efficiency.retention=.7,a=>a[3].efficiency.coverage_retained=.99,a=>a[3].efficiency.baseline_audit.hit=.3,a=>a[3].efficiency.max_depths[0]++,a=>a[3].minimum_depths[0]=1,a=>a[3].efficiency.baseline_sequence.review_probabilities['1']['1']++]){const y=structuredClone(x.audit);mutate(y);assert.throws(()=>verifyQualityTrack(x.sequences,y,CORE_PASS_POLICY,'2026-12-08'));}
console.log('EFFICIENCY_DATE_GATE_PASS synthetic 4 sequences; one trimmed; original baseline, exact cost/coverage and every-ticket review verified');
