import {PURSE_PROFILE_VERSION,PURSE_PROFILE_MIN_DATE} from "./src/fantasy-purse-profiles.js";
import fs from "node:fs";
import {createHash} from "node:crypto";
import {validStage,validDate,FIRST_BETA_DATE,contestDate,easternPostTime} from "./src/fantasy-calendar.js";
import {frozenBetaSlate} from "./src/fantasy-beta-slate.js";
// Usage: node prepare-fantasy-slate.mjs extracted.json original-source.pdf [output.json]
// Extraction must be independently reconciled with the full original race-day source.
const [input,source,output]=process.argv.slice(2);
if(!input||!source)throw Error("Supply reconciled extracted JSON and original Timeform source");
const raw=JSON.parse(fs.readFileSync(input,"utf8")),date=raw.date;
if(!validDate(date)||date<=FIRST_BETA_DATE||date<contestDate())throw Error("Do not overwrite an existing historical contest");
const m=raw.sourceManifest||{};
const data={date,complete:true,sourceManifest:{postTimeZone:"America/New_York",expectedRaces:m.expectedRaces,expectedHorses:m.expectedHorses,tracks:m.tracks?.map(t=>({track:t.track,races:t.races})),sourceSha256:createHash("sha256").update(fs.readFileSync(source)).digest("hex"),pricingVersion:date>=PURSE_PROFILE_MIN_DATE?PURSE_PROFILE_VERSION:"V0.3",...(m.fxUsdPerCad!=null?{fxUsdPerCad:m.fxUsdPerCad,fxSource:m.fxSource,fxAsOf:m.fxAsOf}:{})},races:raw.races.map(r=>({track:r.track,num:r.num,time:easternPostTime(r.post),post:r.post,purse:r.purse,condition:r.condition||"",grade:r.grade||"",surface:r.surface||"",distance:r.distance||"",currency:r.currency,horses:r.horses.map(h=>({program:String(h.program),name:h.name,ml:String(h.ml),jockey:h.jockey||"",trainer:h.trainer||""}))})),manualRaceChanges:{}};
if(!validStage(data,date))throw Error("Stage failed complete-source, race-date, track counts or currency validation");
const priced=frozenBetaSlate(data);
const path=output||"public/fantasy/slate-"+date+".json";
fs.writeFileSync(path,JSON.stringify(data)+"\n",{flag:"wx"});
console.log(JSON.stringify({date,stage:path,races:data.races.length,horses:priced.horses.size,ratio:priced.ratio,priceMin:Math.min(...[...priced.horses.values()].map(h=>h.salary)),priceMax:Math.max(...[...priced.horses.values()].map(h=>h.salary))}));
