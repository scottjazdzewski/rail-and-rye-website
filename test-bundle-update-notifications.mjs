import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {sendQueuedEmails,handleCommerce,verifyStoreAccessCode} from './src/commerce.js';
import {ensureReleaseSchedule,pdfExpiryFromRaceDate} from './src/publication-schedule.js';
// Regression for retirement of PDF update emails. Keep old paid orders,
// outbox records and stored file history without a live update-delivery path.
const db=new DatabaseSync(':memory:');
db.exec("CREATE TABLE products (id TEXT PRIMARY KEY,title TEXT,slug TEXT,category TEXT,race_date TEXT,track TEXT,description TEXT,price_cents INTEGER,pdf_key TEXT,image_url TEXT,status TEXT,created_at TEXT DEFAULT CURRENT_TIMESTAMP)");
for(const name of ['001_stripe_orders.sql','002_email_delivery.sql','003_live_readiness.sql','004_automatic_bundles.sql','005_bundle_only_assets.sql','006_seven_day_access.sql'])db.exec(readFileSync('migrations/'+name,'utf8'));
const STORE_DB={prepare(sql){let args=[];const stmt={bind(...v){args=v;return stmt},first(){return db.prepare(sql).get(...args)},all(){return {results:db.prepare(sql).all(...args)}},run(){return {meta:{changes:db.prepare(sql).run(...args).changes}}}};return stmt},async batch(stmts){db.exec('BEGIN IMMEDIATE');try{const out=stmts.map(s=>s.run());db.exec('COMMIT');return out}catch(e){db.exec('ROLLBACK');throw e}}};
const date=new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const product='11111111-1111-4111-8111-111111111111',order='22222222-2222-4222-8222-222222222222',job='update-33333333-3333-4333-8333-333333333333';
db.prepare("INSERT INTO products(id,title,category,race_date,price_cents,pdf_key,status) VALUES(?,?,?,?,?,?,'published')").run(product,'Synthetic legacy card','Race Cards',date,100,'cards/legacy.pdf');
let reads=0,emails=0;
const env={STORE_DB,CARDS_BUCKET:{async get(){reads++;throw Error('Retired update must not read R2')}},RESEND_API_KEY:'re_fake',RR_DELIVERY_SIGNING_KEY:'0123456789abcdef0123456789abcdef0123456789abcdef',ADMIN_EMAIL:'admin@example.org'};
globalThis.fetch=async()=>{emails++;throw Error('Retired update must not send mail')};
await ensureReleaseSchedule(env);
db.prepare("INSERT INTO orders(id,product_id,product_title,pdf_key,amount_cents,stripe_session_id,buyer_email,status,paid_at,access_days,pdf_expires_at) VALUES(?,?,?,?,?,?,?,'paid',CURRENT_TIMESTAMP,7,?)").run(order,product,'Legacy card','cards/legacy.pdf',100,'cs_live_'+'A'.repeat(50),'buyer@example.org',pdfExpiryFromRaceDate(date));
db.prepare("INSERT INTO product_update_jobs(id,order_id,product_id,email,product_title,updated_pdf_key) VALUES(?,?,?,?,?,?)").run(job,order,product,'buyer@example.org','Legacy card','cards/revised.pdf');
assert.equal(await sendQueuedEmails(env),0);assert.equal(emails,0);assert.equal(db.prepare('SELECT state FROM product_update_jobs WHERE id=?').get(job).state,'queued','Historical outbox retained, not executed');
db.prepare("UPDATE product_update_jobs SET state='sent',sent_at=CURRENT_TIMESTAMP WHERE id=?").run(job);
const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(env.RR_DELIVERY_SIGNING_KEY),{name:'HMAC',hash:'SHA-256'},false,['sign']);
const signature=Buffer.from(await crypto.subtle.sign('HMAC',key,new TextEncoder().encode('rr-delivery-v3|'+job+'|'+order))).toString('hex');
const code=job+'.'+signature;
assert.equal(await verifyStoreAccessCode(code,env),null);
const root='https://railandryeracing.com';
for(const [path,status] of [['/api/delivery/items',403],['/api/delivery/download',410]]){
 const req=new Request(root+path,{method:'POST',headers:{Origin:root,'Sec-Fetch-Site':'same-origin','Content-Type':'application/json'},body:JSON.stringify({code})});
 assert.equal((await handleCommerce(req,env,new URL(req.url),{})).status,status);
}
assert.equal(reads,0);assert.equal(emails,0);
assert.equal(db.prepare('SELECT pdf_key FROM orders WHERE id=?').get(order).pdf_key,'cards/legacy.pdf');
assert.equal(db.prepare('SELECT updated_pdf_key FROM product_update_jobs WHERE id=?').get(job).updated_pdf_key,'cards/revised.pdf');
const router=readFileSync('src/index.js','utf8'),admin=readFileSync('public/admin/index.html','utf8'),commerce=readFileSync('src/commerce.js','utf8');
assert.match(router,/if\(item\.pdf_key\)return fail\("PDF replacements have been retired/);
assert.doesNotMatch(router+commerce,/replacePdfAndNotifyBuyers|sendQueuedProductUpdateEmails|sendProductUpdateEmail/);
assert.doesNotMatch(admin,/Replace attached PDF|assetReplacementFile|Upload replacement PDF|secure update link|replacement notices/);
console.log('PASS retired PDF updates: no outgoing notices, no updated-file access, immutable historical records; purchase and recovery regressions remain separate.');
