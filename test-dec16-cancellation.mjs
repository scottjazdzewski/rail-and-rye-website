import assert from 'node:assert/strict';
import fs from 'node:fs';
import {isCanceledTrack,isCanceledRace} from './src/official-track-cancellations.js';
import {formatPrice,FORMATS} from './src/fantasy-formats.js';
const d=JSON.parse(fs.readFileSync('public/fantasy/slate-2026-12-16.json','utf8'));
assert.equal(isCanceledTrack(d.date,'Turf Paradise'),true);assert.equal(isCanceledTrack('2026-12-17','Turf Paradise'),false);assert.equal(isCanceledTrack(d.date,'Turfway Park'),false);
const canceled=d.races.filter(r=>isCanceledTrack(d.date,r.track));assert.equal(canceled.length,7);assert.ok(canceled.every(r=>d.manualRaceChanges[r.track+'-'+r.num]?.canceled));
for(const fmt of Object.values(FORMATS)){const p=formatPrice(d,fmt);assert.equal(p.horses.size,605);assert.ok([...p.horses.values()].filter(h=>h.track==='Turf Paradise').every(h=>h.scratched));assert.ok([...p.horses.values()].filter(h=>h.track==='Parx Racing'&&h.race>=2).every(h=>h.scratched));assert.ok([...p.horses.values()].filter(h=>h.track==='Parx Racing'&&h.race===1).every(h=>!h.scratched));assert.equal([...p.horses.values()].filter(h=>h.track!=='Turf Paradise'&&h.track!=='Parx Racing'&&h.scratched).length,10);}
console.log('DEC16_CANCELLATION_DFS_ALL_FORMATS_PASS');

assert.equal(isCanceledRace(d.date,'Parx Racing',1),false);assert.equal(isCanceledTrack(d.date,'Parx Racing'),false);assert.equal(isCanceledRace('2026-12-17','Parx Racing',2),false);assert.equal(d.races.filter(r=>r.track==='Parx Racing'&&isCanceledRace(d.date,r.track,r.num)).length,9);assert.ok(d.races.filter(r=>r.track==='Parx Racing'&&r.num>1).every(r=>d.manualRaceChanges[r.track+'-'+r.num].canceled));
