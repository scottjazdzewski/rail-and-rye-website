import test from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {createHash,pbkdf2Sync} from "node:crypto";
import {handleMembershipApi} from "../src/memberships.js";
const site="https://railandryeracing.com",email="member@example.test",id="sub_fixture123",customer="cus_fixture123",invoice="in_fixture123";
const link="https://pay.stripe.com/receipts/payment/"+"A".repeat(80);
const invoiceLink="https://invoice.stripe.com/i/acct_fixture/live_"+"B".repeat(80);
const digest=v=>createHash("sha256").update(v).digest("hex");
const credential=pbkdf2Sync("a long secure test password",Buffer.from(digest("rail-and-rye-member-password-v1:"+email),"hex"),600000,32,"sha256").toString("hex");
test("optional password setup verifies private paid receipt and allows sign-in only for active members",async t=>{
 const db=new DatabaseSync(":memory:");
 db.exec("CREATE TABLE products(id TEXT PRIMARY KEY,category TEXT,status TEXT,race_date TEXT,created_at TEXT); CREATE TABLE orders(id TEXT PRIMARY KEY,product_id TEXT,pdf_key TEXT); CREATE TABLE bundle_order_items(product_id TEXT); CREATE TABLE memberships(stripe_subscription_id TEXT PRIMARY KEY,stripe_customer_id TEXT,email TEXT,plan_slug TEXT,stripe_mode TEXT,status TEXT,period_end INTEGER,cancel_at_period_end INTEGER,synced_at INTEGER,created_at INTEGER,updated_at INTEGER);");
 const now=Math.floor(Date.now()/1000);
 db.prepare("INSERT INTO memberships VALUES(?,?,?,?,?,?,?,?,?,?,?)").run(id,customer,email,"monthly","live","active",now+86400,0,now,now,now);
 const store={prepare(sql){function bound(args){return {first:async()=>db.prepare(sql).get(...args)||null,all:async()=>({results:db.prepare(sql).all(...args)}),run:async()=>db.prepare(sql).run(...args)};}return {...bound([]),bind(...args){return bound(args);}};},async batch(stmts){db.exec("BEGIN");try{const out=[];for(const s of stmts)out.push(await s.run());db.exec("COMMIT");return out;}catch(e){db.exec("ROLLBACK");throw e;}}};
 const env={STORE_DB:store,STRIPE_LIVE_SECRET_KEY:"sk_live_fixture",ADMIN_EMAIL:"owner@example.test"};
 let refunded=false,customerEmail=email,paidAt=now,invoiceCustomer=customer;
 t.mock.method(globalThis,"fetch",async url=>{
  const u=new URL(url);assert.equal(u.hostname,"api.stripe.com");
  if(u.pathname==="/v1/subscriptions/"+id)return Response.json({id,livemode:true,customer,status:"active"});
  if(u.pathname==="/v1/customers/"+customer)return Response.json({id:customer,livemode:true,email:customerEmail});
  if(u.pathname==="/v1/invoices"){assert.equal(u.searchParams.get("subscription"),id);return Response.json({data:[{id:invoice,livemode:true,status:"paid",amount_paid:2000,status_transitions:{paid_at:paidAt},customer:invoiceCustomer,customer_email:email,parent:{subscription_details:{subscription:id}},hosted_invoice_url:invoiceLink}]});}
  if(u.pathname==="/v1/invoice_payments"){assert.equal(u.searchParams.get("invoice"),invoice);return Response.json({data:[{livemode:true,invoice,status:"paid",payment:{payment_intent:{latest_charge:{livemode:true,paid:true,status:"succeeded",refunded,disputed:false,amount_refunded:refunded?2000:0,customer,receipt_url:link}}}}]});}
  throw Error("Unexpected network request");
 });
 const call=(action,body={},origin=site,cookie="")=>{
  const url=new URL("/api/membership/password/"+action,site);
  return handleMembershipApi(new Request(url,{method:"POST",headers:{"Content-Type":"application/json",Origin:origin,"CF-Connecting-IP":"192.0.2.1",Cookie:cookie},body:JSON.stringify({email,credential,...body})}),env,url);
 };
 const clear=()=>db.exec("DELETE FROM membership_password_limits");
 assert.equal((await call("setup",{invoice_url:link},"https://other.test")).status,403);
 assert.equal((await call("setup",{invoice_url:"1234-5678"})).status,403);
 assert.equal((await call("setup",{invoice_url:"https://evil.test/"+link})).status,403);
 assert.equal((await call("setup",{invoice_url:link,email:"wrong@example.test"})).status,403);
 customerEmail="other@example.test";assert.equal((await call("setup",{invoice_url:link})).status,403);customerEmail=email;
 refunded=true;assert.equal((await call("setup",{invoice_url:link})).status,403);refunded=false;
 clear();paidAt=now-31*86400;assert.equal((await call("setup",{invoice_url:link})).status,403);paidAt=now;
 invoiceCustomer="cus_other";assert.equal((await call("setup",{invoice_url:link})).status,403);invoiceCustomer=customer;
 const first=await call("setup",{invoice_url:link});assert.equal(first.status,200);
 assert.match(first.headers.get("set-cookie"),/Max-Age=2592000; Secure; HttpOnly; SameSite=Lax/);
 const record=db.prepare("SELECT verifier FROM membership_passwords WHERE email=?").get(email);
 assert.equal(record.verifier,digest("rr-member-password-verifier-v1:"+email+":"+credential));assert.notEqual(record.verifier,credential);
 assert.equal((await call("setup",{invoice_url:invoiceLink,credential:"b".repeat(64)})).status,403);
 assert.equal((await call("sign-in",{credential:record.verifier})).status,403);
 assert.equal((await call("sign-in")).status,200);
 db.exec("UPDATE memberships SET status='canceled'");
 assert.equal((await call("sign-in")).status,403);
 db.exec("UPDATE memberships SET status='active'; DELETE FROM membership_passwords");
 clear();
 assert.equal((await call("setup",{invoice_url:invoiceLink})).status,200);
 clear();
 for(let i=0;i<5;i++)assert.equal((await call("sign-in",{credential:"c".repeat(64)})).status,403);
 assert.equal((await call("sign-in")).status,429);
 db.close();
});
