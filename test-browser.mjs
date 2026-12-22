// Real-browser checks of both pages. Uses an installed Edge or Chrome through playwright-core.
// Run: npm run build && npm run test:browser   (BROWSER=chrome to use Chrome instead of Edge)
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdirSync,readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {chromium} from 'playwright-core';
import {server} from './serve.mjs';

const PORT=4180,URL_='http://127.0.0.1:'+PORT+'/';
const SHOTS='evidence/screens/';mkdirSync(SHOTS,{recursive:true});
const DESKTOP={width:1280,height:900},PHONE={width:390,height:844},PHONE_OPTS={isMobile:true,hasTouch:true,deviceScaleFactor:2};
let browser;
test.before(async()=>{
 await new Promise(r=>server.listen(PORT,'127.0.0.1',r));
 browser=await chromium.launch({channel:process.env.BROWSER==='chrome'?'chrome':'msedge'});
});
test.after(async()=>{await browser?.close();server.close();});

async function open(viewport,extra={},path=''){
 const page=await browser.newPage({viewport,...extra});
 const problems=[],requests=[];
 page.on('pageerror',e=>problems.push(e.message));
 page.on('console',m=>{if(m.type()==='error')problems.push(m.text());});
 page.on('request',r=>requests.push(r.url()));
 await page.goto(URL_+path);
 return {page,problems,requests};
}
const openWallet=(viewport,extra,hash='')=>open(viewport,extra,'wallet.html'+hash);
const status=page=>page.locator('#status').getAttribute('data-status');
const settle=page=>page.waitForTimeout(750); // the lines move for 600ms
const text=(page,sel)=>page.locator(sel).textContent();
const libra=page=>page.evaluate(()=>window.__libra);
const cli=file=>{
 try{return JSON.parse(execFileSync(process.execPath,['trial.mjs','run3',file],{encoding:'utf8'}));}
 catch(e){return JSON.parse(e.stdout);}
};
async function tabTo(page,id,limit=80){
 for(let i=0;i<limit;i++){
  await page.keyboard.press('Tab');
  if(await page.evaluate(x=>document.activeElement?.id===x,id))return;
 }
 throw new Error('could not reach #'+id+' by keyboard');
}
// Exactly one highlighted next-step control; returns its id ('next-demo' for the wallet page's link, 'count 0' for none).
async function highlighted(page){
 return page.evaluate(()=>{
  const b=[...document.querySelectorAll('.steps-bar button.primary, #btn-recorded.primary')].map(x=>x.id);
  const nd=document.querySelector('#next-demo'),demo=!!nd&&!nd.hidden;
  return demo?(b.length?'both':'next-demo'):(b.length===1?b[0]:'count '+b.length);
 });
}
// The flow drawing: are the two credit lines crossed, and how are they marked?
const flow=page=>page.evaluate(()=>[...document.querySelectorAll('#flow .link')].map(g=>{
 const l=g.querySelector('line');return {cls:g.getAttribute('class'),y1:+l.getAttribute('y1'),y2:+l.getAttribute('y2'),label:g.querySelector('text')?.textContent??null};
}));
const crossed=lines=>lines.some(a=>lines.some(b=>a.y1<b.y1&&a.y2>b.y2));
// Problem, highlighted next button and both results fully inside the first screen, with no scrolling.
async function aboveFold(page){
 return page.evaluate(()=>{
  const next='.steps-bar button.primary, #next-demo:not([hidden]) a';
  const sel=['#problem','#step',...(document.querySelector(next)?[next]:[]),'#balance-check','#status'];
  const out={scrollY:scrollY,h:innerHeight};
  for(const s of sel){const e=document.querySelector(s);const r=e?.getBoundingClientRect();out[s]=r?{top:Math.round(r.top),bottom:Math.round(r.bottom)}:null;}
  out.ok=scrollY===0&&sel.every(s=>out[s]&&out[s].top>=0&&out[s].bottom<=innerHeight);
  return out;
 });
}
const noHover=page=>page.mouse.move(0,0);

