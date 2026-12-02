
(()=>{
"use strict";
const msg=document.querySelector("#message"),status=document.querySelector("#status"),form=document.querySelector("#plan-form"),save=document.querySelector("#save");
const set=(el,v)=>{if(el)el.textContent=v;};
async function request(url,options={}){
 const r=await fetch(url,{credentials:"same-origin",cache:"no-store",...options});
 const data=await r.json().catch(()=>({}));
 if(!r.ok){const failures=Array.isArray(data.failures)?data.failures.map(x=>[x.plan,x.mode].filter(Boolean).join(" (")+(x.mode?")":"")+": "+(x.error||"price creation failed")).join(" · "):"";throw Error(failures||data.error||("Request failed ("+r.status+")"));}
 return data;
}
function dollars(cents){return cents==null?"":(Number(cents)/100).toFixed(2);}
async function load(){
 try{
  const data=await request("/api/admin/membership-plans");
  set(status,"Checkout mode: "+data.mode+". Test Stripe key: "+(data.stripe_test_ready?"ready":"not configured")+" · Live Stripe key: "+(data.stripe_live_ready?"ready":"not configured"));
  for(const plan of data.plans||[]){
   const el=document.querySelector("#"+plan.slug);
   if(el)el.value=dollars(plan.amount_cents_live??plan.amount_cents_test);
  }
  updateRows(data.plans||[]);
 }catch(e){set(status,e.message);}
}
function updateRows(plans){
 const old=document.querySelector("#plan-status");
 if(old)old.remove();
 const box=document.createElement("p");box.id="plan-status";box.className="status";
 box.textContent=(plans||[]).map(p=>p.title+": test "+(p.test_ready?"ready":"not set")+", live "+(p.live_ready?"ready":"not set")).join(" · ");
 status.after(box);
}
form?.addEventListener("submit",async event=>{
 event.preventDefault();save.disabled=true;save.textContent="Saving…";set(msg,"Creating recurring Stripe prices…");
 try{
  const cents=slug=>Math.round(Number(document.querySelector("#"+slug).value)*100);
  const data=await request("/api/admin/membership-plans",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({weekly_cents:cents("weekly"),monthly_cents:cents("monthly"),yearly_cents:cents("yearly")})});
  set(msg,data.saved?(data.mode==="live"?"Rates saved. Live membership checkout is configured.":"Test prices saved. Public membership checkout remains off until live mode is enabled."):"Rates were saved where possible, but the current checkout mode still needs Stripe setup.");
  updateRows(data.plans||[]);
  for(const plan of data.plans||[]){const el=document.querySelector("#"+plan.slug);if(el)el.value=dollars(plan.amount_cents_live??plan.amount_cents_test);}
  if(data.failures?.length)set(status,data.failures.map(x=>x.plan+" ("+x.mode+"): "+x.error).join(" · "));
 }catch(e){set(msg,e.message);}
 finally{save.disabled=false;save.textContent="Save membership rates";}
});
const recovery=document.querySelector("#recovery-form");
const manualPanel=document.querySelector("#manual-recovery-panel"),manualLink=document.querySelector("#manual-recovery-link"),copyLink=document.querySelector("#manual-recovery-copy");
function clearManual(){if(manualLink)manualLink.value="";if(manualPanel)manualPanel.hidden=true;}
recovery?.addEventListener("input",clearManual);
window.addEventListener("pagehide",clearManual);
copyLink?.addEventListener("click",async ()=>{
 if(!manualLink?.value)return;
 try{await navigator.clipboard.writeText(manualLink.value);set(document.querySelector("#recovery-result"),"Recovery link copied. Send privately to the verified member.");}
 catch{manualLink.focus();manualLink.select();manualLink.setSelectionRange(0,manualLink.value.length);set(document.querySelector("#recovery-result"),"Select and copy the recovery link manually.");}
});
recovery?.addEventListener("submit",async event=>{
 event.preventDefault();
 const output=document.querySelector("#recovery-result"),buttons=[...recovery.querySelectorAll("button,input")];
 const send=event.submitter?.value==="send",manual=event.submitter?.value==="manual";
 clearManual();
 for(const button of buttons)button.disabled=true;
 set(output,manual?"Verifying membership and generating a private link…":send?"Verifying membership and requesting email…":"Verifying live Stripe subscription…");
 try{
  const recipient=document.querySelector("#recovery-email").value.trim();
  const response=await fetch("/api/admin/membership-recovery",{method:"POST",credentials:"same-origin",cache:"no-store",headers:{"Content-Type":"application/json"},body:JSON.stringify({email:recipient,subscription_id:document.querySelector("#recovery-subscription").value,send,manual})});
  const data=await response.json();
  if(response.ok&&manual&&data.active===true&&data.manual_link&&manualLink&&manualPanel){manualLink.value=data.manual_link;manualPanel.hidden=false;}
  set(output,[data.message||data.error||"Request failed.",response.ok&&manual&&data.manual_link?"Verified recipient: "+recipient+".":"",data.previous_status?"Previous website status: "+data.previous_status+".":"",data.status?"Current status: "+data.status+".":"",data.period_end?"Paid through: "+new Date(data.period_end*1000).toLocaleDateString("en-US",{timeZone:"America/New_York"})+".":"",data.provider_id?"Resend ID: "+data.provider_id:""].filter(Boolean).join(" "));
 }catch(e){set(output,"Recovery request failed. Retry or check the admin session.");}
 finally{for(const button of buttons)button.disabled=false;}
});
load();
})();
