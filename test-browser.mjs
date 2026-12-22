// Real-browser checks of the judge workflow. Uses an installed Edge or Chrome through playwright-core.
// Run: npm run build && npm run test:browser   (BROWSER=chrome to use Chrome instead of Edge)
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdirSync,readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {chromium} from 'playwright-core';
import {server} from './serve.mjs';

const PORT=4180,URL_='http://127.0.0.1:'+PORT+'/';
const SHOTS='evidence/screens/';mkdirSync(SHOTS,{recursive:true});
let browser;
test.before(async()=>{
 await new Promise(r=>server.listen(PORT,'127.0.0.1',r));
 browser=await chromium.launch({channel:process.env.BROWSER==='chrome'?'chrome':'msedge'});
});
test.after(async()=>{await browser?.close();server.close();});

async function open(viewport,extra={}){
 const page=await browser.newPage({viewport,...extra});
 const problems=[],requests=[];
 page.on('pageerror',e=>problems.push(e.message));
 page.on('console',m=>{if(m.type()==='error')problems.push(m.text());});
 page.on('request',r=>requests.push(r.url()));
 await page.goto(URL_);
 return {page,problems,requests};
}
const status=page=>page.locator('#status .word').textContent();
const libra=page=>page.evaluate(()=>window.__libra);
const cli=file=>{
 try{return JSON.parse(execFileSync(process.execPath,['trial.mjs','run3',file],{encoding:'utf8'}));}
 catch(e){return JSON.parse(e.stdout);}
};
async function tabTo(page,id,limit=60){
 for(let i=0;i<limit;i++){
  await page.keyboard.press('Tab');
  if(await page.evaluate(x=>document.activeElement?.id===x,id))return;
 }
 throw new Error('could not reach #'+id+' by keyboard');
}

test('desktop: open run3, compare, swap, find both rows, restore',async()=>{
 const {page,problems,requests}=await open({width:1280,height:900});
 assert.equal(await status(page),'MATCH');
 assert.equal(await page.locator('#evidence-label').textContent(),'RECORDED TESTNET REPLAY');
 assert.equal(await page.locator('#journal-label').textContent(),'SYNTHETIC REFERENCE JOURNAL');
 assert.equal(await page.locator('#postings article').count(),2);
 assert.match(await page.locator('#summary').textContent(),/2 of 2 rows match/);
 assert.match(await page.locator('#summary').textContent(),/Expected 100\.0000000 XLM/);
 await page.screenshot({path:SHOTS+'desktop-1-clean.png',fullPage:true});

 await page.click('#btn-swap');
 assert.equal(await status(page),'NOT CHECKED','no stale clean result after an edit');
 assert.equal(await page.locator('#journal-label').textContent(),'LOCAL EDITED COPY');
 await page.click('#btn-compare');
 assert.equal(await status(page),'MISMATCH');
 const text=await page.locator('#postings').textContent();
 assert.equal((text.match(/CREDITED TO THE WRONG CUSTOMER/g)||[]).length,2);
 for(const s of ['9007199254740992','9007199254740993','a42d19cee52b28baf9b0ffeccec87eb38578b9cfee41baa046d0d06597167900',
  'dc6479f50c45e15cb0e1fce8c1c4470f86527bb2df603b37a2dcc7c54f6e8b9c','should be customer A','should be customer B'])assert.ok(text.includes(s),s);
 assert.equal((await page.locator('#summary').textContent()).match(/Difference 0\.0000000 XLM/g).length,3);
 const state=await libra(page);
 assert.deepEqual(JSON.parse(state.result).findings,cli('fixtures/edited-swapped.json').findings,'browser and CLI findings identical');
 assert.ok(state.timeToBothWrongRowsMs>0);
 await page.screenshot({path:SHOTS+'desktop-2-swapped.png',fullPage:true});

 await page.click('#btn-restore');
 assert.equal(await status(page),'MATCH');
 assert.equal(await page.locator('#journal-label').textContent(),'SYNTHETIC REFERENCE JOURNAL');
 const links=await page.locator('a[href^="https://stellar.expert/explorer/testnet/tx/"]').evaluateAll(a=>a.map(x=>x.href));
 assert.ok(links.length>=5);
 assert.ok(links.every(l=>/\/tx\/[0-9a-f]{64}$/.test(l)));
 assert.deepEqual(problems,[]);
 assert.deepEqual(requests.map(u=>new URL(u).pathname).sort(),['/','/app.js','/styles.css'],'no requests beyond the page itself');
 await page.close();
 console.log('# time from open to both wrong rows (automated):',state.timeToBothWrongRowsMs.toFixed(0),'ms');
});

