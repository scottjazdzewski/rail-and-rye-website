/* Rail & Rye / Pick Tickets — one track, wager type, and selectable sequence at a time.
 * Every real value must originate from the protected source-certified API.
 * Mock selections can be served ONLY by the administrator demo endpoint.
 */
(()=>{"use strict";
 const $=s=>document.querySelector(s);
 const E={
  status:$("#rr-pt-status"),app:$("#rr-pt-app"),date:$("#rr-pt-date"),track:$("#rr-pt-track"),
  types:$("#rr-pt-types"),sequences:$("#rr-pt-sequences"),
  updated:$("#rr-pt-updated"),current:$("#rr-pt-current"),
  empty:$("#rr-pt-empty"),intakePanel:$("#rr-pt-intake")
 };
 let certified=[],entries=[],intake=null,scratchUpdate=null,activeSeq=null,activeTier=0;
 let activeMode="rail",builderLegs=[],expandedRaceNumbers=new Set();
 const node=(tag,cls,text)=>{const n=document.createElement(tag);if(cls)n.className=cls;if(text!==undefined)n.textContent=String(text);return n;};
 const money=cents=>{const currency=activeSeq?.currency??"USD";return ["USD","CAD"].includes(currency)?new Intl.NumberFormat("en-US",{style:"currency",currency}).format(cents/100):"—";};
 const toDate=v=>{const d=new Date(v+"T12:00:00Z");return Number.isNaN(d.valueOf())?v:new Intl.DateTimeFormat("en-US",{month:"short",day:"numeric",year:"numeric",timeZone:"UTC"}).format(d)};
 const ticketLabel=role=>({LEAN:"Lean Ticket",FULL_COVERAGE:"Full Coverage",BEST_POSSIBLE:"Best Possible Ticket"}[role]||role);
 const titleKind=n=>({3:"Pick 3",4:"Pick 4",5:"Pick 5",6:"Pick 6"}[n]||"Pick "+n);
 const sequenceKey=s=>JSON.stringify(s.reference_state!==undefined?["EXPLICIT_POOL_V2",s.pool_id,s.leg_races??Array.from({length:s.end_race-s.start_race+1},(_,i)=>s.start_race+i),s.unit_cents]:[s.name,s.start_race,s.end_race,s.tickets?.[0]?.unit_cents,s.leg_races??null]);
 const raceLabel=s=>{
  const races=s.leg_races;
  if(!races?.length)return s.start_race===s.end_race?String(s.start_race):s.start_race+"–"+s.end_race;
  if(races.length===1)return String(races[0]);
  return races.every((r,i)=>Number.isInteger(r)&&r===races[0]+i)?races[0]+"–"+races[races.length-1]:races.join(", ");
 };
 const numberFrom=seq=>seq.leg_races?.length??(seq.end_race-seq.start_race+1);
 // Source aliases are presentation only: keep the original pool name and key for selection.
 const displaySequenceName=s=>{
  const raw=String(s.name||"").trim(),count=numberFrom(s);
  return (raw.replace(/\b(?:bet|pick)\s*([3-6])\b/gi,(match,n)=>Number(n)===count?titleKind(count):match)||titleKind(count));
 };
 const sequenceQualifier=s=>displaySequenceName(s)
  .replace(new RegExp("\\bPick\\s+"+numberFrom(s)+"\\b","i"),"")
  .replace(/^[\s·–—-]+|[\s·–—-]+$/g,"").replace(/\s{2,}/g," ").trim();
 const sequenceTabLabel=s=>{
  const qualifier=sequenceQualifier(s);
  return "Races "+raceLabel(s)+(qualifier?" · "+qualifier:"");
 };
 const statusText=s=>({PLAY:"PLAY",PASS:"PASS",CONDITIONAL:"CONDITIONAL"}[s]||s);
 const option=(select,key,label)=>{const o=node("option","",label);o.value=key;select.append(o)};
 const setMessage=(text,visible=true)=>{E.status.hidden=!visible;E.status.textContent=text;};
 const hitRate=t=>t?.hit_rate_display?t.hit_rate_display:"—";
 // Only use the full, current race-field probability vector. A missing
 // runner or incomplete distribution is unknown, never a zero probability.
 function racePwin(race){
  const source=activeSeq?.review_probabilities?.[String(race)];
  const field=activeSeq?.race_fields?.find(x=>x.race_number===race)?.programs;
  if(!source||!Array.isArray(field)||!field.length||new Set(field).size!==field.length||
     Object.keys(source).length!==field.length)return null;
  let total=0;
  for(const p of field){
   if(!Object.prototype.hasOwnProperty.call(source,p))return null;
   const n=source[p];
   if(typeof n!=="number"||!Number.isFinite(n)||n<0||n>100)return null;
   total+=n;
  }
  return Math.abs(total-100)<=.00001?source:null;
 }
 function legPwin(leg){
  const source=racePwin(leg.race_number);
  if(!source||!Array.isArray(leg.programs)||new Set(leg.programs).size!==leg.programs.length)return null;
  let sum=0;
  for(const p of leg.programs){
   if(!Object.prototype.hasOwnProperty.call(source,p))return null;
   sum+=source[p];
  }
  if(activeSeq.reference_state!==undefined){if(leg.programs.length===Object.keys(source).length)return 100;return sum<=100?sum:null;}
  return Math.min(100,sum);
 }
 const pwinText=n=>n===null?"—":n.toFixed(1)+"%";
 function reviewHitRate(legs){
  if(!Array.isArray(legs)||!legs.length)return "—";
  let hit=1;
  for(const leg of legs){
   const mass=legPwin(leg);
   if(mass===null)return "—";
   hit*=mass/100;
  }
  return pwinText(hit*100);
 }
 function coverageHeading(){
  const header=node("div","rr-pt-pwin-heading");
  header.append(node("span","","PWIN COVERED"));
  return header;
 }
 // Match the displayed one-decimal percentage to the color threshold.
 // Traffic-light intensity: muted near gray, brighter saturated colors at the extremes.
 function coverageColor(mass){
  if(mass===null)return {band:"unknown",color:"#68737b"};
  const n=Number(mass.toFixed(1));
  const mix=(a,b,t)=>"rgb("+a.map((v,i)=>Math.round(v+(b[i]-v)*Math.max(0,Math.min(1,t)))).join(", ")+")";
  if(n<40)return {band:"red",color:mix([211,33,48],[151,88,86],n/40)};
  if(n<=60)return {band:"gray",color:"#65717b"};
  return {band:"green",color:mix([58,111,79],[0,137,64],(n-60)/40)};
 }
 function coverageCell(leg,{builder=false}={}){
  const mass=legPwin(leg),cell=node("div","rr-pt-pwin-cell");
  const palette=coverageColor(mass);
  cell.dataset.coverageBand=palette.band;
  cell.style.setProperty("--rr-pt-coverage-color",palette.color);
  const value=node("strong","rr-pt-pwin-value",pwinText(mass));
  cell.setAttribute("aria-label","Race "+leg.race_number+" PWIN covered: "+(mass===null?"not available":pwinText(mass)));
  cell.append(value);
  const track=node("span","rr-pt-pwin-track");
  const fill=node("span","rr-pt-pwin-fill");
  fill.style.width=(mass===null?0:mass)+"%";
  track.setAttribute("aria-hidden","true");track.append(fill);cell.append(track);
  if(builder){
   const base=selectedTicket()?.legs.find(x=>x.race_number===leg.race_number);
   const baseMass=base?legPwin(base):null;
   if(mass!==null&&baseMass!==null){
    const delta=mass-baseMass;
    if(Math.abs(delta)>=.05){
     const diff=node("span","rr-pt-pwin-delta", (delta>0?"+":"−")+Math.abs(delta).toFixed(1)+" pp");
     diff.dataset.direction=delta>0?"up":"down";
     diff.title="Percentage-point change from Rail & Rye selections";
     cell.append(diff);
    }
   }
  }
  return cell;
 }
 function appendRunnerPwin(button,race,program,{selected=false}={}){
  if(isScratched(race,program)){
   button.append(node("span","rr-pt-runner-pwin","SCR"));return;
  }
  const source=racePwin(race);
  const prob=source&&Object.prototype.hasOwnProperty.call(source,program)?source[program]:null;
  button.append(node("span","rr-pt-runner-pwin",prob===null?"—":(selected?"":"+")+pwinText(prob)));
  const label=button.getAttribute("aria-label");
  if(prob!==null)button.setAttribute("aria-label",label+", PWIN "+pwinText(prob));
 }
 const escapeText=String;
 function programChip(p){
  const wrap=node("span","rr-pt-chip"),m=/^([0-9]{1,2})([A-Z]?)$/i.exec(p);
  const number=m?Number(m[1]):0;
  if(number>=1&&number<=20){
   const img=node("img");img.src="/assets/approved/saddlecloths/"+number+".png";
   img.alt="";img.width=36;img.height=36;img.loading="lazy";wrap.append(img);
   if(m[2])wrap.append(node("span","rr-pt-chip-suffix",m[2]));
  }else wrap.append(node("span","rr-pt-chip-fallback",p));
  wrap.setAttribute("role","img");wrap.setAttribute("aria-label","Horse "+p);
  return wrap;
 }
 function state(s){
  const chip=node("span","rr-pt-state",statusText(s));
  chip.dataset.status=s;return chip;
 }
 function sourceStakesFor(raceNumber){
  const item=entries.find(row=>row.card.date===E.date.value&&row.card.track===E.track.value);
  const facts=item?.stakes_by_race?.[String(raceNumber)];
  if(!facts)return null;
  const named=globalThis.RRRaceTitles?.describe?.(facts);
  return named?.stakes&&!named.missingStakesName?named:null;
 }
 function stakesLine(raceNumber){
  const event=sourceStakesFor(raceNumber);
  if(!event)return null;
  const line=node("div","rr-pt-stakes-line");
  line.append(node("strong","rr-pt-stakes-name",event.title));
  if(event.grade){
   const trophy=node("span","rr-ed-grade-trophy rr-ed-grade-trophy--g"+event.grade);
   const art=node("img","rr-ed-grade-trophy-icon");art.src="/assets/approved/graded-trophies/graded_trophy_G"+event.grade+".png?v=original-verified-2";art.alt="Grade "+event.grade;art.decoding="async";
   trophy.append(art);
   trophy.setAttribute("aria-label","Grade "+event.grade+" stakes trophy");
   line.append(trophy);
  }
  return line;
 }
 function ticketRows(ticket,{coverage=true}={}){
  const rows=node("div","rr-pt-race-rows");
  if(coverage)rows.append(coverageHeading());
  for(const leg of ticket.legs){
   const row=node("div","rr-pt-race-row"+(coverage?" rr-pt-has-coverage":"")),name=node("span","rr-pt-row-race","RACE "+leg.race_number),chips=node("div","rr-pt-row-chips");
   for(const p of leg.programs)chips.append(programChip(p));
   row.append(name,chips);
   if(coverage)row.append(coverageCell(leg));
   const named=stakesLine(leg.race_number);if(named)row.append(named);
   rows.append(row);
  }
  return rows;
 }
 function tierPicker(seq,chosen,onChange){
  const buttons=node("div","rr-pt-tier-tabs");buttons.setAttribute("role","group");
  buttons.setAttribute("aria-label","Choose ticket version");
  if(seq.tickets.length===1)return buttons;
  seq.tickets.forEach((ticket,i)=>{
   const b=node("button","rr-pt-tier",ticketLabel(ticket.role));b.type="button";
   b.setAttribute("aria-pressed",String(i===chosen));
   b.addEventListener("click",()=>onChange(i));
   buttons.append(b);
  });
  return buttons;
 }
 function stats(ticket,{custom=false,sourceTicket=null}={}){
  const band=node("div","rr-pt-ticket-stats");
  const values=[
   ["PROJECTED HIT",hitRate(ticket),true],
   ["COMBINATIONS",String(ticket.combinations),false],
   ["BASE WAGER",money(ticket.unit_cents),false],
   ["TOTAL COST",money(ticket.total_cents),false]
  ];
  values.forEach(([k,v,primary],i)=>{
   const item=node("div","rr-pt-stat"+(primary?" rr-pt-hit-stat":"")+(i===3?" rr-pt-total-stat":""));
   item.append(node("span","",k),node("strong","",v));
   if(primary&&v==="—")item.append(node("small","rr-pt-pending","Not available"));
   band.append(item);
  });
  return band;
 }
 const selectedTicket=()=>activeSeq?.tickets?.[activeTier]||activeSeq?.tickets?.[0]||null;
 const referenceFree=()=>activeSeq?.reference_state==="NO_REFERENCE"&&activeSeq.play_status==="PASS"&&Array.isArray(activeSeq.tickets)&&activeSeq.tickets.length===0;
 function issuedHistory(){
  if(activeSeq?.reference_state===undefined)return false;
  const card=entries.find(x=>x.card.track===E.track.value&&x.card.date===E.date.value)?.card;
  return Array.isArray(card?.locked_history_keys)&&card.locked_history_keys.includes(sequenceKey(activeSeq));
 }
 function builderAllowed(){
  if(issuedHistory())return false;
  if(activeSeq?.reference_state===undefined)return !!selectedTicket();
  const b=activeSeq.builder,u=activeSeq.unit_cents,m=activeSeq.minimum_total_cents;
  return (referenceFree()||activeSeq.reference_state==="RECTANGLE"&&!!selectedTicket())&&b?.enabled===true&&b.minimum_verified===true&&b.preview_only===false&&["USD","CAD"].includes(activeSeq.currency)&&Number.isSafeInteger(u)&&u>0&&Number.isSafeInteger(m)&&m>=u&&m%u===0&&Array.isArray(activeSeq.race_fields)&&activeSeq.race_fields.length===numberFrom(activeSeq)&&activeSeq.race_fields.every(f=>!!racePwin(f.race_number));
 }
 function resetBuilder(){
  const ticket=selectedTicket();
  builderLegs=ticket?ticket.legs.map(l=>({race_number:l.race_number,programs:[...l.programs]})):referenceFree()&&builderAllowed()?activeSeq.race_fields.map(f=>({race_number:f.race_number,programs:[]})):[];
 }
 function scratchedInRace(race){
  const item=entries.find(x=>x.card.track===E.track.value&&x.card.date===E.date.value);
  const current=item?.scratches_by_race?.[String(race)];
  if(Array.isArray(current))return current;
  if(scratchUpdate?.date!==E.date.value)return [];
  const track=scratchUpdate.tracks?.find(t=>t.name===E.track.value);
  return track?.scratches?.[String(race)]||[];
 }
 function isScratched(race,program){return scratchedInRace(race).includes(program);}
 function disableScratchButton(button,race,program){
  if(!isScratched(race,program))return false;
  button.disabled=true;button.classList.add("rr-pt-scratched");
  button.setAttribute("aria-disabled","true");
  button.setAttribute("aria-label","Race "+race+" horse "+program+" scratched — unavailable");
  button.title="Scratched — unavailable";
  return true;
 }
 function raceChoices(race){
  const verified=activeSeq?.race_fields?.find(x=>x.race_number===race)?.programs;
  const fromTiers=activeSeq?.tickets.flatMap(t=>t.legs.find(l=>l.race_number===race)?.programs||[])||[];
  const values=verified?.length?verified:fromTiers;
  // Keep the historical program chip in the builder, but prevent selection.
  return [...new Set([...values,...scratchedInRace(race)])]
   .sort((a,b)=>Number.parseInt(a,10)-Number.parseInt(b,10)||a.localeCompare(b));
 }
 function builderTotals(){
  const unit=activeSeq?.reference_state!==undefined?activeSeq.unit_cents:selectedTicket()?.unit_cents||0;
  if(!builderLegs.length||!Number.isSafeInteger(unit)||unit<=0)return null;
  const combinations=builderLegs.reduce((n,l)=>n*l.programs.length,1);
  if(!Number.isSafeInteger(combinations)||!Number.isSafeInteger(combinations*unit))return null;
  return {combinations,unit_cents:unit,total_cents:unit*combinations,legs:builderLegs};
 }
 function matchingSourceTicket(){
  const selected=builderLegs.map(l=>[...l.programs].sort().join("|")).join("/");
  const source=selectedTicket();if(!source)return null;
  return activeSeq.tickets.find(t=>t.legs.map(l=>[...l.programs].sort().join("|")).join("/")===selected
   &&t.unit_cents===source.unit_cents)||null;
 }
 function builder(){
  const area=node("div","rr-pt-builder");
  const intro=node("div","rr-pt-builder-intro");
  intro.append(node("strong","","Build Your Ticket"));
  area.append(intro);
  const rows=node("div","rr-pt-builder-rows");
  rows.append(coverageHeading());
  for(const leg of builderLegs){
   const row=node("section","rr-pt-builder-row rr-pt-has-coverage");
   let expandedField=null;
   const name=node("span","rr-pt-row-race","RACE "+leg.race_number);
   const body=node("div","rr-pt-builder-leg-body");
   const picks=node("div","rr-pt-builder-chips");
   const chosen=leg.programs.map(program=>{
    const button=node("button","rr-pt-runner-button");
    button.type="button";button.setAttribute("aria-pressed","true");
    button.setAttribute("aria-label","Race "+leg.race_number+" horse "+program+" selected");
    button.append(programChip(program));
    disableScratchButton(button,leg.race_number,program);
    appendRunnerPwin(button,leg.race_number,program,{selected:true});
    button.addEventListener("click",()=>{if(isScratched(leg.race_number,program))return;leg.programs=leg.programs.filter(x=>x!==program);renderActive()});
    return button;
   });
   if(!chosen.length)picks.append(node("span","rr-pt-unselected","No horses selected"));
   else picks.append(...chosen);
   body.append(picks);
   const extra=raceChoices(leg.race_number).filter(p=>!leg.programs.includes(p));
   if(extra.length){
    const trigger=node("button","rr-pt-add-trigger",
     (expandedRaceNumbers.has(leg.race_number)?"- Hide field":"+ Add runners")+" ("+extra.length+")");
    trigger.type="button";trigger.setAttribute("aria-expanded",String(expandedRaceNumbers.has(leg.race_number)));
    trigger.setAttribute("aria-label","Add runners for Race "+leg.race_number);
    trigger.addEventListener("click",()=>{
     if(expandedRaceNumbers.has(leg.race_number))expandedRaceNumbers.delete(leg.race_number);
     else expandedRaceNumbers.add(leg.race_number);
     renderActive();
    });
    body.append(trigger);
    if(expandedRaceNumbers.has(leg.race_number)){
     const field=node("div","rr-pt-field-grid");
     field.setAttribute("aria-label","Other available runners for Race "+leg.race_number);
     extra.forEach(program=>{
      const button=node("button","rr-pt-runner-button");
      button.type="button";button.setAttribute("aria-pressed","false");
      button.setAttribute("aria-label","Race "+leg.race_number+" horse "+program+" not selected");
      button.append(programChip(program));
      disableScratchButton(button,leg.race_number,program);
      appendRunnerPwin(button,leg.race_number,program);
      button.addEventListener("click",()=>{if(isScratched(leg.race_number,program))return;leg.programs.push(program);renderActive()});
      field.append(button);
     });
     expandedField=field;
    }
   }
   row.append(name,body,coverageCell(leg,{builder:true}));
   if(expandedField)row.append(expandedField);
   const named=stakesLine(leg.race_number);if(named)row.append(named);
   rows.append(row);
  }
  area.append(rows);
  const computed=builderTotals();
  if(!computed){area.append(node("p","rr-pt-builder-error","Too many combinations to display safely."));return area;}
  const exact=matchingSourceTicket();
  const comparison=node("div","rr-pt-comparison");
  comparison.append(node("h3","","Ticket Comparison"));
  const table=node("table","rr-pt-compare-table");
  const thead=node("thead"),tr=node("tr");
  for(const label of ["METRIC","RAIL & RYE","YOUR TICKET"])tr.append(node("th","",label));
  thead.append(tr);table.append(thead);
  const body=node("tbody"),original=selectedTicket();
  const rowsData=[
   ["PROJECTED HIT",hitRate(original),activeSeq.review_probabilities?reviewHitRate(computed.legs):exact?hitRate(exact):"—"],
   ["COMBINATIONS",original?String(original.combinations):"—",String(computed.combinations)],
   ["BASE WAGER",original?money(original.unit_cents):"—",money(computed.unit_cents)],
   ["TOTAL COST",original?money(original.total_cents):"—",money(computed.total_cents)],
   ["COST CHANGE","—",!original?"—":(computed.total_cents===original.total_cents?money(0):(computed.total_cents>original.total_cents?"+":"−")+money(Math.abs(computed.total_cents-original.total_cents)))]
  ];
  rowsData.forEach(cells=>{
   const line=node("tr");
   line.append(node("th","",cells[0]),node("td","",cells[1]),node("td","",cells[2]));
   body.append(line);
  });
  table.append(body);comparison.append(table);area.append(comparison);
  if(!computed.combinations)area.append(node("p","rr-pt-builder-error","Choose at least one runner in every race."));
  if(computed.combinations&&activeSeq.reference_state!==undefined&&computed.total_cents<activeSeq.minimum_total_cents)area.append(node("p","rr-pt-builder-error","Below the official ticket minimum of "+money(activeSeq.minimum_total_cents)+"."));
  const reset=node("button","rr-pt-reset-button",original?"Reset to Rail & Rye Selections":"Clear selections");
  reset.type="button";reset.addEventListener("click",()=>{resetBuilder();expandedRaceNumbers.clear();renderActive()});
  area.append(reset);return area;
 }
 function modeControls(){
  const modes=node("div","rr-pt-mode-tabs");
  modes.setAttribute("role","group");modes.setAttribute("aria-label","Ticket mode");
  [["rail","Rail & Rye Ticket"],["builder","Build My Ticket"]].forEach(([value,name])=>{
   const b=node("button","rr-pt-mode-button",name);
   b.type="button";b.setAttribute("aria-pressed",String(activeMode===value));
   b.addEventListener("click",()=>{activeMode=value;if(value==="builder"&&!builderLegs.length)resetBuilder();renderActive()});
   modes.append(b);
  });
  return modes;
 }
 // Preserve internal receipt metadata while showing clean customer-facing product language.
 function displayTicketName(ticket){
  const raw=String(ticket?.title||"").trim();
  return /\b(interim|focused)\b|model[ -]coverage/i.test(raw)?"Rail & Rye Ticket":(raw||"Rail & Rye Ticket");
 }
 function displayTicketNote(raw){
  if(typeof raw!=="string"||!raw.trim())return "";
  return raw
   .replace(/^interim focused ticket:\s*/i,"Ticket comparison: ")
   .replace(/^focused interim construction\.\s*/i,"Ticket construction. ")
   .replace(/^interim runner selections; updated model probabilities and finishing order pending\.?/i,
    "Selections reflect reported scratches. Hit probability appears only with a matching TRI score.")
   .replace(/\s*No prediction of return; prescratch model review\.?/gi,"")
   .replace(/\binterim\b/gi,"")
   .replace(/\bprescratch model review\b/gi,"")
   .replace(/\s{2,}/g," ").trim();
 }
 function renderActive(){
  if(!activeSeq)return;
  E.current.replaceChildren();
  const item=entries.find(x=>x.card.track===E.track.value&&x.card.date===E.date.value);
  const card=item?.card;
  if(!card)return;
  const box=node("section","rr-pt-ticket-screen");
  const head=node("div","rr-pt-ticket-header"),left=node("div","rr-pt-ticket-title");
  left.append(node("span","rr-pt-kicker","RAIL & RYE PICK TICKETS"));
  left.append(node("h2","",displaySequenceName(activeSeq)+" · Races "+raceLabel(activeSeq)));
  const post=item.post_times_by_race?.[String(activeSeq.start_race)];
  if(post)left.append(node("span","rr-pt-sequence-post","POST TIME · "+post));
  const pending=card.last_published_reference?.status==="UPDATE_PENDING";
  const locked=issuedHistory();
  const historical=activeSeq.historical_reference||pending||locked;
   head.append(left,state(activeSeq.play_status));
  box.append(head);
  if(locked)box.append(node("p","rr-pt-intake-warning","Previously issued sequence — historical selections, not current recommendations."));
  if(historical||!builderAllowed())activeMode="rail";
  else box.append(modeControls());
  if(activeMode==="builder")box.append(builder());
  else{
   const chosen=selectedTicket();
   if(!chosen){box.append(node("p","rr-pt-intake-warning",locked?"No Rail & Rye reference was issued.":historical?"Selections are being updated.":referenceFree()?"PASS — No Rail & Rye ticket recommended for this sequence.":"Suggested ticket unavailable."));E.current.append(box);return;}
   if(activeSeq.tickets.length>1)box.append(tierPicker(activeSeq,activeTier,i=>{
    activeTier=i;resetBuilder();renderActive();
   }));
   const meta=node("div","rr-pt-wager-meta");
   meta.append(node("span","rr-pt-wager-name",displayTicketName(chosen)));
   box.append(meta,ticketRows(chosen),stats(chosen));
  }
  E.current.append(box);
 }
 function availableSequences(){
  const chosen=entries.find(x=>x.card.date===E.date.value&&x.card.track===E.track.value);
  return chosen?.card?.sequences||[];
 }
 function renderTypes(){
  const seq=availableSequences(),prev=Number(E.types.dataset.selected||0);
  const types=[...new Set(seq.map(numberFrom))].sort((a,b)=>a-b);
  E.types.replaceChildren();const selected=types.includes(prev)?prev:(types.includes(3)?3:(types[0]||0));
  E.types.dataset.selected=selected;
  for(const count of types){
   const b=node("button","rr-pt-type",titleKind(count));b.type="button";
   b.setAttribute("aria-pressed",String(count===selected));
   b.setAttribute("aria-label",titleKind(count)+": "+seq.filter(s=>numberFrom(s)===count).length+" available sequences");
   b.addEventListener("click",()=>{
    E.types.dataset.selected=count;renderTypes();
   });
   E.types.append(b);
  }
  renderSequenceTabs(selected);
 }
 function renderSequenceTabs(count){
  const seq=availableSequences().filter(s=>numberFrom(s)===count).sort((a,b)=>a.start_race-b.start_race||a.end_race-b.end_race);
  const prior=activeSeq?sequenceKey(activeSeq):"";
  const selected=seq.find(s=>sequenceKey(s)===prior)||seq[0]||null;
  E.sequences.replaceChildren();
  seq.forEach(s=>{
   const button=node("button","rr-pt-sequence-tab");
   button.type="button";button.dataset.sequenceKey=sequenceKey(s);
   button.setAttribute("aria-pressed",String(s===selected));
   button.setAttribute("aria-label",displaySequenceName(s)+" Races "+raceLabel(s)+" "+statusText(s.play_status));
   button.append(node("span","rr-pt-seq-range",sequenceTabLabel(s)),state(s.play_status));
   button.addEventListener("click",()=>selectSequence(s));
   E.sequences.append(button);
  });
  activeSeq=selected;activeTier=0;activeMode="rail";expandedRaceNumbers.clear();resetBuilder();renderActive();
 }
 function selectSequence(s){
  activeSeq=s;activeTier=0;activeMode="rail";expandedRaceNumbers.clear();resetBuilder();
  [...E.sequences.children].forEach(b=>b.setAttribute("aria-pressed",String(b.dataset.sequenceKey===sequenceKey(s))));
  renderActive();
 }
 function updateTrack(){
  const date=E.date.value,old=E.track.value;
  const fromCards=entries.filter(x=>x.card.date===date).map(x=>x.card.track);
  const fromIntake=intake?.date===date?intake.tracks.map(x=>x.name):[];
  const tracks=[...new Set([...fromCards,...fromIntake])].sort();
  E.track.replaceChildren();tracks.forEach(x=>option(E.track,x,x));
  E.track.value=tracks.includes(old)?old:(tracks[0]||"");
  activeSeq=null;E.types.dataset.selected="3";render();
 }
 function renderIntake(){
  if(!E.intakePanel)return;
  E.intakePanel.replaceChildren();
  E.intakePanel.append(node("p","rr-pt-intake-warning","Suggested tickets for this date are being updated."));
 }
 function render(){
  const entry=entries.find(x=>x.card.date===E.date.value&&x.card.track===E.track.value);
  E.app.hidden=!entry;E.empty.hidden=!!entry;

  if(!entry){renderIntake();return;}
  E.updated.textContent=entry.card.track+" · "+toDate(entry.card.date);
  if(entry.card.menu_missing_upcoming?.length)E.updated.textContent+=" · "+entry.card.menu_missing_upcoming.length+" upcoming sequence(s) awaiting verified tickets";
  renderTypes();
 }
 async function call(url,opts){
  const response=await fetch(url,{credentials:"same-origin",cache:"no-store",...opts});
  const data=await response.json().catch(()=>({}));
  if(!response.ok)throw Error(data.error||"The protected publisher request failed.");
  return data;
 }
 async function load(){
  setMessage("Loading Pick Tickets…");
  try{
   const mode=new URLSearchParams(window.location.search).get("trial");
   const requestedTrial=mode==="v34";
   const customer=globalThis.RRCustomerReader;
   const real=customer?{cards:(await customer.edition("Pick Tickets")).cards.map(card=>({card,scratches_by_race:card.scratches_by_race,post_times_by_race:card.post_times_by_race,stakes_by_race:card.stakes_by_race}))}:await call("/api/admin/pick-tickets"+(mode==="v33"?"?trial=v33":requestedTrial?"?trial=v34":""));
   if(!customer&&requestedTrial&&real.trial!=="V3.4")throw Error("Requested ticket edition is not available.");
   certified=(real.cards||[]).filter(entry=>entry?.card?.status!=="demo"&&!entry?.card?.is_demo);
   intake=real.intake||null;scratchUpdate=real.scratch_update||null;
    useData();
    setMessage(certified.length?"":"No Pick Tickets available for this date.",!certified.length);
  }catch(e){E.app.hidden=true;E.empty.hidden=true;setMessage(e.message)}
 }
 function useData(){
  entries=certified;activeSeq=null;E.types.dataset.selected="3";
  const dates=[...new Set([...entries.map(x=>x.card.date),...(intake?[intake.date]:[])])].sort().reverse();
  const old=E.date.value;
  E.date.replaceChildren();dates.forEach(x=>option(E.date,x,toDate(x)));
  E.date.value=dates.includes(old)?old:(dates[0]||"");
  updateTrack();
 }
 E.date.addEventListener("change",updateTrack);
 E.track.addEventListener("change",()=>{activeSeq=null;E.types.dataset.selected="3";render()});
 load();
})();