// Real-browser checks of both pages: an installed Edge or Chrome, or Playwright's Firefox or WebKit, through playwright-core.
// Run: npm run build && npm run test:browser   (BROWSER=chrome|firefox|webkit instead of Edge)
// Screenshots go to test-screens/ (git-ignored; Firefox and WebKit in subfolders). Playwright cannot emulate
// a phone in Firefox, so its phone size is a 390x760 window with mouse clicks.
// The first page's real live run on testnet is in test-live.mjs (npm run test:live). Here Stellar testnet is cut off
// or answered by an offline stand-in inside the browser, so no test here can send anything.
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdirSync,readFileSync,readdirSync,rmSync,writeFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {chromium,firefox,webkit} from 'playwright-core';
import {server} from '../tools/serve.mjs';

const PORT=4180,URL_='http://127.0.0.1:'+PORT+'/';
const BROWSER=process.env.BROWSER||'edge',ENGINE=BROWSER==='firefox'||BROWSER==='webkit'?BROWSER:'chromium';
const SHOTS='test-screens/'+(ENGINE==='chromium'?'':ENGINE+'/');mkdirSync(SHOTS,{recursive:true});
// WebKit, like Safari by default, leaves links out of the Tab order.
const SKIPS_LINKS=ENGINE==='webkit';
// In WebKit every Playwright screenshot makes the page log one CSP stylesheet refusal; it comes from the test tool,
// not the page (see test-live.mjs, where this was checked in isolation). Nothing else is ignored.
const toolNoise=p=>ENGINE==='webkit'&&/^Refused to apply a stylesheet because its hash, its nonce, or 'unsafe-inline' does not appear in the style-src directive/.test(p);
// The sizes the first page must fit without scrolling.
const DESKTOP={width:1270,height:731},PHONE={width:390,height:760},PHONE_OPTS=ENGINE==='firefox'?{}:{isMobile:true,hasTouch:true,deviceScaleFactor:2};
const SIZES=[['desktop',DESKTOP,{}],['mobile',PHONE,PHONE_OPTS]];
const STELLAR=/^https:\/\/(soroban-testnet|horizon-testnet|friendbot)\.stellar\.org\//;
let browser;
test.before(async()=>{
 for(const f of readdirSync(SHOTS))if(/^page[12]-/.test(f))rmSync(SHOTS+f);
 await new Promise(r=>server.listen(PORT,'127.0.0.1',r));
 browser=ENGINE==='firefox'?await firefox.launch():ENGINE==='webkit'?await webkit.launch()
  :await chromium.launch({channel:BROWSER==='chrome'?'chrome':'msedge'});
});
test.after(async()=>{await browser?.close();server.close();});

