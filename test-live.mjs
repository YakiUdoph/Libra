// Live Stellar testnet checks of the browser demo, in a real browser. NOT part of CI: each full run sends
// three real testnet transactions from a throwaway Friendbot account made inside the page.
// Run: npm run build && npm run test:live   (BROWSER=chrome to use Chrome; LIVE_URL to test another static server)
// Appends the public transaction hashes of each run to evidence/live-browser-runs.txt. No key ever leaves the page.
import test from 'node:test';
import assert from 'node:assert/strict';
import {appendFileSync,mkdirSync} from 'node:fs';
import {chromium} from 'playwright-core';
import {server} from './serve.mjs';

const PORT=4181,URL_=process.env.LIVE_URL||'http://127.0.0.1:'+PORT+'/';
const SHOTS='evidence/screens/',LOG='evidence/live-browser-runs.txt';mkdirSync(SHOTS,{recursive:true});
const DESKTOP={width:1280,height:900},PHONE={width:390,height:844},PHONE_OPTS={isMobile:true,hasTouch:true,deviceScaleFactor:2};
const HOSTS=['soroban-testnet.stellar.org','horizon-testnet.stellar.org','friendbot.stellar.org'];
let browser;
test.before(async()=>{
 if(!process.env.LIVE_URL)await new Promise(r=>server.listen(PORT,'127.0.0.1',r));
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
const status=page=>page.locator('#status').getAttribute('data-status');
const text=(page,sel)=>page.locator(sel).textContent();
const live=page=>page.evaluate(()=>window.__libraLive);
const primary=page=>page.evaluate(()=>[...document.querySelectorAll('.steps-bar button.primary, #btn-recorded.primary')].map(b=>b.id).join(','));
const settle=page=>page.waitForTimeout(750);
const finished=page=>page.waitForFunction(()=>['done','stopped'].includes(window.__libraLive?.phase),null,{timeout:240000,polling:500});
const external=requests=>requests.filter(u=>!u.startsWith(URL_)&&!u.startsWith('data:'));
async function fold(page){
 return page.evaluate(()=>{
  const sel=['#problem','#step','.steps-bar button.primary','#balance-check','#status'];
  return sel.every(s=>{const r=document.querySelector(s)?.getBoundingClientRect();return r&&r.top>=0&&r.bottom<=innerHeight;})&&scrollY===0;
 });
}
const log=line=>appendFileSync(LOG,line+'\n');

async function fullRun(name,viewport,extra){
 const {page,problems,requests}=await open(viewport,extra);
 assert.equal(await primary(page),'btn-send');
 assert.deepEqual(external(requests),[],'opening the page makes no third-party request');
 assert.ok(!requests.some(u=>u.endsWith('/live.js')),'live.js is loaded only on demand');
 await page.screenshot({path:SHOTS+'live-'+name+'-1-before.png'});
 const started=Date.now();
 await page.click('#btn-send');
 await page.waitForFunction(()=>document.querySelector('#live-progress li.sent, #live-progress li.done:nth-child(3)'),null,{timeout:120000});
 await page.screenshot({path:SHOTS+'live-'+name+'-2-sending.png'});
 await finished(page);
 const L=await live(page);
 if(L.phase!=='done'){
  const why=(await text(page,'#step'))+' | '+(await text(page,'#live-progress'));
  log(new Date().toISOString()+' '+name+' '+(process.env.BROWSER||'edge')+' STOPPED after '+Math.round((Date.now()-started)/1000)+'s: '+why+' · hashes '+L.hashes.join(' '));
  assert.fail('live run stopped: '+why);
 }
 assert.equal(await status(page),'MATCH');
 assert.match(await text(page,'#context'),/^Live testnet run from this tab · credits written by this page · checked in this tab$/);
 assert.match(await text(page,'#balance-check'),/All add up/);
 const links=await page.locator('#live-progress a').evaluateAll(a=>a.map(x=>x.href));
 assert.equal(links.length,2,'both deposit links shown');
 assert.deepEqual(links,L.hashes.slice(1).map(x=>'https://stellar.expert/explorer/testnet/tx/'+x));
 const addr=await text(page,'#addr-list');
 assert.match(addr,/Customer AW[A-Z2-7]{68}/);assert.match(addr,/Customer BW[A-Z2-7]{68}/);
 assert.match(await text(page,'#addr-note'),/^Made in this tab for your live run/);
 assert.ok(!addr.includes('WATIMPLINIYHYHBDXN45'),'new addresses, not the recorded run\'s');
 assert.equal(await primary(page),'btn-swap');
 assert.ok(await fold(page),'problem, next button and both results fit after the live run');
 await page.screenshot({path:SHOTS+'live-'+name+'-3-sent.png'});
 await page.click('#btn-swap');await page.waitForTimeout(260);
 await page.screenshot({path:SHOTS+'live-'+name+'-4-during-swap.png'});
 await settle(page);await page.click('#btn-compare');await settle(page);
 assert.equal(await status(page),'MISMATCH');
 assert.match(await text(page,'#balance-check'),/All add up/);
 assert.match(await text(page,'#status'),/2 wrong credits/);
 await page.mouse.move(0,0);
 await page.screenshot({path:SHOTS+'live-'+name+'-5-after-check.png'});
 await page.click('#btn-restore');await settle(page);
 assert.equal(await status(page),'MATCH');
 assert.match(await text(page,'#step'),/^Done\./);
 const hosts=new Set(external(requests).map(u=>new URL(u).host));
 assert.ok([...hosts].every(x=>HOSTS.includes(x)),'only Stellar testnet hosts: '+[...hosts]);
 assert.deepEqual(problems,[]);
 const ev=await page.evaluate(()=>window.__libra);
 log(new Date().toISOString()+' '+name+' '+(process.env.BROWSER||'edge')+' full run in '+Math.round((Date.now()-started)/1000)+'s · MATCH, then swapped MISMATCH (2 wrong credits, balances right), restored MATCH'+
  ' · set-up '+L.hashes[0]+' · A '+L.hashes[1]+' · B '+L.hashes[2]+' · '+JSON.parse(ev.result).receipts.map(r=>r.customer+' ledger '+r.ledger).join(', '));
 await page.close();
}

test('live testnet run on desktop: two real deposits, swap, check, restore',async()=>{await fullRun('desktop',DESKTOP);});
test('live testnet run on a 390x844 phone',async()=>{await fullRun('mobile',PHONE,PHONE_OPTS);});

test('uncertain result: the reply to deposit B is lost; it is looked up by hash and never sent again',async()=>{
 const {page,problems}=await open(DESKTOP);
 let sends=0;
 await page.route('https://soroban-testnet.stellar.org/**',route=>{
  if((route.request().postData()??'').includes('"sendTransaction"')&&++sends===3)return route.abort('connectionreset');
  return route.continue();
 });
 await page.click('#btn-send');
 await finished(page);
 const L=await live(page);
 assert.equal(L.phase,'stopped');assert.equal(L.stop,'uncertain');assert.equal(L.noResend,true);
 await page.waitForTimeout(8000);
 assert.equal(sends,3,'deposit B was never sent again');
 assert.equal(await text(page,'#step'),'The deposit to customer B was signed and submitted, but Stellar testnet has not confirmed it. Libra will not send it again. 2 of 3 transactions were confirmed before it.');
 assert.ok(await page.locator('#live-progress a[href$="'+L.hashes[2]+'"]').count(),'link to the unconfirmed transaction');
 assert.match(await text(page,'#live-progress'),/\?Send 50 XLM to customer B's addresstransaction [0-9a-f]{8}… ↗not confirmed · not sent again/);
 assert.equal(await primary(page),'btn-recorded');
 await page.mouse.move(0,0);
 await page.screenshot({path:SHOTS+'live-desktop-6-uncertain.png'});
 await page.click('#btn-recorded');
 assert.match(await text(page,'#context'),/^Recorded testnet replay/);
 assert.equal(await primary(page),'btn-swap');
 assert.equal(await status(page),'MATCH');
 assert.equal(await page.locator('#btn-send').isDisabled(),true,'Send stays off after an uncertain result');
 assert.equal(sends,3);
 assert.deepEqual(problems.filter(p=>!/ERR_CONNECTION_RESET|Failed to load resource/.test(p)),[]);
 log(new Date().toISOString()+' desktop '+(process.env.BROWSER||'edge')+' uncertain-path test · set-up '+L.hashes[0]+' and A '+L.hashes[1]+' confirmed · B '+L.hashes[2]+
  ' signed, its submission aborted inside the browser before reaching the network; looked up by hash only, never resent (3 sendTransaction calls in total)');
 await page.close();
});
