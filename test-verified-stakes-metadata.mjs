import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {verifiedSlateStakesIndex,enrichVerifiedStakes,withVerifiedRaceMetadata} from './src/verified-race-metadata.js';
const source=date=>JSON.parse(readFileSync('public/fantasy/slate-'+date+'.json','utf8'));
const date='2026-12-26', tomorrow='2026-12-27';
const slate=source(date), index=verifiedSlateStakesIndex(slate,date);
const expected={5:['Joe Hernandez Stakes',3],6:['La Brea Stakes',1],8:['Laffit Pincay, Jr. Stakes',2],9:['Mathis Mile Stakes',2],10:['Malibu Stakes',1],11:['American Oaks',1]};
for(const [num,[title,grade]] of Object.entries(expected)){
 const m=index.get('santaanita|'+num);
 assert.equal(m.stakes_name,title);
 assert.equal(m.stakes_grade,grade);
}
assert.equal(index.size,24);
const next=verifiedSlateStakesIndex(source(tomorrow),tomorrow);
assert.equal(next.size,4);
assert.deepEqual(next.get('santaanita|4'),{stakes_name:'Eddie Logan Stakes',stakes_grade:null,is_stakes:true});
assert.deepEqual(next.get('santaanita|8'),{stakes_name:'Blue Norther Stakes',stakes_grade:null,is_stakes:true});
assert.equal(index.has('santaanita|7'),false);
assert.equal(verifiedSlateStakesIndex(slate,tomorrow).size,0);
assert.equal(verifiedSlateStakesIndex({...slate,complete:false},date).size,0);
assert.equal(verifiedSlateStakesIndex({...slate,sourceManifest:{...slate.sourceManifest,raceMetadataSources:[]} },date).size,0);
assert.equal(verifiedSlateStakesIndex({...slate,races:[...slate.races.slice(1),slate.races[1]]},date).size,0);
const raw={category:'Race Cards',race_date:date,cards:[{card:{track_name:'Santa Anita',races:[
 {race_number:9,conditions:'MathisMile',race_name:'MathisMile',stakes_grade:'',entries:[{horse_name:'test',win_probability:31.9}],post_time_et:'TIME TBA',surface:'Turf',scratch_count:1},
 {race_number:10,race_name:'Malibu',conditions:'Malibu'},
 {race_number:11,race_name:'AmrcnOaks',conditions:'AmrcnOaks'},
 {race_number:7,conditions:'Allowance'},
 {race_number:5,conditions:'Joe Hernandez (G1)',stakes_grade:'G1'}
]}}]};
const before=structuredClone(raw);
const after=enrichVerifiedStakes(structuredClone(raw),index).cards[0].card.races;
for(let i=0;i<3;i++){
 const n=after[i].race_number, presentation=globalThis.RRRaceTitles.describe(after[i]);
 assert.equal(presentation.title,expected[n][0]);assert.equal(presentation.grade,expected[n][1]);
}
assert.deepEqual(after[0].entries,before.cards[0].card.races[0].entries);
assert.equal(after[0].post_time_et,'TIME TBA');assert.equal(after[0].scratch_count,1);
assert.deepEqual(after[3],before.cards[0].card.races[3]);
assert.deepEqual(after[4],before.cards[0].card.races[4]);
const pick={category:'Pick Tickets',cards:[{track:'Santa Anita',sequences:[{leg_races:[9,10,11]}]}]};
assert.equal(enrichVerifiedStakes(pick,index).cards[0].stakes_by_race['11'].stakes_grade,1);
assert.equal(pick.cards[0].stakes_by_race['5'],undefined);
const env={ASSETS:{fetch:async req=>new URL(req.url).pathname==='/fantasy/slate-'+date+'.json'?Response.json(slate):new Response('not found',{status:404})}};
const url=new URL('https://railandryeracing.com/api/product-tabs/edition?category=Race%20Cards&date='+date);
const response=await withVerifiedRaceMetadata(Response.json(raw),env,url);
assert.equal((await response.json()).cards[0].card.races[2].stakes_name,'American Oaks');
const denied=new Response('unauthorized',{status:403});
assert.equal(await withVerifiedRaceMetadata(denied,env,url),denied);
console.log('Verified stakes metadata: 24 Saturday, 4 Sunday, approved trophy grade values, no scoring or unauthorized access changes');
