import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=path=>readFileSync(path,'utf8');
const journal=read('public/journal/index.html');
const css=read('public/assets/rail-rye-pages.css');
const home=read('public/index.html');
const race=read('public/race-cards/index.html');
assert.ok(journal.includes('rail-rye-pages.css?v=56'),'Journal needs fresh CSS cache version');
assert.ok(journal.includes("document.body.classList.add('rr-journal-content-view','rr-journal-article-view')"),'Article route scoped class');
assert.ok(journal.includes('class="heritage-header"'),'Preserve exact shared header markup');
// Compare the actual desktop and mobile destinations against the approved home header.
const navLinks=(html,label)=>{const header=html.match(/<header class="heritage-header">[\s\S]*?<\/header>/)?.[0];assert.ok(header);const nav=header.match(new RegExp('<nav[^>]*aria-label="'+label+'"[^>]*>[\\s\\S]*?<\\/nav>'))?.[0];assert.ok(nav);return [...nav.matchAll(/href="([^"]+)"/g)].map(m=>m[1]);};
for(const label of ['Main navigation','Mobile navigation']){
 const approved=navLinks(home,label);
 assert.equal(approved.length,5);assert.deepEqual(navLinks(journal,label),approved);
 assert.ok(approved.includes('/store/')&&approved.includes('/membership/')&&approved.includes('/our-approach/')&&approved.includes('/journal/'));
}
assert.ok(css.includes('body.heritage-home.heritage-journal-page.rr-journal-article-view>.heritage-inner-hero{'),'Article masthead scoped');
assert.ok(css.includes('background:#071a2c!important;background-image:none!important'),'Article uses navy behind same shared header');
assert.ok(css.includes('body.heritage-home.heritage-journal-page.rr-journal-article-view>.heritage-inner-hero>.rr-journal-hero-grid{'),'No duplicate full-screen hero on article');
assert.ok(css.includes('body.heritage-home.heritage-journal-page.rr-journal-article-view .rr-journal-article-image{'),'Cover image stays');
assert.ok(css.includes('height:auto;max-height:none;object-fit:contain'),'Full artwork remains visible without cropping');
assert.ok(css.includes('display:block;flex:1 0 auto;border-top:0;padding:0'),'Remove inherited content padding on article route');
assert.ok(css.includes('padding:clamp(26px,2.5vw,38px) clamp(20px,3vw,42px)'),'Bring article immediately below site header');
assert.ok(css.includes('rr-journal-article-excerpt::after'),'Keep a subtle gold editorial rule below article subtitle');
assert.ok(css.includes('margin:19px auto 29px'),'Keep artwork near subtitle');
assert.ok(css.includes('padding:20px 18px 48px'),'Mobile article padding stays compact');

assert.ok(journal.includes("image.src=item.cover_url;image.alt=item.title"),'Existing article cover source preserved');
assert.ok(journal.includes("heading=document.createElement('h1');heading.className='rr-journal-article-title';heading.textContent=item.title"),'Article title is heading one');
assert.ok(journal.includes("footer.className='rr-journal-article-return'"),'Bottom navigation present');
assert.ok(journal.includes("returnLink.href='/journal/archive/'"),'Return link points to the archive');
assert.ok(journal.includes("if(archiveRoute){"),'Page 9 remains route-selective');
assert.ok(journal.includes('/assets/approved/saddlecloths/9.png'),'Page 9 saddlecloth untouched');
assert.ok(journal.includes('class="rr-journal-feature-rail"'),'Page 2 feature rail untouched');
assert.ok(home.includes('rail-rye'),'Homepage preserved');
assert.ok(race.includes('rr-racecards-page'),'Race Cards preserved');
const scripts=journal.split('<script>').slice(1).map(c=>c.split('</script>')[0]);
for(const script of scripts)new Function(script);
console.log('PASS Journal articles: shared navy header, full uncropped cover, accessible heading, archive return, Page 2 and Page 9 preserved.');
