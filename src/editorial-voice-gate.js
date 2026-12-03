// Publication-only guard: not a prose generator or a substitute for source review.
const forbidden=/\b(?:timeform(?:us)?|tri|pwin|the model|model[- ]rated|model[- ]ranked|algorithm|field[- ]relative|above[- ]field|below[- ]field|speed evidence|that matters)\b/i;
const pctComparison=/\d+(?:\.\d+)?\s*%\s*(?:versus|vs\.?|compared (?:with|to)|against)\s*\d+(?:\.\d+)?\s*%/i;
const normalize=s=>s.toLowerCase().normalize('NFKD').replace(/\p{M}/gu,'').replace(/[^a-z0-9]+/g,' ').trim();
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
 const prior=[];
 for(const [i,row] of rows.entries()){
  const copy=radar?row.betting_case:row.analysis;
  if(typeof copy!=='string'||!copy.trim()||!/[.!?]$/.test(copy.trim()))throw Error('Editorial copy incomplete at row '+(i+1));
  if(forbidden.test(copy)||pctComparison.test(copy))throw Error('Editorial copy uses restricted boilerplate at row '+(i+1));
  const names=radar?[row.horse_name]:[row.favorite?.horse_name,row.attack?.horse_name,row.also_live?.horse_name];
  const shape=skeleton(copy,names),phrases=shingles(shape);
  for(const p of prior){
   if(shape===p.shape||(phrases.size>=5&&p.phrases.size>=5&&overlap(phrases,p.phrases)>=0.8))
    throw Error('Editorial copy repeats row '+(p.i+1)+' at row '+(i+1));
  }
  prior.push({i,shape,phrases});
 }
 return {checked:rows.length};
}
