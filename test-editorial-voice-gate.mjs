import assert from 'node:assert/strict';
import {requireEditorialVoice} from './src/editorial-voice-gate.js';
const radar=(horse_name,betting_case)=>({horse_name,betting_case});
const target=(favorite,attack,analysis)=>({favorite:{horse_name:favorite},attack:{horse_name:attack},analysis});
const valid={candidates:[
 radar('Blue Harbor','Blue Harbor was squeezed back at the break last time and finished well once clear; the longer stretch gives him more room.'),
 radar('Silver Gate','A return to the distance of her maiden win makes Silver Gate interesting, although she has yet to face winners at this level.')
]};
assert.equal(requireEditorialVoice(valid,'radar').checked,2);
assert.equal(requireEditorialVoice({candidates:[]},'radar').checked,0);
assert.throws(()=>requireEditorialVoice({candidates:[radar('Blue Harbor','Blue Harbor has above-field speed evidence.')]},'radar'),/boilerplate/);
assert.throws(()=>requireEditorialVoice({targets:[target('Favorite','Attack','The model rates Attack at 35% versus 12%.')]},'target'),/boilerplate/);
assert.throws(()=>requireEditorialVoice({targets:[target('Favorite','Attack','Attack is 35% versus 12%.')]},'target'),/boilerplate/);
assert.throws(()=>requireEditorialVoice({candidates:[
 radar('Blue Harbor','Blue Harbor has a chance at 8/1 after a difficult trip last time.'),
 radar('Silver Gate','Silver Gate has a chance at 10/1 after a difficult trip last time.')
]},'radar'),/repeats/);
assert.equal(requireEditorialVoice({targets:[target('Blue Harbor','Silver Gate','Blue Harbor faded after dueling for the lead in both local starts. Silver Gate won at this distance two back and could get first run on the leaders.')]},'target').checked,1);
assert.throws(()=>requireEditorialVoice({targets:[target('Favorite','Attack','That matters because Attack ran third.')]},'target'),/boilerplate/);
console.log('PASS editorial voice: distinct copy, model/percentage boilerplate, name/number-swapped repetition, empty Radar');

assert.throws(()=>requireEditorialVoice({race_date:'2026-12-11',candidates:[radar('Blue Harbor','Blue Harbor is a credible threat after that run.')]},'radar'),/stock phrasing/);
assert.throws(()=>requireEditorialVoice({race_date:'2026-12-10',revision:2,targets:[target('Blue Harbor','Silver Gate','The surface question is the main concern.')]},'target'),/stock phrasing/);

for(const phrase of ["That's the question.","Thats the question.","That’s the question.","That is the question.","THAT—MATTERS.","That, matters."]){for(const mode of ['radar','target']){const ed=mode==='radar'?{candidates:[radar('Blue Harbor',phrase)]}:{targets:[target('Blue Harbor','Silver Gate',phrase)]};assert.throws(()=>requireEditorialVoice({...ed,race_date:'2026-12-11'},mode),/boilerplate/);}}
for(const phrase of ["He hasn't raced in 245 days.","She returns from a 90-day layoff.","He last raced 45 days ago."]){assert.throws(()=>requireEditorialVoice({race_date:'2026-12-11',candidates:[radar('Blue Harbor',phrase)]},'radar'),/day count/);}
for(const phrase of ["He hasn't raced in about eight months.","She returns after three months off.","He ran two weeks ago.","She raced 8 days ago."]){assert.equal(requireEditorialVoice({race_date:'2026-12-11',candidates:[radar('Blue Harbor',phrase)]},'radar').checked,1);}
console.log('PASS permanent filler and natural layoff wording');
