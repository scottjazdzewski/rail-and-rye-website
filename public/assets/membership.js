
(()=>{
"use strict";
const q=(s,r=document)=>r.querySelector(s),view=document.body.dataset.memberView;
const status=q("#member-status");
const show=(node,text)=>{if(node)node.textContent=text;};
const fetchJson=async(url,options={})=>{
 const res=await fetch(url,{credentials:"same-origin",cache:"no-store",...options});
 const data=await res.json().catch(()=>({}));
 if(!res.ok)throw Error(data.error||"Please try again.");
 return data;
};
const post=(url,data)=>fetchJson(url,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(data||{})});
const money=cents=>new Intl.NumberFormat("en-US",{style:"currency",currency:"USD"}).format(Number(cents||0)/100);
const planOrder=["weekly","monthly","yearly"];
let selectedPlan=null;
function renderPlans(data){
 const grid=q("#plan-grid");
 if(!grid)return;
 grid.replaceChildren();
 const ready=data.mode==="live"&&data.plans.some(p=>p.checkout_ready);
 show(status,data.mode==="test"?"Membership checkout is not accepting public purchases while the site is in test mode.":data.mode==="paused"?"Membership checkout is paused while payment settings are being updated.":ready?"Choose the billing period that works for you. Cancel anytime; access continues through the paid period.":"Membership plans are being prepared. Please check back soon.");
 for(const plan of data.plans.sort((a,b)=>planOrder.indexOf(a.slug)-planOrder.indexOf(b.slug))){
  const card=document.createElement("article");card.className="rr-plan-card";
  const h=document.createElement("h2");h.textContent=plan.label+" All-Access";card.append(h);
  const period=document.createElement("p");period.className="rr-plan-period";period.textContent=plan.slug==="weekly"?"Billed every 7 days":plan.slug==="monthly"?"Billed monthly":"Billed yearly";card.append(period);
  const price=document.createElement("p");price.className="rr-plan-price";price.textContent=plan.amount_cents==null?"Pricing soon":money(plan.amount_cents);card.append(price);
  const button=document.createElement("button");button.type="button";button.className="rr-member-button";button.textContent=plan.checkout_ready?"Join "+plan.label:"Not available yet";button.disabled=!plan.checkout_ready;
  button.addEventListener("click",()=>{
   selectedPlan=plan;
   const dialog=q("#membership-checkout-dialog"),selected=q("#checkout-dialog-plan"),email=q("#join-email");
   if(selected)selected.textContent=plan.label+" All-Access · "+money(plan.amount_cents)+" · "+(plan.slug==="weekly"?"billed every 7 days":plan.slug==="monthly"?"billed monthly":"billed yearly");
   const error=q("#checkout-error");if(error)error.textContent="";
   if(dialog?.showModal){dialog.showModal();email?.focus();}
  });
  card.append(button);grid.append(card);
 }
}
function initCheckoutDialog(){
 const dialog=q("#membership-checkout-dialog"),form=q("#membership-checkout-form");
 const email=q("#join-email"),terms=q("#join-terms"),continueButton=q("#checkout-continue");
 const close=()=>dialog?.close();
 q("#checkout-close")?.addEventListener("click",close);
 q("#checkout-cancel")?.addEventListener("click",close);
 form?.addEventListener("submit",async event=>{
  event.preventDefault();
  if(!selectedPlan||!email?.reportValidity()||!terms?.reportValidity())return;
  continueButton.disabled=true;continueButton.textContent="Opening secure checkout…";
  const error=q("#checkout-error");if(error)error.textContent="";
  try{
   const response=await post("/api/membership/checkout",{plan:selectedPlan.slug,email:email.value,accepted_terms:terms.checked});
   location.assign(response.url);
  }catch(e){
   if(error)error.textContent=e.message;
   continueButton.disabled=false;continueButton.textContent="Continue to secure checkout";
  }
 });
}
function signInForm(form,targetStatus=status){
 if(!form)return;
 form.addEventListener("submit",async event=>{
  event.preventDefault();
  const email=q('input[name="email"]',form)?.value||"";
  const button=q("button",form);if(button){button.disabled=true;button.textContent="Sending…";}
  show(targetStatus,"If that email has an active membership, a sign-in link will arrive shortly.");
  try{await post("/api/membership/sign-in",{email});show(targetStatus,"If that email has an active membership, a sign-in link will arrive shortly.");}
  catch(e){show(targetStatus,e.message);}
  finally{if(button){button.disabled=false;button.textContent="Email me a sign-in link";}}
 });
}
function formatPdfExpiry(value){if(!value)return "";const date=new Date(String(value).replace(" ","T")+"Z");if(Number.isNaN(date.getTime()))return "";date.setTime(date.getTime()-1000);return new Intl.DateTimeFormat("en-US",{timeZone:"America/New_York",dateStyle:"medium"}).format(date);}
function openReader(item){
 let dialog=q("#rr-pdf-reader");
 if(!dialog){
  dialog=document.createElement("dialog");dialog.id="rr-pdf-reader";dialog.className="rr-pdf-reader";
  const shell=document.createElement("div");shell.className="rr-pdf-reader-shell";
  const header=document.createElement("header");header.className="rr-pdf-reader-header";
  const title=document.createElement("h2");title.id="rr-pdf-reader-title";
  const close=document.createElement("button");close.type="button";close.className="rr-member-button";close.textContent="Close reader";close.setAttribute("aria-label","Close publication reader");close.addEventListener("click",()=>dialog.close());
  header.append(title,close);
  const frame=document.createElement("iframe");frame.className="rr-pdf-reader-frame";frame.title="Publication PDF";
  shell.append(header,frame);dialog.append(shell);
  dialog.addEventListener("click",event=>{if(event.target===dialog)dialog.close();});
  dialog.addEventListener("close",()=>{frame.removeAttribute("src");});
  document.body.append(dialog);
 }
 q("#rr-pdf-reader-title").textContent=item.title;
 const frame=q(".rr-pdf-reader-frame",dialog);frame.title=item.title+" PDF";
 frame.src="/api/membership/view/"+encodeURIComponent(item.id);
 if(dialog.showModal)dialog.showModal();else window.open(frame.src,"_blank","noopener");
}
function renderLibrary(data){
 const sign=q("#sign-in-panel")||q("#member-sign-in-panel"),account=q("#member-account"),list=q("#member-library");
 if(sign)sign.hidden=true;
 if(account)account.hidden=false;
 const planContent=q("#member-plan-content"),joinEmail=q("#join-email-section"),consent=q("#member-consent"),heroActions=q("#member-hero-actions");
 if(planContent)planContent.hidden=true;
 if(joinEmail)joinEmail.hidden=true;
 if(consent)consent.hidden=true;
 if(heroActions)heroActions.hidden=true;
 const toggle=q("#member-signin-toggle");if(toggle)toggle.setAttribute("aria-expanded","false");
 show(status,"Signed in as "+data.email+".");
 const owner=data.owner_access===true,hasPaid=(data.subscriptions||[]).length>0;
 for(const selector of ["#member-billing","#member-cancel"]){const control=q(selector);if(control)control.hidden=owner&&!hasPaid;}
 const subs=q("#member-subscriptions");
 if(subs){
  subs.replaceChildren();
  if(owner){const p=document.createElement("p");p.className="rr-member-note";p.textContent="Lifetime Owner Access · All published products · No expiration · No recurring billing";subs.append(p);}
  for(const item of data.subscriptions||[]){
   const p=document.createElement("p");p.className="rr-member-note";
   const end=new Date(item.paid_through);
   p.textContent=item.plan+" · "+(item.cancel_at_period_end?"Access through ":"Renews or remains active through ")+end.toLocaleDateString("en-US",{year:"numeric",month:"long",day:"numeric"})+(item.cancel_at_period_end?" · Set to end":"");
   subs.append(p);
  }
 }
 if(list){
  list.replaceChildren();
  const row=document.createElement("article");row.className="rr-library-item";
  const info=document.createElement("div"),title=document.createElement("h3"),detail=document.createElement("p");
  title.textContent="All published racing tabs";detail.textContent=owner?"Your lifetime owner entitlement opens every currently published product and track.":"Your active All-Access membership opens every currently published category and racing date. The tabs show which race days are available.";
  info.append(title,detail);
  const actions=document.createElement("div");actions.className="rr-library-actions";
  const open=document.createElement("a");open.className="rr-member-button";open.href="/store/";open.textContent="Open Intelligence Hub";
  actions.append(open);row.append(info,actions);list.append(row);
 }
}
async function loadAccount(){
 try{
  const data=await fetchJson("/api/membership/me");
  renderLibrary(data);
  return true;
 }catch{return false;}
}
let googleScript;
function loadGoogleIdentity(){
 if(window.google?.accounts?.id)return Promise.resolve();
 if(!googleScript)googleScript=new Promise((resolve,reject)=>{
  const script=document.createElement("script");
  script.src="https://accounts.google.com/gsi/client";script.async=true;
  script.onload=resolve;script.onerror=()=>{script.remove();googleScript=null;reject(Error("Google sign-in could not load. Try again."));};
  document.head.append(script);
 });
 return googleScript;
}
function initGoogleRecovery(){
 const section=q("#member-google-recovery"),start=q("#member-google-start"),button=q("#member-google-button"),feedback=q("#member-google-status");
 if(!section||!start||!button||!feedback)return;
 fetchJson("/api/membership/google-config").then(data=>{section.hidden=data.enabled!==true;}).catch(()=>{section.hidden=true;});
 let attempt=0;
 start.addEventListener("click",async()=>{
  const current=++attempt;start.disabled=true;button.replaceChildren();show(feedback,"Preparing secure Google sign-in…");
  try{
   const [challenge]=await Promise.all([post("/api/membership/google-challenge",{}),loadGoogleIdentity()]);
   if(current!==attempt)return;
   if(!window.google?.accounts?.id)throw Error("Google sign-in could not load.");
   window.google.accounts.id.initialize({client_id:challenge.client_id,nonce:challenge.nonce,auto_select:false,callback:async response=>{
    if(current!==attempt)return;
    ++attempt;button.replaceChildren();start.disabled=true;
    show(feedback,"Verifying your membership…");
    try{
     await post("/api/membership/google-verify",{credential:response.credential});
     if(!await loadAccount())throw Error("Sign-in could not be confirmed.");
     show(feedback,"Signed in successfully.");
    }catch(e){show(feedback,e.message);}finally{start.disabled=false;}
   }});
   window.google.accounts.id.renderButton(button,{type:"standard",theme:"outline",size:"large",text:"signin_with",width:230});
   show(feedback,"Choose the Gmail account used when you purchased your membership.");
  }catch(e){show(feedback,e.message);}finally{start.disabled=false;}
 });
}
// Password stretching happens in the browser to stay inside Workers Free CPU
// limits. The derived credential is sensitive; never put it in storage or URLs.
async function memberPasswordCredential(email,password){
 const enc=new TextEncoder(),normalized=email.trim().toLowerCase();
 const salt=await crypto.subtle.digest("SHA-256",enc.encode("rail-and-rye-member-password-v1:"+normalized));
 const key=await crypto.subtle.importKey("raw",enc.encode(password),"PBKDF2",false,["deriveBits"]);
 const bits=await crypto.subtle.deriveBits({name:"PBKDF2",hash:"SHA-256",salt,iterations:600000},key,256);
 return Array.from(new Uint8Array(bits),v=>v.toString(16).padStart(2,"0")).join("");
}
function initPasswordFallback(){
 const root=q("#member-password-fallback"),form=q("#member-password-form"),setup=q("#member-password-setup"),proof=q("#member-password-proof"),email=q("#member-password-email"),password=q("#member-password-value"),feedback=q("#member-password-status"),submit=q("#member-password-submit");
 if(!root||!form||!setup||!proof||!email||!password||!feedback||!submit)return;
 let creating=false;
 root.addEventListener("toggle",()=>{if(root.open&&!email.value)email.value=q('#member-sign-in input[name="email"]')?.value||"";});
 setup.addEventListener("click",()=>{
  creating=!creating;proof.hidden=!creating;proof.querySelector("input").required=creating;
  password.autocomplete=creating?"new-password":"current-password";
  password.minLength=creating?15:1;
  submit.textContent=creating?"Create password and sign in":"Sign in with password";
  setup.textContent=creating?"I already have a password":"Create a password using my payment receipt";
  show(feedback,"");
 });
 form.addEventListener("submit",async event=>{
  event.preventDefault();
  if(!form.reportValidity())return;
  const normalized=email.value.trim().toLowerCase(),value=password.value,isSetup=creating;
  if(isSetup&&(Array.from(value).length<15||Array.from(value).length>128||new TextEncoder().encode(value).length>512)){show(feedback,"Choose a password or passphrase of 15–128 characters.");return;}
  submit.disabled=true;setup.disabled=true;show(feedback,isSetup?"Verifying your payment and creating a password…":"Signing in…");
  try{
   const credential=await memberPasswordCredential(normalized,value);
   const data={email:normalized,credential};
   if(isSetup)data.invoice_url=proof.querySelector("input").value.trim();
   await post("/api/membership/password/"+(isSetup?"setup":"sign-in"),data);
   password.value="";proof.querySelector("input").value="";
   if(!await loadAccount())throw Error("Sign-in could not be confirmed.");
  }catch(e){show(feedback,e.message);}finally{submit.disabled=false;setup.disabled=false;}
 });
}
function initAccount(inline=false){
 initPasswordFallback();
 initGoogleRecovery();
 const signForm=q("#member-sign-in");
 signInForm(signForm,inline?q("#member-signin-status"):status);
 const toggle=q("#member-signin-toggle"),signPanel=q("#member-sign-in-panel");
 if(inline&&toggle&&signPanel){
  toggle.addEventListener("click",event=>{event.preventDefault();const opening=signPanel.hidden;signPanel.hidden=!opening;toggle.setAttribute("aria-expanded",String(opening));const joinEmail=q("#join-email-section"),consent=q("#member-consent");if(joinEmail)joinEmail.hidden=opening;if(consent)consent.hidden=opening;if(opening)q('input[name="email"]',signPanel)?.focus();});
 }
 const params=new URLSearchParams(location.hash.replace(/^#/,"")),token=params.get("token");
 if(token){
  history.replaceState(null,"",location.pathname);
  show(status,"Checking your sign-in link…");
  post("/api/membership/verify",{token}).then(()=>loadAccount()).catch(e=>show(status,e.message));
 }else{
  loadAccount().then(ok=>{if(ok)return;if(!inline){const sign=q("#sign-in-panel");if(sign)sign.hidden=false;const account=q("#member-account");if(account)account.hidden=true;show(status,"Sign in with the email address used for your membership.");}});
 }
 q("#member-sign-out")?.addEventListener("click",async()=>{try{await post("/api/membership/logout",{});}catch{}location.reload();});
 q("#member-cancel")?.addEventListener("click",async()=>{
  if(!confirm("Cancel renewal? Your access will remain active through the end of the paid period."))return;
  show(status,"Updating your membership…");
  try{const data=await post("/api/membership/cancel",{});show(status,data.message);await loadAccount();}
  catch(e){show(status,e.message);}
 });
 q("#member-billing")?.addEventListener("click",async()=>{
  show(status,"Opening billing management…");
  try{const data=await post("/api/membership/billing-portal",{});location.assign(data.url);}
  catch(e){show(status,e.message);}
 });
}
async function initSuccess(){
 const sessionId=new URLSearchParams(location.search).get("session_id");
 const form=q("#member-sign-in");
 if(!sessionId){show(status,"Your checkout link is incomplete. If your membership is active, request a sign-in link below.");signInForm(form);return;}
 show(status,"Confirming your membership securely…");
 try{
  const result=await post("/api/membership/confirm",{session_id:sessionId});
  if(result.confirmed)show(status,"Payment confirmed. Enter the email address used at checkout and we’ll send your member sign-in link.");
  else show(status,"Your payment is still processing or could not be confirmed yet. Wait a moment, then enter your checkout email below.");
 }catch(e){show(status,e.message);}
 signInForm(form);
}
if(view==="plans"){
 fetchJson("/api/membership/plans").then(renderPlans).catch(e=>show(status,e.message));
 initAccount(true);
 initCheckoutDialog();
}else if(view==="account")initAccount();
else if(view==="success")initSuccess();
})();
