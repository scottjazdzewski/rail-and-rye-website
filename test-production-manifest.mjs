import assert from 'node:assert/strict';
import {PRODUCTS,validateProductionManifest} from './src/production-manifest.js';
const hash='a'.repeat(64);
const base={schemaVersion:1,raceDate:'2026-12-02',sourceSha256:hash,raceRevision:hash,expectedRaces:2,certifiedRaces:2,expectedRunners:12,certifiedRunners:12,products:Object.fromEntries(PRODUCTS.map(name=>[name,{raceDate:'2026-12-02',raceRevision:hash,artifactSha256:hash,validationReceiptSha256:hash,status:'staged'}]))};
assert.equal(validateProductionManifest(base).ready,true);
for(const mutate of [
 m=>delete m.products.pulse,
 m=>m.products['pick-tickets'].raceRevision='b'.repeat(64),
 m=>m.certifiedRunners--,
 m=>m.certifiedRaces--,
 m=>m.raceDate='2026-02-30',
 m=>m.products.fantasy.status='verified-empty',
 m=>delete m.products['target-list'].validationReceiptSha256
]) {const m=structuredClone(base);mutate(m);assert.equal(validateProductionManifest(m).ready,false);}
const empty=structuredClone(base);empty.products.pulse.status='verified-empty';assert.equal(validateProductionManifest(empty).ready,true);
assert.equal(validateProductionManifest(null).ready,false);
console.log('Production manifest tests passed');