test('first screen: headline, Send first, two results, each customer\'s address, crossing lines, restore',async()=>{
 const {page,problems,requests}=await open(DESKTOP);
 assert.equal(await text(page,'h1'),'Give every customer their own Stellar deposit address, and prove each deposit reached the right person.');
 assert.match(await text(page,'#problem'),/^Balances can add up while two customers' deposits are swapped\. Libra checks every deposit against the customer it was credited to\.$/);
 assert.match(await text(page,'#context'),/^Recorded testnet replay · made-up customers A and B/);
 assert.match(await text(page,'#evidence-note'),/ledgers 6335710–6335712/,'run3 stays the first screen');
 // order: problem, next step, result, then details (sources below the result)
 const order=await page.evaluate(()=>['#problem','#step','#result','#addr-h','#postings','#sources-h'].map(s=>document.querySelector(s).getBoundingClientRect().top));
 assert.deepEqual([...order].sort((a,b)=>a-b),order,'problem → next step → result → addresses → details → sources');
 assert.equal(await highlighted(page),'btn-send','the one live demo comes first');
 assert.equal(await text(page,'#btn-send'),'Send two real test deposits');
 assert.equal(await page.locator('#live-progress').isHidden(),true);
 // customers A and B, each with their own W address on one contract (the recorded run's until Send is pressed)
 const addr=await text(page,'#addr-list');
 assert.ok(addr.startsWith('Contract'+JSON.parse(readFileSync('run3/input.json','utf8')).pool+'Copy'));
 for(const r of JSON.parse(readFileSync('run3/routes.json','utf8')))assert.ok(addr.includes('Customer '+r.customer+r.w)&&addr.includes('routing ID '+r.id),r.customer);
 assert.match(await text(page,'#addr-note'),/^Recorded testnet replay\. One contract received both deposits; each W address is that contract plus the customer's routing ID\. "Send two real test deposits" makes a new contract and two new addresses\.$/);
 assert.equal(await status(page),'MATCH');
 assert.match(await text(page,'#balance-check'),/Balances✓All add up/);
 assert.match(await text(page,'#status'),/Customers✓All correct/);
 assert.equal(crossed(await flow(page)),false);
 assert.ok((await flow(page)).every(l=>/ ok$/.test(l.cls)));
 const body=await text(page,'body');
 assert.match(body,/50 XLM/);assert.match(await text(page,'#summary'),/Expected 100 XLM/);
 assert.ok(!/\d\.0000000 XLM/.test(body),'plain amounts, no padded zeros');
 assert.equal(await page.locator('#postings article').count(),2);
 await noHover(page);await page.screenshot({path:SHOTS+'final-first-screen-desktop-1-before.png'});
 await page.screenshot({path:SHOTS+'desktop-1-clean.png',fullPage:true});

 await page.click('#btn-swap');
 assert.equal(await status(page),'NOT CHECKED','no stale clean result after an edit');
 assert.equal(await highlighted(page),'btn-compare');
 assert.equal(await page.locator('#journal-label').textContent(),'Local edited copy');
 assert.match(await text(page,'#context'),/edited copy/);
 await settle(page);
 assert.ok(crossed(await flow(page)),'the swap visibly crosses the lines');
 assert.ok((await flow(page)).every(l=>/unchecked/.test(l.cls)&&l.label===null),'no verdict on the lines before Check');

 await page.click('#btn-compare');
 assert.equal(await status(page),'MISMATCH');
 assert.equal(await highlighted(page),'btn-restore');
 assert.equal(await page.locator('#balance-check').getAttribute('class'),'check match','Balances stays green');
 assert.equal(await page.locator('#status').getAttribute('class'),'check mismatch','Customers turns red');
 assert.match(await text(page,'#status'),/2 wrong credits[\s\S]*Rows 1 and 2: credited to the wrong customer\./);
 await settle(page);
 const lines=await flow(page);
 assert.ok(crossed(lines));assert.deepEqual(lines.map(l=>l.label),['✗ wrong','✗ wrong']);
 assert.match(await text(page,'#flow-cap'),/The lines cross/);
 const t=await text(page,'#postings');
 assert.equal((t.match(/Credited to the wrong customer/g)||[]).length,2);
 for(const s of ['9007199254740992','9007199254740993','a42d19cee52b28baf9b0ffeccec87eb38578b9cfee41baa046d0d06597167900',
  'dc6479f50c45e15cb0e1fce8c1c4470f86527bb2df603b37a2dcc7c54f6e8b9c','should be customer A','should be customer B'])assert.ok(t.includes(s),s);
 assert.equal((await text(page,'#summary')).match(/Difference 0 XLM/g).length,3);
 const state=await libra(page);
 assert.deepEqual(JSON.parse(state.result).findings,cli('fixtures/edited-swapped.json').findings,'browser and CLI findings identical');
 assert.ok(state.timeToBothWrongRowsMs>0);
 await noHover(page);await page.screenshot({path:SHOTS+'final-first-screen-desktop-3-after-swap.png'});
 await page.screenshot({path:SHOTS+'desktop-2-swapped.png',fullPage:true});

 await page.click('#btn-restore');
 assert.equal(await status(page),'MATCH');
 assert.equal(await page.locator('#journal-label').textContent(),'Made-up reference credits');
 assert.equal(await highlighted(page),'count 0','done: nothing left to press');
 assert.match(await text(page,'#step'),/^Done\./);
 assert.equal(await page.locator('a[href^="wallet.html"]').count(),1,'one secondary link to the page for checking your own deposits');
 assert.equal(await text(page,'a[href^="wallet.html"]'),'Check your own testnet deposits (separate page) →');
 const links=await page.locator('a[href^="https://stellar.expert/explorer/testnet/tx/"]').evaluateAll(a=>a.map(x=>x.href));
 assert.ok(links.length>=5);
 assert.ok(links.every(l=>/\/tx\/[0-9a-f]{64}$/.test(l)));
 assert.deepEqual(problems,[]);
 assert.deepEqual(requests.map(u=>new URL(u).pathname).sort(),['/','/app.js','/fonts/Inter-latin-var.woff2','/styles.css'],'no requests beyond the page itself; live.js only on Send');
 await page.close();
 console.log('# time from open to both wrong rows (automated):',state.timeToBothWrongRowsMs.toFixed(0),'ms');
});

test('keyboard only: Send is reachable, then swap, check, restore, edit one row',async()=>{
 const {page}=await open(DESKTOP);
 await tabTo(page,'btn-send');
 await page.keyboard.press('Tab');
 assert.equal(await page.evaluate(()=>document.activeElement.id),'btn-swap','Swap follows Send in tab order');await page.keyboard.press('Enter');
 await page.keyboard.press('Tab');
 assert.equal(await page.evaluate(()=>document.activeElement.id),'btn-compare','Check follows Swap in tab order');
 const outline=await page.evaluate(()=>getComputedStyle(document.activeElement).outlineStyle);
 assert.notEqual(outline,'none','visible focus ring');
 await page.keyboard.press('Enter');
 assert.equal(await status(page),'MISMATCH');
 await page.keyboard.press('Tab');
 assert.equal(await page.evaluate(()=>document.activeElement.id),'btn-restore');
 await page.keyboard.press('Enter');
 assert.equal(await status(page),'MATCH');
 assert.match(await text(page,'#step'),/^Done\./);
 await page.keyboard.press('Tab');
 assert.equal(await page.evaluate(()=>document.activeElement.getAttribute('aria-label')),'Copy receiving contract','next stop: the customers\' addresses');
 await tabTo(page,'units-0');
 await page.keyboard.press('Control+A');await page.keyboard.type('500000001');await page.keyboard.press('Tab');
 assert.equal(await status(page),'NOT CHECKED');
 assert.equal(await highlighted(page),'btn-compare');
 await tabTo(page,'btn-compare');await page.keyboard.press('Enter');
 assert.equal(await status(page),'MISMATCH');
 assert.match(await text(page,'#postings'),/Credited with the wrong amount/);
 assert.match(await text(page,'#postings'),/50\.0000001 XLM[\s\S]*the deposit was 50 XLM/,'every digit shown, never rounded');
 assert.match(await text(page,'#summary'),/Difference \+0\.0000001 XLM/);
 assert.match(await text(page,'#balance-check'),/Off[\s\S]*A off by \+0\.0000001 XLM/);
 await page.close();
});

for(const [name,path] of [['first screen',''],['wallet.html','wallet.html#proof']]){
 test(name+' on a 390x844 phone: problem, next button and both results visible without scrolling at every step',async()=>{
  const {page,problems}=await open(PHONE,PHONE_OPTS,path);
  const steps=[['start',path?'btn-swap':'btn-send'],['swapped','btn-compare'],['checked','btn-restore'],['restored',path?'next-demo':'count 0']];
  for(const [i,[step,want]] of steps.entries()){
   if(i===1)await page.tap('#btn-swap');
   if(i===2)await page.tap('#btn-compare');
   if(i===3)await page.tap('#btn-restore');
   await page.evaluate(()=>window.scrollTo(0,0));
   assert.equal(await highlighted(page),want,step);
   const f=await aboveFold(page);
   assert.ok(f.ok,step+': '+JSON.stringify(f));
   const overflow=await page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth);
   assert.ok(overflow<=0,step+': horizontal overflow '+overflow+'px');
   const small=await page.evaluate(()=>[...document.querySelectorAll('.steps-bar button,.buttons button,#next-demo:not([hidden]) a')].filter(b=>b.getClientRects().length&&b.getBoundingClientRect().height<44).length);
   assert.equal(small,0,step+': touch targets at least 44px tall');
   const minFont=await page.evaluate(()=>Math.min(...[...document.querySelectorAll('.check p,.step,.problem,.kv dd')].map(e=>parseFloat(getComputedStyle(e).fontSize))));
   assert.ok(minFont>=13,step+': min font '+minFont);
   const file=name==='first screen'?'first-screen':'wallet';
   if(step==='start')await page.screenshot({path:SHOTS+'final-'+file+'-mobile-1-before.png'});
   if(step==='checked'){
    await settle(page);
    assert.equal(await status(page),'MISMATCH');
    assert.equal(await page.locator('#balance-check').getAttribute('class'),'check match');
    await page.screenshot({path:SHOTS+'final-'+file+'-mobile-'+(file==='wallet'?'2':'3')+'-after-swap.png'});
    if(file==='first-screen')await page.screenshot({path:SHOTS+'mobile-1-swapped.png',fullPage:true});
   }
  }
  assert.deepEqual(problems,[]);
  await page.close();
 });
}

test('imported local journals use the same checker as the CLI',async()=>{
 const {page}=await open(DESKTOP);
 const cases={'staging-clean':'MATCH','edited-swapped':'MISMATCH','edited-missing':'MISMATCH','edited-duplicate':'MISMATCH','edited-one-stroop':'MISMATCH','invalid-units':'INVALID EXPORT','invalid-not-json':'INVALID EXPORT'};
 for(const [name,expected] of Object.entries(cases)){
  await page.setInputFiles('#file-input','fixtures/'+name+'.json');
  await page.waitForFunction(()=>document.querySelector('#journal-label').textContent==='Imported local file');
  assert.equal(await status(page),expected,name);
  assert.equal(await highlighted(page),'btn-restore',name);
  const fromCli=cli('fixtures/'+name+'.json');
  assert.equal(fromCli.status,expected,name);
  if(expected==='INVALID EXPORT')assert.ok((await text(page,'#status')).includes(fromCli.reason),name);
  else assert.deepEqual(JSON.parse((await libra(page)).result),fromCli,name);
  if(name==='edited-missing'){
   assert.match(await text(page,'#postings'),/Confirmed deposit has no journal posting[\s\S]*dc6479f50c45e15c/i);
   assert.match(await text(page,'#status'),/1 deposit not credited/);
  }
  if(name==='invalid-not-json')await page.screenshot({path:SHOTS+'desktop-3-invalid-import.png'});
  await page.click('#btn-restore');
 }
 // fixtures on disk unchanged
 for(const line of readFileSync('evidence/fixtures.sha256','utf8').trim().split(/\r?\n/)){
  const [sum,file]=line.split(/\s+\*?/);
  const {createHash}=await import('node:crypto');
  assert.equal(createHash('sha256').update(readFileSync(file)).digest('hex'),sum,file);
 }
 await page.close();
});

test('opens directly from disk with no server',async()=>{
 const page=await browser.newPage();
 await page.goto(new URL('dist/index.html',import.meta.url).href);
 assert.equal(await status(page),'MATCH');
 await page.close();
});

test('fresh testnet run is labeled separately and finds the same swap',async()=>{
 const {page}=await open(DESKTOP);
 await page.selectOption('#run-select',{label:'Fresh · Fresh run · two equal 50 test XLM deposits (22 Dec 2026)'});
 assert.equal(await page.locator('#evidence-label').textContent(),'Fresh testnet run');
 assert.match(await text(page,'#context'),/^Fresh testnet run · made-up customers/);
 assert.equal(await status(page),'MATCH');
 await page.click('#btn-swap');await page.click('#btn-compare');
 assert.equal(await status(page),'MISMATCH');
 const f=JSON.parse((await libra(page)).result).findings;
 assert.deepEqual(f.map(x=>[x.row,x.expectedCustomer,x.observedCustomer,x.routingId]),[[1,'A','B','9007199254740992'],[2,'B','A','9007199254740993']]);
 assert.ok(f.every(x=>x.hash!=='a42d19cee52b28baf9b0ffeccec87eb38578b9cfee41baa046d0d06597167900'));
 await page.close();
});

const WR='wallets/run1797957622971';
test('wallet page, 5-customer demo: the swap works with no setup',async()=>{
 const {page,problems}=await openWallet(DESKTOP,{},'#proof');
 assert.equal(await page.locator('#sample-select option:checked').textContent(),'5-customer proof run · 18 routed deposits');
 assert.equal(await page.locator('.crumb a').textContent(),'← Simple demo');
 assert.match(await text(page,'#context'),/^Recorded testnet scan · made-up customers/);
 assert.equal(await highlighted(page),'btn-swap');
 assert.equal(await status(page),'MATCH');
 await noHover(page);await page.screenshot({path:SHOTS+'final-wallet-desktop-1-before.png'});
 await page.click('#btn-swap');
 assert.equal(await status(page),'NOT CHECKED');
 assert.equal(await highlighted(page),'btn-compare');
 assert.equal(await page.locator('#journal-label').textContent(),'Local edited copy');
 await page.click('#btn-compare');
 assert.equal(await status(page),'MISMATCH');
 assert.equal(await highlighted(page),'btn-restore');
 assert.equal(await page.locator('#balance-check').getAttribute('class'),'check match');
 assert.match(await text(page,'#status'),/2 wrong credits[\s\S]*Wrong credits: 2[\s\S]*No known customer: 0[\s\S]*Rows 15 and 16: credited to the wrong customer\. Every customer balance still matches\./);
 const ui=JSON.parse((await page.evaluate(()=>window.__libraWallet)).result);
 let out;try{out=execFileSync(process.execPath,['wallet-check.mjs',WR+'/evidence-routed-only',WR+'/routes.json','fixtures/wallet-swapped-same-tx.json'],{encoding:'utf8'});}catch(e){assert.equal(e.status,1);out=e.stdout;}
 assert.deepEqual(ui,JSON.parse(out),'browser and CLI results identical');
 assert.equal(ui.findings[0].hash,ui.findings[1].hash,'both rows are in one transaction');
 await noHover(page);await page.screenshot({path:SHOTS+'final-wallet-desktop-2-after-swap.png'});
 await page.screenshot({path:SHOTS+'wallet-2-swap-same-transaction.png',fullPage:true});
 await page.click('#btn-restore');
 assert.equal(await status(page),'MATCH');
 assert.equal(await highlighted(page),'next-demo');
 assert.deepEqual(problems,[]);
 await page.close();
});

test('wallet page: wrong credits counted apart from deposits with no known customer; table fits; full IDs copy',async()=>{
 const ctx=await browser.newContext({viewport:DESKTOP,permissions:['clipboard-read','clipboard-write']});
 const page=await ctx.newPage();const problems=[],requests=[];
 page.on('pageerror',e=>problems.push(e.message));page.on('request',r=>requests.push(r.url()));
 await page.goto(URL_+'wallet.html#proof-full');
 assert.equal(await status(page),'MISMATCH');
 assert.match(await text(page,'#status'),/3 deposits with no known customer[\s\S]*Wrong credits: 0[\s\S]*No known customer: 3/);
 assert.equal(await page.locator('#deposits tbody tr').count(),21);
 assert.equal(await page.locator('#journal tbody tr').count(),18);
 const f=await text(page,'#findings');
 assert.match(f,/Deposit has no routing ID/i);
 assert.equal((f.match(/✗ Deposit routing ID is not in the route map/g)||[]).length,2);
 assert.match(f,/text "1002"/);
 assert.match(await text(page,'#scope'),/5 RPC pages read in sequence/);
 // a swap adds wrong credits without touching the no-known-customer count
 await page.click('#btn-swap');await page.click('#btn-compare');
 assert.match(await text(page,'#status'),/2 wrong credits[\s\S]*Wrong credits: 2[\s\S]*No known customer: 3/);
 await page.screenshot({path:SHOTS+'wallet-1-desktop.png',fullPage:true});
 // the deposits table fits at 1280px; every event ID stays on one line
 const fit=await page.evaluate(()=>{const r=document.querySelector('#deposits').closest('.scroll');
  const h=[...document.querySelectorAll('#deposits tbody td:first-child .id')].map(e=>e.getBoundingClientRect().height);
  return {over:r.scrollWidth-r.clientWidth,maxIdHeight:Math.max(...h),lineHeight:parseFloat(getComputedStyle(document.querySelector('#deposits .id')).lineHeight)||20};});
 assert.ok(fit.over<=0,'deposits table needs no sideways scroll: '+fit.over+'px');
 assert.ok(fit.maxIdHeight<=fit.lineHeight+2,'event IDs on one line: '+JSON.stringify(fit));
 // every ID in the table has a copy button naming the full value, and copying gives the full value
 const ui=JSON.parse((await page.evaluate(()=>window.__libraWallet)).result);
 const labels=await page.locator('#deposits button').evaluateAll(b=>b.map(x=>x.getAttribute('aria-label')));
 for(const d of ui.deposits){
  assert.ok(labels.some(l=>l.endsWith(' '+d.eventId)),'copy for '+d.eventId);
  assert.ok(labels.some(l=>l.endsWith(' '+d.hash)),'copy for '+d.hash);
 }
 const last=ui.deposits.at(-1);
 await page.click('#deposits button[aria-label="Copy full transaction hash '+last.hash+'"]');
 assert.equal(await page.evaluate(()=>navigator.clipboard.readText()),last.hash);
 await page.click('#deposits button[aria-label="Copy event ID '+last.eventId+'"]');
 assert.equal(await page.evaluate(()=>navigator.clipboard.readText()),last.eventId);
 assert.deepEqual(problems,[]);
 assert.deepEqual([...new Set(requests.map(u=>new URL(u).pathname))].sort(),['/fonts/Inter-latin-var.woff2','/styles.css','/wallet-app.js','/wallet.html']);
 await ctx.close();
});

test('wallet page: text-memo run shows number 123 and text "123" as different routes',async()=>{
 const {page}=await openWallet(DESKTOP,{},'#text');
 assert.match(await text(page,'main'),/numeric memos and text memos \(UTF-8\)/);
 const d=await text(page,'#deposits');
 assert.match(d,/number 123 · memo IDalice/);
 assert.match(d,/text "123" · memo textbob/);
 assert.match(d,/text "café-7" · memo textcarol/);
 assert.match(await text(page,'#findings'),/unsupported routing ID[\s\S]*not UTF-8/i);
 assert.match(await text(page,'#status'),/Wrong credits: 0[\s\S]*No known customer: 3/);
 await page.click('#btn-swap');await page.click('#btn-compare');
 const r=JSON.parse((await page.evaluate(()=>window.__libraWallet)).result);
 const wrong=r.findings.filter(x=>x.kind==='wrong-customer');
 assert.deepEqual(wrong.map(x=>[x.routingType,x.routingId]),[['id','123'],['text','123']]);
 await page.screenshot({path:SHOTS+'wallet-4-text-memos.png',fullPage:true});
 await page.close();
});

test('wallet page: importing your own files; an expired range is INCONCLUSIVE',async()=>{
 const {page}=await openWallet(DESKTOP);
 await page.setInputFiles('#file-input',['scans/expired-range/scan.json','scans/expired-range/envelopes.json']);
 await page.waitForFunction(()=>document.querySelector('#evidence-label').textContent==='Imported scan');
 assert.equal(await status(page),'INCONCLUSIVE');
 assert.match(await text(page,'#status'),/Can't tell[\s\S]*older than the RPC's retained history/);
 assert.equal(await highlighted(page),'btn-restore');
 await page.click('#btn-restore');
 await page.setInputFiles('#file-input',['fixtures/wallet-no-event-ids.json']);
 await page.waitForFunction(()=>document.querySelector('#journal-label').textContent==='Imported local file');
 assert.equal((await text(page,'#findings')).match(/Posting needs an event ID/gi).length,4);
 await page.setInputFiles('#file-input',['fixtures/invalid-not-json.json']);
 await page.waitForFunction(()=>document.querySelector('#status').dataset.status==='INVALID EXPORT');
 assert.match(await text(page,'#status'),/not valid JSON/);
 await page.close();
});

test('wallet page: keyboard only',async()=>{
 const {page}=await openWallet(DESKTOP);
 assert.equal(await status(page),'MATCH');
 await tabTo(page,'btn-swap');await page.keyboard.press('Enter');
 await page.keyboard.press('Tab');
 assert.equal(await page.evaluate(()=>document.activeElement.id),'btn-compare');
 await page.keyboard.press('Enter');
 assert.equal(await status(page),'MISMATCH');
 await page.keyboard.press('Tab');
 assert.equal(await page.evaluate(()=>document.activeElement.id),'btn-restore');
 await page.keyboard.press('Enter');
 assert.equal(await status(page),'MATCH');
 await page.keyboard.press('Tab');
 assert.equal(await page.evaluate(()=>document.activeElement.textContent),'Check your own deposits ↓');
 await page.keyboard.press('Enter');
 assert.equal(await page.evaluate(()=>document.activeElement.id),'how-h','the link moves focus to the instructions');
 await page.close();
});

test('accessibility: axe finds no WCAG 2.1 A/AA problems on either page, before and after the swap, desktop and phone',async()=>{
 const axe=readFileSync('node_modules/axe-core/axe.min.js','utf8');
 const report=[];
 for(const path of ['','wallet.html#proof','wallet.html#proof-full']){
  for(const [vp,extra] of [[DESKTOP,{}],[PHONE,PHONE_OPTS]]){
   const page=await browser.newPage({viewport:vp,...extra,bypassCSP:true}); // only so the test can inject axe
   await page.goto(URL_+path);
   for(const step of ['before','after']){
    if(step==='after'){await page.click('#btn-swap');await page.click('#btn-compare');}
    if(!await page.evaluate(()=>!!window.axe))await page.addScriptTag({content:axe});
    const r=await page.evaluate(()=>axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa']}}));
    for(const v of r.violations)report.push((path||'index')+' '+vp.width+' '+step+': '+v.id+' ('+v.impact+') '+v.nodes.slice(0,3).map(n=>n.target.join(' ')).join(' | '));
   }
   await page.close();
  }
 }
 assert.deepEqual(report,[]);
});

test('style rules (UI_STYLE.md): Inter, tabular money digits, one blue button, no capitals, shadows or gradients, code font only for IDs under "See the proof"',async()=>{
 for(const path of ['','wallet.html#proof']){
  const {page,requests}=await open(DESKTOP,{},path);
  await page.click('#btn-swap');await page.click('#btn-compare');await settle(page);
  const r=await page.evaluate(async()=>{
   await document.fonts.ready;
   const all=[...document.querySelectorAll('body *')].filter(e=>e.getClientRects().length);
   const cs=e=>getComputedStyle(e);
   const blue=all.filter(e=>[cs(e).color,cs(e).backgroundColor,cs(e).borderTopColor].includes('rgb(36, 71, 249)')).map(e=>e.id||e.className);
   const caps=all.filter(e=>cs(e).textTransform==='uppercase').length;
   const shadows=all.filter(e=>cs(e).boxShadow!=='none'||cs(e).textShadow!=='none').length;
   const gradients=all.filter(e=>cs(e).backgroundImage!=='none').length;
   const proof=document.querySelector('#proof-h');
   const mono=all.filter(e=>/monospace|Consolas|Menlo/.test(cs(e).fontFamily)&&e.childElementCount===0&&e.textContent.trim());
   const monoOutsideIds=mono.filter(e=>!e.classList.contains('id')||!(proof.compareDocumentPosition(e)&Node.DOCUMENT_POSITION_FOLLOWING)).map(e=>e.tagName+'.'+e.className);
   const shout=[...document.body.querySelectorAll('*')].filter(e=>e.childElementCount===0&&!e.closest('.id,svg,code')&&/\b[A-Z]{5,}\b/.test(e.textContent)).map(e=>e.textContent.slice(0,40));
   const t=document.createElement('span');t.className='amount';document.body.append(t);
   t.textContent='1111111';const w1=t.getBoundingClientRect().width;t.textContent='0000000';const w0=t.getBoundingClientRect().width;t.remove();
   const radius=cs(document.querySelector('.panel')).borderTopLeftRadius;
   return {inter:document.fonts.check('16px Inter'),family:cs(document.body).fontFamily,blue,caps,shadows,gradients,monoOutsideIds,shout,tabular:Math.abs(w1-w0)<0.5,radius,
    page:cs(document.body).backgroundColor,ink:cs(document.body).color,card:cs(document.querySelector('.panel')).backgroundColor,line:cs(document.querySelector('.panel')).borderTopColor,
    ok:cs(document.querySelector('.check.match .headline')).color,bad:cs(document.querySelector('.check.mismatch .headline')).color};
  });
  assert.ok(r.inter&&/^"?Inter/.test(r.family),'Inter loaded: '+r.family);
  assert.ok(r.tabular,'money digits line up (tabular figures)');
  assert.deepEqual(r.blue,['btn-restore'],path+': blue only on the one next button');
  assert.equal(r.caps,0);assert.equal(r.shadows,0);assert.equal(r.gradients,0);
  assert.deepEqual(r.monoOutsideIds,[],path+': code font only for IDs under See the proof');
  assert.deepEqual(r.shout,[],path+': no words in capitals');
  assert.equal(r.radius,'14px');
  assert.deepEqual([r.page,r.ink,r.card,r.line,r.ok,r.bad],['rgb(246, 247, 245)','rgb(16, 20, 24)','rgb(255, 255, 255)','rgb(227, 230, 228)','rgb(11, 107, 74)','rgb(180, 35, 24)']);
  assert.ok(requests.some(u=>u.endsWith('/fonts/Inter-latin-var.woff2')),'font served from this site');
  assert.ok(requests.every(u=>u.startsWith(URL_)),'no third-party requests');
  await page.close();
 }
});

test('the one motion: lines cross over about 600ms on swap and uncross on restore; instant with reduced motion',async()=>{
 const ends=page=>page.evaluate(()=>[...document.querySelectorAll('#flow .link line')].map(l=>+l.getAttribute('y2')));
 for(const [vp,extra,name] of [[DESKTOP,{},'desktop'],[PHONE,PHONE_OPTS,'mobile']]){
  const {page}=await open(vp,extra);
  const start=await ends(page);
  await noHover(page);await page.screenshot({path:SHOTS+'final-first-screen-'+name+'-1-before.png'});
  if(name==='desktop')await page.click('#btn-swap');else await page.tap('#btn-swap');
  await page.waitForTimeout(260);
  const mid=await ends(page);
  await page.screenshot({path:SHOTS+'final-first-screen-'+name+'-2-during-swap.png'});
  assert.ok(mid.every((y,i)=>Math.abs(y-start[i])>1&&Math.abs(y-start[1-i])>1),name+': lines are moving at 260ms '+JSON.stringify({start,mid}));
  await settle(page);
  assert.deepEqual(await ends(page),[...start].reverse(),name+': each line ends on the other customer');
  if(name==='desktop')await page.click('#btn-compare');else await page.tap('#btn-compare');
  await settle(page);
  assert.equal(await page.locator('#balance-check').getAttribute('class'),'check match');
  assert.equal(await page.locator('#status').getAttribute('class'),'check mismatch');
  if(name==='desktop')await page.click('#btn-restore');else await page.tap('#btn-restore');
  await page.waitForTimeout(260);
  const back=await ends(page);
  assert.ok(back.every((y,i)=>Math.abs(y-start[i])>1),name+': lines are uncrossing');
  await settle(page);
  assert.deepEqual(await ends(page),start,name+': restored lines uncrossed');
  await page.close();
 }
 const {page}=await open(DESKTOP);
 await page.emulateMedia({reducedMotion:'reduce'});
 const start=await ends(page);
 await page.click('#btn-swap');
 assert.deepEqual(await ends(page),[...start].reverse(),'reduced motion: lines jump at once');
 await page.close();
});

// The live demo with Stellar testnet unreachable (requests to its hosts are cut inside the browser).
// The real-network runs, including the uncertain-result case, are in test-live.mjs (npm run test:live).
for(const [name,viewport,extra] of [['desktop',DESKTOP,{}],['mobile',PHONE,PHONE_OPTS]]){
 test('live demo when Stellar testnet is unavailable ('+name+'): says so, sends nothing, offers the recorded run',async()=>{
  const {page,problems,requests}=await open(viewport,extra);
  const cut=[];
  await page.route(/^https:\/\/(soroban-testnet|horizon-testnet|friendbot)\.stellar\.org\//,route=>{cut.push(route.request().postData()??route.request().url());return route.abort('internetdisconnected');});
  if(name==='desktop')await page.click('#btn-send');else await page.tap('#btn-send');
  await page.waitForFunction(()=>window.__libraLive?.phase==='stopped',null,{timeout:60000});
  assert.equal((await page.evaluate(()=>window.__libraLive)).stop,'unavailable');
  assert.equal(await text(page,'#step'),'Stellar testnet did not answer, so nothing was sent.');
  const info=(await page.evaluate(()=>window.__libraLive)).stopInfo;
  assert.equal(info.step,'network');assert.equal(info.phase,'getNetwork');assert.match(info.detail,/Failed to fetch|NetworkError/);assert.ok(Date.parse(info.at)>0,'exact step, phase, error and time recorded');
  assert.ok(cut.length>=1&&cut.every(x=>!x.includes('sendTransaction')),'nothing was submitted');
  assert.ok(requests.some(u=>u.endsWith('/live.js')),'live.js loaded on demand');
  assert.equal(await highlighted(page),'btn-recorded');
  assert.equal(await text(page,'#btn-recorded'),'Use the recorded testnet run (19 Dec 2026)');
  assert.equal(await page.locator('#btn-send').isHidden(),true,'the offer takes the Send button\'s place');
  assert.equal(await text(page,'#live-progress'),'✗Reach Stellar testnet');
  await page.evaluate(()=>window.scrollTo(0,0));await noHover(page);
  const f=await aboveFold(page);assert.ok(f.ok,'problem, the offer and both results fit: '+JSON.stringify(f));
  await page.screenshot({path:SHOTS+'live-'+name+'-7-unavailable.png'});
  if(name==='desktop')await page.click('#btn-recorded');else await page.tap('#btn-recorded');
  assert.match(await text(page,'#context'),/^Recorded testnet replay · made-up customers A and B/);
  assert.equal(await page.locator('#evidence-label').textContent(),'Recorded testnet replay');
  assert.equal(await highlighted(page),'btn-swap');
  assert.equal(await status(page),'MATCH');
  assert.match(await text(page,'#addr-note'),/^Recorded testnet replay\./);
  assert.equal(await page.locator('#btn-send').isDisabled(),false,'nothing is pending, so trying again is allowed');
  assert.equal(await page.locator('#btn-recorded').isHidden(),true);
  assert.deepEqual(problems.filter(p=>!/ERR_INTERNET_DISCONNECTED|Failed to load resource/.test(p)),[]);
  await page.close();
 });
}

// Offline stand-ins for testnet: getNetwork answers, everything else is cut. No transaction can be built or sent.
const fakeNetwork=(route,{friendbot})=>{
 const req=route.request(),u=new URL(req.url());
 if(u.host==='soroban-testnet.stellar.org'){
  const body=JSON.parse(req.postData()??'{}');
  if(body.method==='getNetwork')return route.fulfill({status:200,contentType:'application/json',headers:{'access-control-allow-origin':'*'},
   body:JSON.stringify({jsonrpc:'2.0',id:body.id,result:{passphrase:'Test SDF Network ; September 2015',protocolVersion:23}})});
 }
 if(u.host==='friendbot.stellar.org'&&friendbot)return friendbot(route);
 return route.abort('internetdisconnected');
};
const STELLAR=/^https:\/\/(soroban-testnet|horizon-testnet|friendbot)\.stellar\.org\//;

test('live demo: while sending, the old results are replaced by "Waiting for your new deposits"',async()=>{
 const {page}=await open(DESKTOP);
 let release;const held=new Promise(r=>{release=r;});
 await page.route(STELLAR,route=>fakeNetwork(route,{friendbot:async r=>{await held;return r.abort('internetdisconnected');}}));
 await page.click('#btn-send');
 await page.waitForFunction(()=>window.__libraLive?.steps?.account?.state==='active');
 assert.equal(await status(page),'WAITING');
 assert.equal(await text(page,'#balance-check'),'Balances…Waiting for your new deposits');
 assert.equal(await text(page,'#status'),'Customers…Waiting for your new deposits');
 assert.equal(await text(page,'#flow-cap'),'Waiting for your new deposits.');
 assert.equal(await page.locator('#flow svg').count(),0,'the old drawing is gone');
 assert.equal(await page.locator('#btn-send').isDisabled(),true);
 release();
 await page.waitForFunction(()=>window.__libraLive?.phase==='stopped');
 await page.close();
});

for(const [name,viewport,extra] of [['desktop',DESKTOP,{}],['mobile',PHONE,PHONE_OPTS]]){
 test('live demo when the testnet faucet fails ('+name+'): one short sentence, nothing sent, recorded run offered and in view',async()=>{
  const {page,problems}=await open(viewport,extra);
  await page.route(STELLAR,route=>fakeNetwork(route,{friendbot:r=>r.fulfill({status:502,headers:{'access-control-allow-origin':'*'},body:'bad gateway'})}));
  if(name==='desktop')await page.click('#btn-send');else await page.tap('#btn-send');
  await page.waitForFunction(()=>window.__libraLive?.phase==='stopped',null,{timeout:60000});
  const L=await page.evaluate(()=>window.__libraLive);
  assert.equal(L.stop,'unavailable');
  assert.deepEqual([L.stopInfo.step,L.stopInfo.phase,L.stopInfo.detail],['account','friendbot','HTTP 502 bad gateway']);
  assert.equal(await text(page,'#step'),'The testnet faucet refused, so nothing was sent.');
  assert.equal(await highlighted(page),'btn-recorded');
  assert.equal(await text(page,'#live-progress'),'✗Make a throwaway testnet account');
  await page.evaluate(()=>window.scrollTo(0,0));
  const f=await aboveFold(page);assert.ok(f.ok,'message, the offer and both results fit: '+JSON.stringify(f));
  if(name==='desktop')await page.click('#btn-recorded');else await page.tap('#btn-recorded');
  assert.match(await text(page,'#context'),/^Recorded testnet replay/);
  assert.equal(await highlighted(page),'btn-swap');
  assert.deepEqual(problems.filter(p=>!/ERR_INTERNET_DISCONNECTED|Failed to load resource|502/.test(p)),[]);
  await page.close();
 });
}