test('keyboard only: swap, compare, edit one row, restore',async()=>{
 const {page}=await open({width:1280,height:900});
 await tabTo(page,'btn-swap');await page.keyboard.press('Enter');
 await page.keyboard.down('Shift');await page.keyboard.press('Tab');await page.keyboard.up('Shift');
 assert.equal(await page.evaluate(()=>document.activeElement.id),'btn-compare');
 const outline=await page.evaluate(()=>getComputedStyle(document.activeElement).outlineStyle);
 assert.notEqual(outline,'none','visible focus ring');
 await page.keyboard.press('Enter');
 assert.equal(await status(page),'MISMATCH');
 await tabTo(page,'btn-restore');await page.keyboard.press('Enter');
 assert.equal(await status(page),'MATCH');
 await tabTo(page,'units-0');
 await page.keyboard.press('Control+A');await page.keyboard.type('500000001');await page.keyboard.press('Tab');
 assert.equal(await status(page),'NOT CHECKED');
 await tabTo(page,'btn-compare');await page.keyboard.press('Enter');
 assert.equal(await status(page),'MISMATCH');
 assert.match(await page.locator('#postings').textContent(),/CREDITED WITH THE WRONG AMOUNT/);
 assert.match(await page.locator('#summary').textContent(),/Difference \+0\.0000001 XLM/);
 await page.close();
});

test('mobile 390x844: readable, no horizontal overflow, findings visible',async()=>{
 const {page,problems}=await open({width:390,height:844},{isMobile:true,hasTouch:true,deviceScaleFactor:2});
 await page.tap('#btn-swap');await page.tap('#btn-compare');
 assert.equal(await status(page),'MISMATCH');
 const overflow=await page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth);
 assert.ok(overflow<=0,'horizontal overflow '+overflow+'px');
 const minFont=await page.evaluate(()=>Math.min(...[...document.querySelectorAll('.id,.kv dd,.detail')].map(e=>parseFloat(getComputedStyle(e).fontSize))));
 assert.ok(minFont>=13,'min font '+minFont);
 const small=await page.evaluate(()=>[...document.querySelectorAll('.actions button')].filter(b=>b.getBoundingClientRect().height<44).length);
 assert.equal(small,0,'action buttons at least 44px tall');
 await page.screenshot({path:SHOTS+'mobile-1-swapped.png',fullPage:true});
 assert.deepEqual(problems,[]);
 await page.close();
});

