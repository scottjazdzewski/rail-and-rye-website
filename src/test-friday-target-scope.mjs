import fs from 'node:fs';import assert from 'node:assert/strict';
const s=fs.readFileSync(new URL('./target-list-staging.js',import.meta.url),'utf8');
const start=s.indexOf('export function verifiedTargetSourceScope('),end=s.indexOf('export async function prepareScheduledTargetStages',start);
const f=Function(s.slice(start,end).replace('export function','function')+';return verifiedTargetSourceScope;')();
const d='20d6805e0503c824bde956992e0858791b719eb07bc8a357b0363de10c6fdfba',p={source_manifest_sha256:'7fa73eb74d86cb8ef78eb1354274b3e1be547ecde64ec64e736ba6eb2ba1e9c1'},c={scope:'VERIFIED_PARTIAL_SLATE',missing_source_tracks:['Belmont Park','Remington Park','Sam Houston Race Park'],tracks:[...Array.from({length:8},()=>({races:9,runners:80})),{races:8,runners:84}]},n=[9,80,724];
assert(f('2026-12-18',d,p,c,n));assert(!f('2026-12-19',d,p,c,n));assert(!f('2026-12-18','x',p,c,n));assert(!f('2026-12-18',d,{...p,source_manifest_sha256:'x'},c,n));assert(!f('2026-12-18',d,p,{...c,missing_source_tracks:['Belmont Park']},n));assert(!f('2026-12-18',d,p,c,[9,79,724]));assert(f('2026-12-18',d,p,{...c,scope:'VERIFIED_COMPLETE_SLATE'},n));console.log('Friday exact scope: 7 tests passed');
