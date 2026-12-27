// Publication-only guard: not a prose generator or a substitute for source review.
const forbidden=/\b(?:timeform(?:us)?|tri|pwin|the model|model[- ]rated|model[- ]ranked|algorithm|field[- ]relative|above[- ]field|below[- ]field|speed evidence|that matters)\b/i;
// Forward editorial gate is additive; replay of immutable earlier editions stays valid.
const stock=/\b(?:credible (?:threat|class edge)|(?:a |the )main question|(?:the )surface question|a more encouraging reference|(?:offers?|leaves?) room (?:to|for)|(?:a |the )chance to rebound|(?:a |the )reason to look past|(?:a |the )plausible opportunity|direct evidence at the level|(?:a |the )useful back race|a strong route reference|worth attention|making (?:him|her|the new class assignment) (?:a |worth)|(?:deserves|warrants) respect|not a certainty|no guarantee|cannot be dismissed|draw on|(?:gives?|giving) (?:him|her|them) (?:a |an )?(?:room|chance|opportunity|reason|credible)|in this spot|ticks all the boxes|one to watch|that said|that matters|stands out as|offers compelling value|make no mistake|not just [^.!?]{1,50} but)\b/i;
// Permanent house style: reject filler regardless of punctuation and case.
// Long layoffs are approximate in prose, exact in structured source data.
const bannedFiller=/\b(?:that[\s\p{P}]+matters|that(?:[\s'’‘\x60]*s|\s+is)[\s\p{P}]+the[\s\p{P}]+question)\b/iu;
const longDayCount=/\b(?:[3-9]\d|[1-9]\d{2,})(?:\s*[-–—]\s*|\s+)days?\b/i;
const pctComparison=/\d+(?:\.\d+)?\s*%\s*(?:versus|vs\.?|compared (?:with|to)|against)\s*\d+(?:\.\d+)?\s*%/i;
const normalize=s=>s.toLowerCase().normalize('NFKD').replace(/\p{M}/gu,'').replace(/[^a-z0-9]+/g,' ').trim();
// New house-voice requirement starts after already-accepted December 27 morning editions.
// Their public reader resolves legacy role references without rewriting signed packets.
const namedVoiceFrom='2026-12-28';
const rolePlaceholder=/\b(?:the|this|our)\s+(?:challenger|attacker|attack[- ]horse|attack[- ]selection|selection|target horse|morning[- ]line favorite|ml favorite|favorite)\b/i;
function requireNamedVoice(copy,names,radar,i){
 const required=radar?names.slice(0,1):names.slice(0,2);
 const normalized=' '+normalize(copy)+' ';
 for(const name of required){
  if(typeof name!=='string'||!normalize(name)||!normalized.includes(' '+normalize(name)+' '))throw Error('Editorial copy must name the actual horse at row '+(i+1));
 }
 let unnamed=copy;
 for(const name of names.filter(Boolean).sort((a,b)=>b.length-a.length))unnamed=unnamed.replace(new RegExp(escape(name),'gi'),' HORSE ');
 if(rolePlaceholder.test(unnamed))throw Error('Editorial copy uses a generic horse role instead of its name at row '+(i+1));
}
const escape=s=>s.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
function skeleton(copy,names){
 let s=copy;
 for(const n of names.filter(Boolean).sort((a,b)=>b.length-a.length))s=s.replace(new RegExp(escape(n),'gi'),' HORSE ');
 return normalize(s).replace(/\b\d+\b/g,' N ').replace(/\s+/g,' ').trim();
}
const tokens=s=>s.split(' ').filter(Boolean);
const shingles=s=>{const t=tokens(s);return new Set(t.slice(0,-3).map((_,i)=>t.slice(i,i+4).join(' ')))};
function overlap(a,b){let n=0;for(const x of a)if(b.has(x))n++;return n/Math.max(1,Math.min(a.size,b.size))}
export function requireEditorialVoice(edition,mode){
 const radar=mode==='radar';
 if(!radar&&mode!=='target')throw Error('Unknown editorial mode');
 const rows=radar?edition.candidates:edition.targets;
 if(!Array.isArray(rows))throw Error('Missing editorial rows');
 const strict=edition.race_date>='2026-12-11'||edition.race_date==='2026-12-10'&&edition.revision>=2;
 const prior=[]; const openings=new Map(),endings=new Map();
 for(const [i,row] of rows.entries()){
  const copy=radar?row.betting_case:row.analysis;
  if(typeof copy!=='string'||!copy.trim()||!/[.!?]$/.test(copy.trim()))throw Error('Editorial copy incomplete at row '+(i+1));
  if(forbidden.test(copy)||bannedFiller.test(copy)||pctComparison.test(copy))throw Error('Editorial copy uses restricted boilerplate at row '+(i+1));
  const names=radar?[row.horse_name]:[row.favorite?.horse_name,row.attack?.horse_name,row.also_live?.horse_name];
  if(edition.race_date>=namedVoiceFrom)requireNamedVoice(copy,names,radar,i);
  const shape=skeleton(copy,names),phrases=shingles(shape);
  if(strict){if(longDayCount.test(copy))throw Error('Editorial copy uses an overly precise day count; use approximate weeks or months at row '+(i+1));if(stock.test(copy))throw Error('Editorial copy uses stock phrasing at row '+(i+1));const t=tokens(shape);for(const [map,key] of [[openings,t.slice(0,5).join(' ')],[endings,t.slice(-5).join(' ')]]){if(t.length>=10&&map.has(key))throw Error('Repeated editorial sentence opening or ending at row '+(i+1));map.set(key,i);}}
  for(const p of prior){
   if(shape===p.shape||(phrases.size>=5&&p.phrases.size>=5&&overlap(phrases,p.phrases)>=0.8))
    throw Error('Editorial copy repeats row '+(p.i+1)+' at row '+(i+1));
  }
  prior.push({i,shape,phrases});
 }
 return {checked:rows.length};
}

// Apply only to new publications; historical immutable reader/replay is unaffected.
export function requireCurrentEditorialPublication(edition,mode){
 if(edition?.race_date>='2026-12-11'||edition?.race_date==='2026-12-10'&&edition.revision>=2)return requireEditorialVoice(edition,mode);
 return {historical:true};
}
