(()=>{"use strict";
const cats=["Race Cards","Pick Tickets","Longshot Radar","Target List"],q=s=>document.querySelector(s),qa=s=>[...document.querySelectorAll(s)],date=q("#rr-hub-date"),notice=q("#rr-hub-notice"),full=q("#rr-hub-full"),price=q("#rr-hub-bundle-price"),query=new URLSearchParams(location.search);
const dollar=n=>new Intl.NumberFormat("en-US",{style:"currency",currency:"USD"}).format(n/100);
const formatDate=d=>new Intl.DateTimeFormat("en-US",{timeZone:"UTC",dateStyle:"long"}).format(new Date(d+"T12:00:00Z"));
const validDate=d=>typeof d==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(d)&&Number.isFinite(Date.parse(d+"T12:00:00Z"));
const easternClock=new Intl.DateTimeFormat("en-US",{timeZone:"America/New_York",hourCycle:"h23",year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",second:"2-digit"});
const today=()=>{
 const p=Object.fromEntries(easternClock.formatToParts(new Date()).map(part=>[part.type,part.value]));
 return new Date(Date.UTC(Number(p.year),Number(p.month)-1,Number(p.day)-(Number(p.hour)<3?1:0))).toISOString().slice(0,10);
};
const nextRollover=()=>{
 const now=new Date(),parts=Object.fromEntries(easternClock.formatToParts(now).map(p=>[p.type,p.value]));
 const toInstant=(year,month,day)=>{
  const wall=Date.UTC(year,month-1,day,3,0,0);let guess=wall+5*3600000;
  for(let i=0;i<4;i++){const x=Object.fromEntries(easternClock.formatToParts(new Date(guess)).map(p=>[p.type,p.value]));guess+=wall-Date.UTC(Number(x.year),Number(x.month)-1,Number(x.day),Number(x.hour),Number(x.minute),Number(x.second))}
  return guess;
 };
 let target=toInstant(Number(parts.year),Number(parts.month),Number(parts.day));
 if(target<=now.getTime()){const next=new Date(Date.UTC(Number(parts.year),Number(parts.month)-1,Number(parts.day)+1));target=toInstant(next.getUTCFullYear(),next.getUTCMonth()+1,next.getUTCDate())}
 return target;
};
let products=[],days=[],universal=false,accessKnown=false,catalogKnown=false,checkoutReady=false,live=false;
const note=s=>{if(notice)notice.textContent=s};
if(!date)return;
// Restore a fresh access decision after browser back/forward-cache restoration.
window.addEventListener("pageshow",event=>{if(event.persisted)location.reload()});
if(!location.hash.match(/^#edition-[a-f0-9-]{36}$/i)){
 const rolloverDelay=Math.max(0,nextRollover()-Date.now()+1000);
 setTimeout(()=>location.replace("/store/"),rolloverDelay);
}
const visibleCats=qa(".rr-hub-product").map(card=>card.dataset.productCategory);const setText=(s,v)=>{const e=q(s);if(e)e.textContent=v};
const bundleItems=p=>p.kind==="bundle"&&Array.isArray(p.included_products)?p.included_products:[];
const covered=(p,cat,d)=>bundleItems(p).some(i=>i.category===cat&&i.race_date===d);
const itemsForDate=d=>[...new Map(products.flatMap(p=>p.kind==="bundle"?bundleItems(p):[p]).filter(p=>p.race_date===d&&cats.includes(p.category)).map(p=>[p.id,p])).values()];
const ownsItem=p=>accessKnown&&(universal||days.some(x=>x.product_id===p.id&&x.category===p.category&&x.race_date===p.race_date&&x.unlocked));
const ownsSKU=p=>p.kind==="bundle"?bundleItems(p).length>0&&bundleItems(p).every(ownsItem):ownsItem(p);
const fullBundle=(p,d)=>p.kind==="bundle"&&bundleItems(p).length>0&&bundleItems(p).every(i=>i.race_date===d)&&cats.every(c=>covered(p,c,d))&&itemsForDate(d).every(i=>bundleItems(p).some(b=>b.id===i.id));
const readerSlugs={"Race Cards":"race-cards","Pick Tickets":"pick-tickets","Longshot Radar":"longshot-radar","Target List":"target-list"};
const open=(cat,d)=>location.assign("/intelligence/"+readerSlugs[cat]+"/?date="+encodeURIComponent(d));
const checkout=async(p,button)=>{if(!p||!checkoutReady||!live)return;button.disabled=true;button.textContent="Opening checkout…";try{const r=await fetch("/api/checkout",{method:"POST",credentials:"same-origin",headers:{"Content-Type":"application/json"},body:JSON.stringify({product_id:p.id})}),x=await r.json();if(!r.ok||typeof x.url!=="string"||!x.url.startsWith("https://checkout.stripe.com/"))throw Error(x.error||"Checkout unavailable.");location.assign(x.url)}catch(e){note(e.message||"Checkout unavailable.");render()}};
function choices(cat,d){return products.filter(p=>p.kind==="single"?p.category===cat&&p.race_date===d:covered(p,cat,d)&&bundleItems(p).every(i=>i.race_date===d&&i.category===cat)).sort((a,b)=>Number(b.kind==="bundle")-Number(a.kind==="bundle"));}
function render(){
 const d=date.value,all=products.filter(p=>fullBundle(p,d)),bundle=all.slice().sort((a,b)=>a.price_cents-b.price_cents)[0];let count=0,owned=0;
 for(const card of qa(".rr-hub-product")){
  const cat=card.dataset.productCategory,available=choices(cat,d),items=itemsForDate(d).filter(p=>p.category===cat),published=items.length>0,unlockedItems=items.filter(ownsItem),anyUnlocked=unlockedItems.length>0,allUnlocked=published&&unlockedItems.length===items.length,state=card.querySelector(".rr-hub-state"),amount=card.querySelector(".rr-hub-price"),button=card.querySelector("button"),choice=card.querySelector(".rr-hub-choice"),select=choice.querySelector("select"),old=select.value,raceDate=card.querySelector(".rr-hub-race-day time");
  if(raceDate){if(validDate(d)){raceDate.dateTime=d;raceDate.textContent=formatDate(d)}else{raceDate.removeAttribute("datetime");raceDate.textContent="Unavailable"}}
  if(published)count++;if(allUnlocked)owned++;
  select.replaceChildren();
  if(anyUnlocked){const option=document.createElement("option");option.value="owned";option.textContent="Open purchased editions";select.append(option)}
  for(const item of available){const option=document.createElement("option");option.value=item.id;option.textContent=(item.kind==="bundle"?item.title:(item.track||item.title))+" · "+(ownsSKU(item)?"Access granted":item.price_cents===0?"Free":dollar(item.price_cents));select.append(option)}
  const deep=location.hash.match(/^#edition-([a-f0-9-]{36})$/i)?.[1];
  if([...select.options].some(o=>o.value===(old||deep)))select.value=old||deep;
  choice.hidden=select.options.length<2||allUnlocked;
  const selected=available.find(p=>p.id===select.value),openOwned=select.value==="owned"||!!selected&&ownsSKU(selected);
  amount.textContent=selected&&!openOwned?(selected.price_cents===0?"FREE":dollar(selected.price_cents)):"";
  state.dataset.state=!catalogKnown?"loading":!published?"unavailable":allUnlocked?"owned":"published";
  state.textContent=!catalogKnown?"Availability unavailable":!published?(cat==="Race Cards"?"No cards available":"No editions available"):allUnlocked?"Access granted":anyUnlocked?unlockedItems.length+" of "+items.length+" editions unlocked":"Published";
  button.disabled=true;button.onclick=null;
  if(!catalogKnown||!accessKnown){button.textContent="Check access";button.disabled=false;button.onclick=()=>location.reload()}
  else if(!published){button.textContent="Unavailable"}
  else if(allUnlocked||openOwned||selected?.price_cents===0){button.disabled=false;button.textContent="Open";button.onclick=()=>open(cat,d)}
  else if(selected&&checkoutReady&&live){button.disabled=false;button.textContent="Purchase Access";button.onclick=()=>checkout(selected,button)}
  else if(!selected&&published){button.textContent="View bundle access";button.disabled=false;button.onclick=()=>location.assign("/store/?date="+encodeURIComponent(d))}
  else{button.textContent="Checkout unavailable"}
  select.onchange=render;
 }
 setText("#rr-hub-count",catalogKnown?count+" of 4 published":"Unavailable");
 setText("#rr-hub-access",!accessKnown?"Unavailable":universal?"All-Access membership":owned===4?"Full access":itemsForDate(d).some(ownsItem)?itemsForDate(d).filter(ownsItem).length+" of "+itemsForDate(d).length+" editions unlocked":"No access for this date");
 if(!full||!price)return;
 price.textContent=bundle&&owned!==4&&!universal?dollar(bundle.price_cents):"";
 full.disabled=true;full.onclick=null;
 if(accessKnown&&(universal||owned===4)){full.disabled=false;full.textContent="Full Access Active";full.disabled=true;full.onclick=null}
 else if(catalogKnown&&accessKnown&&bundle&&checkoutReady&&live){full.disabled=false;full.textContent="Purchase Full Access";full.onclick=()=>checkout(bundle,full)}
 else if(!accessKnown||!catalogKnown){full.textContent="Check access";full.disabled=false;full.onclick=()=>location.reload()}
 else full.textContent=bundle?"Checkout unavailable":"Full Access not yet available";
}
async function load(path){
 let last;
 for(let i=0;i<3;i++){
  if(i)await new Promise(resolve=>setTimeout(resolve,i===1?350:900));
  try{
   const r=await fetch(path,{cache:"no-store",credentials:"same-origin"});
   if(!r.ok){last=Error("Unavailable");if(r.status<500&&r.status!==408&&r.status!==429)throw last;continue}
   return await r.json();
  }catch(e){last=e}
 }
 throw last||Error("Unavailable");
}
(async()=>{
 const [catalog,access]=await Promise.allSettled([load("/api/products"),load("/api/product-tabs/access")]);
 if(catalog.status==="fulfilled"&&Array.isArray(catalog.value.products)){products=catalog.value.products.filter(p=>p&&typeof p.id==="string"&&Number.isInteger(p.price_cents));catalogKnown=true;checkoutReady=catalog.value.checkout_ready===true;live=catalog.value.checkout_mode==="live"}
 if(access.status==="fulfilled"&&Array.isArray(access.value.days)){days=access.value.days;universal=access.value.universal_access===true;accessKnown=true}
 const dates=new Set([today()]);for(const p of products){if(p.kind==="single"&&visibleCats.includes(p.category)&&validDate(p.race_date))dates.add(p.race_date);for(const i of bundleItems(p))if(visibleCats.includes(i.category)&&validDate(i.race_date))dates.add(i.race_date)}for(const i of days)if(visibleCats.includes(i.category)&&validDate(i.race_date))dates.add(i.race_date);
 const match=location.hash.match(/^#edition-([a-f0-9-]{36})$/i)?.[1],deep=products.find(p=>p.id===match),requested=deep?.race_date||query.get("date");
 date.replaceChildren();for(const d of [...dates].filter(validDate).sort().reverse()){const option=document.createElement("option");option.value=d;option.textContent=formatDate(d);date.append(option)}
 const editionDates=[...new Set(products.flatMap(p=>p.kind==="bundle"?bundleItems(p).map(i=>i.race_date):[p.race_date]).filter(validDate))].sort();
 const todayDate=today(),defaultRaceDate=todayDate;
 const requestedAvailable=dates.has(requested);
 date.value=requestedAvailable?requested:defaultRaceDate;if(!date.value)date.selectedIndex=0;date.disabled=false;
 date.onchange=()=>{const p=new URLSearchParams(location.search);p.set("date",date.value);history.replaceState(null,"",location.pathname+"?"+p);render()};
 render();
 if(query.has("cancelled"))note("Checkout was cancelled. No payment was made.");
 else if(!catalogKnown||!accessKnown)note("Availability or access could not be verified. Refresh to try again.");
 else if(!live||!checkoutReady)note("Purchases are temporarily unavailable. Existing customers can still open their tabs.");
 else if(!editionDates.includes(todayDate))note("No racing cards are available for "+formatDate(todayDate)+" yet. Please check back after today's editions are published.")
 const focusCat=deep?.category||query.get("category");if(cats.includes(focusCat)){const card=qa(".rr-hub-product").find(c=>c.dataset.productCategory===focusCat);if(card&&match){card.scrollIntoView({block:"nearest"});card.querySelector("button").focus({preventScroll:true})}}
})();
})();