test('imported local journals use the same checker as the CLI',async()=>{
 const {page}=await open({width:1280,height:900});
 const cases={'staging-clean':'MATCH','edited-swapped':'MISMATCH','edited-missing':'MISMATCH','edited-duplicate':'MISMATCH','edited-one-stroop':'MISMATCH','invalid-units':'INVALID EXPORT','invalid-not-json':'INVALID EXPORT'};
 for(const [name,expected] of Object.entries(cases)){
  await page.setInputFiles('#file-input','fixtures/'+name+'.json');
  await page.waitForFunction(()=>document.querySelector('#journal-label').textContent==='IMPORTED LOCAL FILE');
  assert.equal(await status(page),expected,name);
  const fromCli=cli('fixtures/'+name+'.json');
  assert.equal(fromCli.status,expected,name);
  if(expected==='INVALID EXPORT')assert.ok((await page.locator('#status').textContent()).includes(fromCli.reason),name);
  else assert.deepEqual(JSON.parse((await libra(page)).result),fromCli,name);
  if(name==='edited-missing')assert.match(await page.locator('#postings').textContent(),/CONFIRMED DEPOSIT HAS NO JOURNAL POSTING[\s\S]*dc6479f50c45e15c/);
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
 const {page}=await open({width:1280,height:900});
 await page.selectOption('#run-select',{label:'Fresh · Fresh run · two equal 50 test XLM deposits (22 Dec 2026)'});
 assert.equal(await page.locator('#evidence-label').textContent(),'FRESH TESTNET RUN');
 assert.equal(await status(page),'MATCH');
 await page.click('#btn-swap');await page.click('#btn-compare');
 assert.equal(await status(page),'MISMATCH');
 const f=JSON.parse((await libra(page)).result).findings;
 assert.deepEqual(f.map(x=>[x.row,x.expectedCustomer,x.observedCustomer,x.routingId]),[[1,'A','B','9007199254740992'],[2,'B','A','9007199254740993']]);
 assert.ok(f.every(x=>x.hash!=='a42d19cee52b28baf9b0ffeccec87eb38578b9cfee41baa046d0d06597167900'));
 await page.close();
});

const WR='wallets/run1797957622971';
async function openWallet(viewport,extra){
 const o=await open(viewport,extra);
 await o.page.goto(URL_+'wallet.html');
 return o;
}
test('one click from the first screen opens the 5-customer proof run; the swap works there with no setup',async()=>{
 const {page,problems}=await open({width:1280,height:900});
 assert.equal(await status(page),'MATCH');
 assert.match(await page.locator('#evidence-note').textContent(),/ledgers 6335710–6335712/,'run3 stays the first screen');
 await page.click('a[href="wallet.html#proof"]');
 await page.waitForURL(/wallet\.html#proof$/);
 assert.equal(await page.locator('#sample-select option:checked').textContent(),'5-customer proof run · 18 routed deposits');
 assert.equal(await page.locator('#tryit').isVisible(),true);
 assert.equal(await status(page),'MATCH');
 await page.click('#btn-swap');
 assert.equal(await status(page),'NOT CHECKED');
 assert.equal(await page.locator('#journal-label').textContent(),'LOCAL EDITED COPY');
 await page.click('#btn-compare');
 assert.equal(await status(page),'MISMATCH');
 assert.match(await page.locator('#status').textContent(),/2 journal rows and 0 deposits need attention\. Every customer balance still matches/);
 const ui=JSON.parse((await page.evaluate(()=>window.__libraWallet)).result);
 let out;try{out=execFileSync(process.execPath,['wallet-check.mjs',WR+'/evidence-routed-only',WR+'/routes.json','fixtures/wallet-swapped-same-tx.json'],{encoding:'utf8'});}catch(e){assert.equal(e.status,1);out=e.stdout;}
 assert.deepEqual(ui,JSON.parse(out),'browser and CLI results identical');
 assert.equal(ui.findings[0].hash,ui.findings[1].hash,'both rows are in one transaction');
 await page.screenshot({path:SHOTS+'wallet-2-swap-same-transaction.png',fullPage:true});
 await page.click('#btn-restore');
 assert.equal(await status(page),'MATCH');
 assert.deepEqual(problems,[]);
 await page.close();
});

test('wallet page: all 21 deposits; unrouted deposits reported; no network requests',async()=>{
 const {page,problems,requests}=await openWallet({width:1280,height:900});
 await page.screenshot({path:SHOTS+'wallet-1-desktop.png',fullPage:false});
 await page.selectOption('#sample-select',{index:1});
 assert.equal(await status(page),'MISMATCH');
 assert.equal(await page.locator('#deposits tbody tr').count(),21);
 assert.equal(await page.locator('#journal tbody tr').count(),18);
 const f=await page.locator('#findings').textContent();
 assert.match(f,/DEPOSIT HAS NO ROUTING ID/);
 assert.equal((f.match(/NOT IN THE ROUTE MAP/g)||[]).length,2);
 assert.match(f,/text "1002"/);
 assert.match(await page.locator('#scope').textContent(),/5 RPC pages read in sequence/);
 assert.deepEqual(problems,[]);
 assert.deepEqual([...new Set(requests.map(u=>new URL(u).pathname))].sort(),['/','/app.js','/styles.css','/wallet-app.js','/wallet.html']);
 await page.close();
});

test('wallet page: text-memo run shows number 123 and text "123" as different routes',async()=>{
 const {page}=await open({width:1280,height:900});
 await page.goto(URL_+'wallet.html#text');
 assert.equal(await page.locator('#tryit').isVisible(),false,'proof-run hint only on the proof run');
 assert.match(await page.locator('main').textContent(),/MemoID or MemoText \(UTF-8\)/);
 const d=await page.locator('#deposits').textContent();
 assert.match(d,/number 123 · memo IDalice/);
 assert.match(d,/text "123" · memo textbob/);
 assert.match(d,/text "café-7" · memo textcarol/);
 assert.match(await page.locator('#findings').textContent(),/UNSUPPORTED ROUTING ID[\s\S]*not UTF-8/);
 await page.click('#btn-swap');await page.click('#btn-compare');
 const r=JSON.parse((await page.evaluate(()=>window.__libraWallet)).result);
 const wrong=r.findings.filter(x=>x.kind==='wrong-customer');
 assert.deepEqual(wrong.map(x=>[x.routingType,x.routingId]),[['id','123'],['text','123']]);
 await page.screenshot({path:SHOTS+'wallet-4-text-memos.png',fullPage:true});
 await page.close();
});

test('wallet page: importing your own files; an expired range is INCONCLUSIVE',async()=>{
 const {page}=await openWallet({width:1280,height:900});
 await page.setInputFiles('#file-input',['scans/expired-range/scan.json','scans/expired-range/envelopes.json']);
 await page.waitForFunction(()=>document.querySelector('#evidence-label').textContent==='IMPORTED SCAN');
 assert.equal(await status(page),'INCONCLUSIVE');
 assert.match(await page.locator('#status').textContent(),/older than the RPC's retained history/);
 await page.click('#btn-restore');
 await page.setInputFiles('#file-input',['fixtures/wallet-no-event-ids.json']);
 await page.waitForFunction(()=>document.querySelector('#journal-label').textContent==='IMPORTED LOCAL FILE');
 assert.equal((await page.locator('#findings').textContent()).match(/POSTING NEEDS AN EVENT ID/g).length,4);
 await page.setInputFiles('#file-input',['fixtures/invalid-not-json.json']);
 await page.waitForFunction(()=>document.querySelector('#status .word').textContent==='INVALID EXPORT');
 assert.match(await page.locator('#status').textContent(),/not valid JSON/);
 await page.close();
});

test('wallet page: keyboard only and 390px mobile',async()=>{
 const {page}=await openWallet({width:1280,height:900});
 assert.equal(await status(page),'MATCH');
 await tabTo(page,'btn-swap');await page.keyboard.press('Enter');
 await page.keyboard.down('Shift');await page.keyboard.press('Tab');await page.keyboard.up('Shift');
 assert.equal(await page.evaluate(()=>document.activeElement.id),'btn-compare');
 await page.keyboard.press('Enter');
 assert.equal(await status(page),'MISMATCH');
 await tabTo(page,'btn-restore');await page.keyboard.press('Enter');
 assert.equal(await status(page),'MATCH');
 await page.close();
 const m=await openWallet({width:390,height:844},{isMobile:true,hasTouch:true,deviceScaleFactor:2});
 assert.equal(await status(m.page),'MATCH');
 const overflow=await m.page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth);
 assert.ok(overflow<=0,'horizontal overflow '+overflow+'px');
 const small=await m.page.evaluate(()=>[...document.querySelectorAll('.actions button')].filter(b=>b.getBoundingClientRect().height<44).length);
 assert.equal(small,0);
 await m.page.screenshot({path:SHOTS+'wallet-3-mobile.png',fullPage:false});
 await m.page.tap('#btn-swap');await m.page.tap('#btn-compare');
 assert.equal(await status(m.page),'MISMATCH');
 assert.deepEqual(m.problems,[]);
 await m.page.close();
});

test('screenshots: first screen and wallet page as opened, desktop 1280x900 and mobile 390x844',async()=>{
 for(const [name,path] of [['first-screen',''],['wallet','wallet.html#proof']]){
  const d=await browser.newPage({viewport:{width:1280,height:900}});
  await d.goto(URL_+path);await d.screenshot({path:SHOTS+'final-'+name+'-desktop.png'});await d.close();
  const m=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,deviceScaleFactor:2});
  await m.goto(URL_+path);await m.screenshot({path:SHOTS+'final-'+name+'-mobile.png'});await m.close();
 }
});