async function open(viewport,extra={},path='',ctx=browser){
 const page=await ctx.newPage({viewport,...extra});
 const problems=[],requests=[];
 page.on('pageerror',e=>problems.push(e.message));
 page.on('console',m=>{if(m.type()==='error'&&!toolNoise(m.text()))problems.push(m.text());});
 page.on('request',r=>requests.push(r.url()));
 await page.goto(URL_+path);
 await page.evaluate(()=>document.fonts.ready);
 // The first page hides the coins in its first animation frame, which runs before the first paint.
 await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>r())));
 return {page,problems,requests};
}
// A testnet request the test itself cut off: Chromium logs ERR_INTERNET_DISCONNECTED, Firefox a CORS message naming the host.
const offline=p=>p.filter(x=>!/ERR_INTERNET_DISCONNECTED|Failed to load resource|Cross-Origin Request Blocked: .* https:\/\/(soroban-testnet|horizon-testnet|friendbot)\.stellar\.org\//.test(x));
// Copy buttons. Chromium: read the real clipboard back. Firefox and WebKit let Playwright grant no clipboard-read
// permission, so there the test records exactly what the page handed to the clipboard (writeText, or the
// execCommand fallback) and still lets the real copy happen.
async function clipContext(viewport){
 if(ENGINE==='chromium')return browser.newContext({viewport,permissions:['clipboard-read','clipboard-write']});
 const ctx=await browser.newContext({viewport});
 await ctx.addInitScript(()=>{
  const c=navigator.clipboard,w=c?.writeText?.bind(c);
  if(w)c.writeText=t=>{window.__copied=t;return w(t);};
  const ex=document.execCommand.bind(document);
  document.execCommand=(cmd,...a)=>{if(cmd==='copy')window.__copied=String(document.activeElement?.value??document.getSelection());return ex(cmd,...a);};
 });
 return ctx;
}
const clip=page=>ENGINE==='chromium'?page.evaluate(()=>navigator.clipboard.readText()):page.evaluate(()=>window.__copied);
const text=(page,sel)=>page.locator(sel).textContent();
const press=(page,sel,phone)=>phone&&ENGINE!=='firefox'?page.tap(sel):page.click(sel);
const cli=file=>{
 try{return JSON.parse(execFileSync(process.execPath,['tools/trial.mjs','run3',file],{encoding:'utf8'}));}
 catch(e){return JSON.parse(e.stdout);}
};
async function tabTo(page,id,limit=80,key='Tab'){
 for(let i=0;i<limit;i++){
  await page.keyboard.press(key);
  if(await page.evaluate(x=>document.activeElement?.id===x,id))return;
 }
 throw new Error('could not reach #'+id+' by keyboard');
}
// Page 2 keeps long tables in closed sections: Tab to a section's title and press Enter, as a keyboard user would.
async function openByKeyboard(page,section,limit=80){
 for(let i=0;i<limit;i++){
  await page.keyboard.press('Tab');
  if(await page.evaluate(x=>document.activeElement?.tagName==='SUMMARY'&&document.activeElement.parentElement.id===x,section)){
   await page.keyboard.press('Enter');
   assert.equal(await page.locator('#'+section).evaluate(d=>d.open),true);return;
  }
 }
 throw new Error('could not reach the title of #'+section+' by keyboard');
}
const openAll=page=>page.evaluate(()=>document.querySelectorAll('details').forEach(d=>{d.open=true;}));
// Icon requests (favicon, Apple touch icon) depend on the browser; everything else a page loads is listed exactly.
const own=reqs=>[...new Set(reqs.map(u=>new URL(u).pathname))].filter(p=>!/^\/(favicon\.(ico|svg)|apple-touch-icon\.png)$/.test(p)).sort();
// First page: what the screen says right now.
const screen=page=>page.evaluate(()=>{
 const t=s=>document.querySelector(s).textContent;
 return {h:t('#h'),say:t('#say-text'),progress:t('#progress'),go:t('#go'),busy:document.querySelector('#go').getAttribute('aria-disabled'),
  r1:t('#r1 b'),r1s:document.querySelector('#r1').dataset.s,r2:t('#r2 b'),r2s:document.querySelector('#r2').dataset.s,status:document.querySelector('#r2').dataset.status,
  label:t('#label'),proof:!document.querySelector('#proof').hidden};
});
// The coins on the scale: shown or not, which pan (by x), and the red tag over each.
const coins=page=>page.evaluate(()=>[0,1].map(i=>{
 const c=document.getElementById('coin'+i),m=/translate\(([-\d.e]+) ([-\d.e]+)\)/.exec(c.getAttribute('transform')||'');
 const tag=document.getElementById('tag'+i);
 return {shown:c.style.display!=='none',x:m?+m[1]:null,y:m?+m[2]:null,pan:m?(+m[1]<400?'A':'B'):null,tag:tag.style.display!=='none'?tag.querySelector('text').textContent:null};
}));
// Everything on the first page inside the viewport, with no scrolling either way.
const fits=page=>page.evaluate(()=>{
 const de=document.documentElement,out=[];
 for(const s of ['header','#h','#say','#go','#r1','#r2','.stage svg','footer']){
  const r=document.querySelector(s).getBoundingClientRect();
  if(r.top<0||r.bottom>innerHeight+.5||r.left<0||r.right>innerWidth+.5)out.push(s+' '+JSON.stringify([r.top,r.bottom,r.left,r.right].map(Math.round)));
 }
 if(de.scrollHeight>innerHeight||de.scrollWidth>innerWidth)out.push('scroll '+de.scrollWidth+'x'+de.scrollHeight);
 return out;
});
const shot=(page,name)=>page.screenshot({path:SHOTS+'page1-'+name+'.png',caret:'initial'});
// The recorded deposits (run 3), shown after a live run stopped.
const RECORDED_H='Recorded on 19 December 2026';
const RECORDED_SAY='The live run did not finish. These are two real deposits made earlier: 50 for A, 50 for B. Now make the mistake a real app could make: mix them up.';
const stopped=page=>page.waitForFunction(()=>window.__libraLive?.phase==='stopped',null,{timeout:60000});
const flight=page=>page.waitForTimeout(1500); // coins fly for 1.1 s (plus 160 ms for the second)
// After a stop with nothing sent, the main button is "Try again" and the recorded deposits are a smaller link:
// its text while it is shown, else null.
const recordedLink=page=>page.evaluate(()=>{const a=document.querySelector('#recorded');return a&&!a.hidden&&a.getClientRects().length?a.textContent:null;});

// Offline stand-ins for testnet: getNetwork answers, everything else is cut unless rpc(body) gives a result.
// No transaction can be built or sent.
const fakeNetwork=(route,{friendbot,rpc}={})=>{
 const req=route.request(),u=new URL(req.url());
 if(u.host==='soroban-testnet.stellar.org'){
  const body=JSON.parse(req.postData()??'{}');
  const result=body.method==='getNetwork'?{passphrase:'Test SDF Network ; September 2015',protocolVersion:23}:rpc?.(body);
  if(result)return route.fulfill({status:200,contentType:'application/json',headers:{'access-control-allow-origin':'*'},body:JSON.stringify({jsonrpc:'2.0',id:body.id,result})});
 }
 if(u.host==='friendbot.stellar.org'&&friendbot)return friendbot(route);
 return route.abort('internetdisconnected');
};
// A funded account, as testnet RPC answered getLedgerEntries for run 3's throwaway sender on 23 Dec 2026. The SDK reads
// only the sequence number from it, so it stands in for "this account exists" for any address.
const FUNDED=keys=>({entries:[{key:keys[0],xdr:'AAAAAAAAAAAlh+fxitVBGlhcZHikrlTsJCX1kOphnmFo/2heWYq9lAAAABcMzMJZAGCs3AAAAAMAAAAAAAAAAAAAAAAAAAAAAQAAAAAAAAAAAAABAAAAAAAAAAAAAAAAAAAAAAAAAAIAAAAAAAAAAAAAAAAAAAADAAAAAABgrOAAAAAAaybCRw==',
 lastModifiedLedgerSeq:6335712,extXdr:'AAAAAA=='}],latestLedger:6402434});
// Each request to the faucet and to RPC, in order: "friendbot <address>" or the RPC method.
const traffic=(route,seen)=>{
 const req=route.request(),u=new URL(req.url());
 if(u.host==='friendbot.stellar.org')seen.push('friendbot '+u.searchParams.get('addr'));
 else if(u.host==='soroban-testnet.stellar.org')seen.push(JSON.parse(req.postData()??'{}').method);
};

test('first page opens on the approved design\'s question, with no request beyond its own files',async()=>{
 const {page,problems,requests}=await open(DESKTOP);
 assert.deepEqual(await screen(page),{h:'Did everyone get their own money?',
  say:'For teams building Stellar wallets and exchanges. Balances can match even when customers have each other’s money. Libra catches that.',progress:'',
  go:'Send two test deposits',busy:'false',r1:'Waiting',r1s:'',r2:'Waiting',r2s:'',status:'WAITING',label:'No deposits yet. Made-up customers.',proof:false});
 assert.equal(await text(page,'header a'),'Check your own deposits');
 assert.equal(await page.locator('header a').getAttribute('href'),'wallet.html');
 assert.deepEqual((await coins(page)).map(c=>c.shown),[false,false],'an empty scale until a deposit is confirmed');
 assert.equal(await text(page,'#svgt'),'An empty scale with a pan for customer A and a pan for customer B.');
 assert.equal(await page.locator('main button:visible').count(),1,'one main button');
 assert.equal(await recordedLink(page),null,'the link to the recorded deposits shows only after a stop');
 assert.deepEqual(await fits(page),[]);
 assert.deepEqual(problems,[]);
 assert.deepEqual(own(requests),['/','/app.js','/fonts/Gabarito-latin-var.woff2','/logo.svg','/styles.css'],'live.js only on Send');
 await page.close();
});

for(const [name,viewport,extra] of SIZES){
 const phone=name==='mobile';
 test('first page ('+name+' '+viewport.width+'x'+viewport.height+'): testnet unreachable, recorded deposits, mix up, check, put it right; every result is the checker\'s and everything fits',async()=>{
  const {page,problems,requests}=await open(viewport,extra);
  const cut=[];
  await page.route(STELLAR,route=>{cut.push(route.request().postData()??route.request().url());return route.abort('internetdisconnected');});
  assert.deepEqual(await fits(page),[],'start');
  await shot(page,name+'-1-start');
  await press(page,'#go',phone);
  await stopped(page);
  let s=await screen(page);
  assert.deepEqual([s.h,s.say,s.go,s.r1,s.r2,s.label,s.proof],['The live run stopped.','Stellar testnet did not answer, so nothing was sent.','Try again',
   'Not checked','Not checked','Live testnet deposits; this run did not finish. Made-up customers.',true]);
  assert.equal(await recordedLink(page),'Use the recorded deposits','nothing was sent: Try again is the main button, the recorded deposits a smaller link');
  const L=await page.evaluate(()=>window.__libraLive);
  assert.equal(L.stop,'unavailable');assert.equal(L.noResend,false);
  assert.deepEqual([L.stopInfo.step,L.stopInfo.phase],['network','getNetwork']);assert.match(L.stopInfo.detail,/Failed to fetch|NetworkError|Load failed/);assert.ok(Date.parse(L.stopInfo.at)>0);
  assert.ok(cut.length>=1&&cut.every(x=>!x.includes('sendTransaction')),'nothing was submitted');
  assert.ok(requests.some(u=>u.endsWith('/live.js')),'live.js loaded on demand');
  assert.deepEqual(await fits(page),[],'stopped');
  await shot(page,name+'-3-stopped');

  // the recorded deposits: both coins drop, and the checker's result is shown. The words say they are recorded, with
  // their date, that the live run did not finish and that these are real deposits made earlier, never "Both deposits arrived".
  await press(page,'#recorded',phone);await flight(page);
  assert.equal(await page.evaluate(()=>document.activeElement.id),'go','focus moves to the main button');
  assert.equal(await recordedLink(page),null);
  s=await screen(page);
  assert.deepEqual(s,{h:RECORDED_H,say:RECORDED_SAY,progress:'',go:'Mix them up',busy:'false',
   r1:'✓ Match',r1s:'ok',r2:'✓ Correct',r2s:'ok',status:'MATCH',label:'Recorded testnet deposits from 19 December 2026. Made-up customers.',proof:true});
  assert.doesNotMatch(s.h+s.say,/arrived/);
  assert.deepEqual((await page.evaluate(()=>window.__libra)).status,'MATCH');
  let c=await coins(page);
  assert.deepEqual(c.map(x=>[x.shown,x.pan,x.tag]),[[true,'A',null],[true,'B',null]]);
  assert.equal(await text(page,'#svgt'),'A level scale. Customer A holds the deposit for A. Customer B holds the deposit for B.');
  assert.deepEqual(await fits(page),[],'sent');
  await shot(page,name+'-4-recorded');

  await press(page,'#go',phone);await page.waitForTimeout(450);
  await shot(page,name+'-5-during-mix');
  await flight(page);
  s=await screen(page);
  assert.deepEqual([s.h,s.say,s.go,s.r1,s.r2,s.status],['The scale is still level.','Each customer still has 50, so the totals look perfect. Would you notice anything wrong?','Check with Libra','✓ Match','Not checked','NOT CHECKED']);
  c=await coins(page);
  assert.deepEqual(c.map(x=>[x.pan,x.tag]),[['B',null],['A',null]],'the coins changed pans');
  await page.waitForFunction(()=>Math.abs(parseFloat(/rotate\(([-\d.e]+)/.exec(document.getElementById('beam').getAttribute('transform'))[1]))<.3,null,{timeout:8000});
  c=await coins(page);
  assert.ok(Math.abs(c[0].y-c[1].y)<6,'still level: '+JSON.stringify(c));
  assert.deepEqual(await fits(page),[],'swap');
  await shot(page,name+'-6-mixed');

  await press(page,'#go',phone);await page.waitForTimeout(600);
  s=await screen(page);
  assert.deepEqual([s.h,s.say,s.go,s.r1,s.r1s,s.r2,s.r2s,s.status],['Level, but wrong.','A has B’s money and B has A’s. The totals missed it. Libra didn’t.','Put it right','✓ Match','ok','✕ 2 are wrong','bad','MISMATCH']);
  assert.deepEqual((await coins(page)).map(x=>x.tag),['This is A’s money','This is B’s money']);
  const state=await page.evaluate(()=>window.__libra);
  assert.deepEqual(JSON.parse(state.result).findings,cli('tests/fixtures/edited-swapped.json').findings,'browser and CLI findings identical');
  assert.ok(state.timeToBothWrongRowsMs>0);
  assert.deepEqual(await fits(page),[],'checked');
  await shot(page,name+'-7-checked');

  await press(page,'#go',phone);await flight(page);
  s=await screen(page);
  assert.deepEqual([s.h,s.say,s.go,s.r1,s.r2,s.status],['Now it’s right.','Every deposit is back with the person it was sent to.','Try it again','✓ Match','✓ Correct','MATCH']);
  assert.deepEqual((await coins(page)).map(x=>[x.pan,x.tag]),[['A',null],['B',null]]);
  assert.deepEqual(await fits(page),[],'restored');
  await shot(page,name+'-8-put-right');
  await press(page,'#go',phone);
  s=await screen(page);
  assert.deepEqual([s.h,s.say,s.go],[RECORDED_H,RECORDED_SAY,'Mix them up'],'"Try it again" goes back to the recorded deposits; nothing is sent');
  assert.equal(cut.filter(x=>x.includes('sendTransaction')).length,0);
  assert.deepEqual(offline(problems),[]);
  await page.close();
 });
}

test('"See the proof": both W addresses, transactions and event IDs with copy buttons, and the checker\'s verdict per deposit',async()=>{
 const ctx=await clipContext(DESKTOP);
 const {page,problems}=await open(DESKTOP,{},'',ctx);
 await page.route(STELLAR,r=>r.abort('internetdisconnected'));
 await page.click('#go');await stopped(page);
 await page.click('#proof');
 let recs=await text(page,'#recs');
 assert.match(recs,/^Live testnet deposits; this run did not finish\. Made-up customers\.What happenedStellar testnet did not answer, so nothing was sent\.Stopped whilereaching Stellar testnetErrorgetNetwork: .*(Failed to fetch|NetworkError|Load failed)/);
 await page.keyboard.press('Escape');
 assert.equal(await page.locator('#d').evaluate(d=>d.open),false);
 assert.equal(await page.evaluate(()=>document.activeElement.id),'proof','focus returns to See the proof');
 await page.click('#recorded');await flight(page);await page.click('#go');await flight(page);await page.click('#go');
 await page.click('#proof');
 assert.equal(await page.locator('#d').evaluate(d=>d.open),true);
 recs=await text(page,'#recs');
 const routes=JSON.parse(readFileSync('data/runs/2026-12-19-run3/routes.json','utf8')),input=JSON.parse(readFileSync('data/runs/2026-12-19-run3/input.json','utf8'));
 for(const r of routes)assert.ok(recs.includes(r.w)&&recs.includes(r.id),r.customer);
 for(const x of ['a42d19cee52b28baf9b0ffeccec87eb38578b9cfee41baa046d0d06597167900','dc6479f50c45e15cb0e1fce8c1c4470f86527bb2df603b37a2dcc7c54f6e8b9c',
  '0027211671541989376-0000000000',input.pool,input.hashes[0],input.sender])assert.ok(recs.includes(x),x);
 assert.match(recs,/^Recorded testnet deposits from 19 December 2026\. Made-up customers\.A50 XLM sent to ACredited toCustomer B, the wrong customer/);
 assert.match(recs,/B50 XLM sent to BCredited toCustomer A, the wrong customer/);
 assert.match(recs,/Rows 1 and 2: credited to the wrong customer\./);
 assert.match(recs,/Expected A 50 XLM, B 50 XLM\. Credited A 50 XLM, B 50 XLM\./);
 assert.deepEqual(await page.locator('#recs dd.w').evaluateAll(e=>e.map(x=>x.className)),['w bad','w bad']);
 const links=await page.locator('#recs a').evaluateAll(a=>a.map(x=>x.href));
 assert.deepEqual(await page.locator('#recs .xnote').evaluateAll(e=>e.map(x=>x.closest('dd').previousElementSibling.textContent+': '+x.textContent)),
  ['Transaction','Transaction'].map(d=>d+': This explorer can’t show this newer address type yet, so the receiver looks blank there.'),'one explorer note beside each deposit link, none on the contract set-up');
 assert.deepEqual(links,['a42d19cee52b28baf9b0ffeccec87eb38578b9cfee41baa046d0d06597167900','dc6479f50c45e15cb0e1fce8c1c4470f86527bb2df603b37a2dcc7c54f6e8b9c',input.hashes[0]].map(h=>'https://stellar.expert/explorer/testnet/tx/'+h));
 await page.click('#recs button[aria-label="Copy customer B’s deposit address"]');
 assert.equal(await clip(page),routes[1].w);
 await page.click('#recs button[aria-label="Copy deposit A’s event ID"]');
 assert.equal(await clip(page),'0027211671541989376-0000000000');
 await page.screenshot({path:SHOTS+'page1-desktop-9-proof.png'});
 await page.click('#x');
 // after "Put it right" the same cards say the right customer
 await page.click('#go');await flight(page);await page.click('#proof');
 assert.deepEqual(await page.locator('#recs dd.w').evaluateAll(e=>e.map(x=>x.className+' '+x.textContent)),['w ok Customer A','w ok Customer B']);
 assert.deepEqual(offline(problems),[]);
 await ctx.close();
});

test('first page by keyboard only: the one main button, then See the proof; visible focus',async()=>{
 const {page}=await open(DESKTOP);
 await page.route(STELLAR,r=>r.abort('internetdisconnected'));
 if(SKIPS_LINKS){
  // WebKit, like Safari by default, leaves links out of the Tab order: the link still takes focus and shows its ring.
  assert.notEqual(await page.locator('#own').evaluate(a=>{a.focus();return getComputedStyle(a).outlineStyle;}),'none');
  await page.evaluate(()=>document.activeElement.blur());
 }else{
  await page.keyboard.press('Tab');
  assert.equal(await page.evaluate(()=>document.activeElement.textContent),'Check your own deposits');
 }
 await page.keyboard.press('Tab');
 assert.equal(await page.evaluate(()=>document.activeElement.id),'go');
 assert.notEqual(await page.evaluate(()=>getComputedStyle(document.activeElement).outlineStyle),'none','visible focus ring');
 await page.keyboard.press('Enter');await stopped(page);
 assert.equal(await page.evaluate(()=>document.activeElement.id),'go');
 assert.equal(await text(page,'#go'),'Try again');
 // the smaller link to the recorded deposits sits just before the main button
 await page.keyboard.press('Shift+Tab');
 assert.equal(await page.evaluate(()=>document.activeElement.id),'recorded');
 assert.notEqual(await page.evaluate(()=>getComputedStyle(document.activeElement).outlineStyle),'none','visible focus ring');
 await page.keyboard.press('Enter');await flight(page);
 for(const want of ['Mix them up','Check with Libra','Put it right','Try it again']){
  assert.equal(await page.evaluate(()=>document.activeElement.id),'go','focus stays on the main button');
  assert.equal(await text(page,'#go'),want);
  await page.keyboard.press('Enter');await flight(page);
 }
 assert.equal((await screen(page)).go,'Mix them up');
 await page.keyboard.press('Tab');
 assert.equal(await page.evaluate(()=>document.activeElement.id),'proof');
 await page.keyboard.press('Enter');
 assert.equal(await page.locator('#d').evaluate(d=>d.open),true);
 assert.equal(await page.evaluate(()=>document.activeElement.id),'x','focus moves into the sheet');
 await page.keyboard.press('Enter');
 assert.equal(await page.locator('#d').evaluate(d=>d.open),false);
 await page.close();
});

test('the motion: coins drop and fly between pans; reduced motion moves them at once',async()=>{
 const {page}=await open(DESKTOP);
 await page.route(STELLAR,r=>r.abort('internetdisconnected'));
 await page.click('#go');await stopped(page);
 await page.click('#recorded');await page.waitForTimeout(250);
 const falling=await coins(page);
 await flight(page);
 const landed=await coins(page);
 assert.ok(falling[0].y<landed[0].y-50,'coin A is still falling at 250 ms '+JSON.stringify({falling,landed}));
 await page.click('#go');await page.waitForTimeout(450);
 const mid=await coins(page);
 assert.ok(mid.every((c,i)=>Math.abs(c.x-landed[i].x)>20&&Math.abs(c.x-landed[1-i].x)>20),'both coins are in the air at 450 ms '+JSON.stringify(mid));
 await flight(page);
 const swapped=await coins(page);
 assert.ok(Math.abs(swapped[0].x-landed[1].x)<2&&Math.abs(swapped[1].x-landed[0].x)<2,'each coin ends in the other pan');
 await page.close();
 const r=await open(DESKTOP);
 await r.page.emulateMedia({reducedMotion:'reduce'});
 await r.page.route(STELLAR,x=>x.abort('internetdisconnected'));
 await r.page.click('#go');await stopped(r.page);await r.page.click('#recorded');await r.page.waitForTimeout(100);
 const a=await coins(r.page);assert.deepEqual(a.map(x=>x.pan),['A','B']);
 await r.page.click('#go');await r.page.waitForTimeout(100);
 const b=await coins(r.page);
 assert.deepEqual(b.map(x=>x.pan),['B','A'],'reduced motion: the coins are in the other pans at once');
 assert.ok(Math.abs(b[0].x-a[1].x)<1&&Math.abs(b[0].y-a[1].y)<1);
 await r.page.close();
});

test('while sending: "Waiting" in both results, short progress, no coin before a deposit is confirmed, the button does nothing',async()=>{
 const {page}=await open(DESKTOP);
 let release;const held=new Promise(r=>{release=r;});
 await page.route(STELLAR,route=>fakeNetwork(route,{friendbot:async r=>{await held;return r.abort('internetdisconnected');}}));
 await page.click('#go');
 await page.waitForFunction(()=>window.__libraLive?.steps?.account?.state==='active');
 const s=await screen(page);
 assert.deepEqual([s.h,s.say,s.progress,s.go,s.busy,s.r1,s.r2,s.status,s.label,s.proof],['Sending 50 to each customer','Two deposits are on their way to two different addresses.',
  'Making a throwaway test account…','Sending…','true','Waiting','Waiting','WAITING','Live testnet deposits, being made now. Made-up customers.',false]);
 assert.deepEqual((await coins(page)).map(c=>c.shown),[false,false],'no deposit is confirmed, so no coin');
 await page.click('#go',{force:true}); // aria-disabled: Playwright would wait for it to be enabled
 assert.equal(await page.evaluate(()=>window.__libraLive.phase),'running','pressing again starts nothing');
 assert.deepEqual(await fits(page),[]);
 await shot(page,'desktop-2-sending');
 release();
 await stopped(page);
 await page.close();
});

for(const [name,viewport,extra] of SIZES){
 test('when the testnet faucet does not answer ('+name+'): asked again 3 times for the same address, each time after checking it is not funded; then Try again, with the recorded deposits as a smaller link, all in view',async()=>{
  const {page,problems}=await open(viewport,extra);
  const seen=[];
  await page.route(STELLAR,route=>{traffic(route,seen);return fakeNetwork(route,{friendbot:r=>r.abort('timedout')});});
  await press(page,'#go',name==='mobile');
  await stopped(page);
  const asks=seen.filter(x=>x.startsWith('friendbot '));
  assert.equal(asks.length,4,'the first try and 3 more: '+JSON.stringify(seen));
  assert.equal(new Set(asks).size,1,'the same throwaway address every time');
  assert.deepEqual(seen.filter(x=>x!=='getNetwork'),[asks[0],'getLedgerEntries',asks[0],'getLedgerEntries',asks[0],'getLedgerEntries',asks[0]],'before each new try, RPC is asked whether the account exists');
  const L=await page.evaluate(()=>window.__libraLive);
  assert.equal(L.stop,'unavailable');assert.equal(L.noResend,false);
  assert.deepEqual([L.stopInfo.step,L.stopInfo.phase],['account','friendbot']);
  assert.match(L.stopInfo.detail,/; asked the faucet 4 times$/);
  const s=await screen(page);
  assert.deepEqual([s.h,s.say,s.go],['The live run stopped.','The testnet faucet did not answer, so nothing was sent.','Try again']);
  assert.equal(await recordedLink(page),'Use the recorded deposits');
  assert.deepEqual(await fits(page),[]);
  if(name==='mobile')await shot(page,'mobile-2-faucet-failed');
  await press(page,'#recorded',name==='mobile');await flight(page);
  const r=await screen(page);
  assert.deepEqual([r.h,r.say,r.label],[RECORDED_H,RECORDED_SAY,'Recorded testnet deposits from 19 December 2026. Made-up customers.']);
  assert.deepEqual(await fits(page),[],'recorded');
  assert.ok(!seen.includes('sendTransaction'));
  assert.deepEqual(offline(problems).filter(p=>!/ERR_TIMED_OUT|NS_ERROR_NET_TIMEOUT|timed out/i.test(p)),[]);
  await page.close();
 });
}

test('when the faucet\'s answer is lost but the account was funded: the check finds it, the faucet is not asked again; Try again starts a new run with a new address',async()=>{
 const {page,problems}=await open(DESKTOP);
 const seen=[];
 await page.route(STELLAR,route=>{traffic(route,seen);return fakeNetwork(route,{friendbot:r=>r.abort('timedout'),rpc:b=>b.method==='getLedgerEntries'?FUNDED(b.params.keys):null});});
 await page.click('#go');await stopped(page);
 const asks=seen.filter(x=>x.startsWith('friendbot '));
 assert.equal(asks.length,1,'funded already: no second request to the faucet '+JSON.stringify(seen));
 let L=await page.evaluate(()=>window.__libraLive);
 assert.equal(L.steps.account.state,'done','the account step finished');
 assert.deepEqual([L.stop,L.stopInfo.step,L.noResend],['unavailable','deploy',false],'it stopped later, before sending anything');
 assert.equal(await text(page,'#say-text'),'Stellar testnet stopped answering, so the contract set-up was not sent.');
 assert.equal(await text(page,'#go'),'Try again');
 assert.ok(!seen.includes('sendTransaction'));
 // Try again: a whole new run, with a new throwaway address
 await page.click('#go');
 await page.waitForFunction(()=>window.__libraLive.phase==='running');
 assert.equal(await text(page,'#go'),'Sending…');assert.equal(await recordedLink(page),null);
 await stopped(page);
 const again=seen.filter(x=>x.startsWith('friendbot '));
 assert.equal(again.length,2);assert.notEqual(again[1],again[0],'a new address for the new run');
 assert.deepEqual(offline(problems).filter(p=>!/ERR_TIMED_OUT|NS_ERROR_NET_TIMEOUT|timed out/i.test(p)),[]);
 await page.close();
});

test('when the faucet refuses: an error status is asked again, a plain refusal is not',async()=>{
 for(const [code,tries] of [[502,4],[400,1]]){
  const {page,problems}=await open(DESKTOP);
  const seen=[];
  await page.route(STELLAR,route=>{traffic(route,seen);return fakeNetwork(route,{friendbot:r=>r.fulfill({status:code,headers:{'access-control-allow-origin':'*'},body:code===502?'bad gateway':'bad request'})});});
  await page.click('#go');await stopped(page);
  const L=await page.evaluate(()=>window.__libraLive);
  assert.equal(seen.filter(x=>x.startsWith('friendbot ')).length,tries,code+': '+JSON.stringify(seen));
  assert.deepEqual([L.stop,L.stopInfo.step,L.stopInfo.phase,L.stopInfo.detail],['unavailable','account','friendbot',code===502?'HTTP 502 bad gateway; asked the faucet 4 times':'HTTP 400 bad request']);
  assert.deepEqual([await text(page,'#say-text'),await text(page,'#go'),await recordedLink(page)],['The testnet faucet refused, so nothing was sent.','Try again','Use the recorded deposits']);
  assert.deepEqual(offline(problems).filter(p=>!/502|400/.test(p)),[]);
  await page.close();
 }
});

// A stand-in for live.js that signs and submits the contract set-up, then stops as a refused transaction would.
const SUBMITTED_THEN_REFUSED=`window.LibraLive={run:async report=>{
 const routes=${JSON.stringify(JSON.parse(readFileSync('data/runs/2026-12-19-run3/routes.json','utf8')).map(r=>({customer:r.customer,id:r.id,w:r.w,units:'500000000'})))};
 report({step:'network',state:'active'});report({step:'network',state:'done'});
 report({step:'addresses',...${JSON.stringify((({sender,pool})=>({sender,pool}))(JSON.parse(readFileSync('data/runs/2026-12-19-run3/input.json','utf8'))))},routes});
 report({step:'account',state:'active'});report({step:'account',state:'done'});
 report({step:'deploy',state:'active'});report({step:'deploy',state:'sent',hash:'${'ab'.repeat(32)}'});
 throw Object.assign(new Error('Stellar testnet refused the contract set-up, so it was not applied.'),
  {kind:'failed',confirmed:0,step:'deploy',phase:'sendTransaction',hash:'${'ab'.repeat(32)}',detail:'status ERROR txBadSeq',at:new Date().toISOString()});
}};`;
test('once any transaction was submitted, the page never offers to send again, even when nothing was confirmed',async()=>{
 const {page,problems}=await open(DESKTOP);
 await page.route('**/live.js',r=>r.fulfill({status:200,contentType:'text/javascript',body:SUBMITTED_THEN_REFUSED}));
 await page.route(STELLAR,r=>r.abort('internetdisconnected'));
 await page.click('#go');await stopped(page);
 const L=await page.evaluate(()=>window.__libraLive);
 assert.deepEqual([L.stop,L.stopInfo.confirmed,L.noResend],['failed',0,true]);
 assert.deepEqual([await text(page,'#say-text'),await text(page,'#go'),await recordedLink(page)],
  ['Stellar testnet refused the contract set-up, so it was not applied.','Use the recorded deposits',null],'no Try again and no second link');
 await page.click('#go');await flight(page);
 for(const want of ['Mix them up','Check with Libra','Put it right','Try it again']){
  assert.equal(await text(page,'#go'),want);await page.click('#go');await flight(page);
 }
 assert.equal(await text(page,'#go'),'Mix them up','"Try it again" goes back to the recorded deposits');
 assert.equal(await page.evaluate(()=>window.__libraLive.phase),'stopped','nothing was sent again');
 assert.deepEqual(problems,[]);
 await page.close();
});

test('opens directly from disk with no server',async()=>{
 const page=await browser.newPage();
 await page.goto(new URL('../dist/index.html',import.meta.url).href);
 assert.equal(await text(page,'#go'),'Send two test deposits');
 await page.goto(new URL('../dist/wallet.html',import.meta.url).href);
 assert.equal(await page.locator('#status').getAttribute('data-status'),'MATCH');
 await page.close();
});

// ---------- page 2: check your own deposits ----------
const status=page=>page.locator('#status').getAttribute('data-status');
const highlighted=page=>page.evaluate(()=>{
 const b=[...document.querySelectorAll('.steps-bar button.primary')].map(x=>x.id);
 const nd=document.querySelector('#next-demo'),demo=!!nd&&!nd.hidden;
 return demo?(b.length?'both':'next-demo'):(b.length===1?b[0]:'count '+b.length);
});
const libra=page=>page.evaluate(()=>window.__libra);

test('page 2: the demo\'s two-customer runs, with the run selector, swap, check and restore',async()=>{
 const {page,problems}=await open(DESKTOP,{},'wallet.html#run3');
 assert.equal(await page.locator('#sample-select option:checked').textContent(),'Recorded · Run 3 · two equal 50 test XLM deposits');
 assert.equal(await page.locator('#evidence-label').textContent(),'Recorded testnet replay');
 assert.match(await text(page,'#scope'),/ledgers 6335710–6335712/,'ledger numbers sit in the closed section');assert.doesNotMatch(await text(page,'#evidence-note'),/ledger|RPC/);
 assert.match(await text(page,'#context'),/^Recorded testnet replay · made-up customers A and B · runs only in this tab$/);
 assert.equal(await status(page),'MATCH');
 assert.equal(await highlighted(page),'btn-swap');
 await page.click('#btn-swap');
 assert.equal(await status(page),'NOT CHECKED');
 assert.equal(await page.locator('#journal-label').textContent(),'Local edited copy');
 await page.click('#btn-compare');
 assert.equal(await status(page),'MISMATCH');
 assert.equal(await page.locator('#balance-check').getAttribute('class'),'check match','Balances stays right');
 assert.match(await text(page,'#status'),/2 wrong credits[\s\S]*Rows 1 and 2: credited to the wrong customer\./);
 assert.deepEqual(JSON.parse((await libra(page)).result).findings,cli('tests/fixtures/edited-swapped.json').findings);
 const f=await text(page,'#findings');
 for(const s of ['9007199254740992','9007199254740993','a42d19cee52b28baf9b0ffeccec87eb38578b9cfee41baa046d0d06597167900','Customer A, 50 XLM','Customer B, 50 XLM'])assert.ok(f.includes(s),s);
 assert.deepEqual(await page.locator('#balances strong').allTextContents(),['0 XLM','0 XLM','0 XLM']);
 await page.screenshot({path:SHOTS+'page2-run3-after-swap.png',fullPage:true});
 await page.click('#btn-restore');
 assert.equal(await status(page),'MATCH');
 assert.equal(await highlighted(page),'next-demo');
 // the fresh run is labelled separately and finds the same swap
 await page.selectOption('#sample-select',{label:'Fresh · Fresh run · two equal 50 test XLM deposits (22 Dec 2026)'});
 assert.equal(await page.locator('#evidence-label').textContent(),'Fresh testnet run');
 assert.match(await text(page,'#context'),/^Fresh testnet run · made-up customers/);
 await page.click('#btn-swap');await page.click('#btn-compare');
 const fr=JSON.parse((await libra(page)).result).findings;
 assert.deepEqual(fr.map(x=>[x.row,x.expectedCustomer,x.observedCustomer,x.routingId]),[[1,'A','B','9007199254740992'],[2,'B','A','9007199254740993']]);
 assert.ok(fr.every(x=>x.hash!=='a42d19cee52b28baf9b0ffeccec87eb38578b9cfee41baa046d0d06597167900'));
 assert.deepEqual(problems,[]);
 await page.close();
});

test('page 2: imported credits files for run 3 use the same checker as the CLI; files on disk unchanged',async()=>{
 const {page}=await open(DESKTOP,{},'wallet.html#run3');
 const cases={'staging-clean':'MATCH','edited-swapped':'MISMATCH','edited-missing':'MISMATCH','edited-duplicate':'MISMATCH','edited-one-stroop':'MISMATCH','invalid-units':'INVALID EXPORT','invalid-not-json':'INVALID EXPORT'};
 for(const [name,expected] of Object.entries(cases)){
  await page.setInputFiles('#file-input','tests/fixtures/'+name+'.json');
  await page.waitForFunction(()=>document.querySelector('#journal-label').textContent==='Imported local file');
  assert.equal(await status(page),expected,name);
  assert.equal(await highlighted(page),'btn-restore',name);
  const fromCli=cli('tests/fixtures/'+name+'.json');
  assert.equal(fromCli.status,expected,name);
  if(expected==='INVALID EXPORT')assert.ok((await text(page,'#status')).includes(fromCli.reason),name);
  else assert.deepEqual(JSON.parse((await libra(page)).result),fromCli,name);
  if(name==='edited-missing'){
   assert.match(await text(page,'#findings'),/Confirmed deposit has no journal posting[\s\S]*dc6479f50c45e15c/i);
   assert.match(await text(page,'#status'),/1 deposit not credited/);
  }
  if(name==='invalid-not-json')await page.screenshot({path:SHOTS+'page2-invalid-import.png'});
  await page.click('#btn-restore');
  assert.equal(await page.locator('#sample-select option:checked').textContent(),'Recorded · Run 3 · two equal 50 test XLM deposits');
 }
 for(const line of readFileSync('docs/evidence/fixtures.sha256','utf8').trim().split(/\r?\n/)){
  const [sum,file]=line.split(/\s+\*?/);
  assert.equal(createHash('sha256').update(readFileSync(file)).digest('hex'),sum,file);
 }
 await page.close();
});

test('page 2 by keyboard: edit one amount on run 3, check; every digit shown',async()=>{
 const {page}=await open(DESKTOP,{},'wallet.html#run3');
 await openByKeyboard(page,'journal-sec');
 await tabTo(page,'units-0');
 await page.keyboard.press('Control+A');await page.keyboard.type('500000001');await page.keyboard.press('Tab');
 assert.equal(await status(page),'NOT CHECKED');
 assert.equal(await highlighted(page),'btn-compare');
 await tabTo(page,'btn-compare',80,'Shift+Tab');await page.keyboard.press('Enter'); // Check is above the table: back up, not round the browser
 assert.equal(await status(page),'MISMATCH');
 assert.match(await text(page,'#findings'),/Credited with the wrong amount/);
 assert.match(await text(page,'#findings'),/Customer A, 50\.0000001 XLM/,'every digit shown, never rounded');
 assert.match(await text(page,'#balances'),/\+0\.0000001 XLM/);
 assert.match(await text(page,'#balance-check'),/Off[\s\S]*A off by \+0\.0000001 XLM/);
 await page.close();
});

const WR='data/wallets/2026-12-22-five-customers';
test('page 2, 5-customer wallet scan: the swap works with no setup',async()=>{
 const {page,problems}=await open(DESKTOP,{},'wallet.html#proof');
 assert.equal(await page.locator('#sample-select option:checked').textContent(),'5-customer proof run · 18 routed deposits');
 assert.equal(await text(page,'header a'),'Back to the demo');
 assert.match(await text(page,'#context'),/^Recorded testnet scan · made-up customers/);
 assert.equal(await highlighted(page),'btn-swap');
 assert.equal(await status(page),'MATCH');
 await page.screenshot({path:SHOTS+'page2-desktop-before.png'});
 await page.click('#btn-swap');
 assert.equal(await status(page),'NOT CHECKED');
 assert.equal(await highlighted(page),'btn-compare');
 await page.click('#btn-compare');
 assert.equal(await status(page),'MISMATCH');
 assert.equal(await highlighted(page),'btn-restore');
 assert.equal(await page.locator('#balance-check').getAttribute('class'),'check match');
 assert.match(await text(page,'#status'),/2 wrong credits[\s\S]*Wrong credits: 2[\s\S]*No known customer: 0[\s\S]*Rows 15 and 16: credited to the wrong customer\. Every customer balance still matches\./);
 const ui=JSON.parse((await page.evaluate(()=>window.__libraWallet)).result);
 let out;try{out=execFileSync(process.execPath,['tools/wallet-check.mjs',WR+'/evidence-routed-only',WR+'/routes.json','tests/fixtures/wallet-swapped-same-tx.json'],{encoding:'utf8'});}catch(e){assert.equal(e.status,1);out=e.stdout;}
 assert.deepEqual(ui,JSON.parse(out),'browser and CLI results identical');
 assert.equal(ui.findings[0].hash,ui.findings[1].hash,'both rows are in one transaction');
 await page.screenshot({path:SHOTS+'page2-desktop-after-swap.png',fullPage:true});
 await page.click('#btn-restore');
 assert.equal(await status(page),'MATCH');
 assert.equal(await highlighted(page),'next-demo');
 assert.deepEqual(problems,[]);
 await page.close();
});

test('page 2: wrong credits counted apart from deposits with no known customer; table fits; full IDs copy',async()=>{
 const ctx=await clipContext({width:1280,height:900});
 const {page,problems,requests}=await open({width:1280,height:900},{},'wallet.html#proof-full',ctx);
 await page.click('#deposits-sec summary');
 assert.equal(await status(page),'MISMATCH');
 assert.match(await text(page,'#status'),/3 deposits with no known customer[\s\S]*Wrong credits: 0[\s\S]*No known customer: 3/);
 assert.equal(await page.locator('#deposits tbody tr').count(),21);
 assert.equal(await page.locator('#journal tbody tr').count(),18);
 const f=await text(page,'#findings');
 assert.match(f,/Deposit has no routing ID/i);
 assert.equal((f.match(/✗ Deposit routing ID is not in the route map/g)||[]).length,2);
 assert.match(f,/text "1002"/);
 assert.match(await text(page,'#scope'),/5 RPC pages read in sequence/);
 await page.click('#btn-swap');await page.click('#btn-compare');
 assert.match(await text(page,'#status'),/2 wrong credits[\s\S]*Wrong credits: 2[\s\S]*No known customer: 3/);
 const fit=await page.evaluate(()=>{const r=document.querySelector('#deposits').closest('.scroll');
  const h=[...document.querySelectorAll('#deposits tbody td:first-child .id')].map(e=>e.getBoundingClientRect().height);
  return {over:r.scrollWidth-r.clientWidth,maxIdHeight:Math.max(...h),lineHeight:parseFloat(getComputedStyle(document.querySelector('#deposits .id')).lineHeight)||20};});
 assert.ok(fit.over<=0,'deposits table needs no sideways scroll: '+fit.over+'px');
 assert.ok(fit.maxIdHeight<=fit.lineHeight+2,'event IDs on one line: '+JSON.stringify(fit));
 const ui=JSON.parse((await page.evaluate(()=>window.__libraWallet)).result);
 const labels=await page.locator('#deposits button').evaluateAll(b=>b.map(x=>x.getAttribute('aria-label')));
 for(const d of ui.deposits){
  assert.ok(labels.some(l=>l.endsWith(' '+d.eventId)),'copy for '+d.eventId);
  assert.ok(labels.some(l=>l.endsWith(' '+d.hash)),'copy for '+d.hash);
 }
 const last=ui.deposits.at(-1);
 await page.click('#deposits button[aria-label="Copy full transaction hash '+last.hash+'"]');
 assert.equal(await clip(page),last.hash);
 await page.click('#deposits button[aria-label="Copy event ID '+last.eventId+'"]');
 assert.equal(await clip(page),last.eventId);
 assert.deepEqual(problems,[]);
 assert.deepEqual(own(requests),['/fonts/Gabarito-latin-var.woff2','/logo.svg','/styles.css','/wallet-app.js','/wallet.html']);
 await ctx.close();
});

test('page 2: text-memo run shows number 123 and text "123" as different routes',async()=>{
 const {page}=await open(DESKTOP,{},'wallet.html#text');
 assert.match(await text(page,'main'),/numeric memos and text memos \(UTF-8\)/);
 const d=await text(page,'#deposits');
 assert.match(d,/number 123 · memo IDalice/);
 assert.match(d,/text "123" · memo textbob/);
 assert.match(d,/text "café-7" · memo textcarol/);
 assert.match(await text(page,'#findings'),/unsupported routing ID[\s\S]*not UTF-8/i);
 assert.match(await text(page,'#status'),/Wrong credits: 0[\s\S]*No known customer: 3/);
 await page.click('#btn-swap');await page.click('#btn-compare');
 const r=JSON.parse((await page.evaluate(()=>window.__libraWallet)).result);
 assert.deepEqual(r.findings.filter(x=>x.kind==='wrong-customer').map(x=>[x.routingType,x.routingId]),[['id','123'],['text','123']]);
 await page.close();
});

test('page 2: importing your own wallet files; an expired range is INCONCLUSIVE; a scan imported on a run switches to the wallet check',async()=>{
 const {page}=await open(DESKTOP,{},'wallet.html');
 await page.setInputFiles('#file-input',['data/scans/2026-12-22-expired-range/scan.json','data/scans/2026-12-22-expired-range/envelopes.json']);
 await page.waitForFunction(()=>document.querySelector('#evidence-label').textContent==='Imported scan');
 assert.equal(await status(page),'INCONCLUSIVE');
 assert.match(await text(page,'#status'),/Can't tell[\s\S]*older than the RPC's retained history/);
 assert.equal(await highlighted(page),'btn-restore');
 await page.click('#btn-restore');
 await page.setInputFiles('#file-input',['tests/fixtures/wallet-no-event-ids.json']);
 await page.waitForFunction(()=>document.querySelector('#journal-label').textContent==='Imported local file');
 assert.equal((await text(page,'#findings')).match(/Posting needs an event ID/gi).length,4);
 await page.setInputFiles('#file-input',['tests/fixtures/invalid-not-json.json']);
 await page.waitForFunction(()=>document.querySelector('#status').dataset.status==='INVALID EXPORT');
 assert.match(await text(page,'#status'),/not valid JSON/);
 await page.selectOption('#sample-select',{label:'Recorded · Run 3 · two equal 50 test XLM deposits'});
 await page.setInputFiles('#file-input',['data/scans/2026-12-22-expired-range/scan.json','data/scans/2026-12-22-expired-range/envelopes.json']);
 await page.waitForFunction(()=>document.querySelector('#evidence-label').textContent==='Imported scan');
 assert.equal(await page.locator('#sample-select option:checked').textContent(),'5-customer proof run · 18 routed deposits');
 await page.close();
});

test('page 2 keyboard only: swap, check, restore, then the instructions',async()=>{
 const {page}=await open(DESKTOP,{},'wallet.html');
 assert.equal(await status(page),'MATCH');
 await tabTo(page,'btn-swap');await page.keyboard.press('Enter');
 await page.keyboard.press('Tab');
 assert.equal(await page.evaluate(()=>document.activeElement.id),'btn-compare');
 assert.notEqual(await page.evaluate(()=>getComputedStyle(document.activeElement).outlineStyle),'none');
 await page.keyboard.press('Enter');
 assert.equal(await status(page),'MISMATCH');
 await page.keyboard.press('Tab');
 assert.equal(await page.evaluate(()=>document.activeElement.id),'btn-restore');
 await page.keyboard.press('Enter');
 assert.equal(await status(page),'MATCH');
 if(SKIPS_LINKS)await page.locator('#next-demo a').focus(); // WebKit skips links on Tab, as Safari does by default
 else await page.keyboard.press('Tab');
 assert.equal(await page.evaluate(()=>document.activeElement.textContent),'How to check your own deposits ↓');
 await page.keyboard.press('Enter');
 assert.equal(await page.evaluate(()=>document.activeElement.id),'how-h','the link moves focus to the instructions');
 await page.close();
});

test('page 2 on a 390x760 phone: no sideways scroll, touch targets, readable text',async()=>{
 for(const hash of ['#proof','#run3']){
  const {page,problems}=await open(PHONE,PHONE_OPTS,'wallet.html'+hash);
  await press(page,'#btn-swap',true);await press(page,'#btn-compare',true);
  assert.equal(await status(page),'MISMATCH');
  await openAll(page); // the tables in the closed sections must fit too
  const r=await page.evaluate(()=>({over:document.documentElement.scrollWidth-document.documentElement.clientWidth,
   small:[...document.querySelectorAll('.steps-bar button,.buttons button')].filter(b=>b.getBoundingClientRect().height<44).length,
   minFont:Math.min(...[...document.querySelectorAll('.check p,.step,.lead,.kv dd,.note')].map(e=>parseFloat(getComputedStyle(e).fontSize)))}));
  assert.ok(r.over<=0,hash+': horizontal overflow '+r.over+'px');
  assert.equal(r.small,0,hash+': buttons at least 44px tall');
  assert.ok(r.minFont>=14,hash+': min font '+r.minFont);
  await page.screenshot({path:SHOTS+'page2-mobile'+(hash==='#run3'?'-run3':'')+'.png'});
  assert.deepEqual(problems,[]);
  await page.close();
 }
});

test('page 2 starts with three short steps, then the result; tables, details and file formats are closed',async()=>{
 const {page,problems}=await open(DESKTOP,{},'wallet.html');
 assert.deepEqual(await page.locator('.get > li h2').allTextContents(),['1Get your deposits','2Add your customer list and credits','3Press Check']);
 const top=s=>page.locator(s).evaluate(e=>e.getBoundingClientRect().top+scrollY);
 const steps=await page.locator('.get').evaluate(e=>e.getBoundingClientRect().bottom+scrollY);
 assert.ok(steps<await top('#result')&&await top('#result')<await top('#findings-h')&&await top('#findings-h')<await top('#journal-sec'),'steps, then the result, then the closed sections');
 assert.deepEqual(await page.locator('details').evaluateAll(d=>d.map(x=>[x.id,x.open])),
  [['journal-sec',false],['deposits-sec',false],['balances-sec',false],['scope-sec',false],['how',false]]);
 assert.doesNotMatch(await text(page,'#step'),/Step \d of 3/,'the hint does not compete with the three steps');
 assert.doesNotMatch(await text(page,'#evidence-note'),/ledger|RPC|\d{7}/,'step 1 says in plain words what the deposits are');
 assert.match(await text(page,'#scope'),/ledgers 6386797–6386821, read from RPC in 5 pages/,'ledger and RPC details are in the closed section');
 const gaps=await page.evaluate(()=>{const b=s=>document.querySelector(s).getBoundingClientRect();
  return {hint:b('.steps-bar').top-b('#step').bottom,step1:b('#btn-import-scan').top-b('#evidence-note').bottom,step2:b('#btn-import').top-b('#journal-note').bottom,after:b('#import-note').top-b('#btn-export').bottom};});
 for(const [k,v] of Object.entries(gaps))assert.ok(v>=12,'space between text and buttons ('+k+'): '+v+'px');
 assert.equal(await page.locator('.cmd').evaluateAll(c=>c.filter(x=>/^\s*[.,;]/.test(x.nextSibling?.textContent||'')).length),0,'no stray full stop after a code box');
 const [chooser]=await Promise.all([page.waitForEvent('filechooser'),page.click('#btn-import-scan')]);
 assert.ok(chooser.isMultiple(),'step 1 opens the file picker');
 await page.click('#btn-swap');await page.click('#btn-compare');
 assert.equal(await status(page),'MISMATCH');
 await page.click('#btn-restore'); // the instructions link appears once the try-out is done
 await page.click('#next-demo a');
 assert.equal(await page.locator('#how').evaluate(d=>d.open),true,'the link opens the instructions');
 assert.equal(await page.evaluate(()=>document.activeElement.id),'how-h');
 const deep=await open(DESKTOP,{},'wallet.html#how-h');
 assert.equal(await deep.page.locator('#how').evaluate(d=>d.open),true,'an address naming a closed section opens it');
 assert.deepEqual([...problems,...deep.problems],[]);
 await deep.page.close();await page.close();
});

// ---------- "Find deposits" on page 2: Stellar testnet answered by raw answers recorded on 23 Dec 2026 ----------
const RUN3=JSON.parse(readFileSync('data/runs/2026-12-19-run3/input.json','utf8')),RUN3_ROUTES=JSON.parse(readFileSync('data/runs/2026-12-19-run3/routes.json','utf8'));
const ANSWERS=JSON.parse(readFileSync('tests/fixtures/stellar-answers-run3.json','utf8'));
const DAY=17280,SIX=103680;
// RPC's end-of-scan cursor after reading through `ledger`: it reads at most about 10,000 ledgers per request.
const marker=ledger=>String((BigInt(ledger+1)<<32n)-1n).padStart(19,'0')+'-4294967295';
// Answers RPC and Horizon from a recording. events(params) replaces getEvents (an {error} answer is sent as a JSON-RPC
// error); oldest() gives the oldest ledger RPC keeps; delay holds every answer back; log keeps each RPC call.
async function stellarAnswers(page,rec,{events,delay=0,log=[],oldest=()=>rec.rpc.getHealth.oldestLedger}={}){
 await page.route(STELLAR,async route=>{
  const req=route.request(),u=new URL(req.url()),cors={'access-control-allow-origin':'*','access-control-allow-headers':'content-type','access-control-allow-methods':'GET, POST'};
  if(req.method()==='OPTIONS')return route.fulfill({status:204,headers:cors});
  if(delay)await new Promise(r=>setTimeout(r,delay));
  const json=(x,status=200)=>route.fulfill({status,contentType:'application/json',headers:cors,body:JSON.stringify(x)}).catch(()=>{});
  if(u.host==='horizon-testnet.stellar.org'){const j=rec.horizon[u.pathname.split('/').pop()];return j?json(j):json({status:404},404);}
  if(u.host!=='soroban-testnet.stellar.org')return route.abort('internetdisconnected').catch(()=>{});
  const b=JSON.parse(req.postData()??'{}');log.push(b);
  const result=b.method==='getNetwork'?rec.rpc.getNetwork:b.method==='getHealth'?{status:'healthy',latestLedger:rec.toLedger,oldestLedger:oldest(),ledgerRetentionWindow:120960}
   :b.method==='getEvents'?(events?events(b.params):rec.rpc['getEvents:'+(b.params.pagination?.cursor??'start')]):null;
  return json(result?.error?{jsonrpc:'2.0',id:b.id,error:result.error}:{jsonrpc:'2.0',id:b.id,result});
 });
}
const find=async(page,address,six=false)=>{
 await page.fill('#address',address);
 await page.check(six?'#range-six':'#range-day');
 await page.click('#btn-find');
};
const findSays=page=>page.waitForFunction(()=>{const t=document.querySelector('#find-status').textContent;return t&&!/^Searching/.test(t);}).then(()=>text(page,'#find-status'));
const saved=async download=>JSON.parse(readFileSync(await download.path(),'utf8'));
// The "Every deposit" table, one object per row; the transaction is its full hash.
const depositRows=page=>page.locator('#deposits tbody tr').evaluateAll(rs=>rs.map(r=>{const c=[...r.cells];
 return {event:c[0].querySelector('.id').textContent,tx:c[1].querySelector('.id').title,routing:c[2].textContent,customer:c[3].textContent,amount:c[4].textContent,credited:c[5].textContent};}));
// Nothing on the page may look like a checked result before the customer list and credits are in.
const noVerdict=async page=>{
 const words=(await page.locator('#result, #findings, #deposits-sec, #balances-sec, #journal-sec').allInnerTexts()).join('\n');
 assert.doesNotMatch(words,/✓|✗|\bcorrect\b|\bMATCH\b|MISMATCH|All add up|Off by/,'no result shown as checked: '+words.slice(0,300));
};
const keep=(path,x)=>{writeFileSync(path,JSON.stringify(x,null,2));return path;};

test('page 2, step 1: a box for your receiving address, Find deposits, 24 hours or 6 days; importing a scan is a smaller second option',async()=>{
 for(const [name,viewport,extra] of SIZES){
  const {page,problems,requests}=await open(viewport,extra,'wallet.html');
  assert.equal(await text(page,'label[for=address]'),'Your Stellar receiving address');
  assert.equal(await page.locator('#address').getAttribute('autocomplete'),'off');
  assert.equal(await text(page,'#btn-find'),'Find deposits');
  assert.deepEqual(await page.locator('#range input').evaluateAll(r=>r.map(x=>[x.labels[0].textContent,x.checked])),[['Last 24 hours',true],['Last 6 days',false]]);
  assert.equal(await page.locator('#btn-import-scan').evaluate(b=>b.classList.contains('small')&&!b.closest('.buttons')),true,'Import your scan… is the smaller option');
  const csp=await page.locator('meta[http-equiv=Content-Security-Policy]').getAttribute('content');
  assert.match(csp,/connect-src https:\/\/soroban-testnet\.stellar\.org https:\/\/horizon-testnet\.stellar\.org;/);
  const words=await page.locator('body').innerText();
  assert.doesNotMatch(words,/Nothing is uploaded|Nothing is sent over the network/);
  assert.match(words,/To find deposits, your address is sent to Stellar’s public test servers\. Your customer list and credits never leave this browser\./);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,name+': no sideways scroll');
  assert.ok(requests.every(u=>u.startsWith(URL_)),'opening the page contacts nobody else');
  assert.deepEqual(problems,[]);
  await page.close();
 }
 for(const cmd of readFileSync('web/wallet.html','utf8').match(/<span class="cmd">[^<]*<\/span>/g))assert.doesNotMatch(cmd,/--(from|to) \d/,'no old ledger numbers in the example commands: '+cmd);
});

test('page 2: Find deposits reads Stellar testnet; the sample is cleared, nothing is checked yet, and a starter customer list has blank names',async()=>{
 for(const [name,viewport,extra] of SIZES){
  const {page,problems,requests}=await open(viewport,extra,'wallet.html');
  const log=[];await stellarAnswers(page,ANSWERS,{log});
  await page.screenshot({path:SHOTS+'page2-'+name+'-find-before.png',fullPage:true});
  const before=page.url();
  await find(page,RUN3_ROUTES[0].w); // a W address: the contract inside it is searched
  assert.equal(await findSays(page),'2 deposits found in the last 24 hours, to '+RUN3.pool.slice(0,6)+'…'+RUN3.pool.slice(-6)+', the contract inside the address you pasted.');
  assert.equal(log.find(b=>b.method==='getEvents').params.startLedger,ANSWERS.toLedger-DAY+1);
  assert.equal(await status(page),'NOT CHECKED');
  assert.match(await text(page,'#status'),/Not checked yet[\s\S]*Add your customer list and credits\./);
  assert.equal(await page.locator('#journal tbody tr').count(),0,'the sample credits are gone');
  assert.equal(await page.locator('#sample-select option:checked').textContent(),'Your deposits · found on Stellar testnet');
  assert.equal(await page.locator('#btn-export').isDisabled(),true,'no credits to export');
  // Every deposit found is listed at once, in an opened section: amount, routing ID and transaction, no customer yet.
  assert.equal(await page.locator('#deposits-sec').evaluate(d=>d.open),true,'"Every deposit" opens by itself');
  const found=await page.evaluate(()=>window.__libraFound);
  assert.deepEqual(await depositRows(page),found.scan.events.map((e,i)=>({event:e.id,tx:e.hash,routing:'number '+RUN3_ROUTES[i].id+' · W address',customer:'Not added yet',amount:'50 XLM',credited:'Not added yet'})));
  assert.deepEqual(await page.locator('#deposits thead th').allTextContents(),['Event ID','Transaction','Routing','Customer','Amount','Credited in row'],'the same columns as after a check');
  await noVerdict(page);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,name+': no sideways scroll with the deposits open');
  await page.click('#btn-compare');
  assert.equal(await status(page),'NOT CHECKED','Check waits for a customer list and credits');
  await noVerdict(page);
  const [dl]=await Promise.all([page.waitForEvent('download'),page.click('#btn-starter')]);
  assert.equal(dl.suggestedFilename(),'starter-customer-list.json');
  assert.deepEqual(await saved(dl),{receiving:RUN3.pool,routes:[{routingId:'9007199254740992',customer:''},{routingId:'9007199254740993',customer:''}]});
  assert.equal(page.url(),before,'the address is not in the address bar');
  assert.deepEqual(await page.evaluate(()=>[localStorage.length,sessionStorage.length]),[0,0],'nothing stored');
  assert.ok(requests.every(u=>u.startsWith(URL_)||/^https:\/\/(soroban|horizon)-testnet\.stellar\.org\//.test(u)),'only RPC and Horizon');
  await page.screenshot({path:SHOTS+'page2-'+name+'-find-after.png',fullPage:true});
  assert.deepEqual(problems,[]);
  await page.close();
 }
});

test('page 2: one short message for each problem, and a failed or older search never shows as a result',async()=>{
 const {page,problems}=await open(DESKTOP,{},'wallet.html');
 let mode='ok',oldest=ANSWERS.toLedger-120900;const log=[];
 const e0=ANSWERS.rpc['getEvents:start'].events[0];let n=0;
 const tail={latestLedger:ANSWERS.toLedger,oldestLedger:ANSWERS.rpc.getHealth.oldestLedger};
 await stellarAnswers(page,ANSWERS,{log,oldest:()=>oldest,events:p=>mode==='none'?{events:[],cursor:'0027211680131842047-4294967295',...tail}
  :mode==='limit'?{error:{code:-32001,message:'[-32001] request exceeded processing limit threshold'}}
  :mode==='gone'?{error:{code:-32600,message:'startLedger must be within the ledger range: '+(oldest+100)+' - '+ANSWERS.toLedger}}
  :mode==='busy'?{events:Array.from({length:100},()=>({...e0,id:String(++n).padStart(19,'0')+'-0000000000'})),cursor:'0027211675836874752-'+String(n).padStart(10,'0'),...tail}
  :ANSWERS.rpc['getEvents:'+(p.pagination?.cursor??'start')]});
 await find(page,'hello');
 assert.equal(await findSays(page),'That is not a Stellar address. Paste one that starts with G, C, M or W.');
 await find(page,'S'+'A'.repeat(55)); // shaped like a secret key; not a real one
 assert.equal(await findSays(page),'That is a secret key. Never share it. Libra needs only your public address.');
 assert.equal(log.length,0,'nothing sent for a wrong address or a key');
 assert.equal(await status(page),'MATCH','the sample is still shown, unchanged');
 mode='none';await find(page,RUN3.pool);
 assert.equal(await findSays(page),'No deposits to this address in the last 24 hours.');
 mode='busy';await find(page,RUN3.pool,true);
 assert.equal(await findSays(page),'More than 500 deposits in the last 6 days. Libra stops there. Try the last 24 hours, or scan a shorter range with scan.mjs.');
 assert.equal(log.filter(b=>b.method==='getEvents'&&b.params.startLedger).at(-1).params.startLedger,ANSWERS.toLedger-SIX+1,'6 days = 103,680 ledgers');
 // RPC keeps less than 6 days: search what it keeps, and say so plainly.
 oldest=ANSWERS.toLedger-50000;mode='none';await find(page,RUN3.pool,true);
 const hours=Math.floor((50000-60+1)*5/3600);
 assert.equal(await findSays(page),'No deposits to this address in the last '+hours+' hours. Stellar testnet no longer keeps all of the last 6 days.');
 assert.equal(log.filter(b=>b.method==='getEvents'&&b.params.startLedger).at(-1).params.startLedger,oldest+60,'never older than RPC holds');
 // The oldest part went while Libra was reading: RPC refuses the start ledger.
 mode='gone';await find(page,RUN3.pool,true);
 assert.equal(await findSays(page),'Stellar testnet no longer keeps the oldest part of that time. Try the last 24 hours.');
 // RPC stops every try at its time limit.
 mode='limit';await find(page,RUN3.pool,true);
 assert.equal(await findSays(page),'Stellar testnet was too busy to read that much. Try again in a minute, or try the last 24 hours.');
 await page.unroute(STELLAR);await page.route(STELLAR,r=>r.abort('internetdisconnected'));
 await find(page,RUN3.pool);
 assert.equal(await findSays(page),'Stellar testnet did not answer. Try again in a minute.');
 assert.equal(await status(page),'MATCH','failed searches leave the shown deposits and result as they were');
 // An older search that answers late never replaces a newer one.
 await page.unroute(STELLAR);mode='ok';await stellarAnswers(page,ANSWERS,{delay:2500});
 await find(page,RUN3.pool);
 await page.waitForTimeout(300);
 await page.unroute(STELLAR);await page.route(STELLAR,r=>r.abort('internetdisconnected'));
 await find(page,RUN3.pool);
 assert.equal(await findSays(page),'Stellar testnet did not answer. Try again in a minute.');
 await page.waitForTimeout(4000);
 assert.equal(await text(page,'#find-status'),'Stellar testnet did not answer. Try again in a minute.','the older search was dropped');
 assert.equal(await status(page),'MATCH');
 assert.deepEqual(problems.filter(p=>!/ERR_INTERNET_DISCONNECTED|Failed to load resource|NetworkError|Load failed|Cross-Origin Request Blocked|access control checks/.test(p)),[]);
 await page.close();
});

test('page 2: a search that RPC answers in windows (an empty short page, then the deposits) is found; only a real disagreement says so',async()=>{
 const {page,problems}=await open(DESKTOP,{},'wallet.html');
 const start=ANSWERS.rpc['getEvents:start'],[e1,e2]=start.events,tail={latestLedger:ANSWERS.toLedger,oldestLedger:ANSWERS.toLedger-120900};
 let mode='window',rec=ANSWERS;const log=[];
 await stellarAnswers(page,{get toLedger(){return rec.toLedger;},get rpc(){return rec.rpc;},get horizon(){return rec.horizon;}},{log,oldest:()=>tail.oldestLedger,events:p=>{
  const c=p.pagination?.cursor;
  if(mode==='window')return !c?{events:[],cursor:marker(e1.ledger-1),...tail}:c===marker(e1.ledger-1)?start:null;
  // an event placed after its page's marker
  if(mode==='late')return !c?{events:[e1],cursor:marker(e1.ledger-1),...tail}:c===marker(e1.ledger-1)?{...start,events:[e2]}:null;
  return start;
 }});
 await find(page,RUN3.pool);
 assert.equal(await findSays(page),'2 deposits found in the last 24 hours, to '+RUN3.pool.slice(0,6)+'…'+RUN3.pool.slice(-6)+'.');
 assert.deepEqual(log.filter(b=>b.method==='getEvents').map(b=>b.params.pagination.cursor??'start'),['start',marker(e1.ledger-1)],'the second request continues from the marker');
 assert.equal(await page.evaluate(()=>window.__libraFound.scan.pages.map(p=>p.count).join()),'0,2');
 assert.equal(await status(page),'NOT CHECKED');
 mode='late';await find(page,RUN3.pool);
 assert.equal(await findSays(page),'Libra could not confirm that it read every deposit. Try again in a minute.');
 // Horizon's signed transaction is not the one RPC named: a real disagreement.
 mode='plain';const [h1,h2]=Object.keys(ANSWERS.horizon);
 rec={...ANSWERS,horizon:{...ANSWERS.horizon,[h1]:{...ANSWERS.horizon[h1],envelope_xdr:ANSWERS.horizon[h2].envelope_xdr}}};
 await find(page,RUN3.pool);
 assert.equal(await findSays(page),'Stellar’s answers did not agree with each other, so Libra cannot use them. Try again in a minute.');
 assert.equal(await page.evaluate(()=>window.__libraFound.scan.pages.length),2,'failed searches leave the last found deposits as they were');
 assert.deepEqual(problems,[]);
 await page.close();
});

test('step 5 offline: the run\'s customer list and credits from "See the proof"; page 2 finds the run\'s deposits: MATCH, and the mix-up is found',async()=>{
 const {page,problems}=await open(DESKTOP);
 await page.route(STELLAR,r=>r.abort('internetdisconnected'));
 await page.click('#go');await stopped(page);await page.click('#recorded');await flight(page);
 const grab=async()=>{await page.click('#proof');const [dl]=await Promise.all([page.waitForEvent('download'),page.click('#btn-download-run')]);await page.keyboard.press('Escape');return dl;};
 const dl=await grab();
 assert.equal(dl.suggestedFilename(),'libra-run3-customers-and-credits.json');
 const correct=await saved(dl);
 assert.deepEqual(correct,{format:'libra-customers-and-credits/1',receiving:RUN3.pool,
  routes:[{routingId:'9007199254740992',customer:'A'},{routingId:'9007199254740993',customer:'B'}],
  credits:JSON.parse(readFileSync('data/runs/2026-12-19-run3/journal.json','utf8'))});
 await page.click('#go'); // Mix them up
 const mixed=await saved(await grab());
 assert.deepEqual(mixed.credits.map(c=>c.customer),['B','A'],'the mix-up exactly as it stands');
 assert.deepEqual(problems.filter(p=>!/ERR_INTERNET_DISCONNECTED|Failed to load resource|Cross-Origin Request Blocked/.test(p)),[]);
 await page.close();
 const p2=await open(DESKTOP,{},'wallet.html');
 await stellarAnswers(p2.page,ANSWERS);
 await find(p2.page,RUN3.pool);
 assert.match(await findSays(p2.page),/^2 deposits found/);
 await p2.page.setInputFiles('#file-input',keep(SHOTS+'step5-correct.json',correct));
 await p2.page.waitForFunction(()=>document.querySelector('#status').dataset.status!=='NOT CHECKED');
 assert.equal(await status(p2.page),'MATCH');
 assert.deepEqual((await depositRows(p2.page)).map(r=>[r.customer,r.amount,r.credited]),[['A','50 XLM','1'],['B','50 XLM','2']],'after the check: the checker\'s customers and rows');
 await p2.page.setInputFiles('#file-input',keep(SHOTS+'step5-mixed.json',mixed));
 await p2.page.waitForFunction(()=>document.querySelector('#status').dataset.status==='MISMATCH');
 assert.match(await text(p2.page,'#status'),/2 wrong credits/);
 assert.equal(await p2.page.locator('#balance-check').getAttribute('class'),'check match','balances still match');
 assert.equal(await text(p2.page,'#evidence-label'),'Found on Stellar testnet');
 assert.deepEqual(p2.problems,[]);
 await p2.page.close();
});

test('page 2: a customer list or credits imported alone updates step 2 at once and says what is still needed; nothing is checked until both are in',async()=>{
 const routes={receiving:RUN3.pool,routes:[{routingId:'9007199254740992',customer:'A'},{routingId:'9007199254740993',customer:'B'}]};
 const credits=JSON.parse(readFileSync('data/runs/2026-12-19-run3/journal.json','utf8'));
 const files={list:keep(SHOTS+'only-customer-list.json',routes),credits:keep(SHOTS+'only-credits.json',credits)};
 const said={list:['Customer list added · credits still needed','only-customer-list.json (routes) · read in this tab only; never sent anywhere. Import your credits next.','Add your credits.','Add your credits in step 2, then press Check.'],
  credits:['Credits added · customer list still needed','only-credits.json (journal) · read in this tab only; never sent anywhere. Import your customer list next.','Add your customer list.','Add your customer list in step 2, then press Check.']};
 for(const [first,second] of [['list','credits'],['credits','list']]){
  const {page,problems}=await open(DESKTOP,{},'wallet.html');
  await stellarAnswers(page,ANSWERS);
  await find(page,RUN3.pool);
  assert.match(await findSays(page),/^2 deposits found/);
  await page.setInputFiles('#file-input',files[first]);
  await page.waitForFunction(()=>document.querySelector('#journal-label').textContent!=='No customer list or credits yet',null,{timeout:5000});
  const [label,note,detail,step]=said[first];
  assert.deepEqual([await text(page,'#journal-label'),await text(page,'#journal-note')],[label,note],first+' alone: step 2 says what was added and what is still needed');
  assert.equal(await status(page),'NOT CHECKED');
  assert.match(await text(page,'#status'),new RegExp('Not checked yet[\\s\\S]*'+detail.replace('.','\\.')+'$'));
  assert.equal(await text(page,'#step'),step);
  assert.deepEqual((await depositRows(page)).map(r=>[r.customer,r.credited]),Array(2).fill(first==='list'?['Not checked yet','Not added yet']:['Not added yet','Not checked yet']));
  await noVerdict(page);
  await page.click('#btn-compare');
  assert.equal(await status(page),'NOT CHECKED','Check waits for the other file');
  await noVerdict(page);
  await page.setInputFiles('#file-input',files[second]);
  await page.waitForFunction(()=>document.querySelector('#status').dataset.status!=='NOT CHECKED',null,{timeout:5000});
  assert.equal(await status(page),'MATCH',first+' then '+second+': checked once both are in');
  assert.deepEqual((await depositRows(page)).map(r=>[r.customer,r.credited]),[['A','1'],['B','2']]);
  assert.deepEqual(problems,[]);
  await page.close();
 }
});

test('page 2, step 1: one short line says how to get a scan and links to the instructions, which it opens',async()=>{
 const {page,problems}=await open(DESKTOP,{},'wallet.html');
 assert.equal(await text(page,'#scan-help'),'Make this file with scan.mjs. See How to check your own deposits.');
 assert.equal(await page.locator('#how').evaluate(d=>d.open),false);
 await page.click('#scan-help a');
 assert.equal(await page.locator('#how').evaluate(d=>d.open),true,'the link opens the instructions');
 assert.equal(await page.evaluate(()=>document.activeElement.id),'how-h');
 assert.deepEqual(problems,[]);
 await page.close();
});

test('page 2 with a malformed address (#%) still loads the sample and shows its result',async()=>{
 const {page,problems}=await open(DESKTOP,{},'wallet.html#%');
 assert.equal(await status(page),'MATCH');
 assert.deepEqual(problems,[]);
 await page.close();
});

test('page 2 refuses a file over 2 MB before reading it',async()=>{
 const {page,problems}=await open(DESKTOP,{},'wallet.html');
 await page.evaluate(()=>{window.__read=0;const t=File.prototype.text;File.prototype.text=function(){window.__read++;return t.call(this);};});
 await page.setInputFiles('#file-input',{name:'big.json',mimeType:'application/json',buffer:Buffer.alloc(2_000_001,32)});
 await page.waitForFunction(()=>document.querySelector('#status').dataset.status==='INVALID EXPORT');
 assert.match(await text(page,'#status'),/big\.json is 2000001 bytes; the limit is 2000000/);
 assert.equal(await page.evaluate(()=>window.__read),0,'the file was not read');
 assert.deepEqual(problems,[]);
 await page.close();
});

test('npm start: a missing file or a bad address gets 404 and the server keeps running',async()=>{
 const {spawn}=await import('node:child_process');
 const port=4193,child=spawn(process.execPath,['tools/start.mjs'],{env:{...process.env,PORT:String(port)},stdio:['ignore','pipe','pipe']});
 let err='',out='';child.stderr.on('data',d=>err+=d);
 await new Promise((ok,no)=>{child.stdout.on('data',d=>{out+=d;if(out.includes('Libra on http'))ok();});child.once('exit',()=>no(new Error('server exited: '+err)));});
 try{
  const get=async p=>(await fetch('http://127.0.0.1:'+port+p)).status;
  for(const p of ['/robots.txt','/missing.js','/%','/%E0%A4%A']){assert.equal(await get(p),404,p);}
  assert.equal(await get('/'),200,'still running after the bad requests');
  assert.equal(child.exitCode,null);assert.equal(err,'');
 }finally{child.kill();}
});

test('the built site ships the Apache-2.0 licence texts of the bundled Stellar SDK and js-xdr',async()=>{
 for(const f of ['stellar-sdk-LICENSE.txt','js-xdr-LICENSE.txt']){
  assert.match(readFileSync('dist/licenses/'+f,'utf8'),/Apache License\s+Version 2\.0, January 2004/,f);
  assert.equal((await fetch(URL_+'licenses/'+f)).status,200,f);
 }
});

test('logo beside the name on both pages; favicon, Apple touch icon and 1200x630 link preview',async()=>{
 const png=f=>{const b=readFileSync(f);assert.equal(b.toString('latin1',1,4),'PNG',f);return [b.readUInt32BE(16),b.readUInt32BE(20)];};
 assert.deepEqual(png('web/og.png'),[1200,630]);
 assert.deepEqual(png('web/apple-touch-icon.png'),[180,180]);
 const ico=readFileSync('web/favicon.ico'),n=ico.readUInt16LE(4),sizes=[];
 for(let i=0;i<n;i++){const e=6+16*i,off=ico.readUInt32LE(e+12);sizes.push(ico[e]);assert.equal(ico.toString('latin1',off+1,off+4),'PNG');}
 assert.deepEqual(sizes,[16,32,48]);
 for(const f of ['logo.svg','favicon.svg']){
  const colours=[...new Set(readFileSync('web/'+f,'utf8').match(/#[0-9a-f]{6}/gi))].sort();
  assert.deepEqual(colours,['#2b3210','#b4cb50'],f+': olive and avocado only');
 }
 for(const path of ['','wallet.html']){
  const {page,problems}=await open(DESKTOP,{},path);
  const logo=await page.locator('header .logo').evaluate(l=>{const i=l.querySelector('img'),r=i.getBoundingClientRect();
   return {text:l.textContent,src:i.getAttribute('src'),alt:i.alt,loaded:i.complete&&i.naturalWidth>0,w:Math.round(r.width)};});
  assert.deepEqual(logo,{text:'Libra',src:'logo.svg',alt:'',loaded:true,w:logo.w},path);
  assert.ok(logo.w>=20&&logo.w<=32,'logo sized to the name: '+logo.w);
  const links=await page.locator('link[rel~="icon"],link[rel="apple-touch-icon"]').evaluateAll(l=>l.map(x=>x.rel+' '+x.getAttribute('href')));
  assert.deepEqual(links,['icon favicon.ico','icon favicon.svg','apple-touch-icon apple-touch-icon.png']);
  for(const f of ['favicon.ico','favicon.svg','apple-touch-icon.png','og.png']){
   const r=await page.request.get(URL_+f);assert.equal(r.status(),200,f);
  }
  if(!path){
   const meta=await page.locator('meta[property^="og:"],meta[name="twitter:card"]').evaluateAll(m=>Object.fromEntries(m.map(x=>[x.getAttribute('property')||x.name,x.content])));
   assert.equal(meta['og:image'],'og.png');assert.equal(meta['og:image:width'],'1200');assert.equal(meta['og:image:height'],'630');
   assert.equal(meta['og:title'],'Libra · did everyone get their own money?');assert.equal(meta['twitter:card'],'summary_large_image');
   assert.deepEqual(await fits(page),[],'the first page still fits with the logo');
  }
  assert.deepEqual(problems,[]);
  await page.close();
 }
});

test('accessibility: axe finds no WCAG 2.1 A/AA problems on either page, at every step, desktop and phone, with the proof open',async()=>{
 const axe=readFileSync('node_modules/axe-core/axe.min.js','utf8');
 const report=[];
 const run=async(page,where)=>{
  if(!await page.evaluate(()=>!!window.axe))await page.addScriptTag({content:axe});
  const r=await page.evaluate(()=>axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa']}}));
  for(const v of r.violations)report.push(where+': '+v.id+' ('+v.impact+') '+v.nodes.slice(0,3).map(n=>n.target.join(' ')).join(' | '));
 };
 for(const [name,vp,extra] of SIZES){
  const page=await browser.newPage({viewport:vp,...extra,bypassCSP:true}); // only so the test can inject axe
  await page.route(STELLAR,r=>r.abort('internetdisconnected'));
  await page.goto(URL_);
  await run(page,'index '+name+' start');
  await page.click('#go');await stopped(page);await run(page,'index '+name+' stopped');
  await page.click('#recorded');await flight(page);await run(page,'index '+name+' sent');
  for(const step of ['swap','bad','good']){await page.click('#go');await flight(page);await run(page,'index '+name+' '+step);}
  await page.click('#proof');await run(page,'index '+name+' proof');
  await page.close();
  for(const path of ['wallet.html#proof','wallet.html#proof-full','wallet.html#run3']){
   const p=await browser.newPage({viewport:vp,...extra,bypassCSP:true});
   await p.goto(URL_+path);
   await run(p,path+' '+name+' before');
   await p.click('#btn-swap');await p.click('#btn-compare');
   await run(p,path+' '+name+' after');
   await openAll(p);await run(p,path+' '+name+' sections open');
   await p.close();
  }
 }
 assert.deepEqual(report,[]);
});

test('style rules (UI_STYLE.md): Gabarito from this site, the design\'s colours, one dark main button, no shadows, gradients or capitals, code font only for IDs',async()=>{
 for(const path of ['','wallet.html#proof']){
  const {page,requests}=await open(DESKTOP,{},path);
  if(path){await page.click('#btn-swap');await page.click('#btn-compare');}
  else{await page.route(STELLAR,r=>r.abort('internetdisconnected'));await page.click('#go');await stopped(page);await page.click('#recorded');await flight(page);}
  await page.mouse.move(0,0);
  const r=await page.evaluate(async()=>{
   await document.fonts.ready;
   const all=[...document.querySelectorAll('body *')].filter(e=>e.getClientRects().length);
   const cs=e=>getComputedStyle(e);
   const filled=all.filter(e=>e.tagName==='BUTTON'&&cs(e).backgroundColor==='rgb(43, 50, 16)').map(e=>e.id);
   const caps=all.filter(e=>cs(e).textTransform==='uppercase').length;
   const shadows=all.filter(e=>cs(e).boxShadow!=='none'||cs(e).textShadow!=='none').length;
   const gradients=all.filter(e=>cs(e).backgroundImage!=='none').length;
   const mono=all.filter(e=>/monospace|Consolas|Menlo/.test(cs(e).fontFamily)&&e.childElementCount===0&&e.textContent.trim());
   const monoNotId=mono.filter(e=>!e.classList.contains('id')&&!e.classList.contains('err')).map(e=>e.tagName+'.'+e.className);
   const shout=[...document.body.querySelectorAll('*')].filter(e=>e.childElementCount===0&&!e.closest('.id,code,.cmd')&&/\b[A-Z]{5,}\b/.test(e.textContent)).map(e=>e.textContent.slice(0,40));
   return {gabarito:document.fonts.check('900 16px Gabarito'),family:cs(document.body).fontFamily,filled,caps,shadows,gradients,monoNotId,shout,
    page:cs(document.body).backgroundColor,ink:cs(document.body).color,foot:cs(document.querySelector('footer')).backgroundColor};
  });
  assert.ok(r.gabarito&&/^"?Gabarito/.test(r.family),'Gabarito loaded: '+r.family);
  assert.deepEqual(r.filled,[path?'btn-restore':'go'],path+': one dark, filled main button');
  assert.equal(r.caps,0);assert.equal(r.shadows,0);assert.equal(r.gradients,0);
  assert.deepEqual(r.monoNotId,[],path+': code font only for IDs');
  assert.deepEqual(r.shout,[],path+': no words in capitals');
  assert.deepEqual([r.page,r.ink,r.foot],['rgb(180, 203, 80)','rgb(43, 50, 16)','rgb(43, 50, 16)']);
  assert.ok(requests.some(u=>u.endsWith('/fonts/Gabarito-latin-var.woff2')),'font served from this site');
  assert.ok(requests.every(u=>u.startsWith(URL_)||STELLAR.test(u)),'no third-party requests beyond Stellar testnet (cut off here) after Send');
  await page.close();
 }
 assert.equal(createHash('sha256').update(readFileSync('web/fonts/Gabarito-latin-var.woff2')).digest('hex'),'780dd129f53815f23c37d4b786c98139c3cfa3086c391ec0bb9aa40d26e7a8fe','the font file of the approved design');
 assert.match(readFileSync('web/fonts/Gabarito-OFL.txt','utf8'),/SIL Open Font License, Version 1\.1/);
});
