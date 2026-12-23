// Makes Libra's logo, favicon, Apple touch icon and link preview image from the level scale on the first page.
// Run once after changing the drawing: node tools/make-icons.mjs   (needs an installed Edge, through playwright-core)
// Writes web/logo.svg, web/favicon.svg (the 16 px drawing), web/favicon.ico (16, 32 and 48 px), web/apple-touch-icon.png (180 px)
// and web/og.png (1200x630). The outputs are committed, so building the site does not need a browser.
import {writeFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {chromium} from 'playwright-core';
process.chdir(join(import.meta.dirname,'..')); // writes into web/ from the repository root

const AVOCADO='#b4cb50',OLIVE='#2b3210',A='#fff8de',B='#66751a';
// The scale on a 32-unit grid: a level beam on a post, a base, and a pan hanging from each end of the beam.
const scale=(fill,{strings=1.4}={})=>`<g fill="${fill}">`+
 `<rect x="14.5" y="7" width="3" height="17"/><circle cx="16" cy="8.5" r="2.6"/>`+
 `<rect x="4" y="7.5" width="24" height="2.6" rx="1.3"/><rect x="9" y="23" width="14" height="3" rx="1.5"/>`+
 `<path d="M2.8 17.5h10.4a5.2 5.2 0 0 1-10.4 0z"/><path d="M18.8 17.5h10.4a5.2 5.2 0 0 1-10.4 0z"/></g>`+
 `<path d="M8 10 4 17.5M8 10l4 7.5M24 10l-4 7.5M24 10l4 7.5" stroke="${fill}" stroke-width="${strings}" fill="none" stroke-linecap="round"/>`;
const tile=(rx=7)=>`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect width="32" height="32" rx="${rx}" fill="${OLIVE}"/>${scale(AVOCADO)}</svg>\n`;

// The same scale redrawn on whole pixels of a 16-unit grid for tab icons: no strings, 2 px beam, post and base.
const small=()=>`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 16 16"><rect width="16" height="16" rx="3" fill="${OLIVE}"/><g fill="${AVOCADO}">`+
 `<rect x="2" y="3" width="12" height="2"/><rect x="7" y="3" width="2" height="9"/><rect x="4" y="12" width="8" height="2"/>`+
 `<rect x="3" y="5" width="1" height="3"/><rect x="12" y="5" width="1" height="3"/>`+
 `<path d="M1 8h5a2.5 2.5 0 0 1-5 0z"/><path d="M10 8h5a2.5 2.5 0 0 1-5 0z"/></g></svg>\n`;

writeFileSync('web/logo.svg',tile());
writeFileSync('web/favicon.svg',small());

const dir=mkdtempSync(join(tmpdir(),'libra-icons-'));
const font=pathToFileURL(resolve('web/fonts/Gabarito-latin-var.woff2')).href;
const browser=await chromium.launch({channel:'msedge'});
async function render(html,width,height,dpr=1){
 const file=join(dir,'page.html');
 writeFileSync(file,`<!DOCTYPE html><meta charset="utf-8"><style>@font-face{font-family:Gabarito;src:url(${font}) format("woff2");font-weight:400 900}
 html,body{margin:0;width:${width}px;height:${height}px;overflow:hidden}svg{display:block}</style>${html}`);
 const page=await browser.newPage({viewport:{width,height},deviceScaleFactor:dpr});
 await page.goto(pathToFileURL(file).href);await page.evaluate(()=>document.fonts.ready);
 const png=await page.screenshot({omitBackground:true});await page.close();return png;
}

// Favicon: drawn at each size by the browser, then packed into one .ico (PNG entries, supported by every current browser).
const sizes=[16,32,48],pngs=[];
for(const s of sizes)pngs.push(await render((s===16?small():tile()).replace('<svg ',`<svg width="${s}" height="${s}" `),s,s));
const head=Buffer.alloc(6+16*sizes.length);head.writeUInt16LE(0,0);head.writeUInt16LE(1,2);head.writeUInt16LE(sizes.length,4);
let offset=head.length;
sizes.forEach((s,i)=>{const e=6+16*i;head.writeUInt8(s,e);head.writeUInt8(s,e+1);head.writeUInt16LE(1,e+4);head.writeUInt16LE(32,e+6);
 head.writeUInt32LE(pngs[i].length,e+8);head.writeUInt32LE(offset,e+12);offset+=pngs[i].length;});
writeFileSync('web/favicon.ico',Buffer.concat([head,...pngs]));

// Apple touch icon: square and full-bleed (iOS rounds the corners itself), with a margin around the scale.
writeFileSync('web/apple-touch-icon.png',await render(`<svg xmlns="http://www.w3.org/2000/svg" width="180" height="180" viewBox="-4 -4 40 40"><rect x="-4" y="-4" width="40" height="40" fill="${OLIVE}"/>${scale(AVOCADO)}</svg>`,180,180));

// Link preview: the first page's question beside the level scale, with a coin for A and for B in their own pans.
const coin=(x,fill,text,ink)=>`<circle cx="${x}" cy="14.6" r="3.4" fill="${fill}" stroke="${OLIVE}" stroke-width=".6"/><text x="${x}" y="16.2" font-family="Gabarito" font-weight="900" font-size="4.4" text-anchor="middle" fill="${ink}">${text}</text>`;
writeFileSync('web/og.png',await render(`<div style="width:1200px;height:630px;background:${AVOCADO};color:${OLIVE};font-family:Gabarito;position:relative">
 <div style="position:absolute;left:80px;top:64px;display:flex;align-items:center;gap:18px;font-weight:900;font-size:52px;letter-spacing:-.02em">${tile().replace('<svg ','<svg width="64" height="64" ')}Libra</div>
 <h1 style="position:absolute;left:80px;top:170px;width:640px;margin:0;font-weight:900;font-size:104px;line-height:.95;letter-spacing:-.035em">Did everyone get their own money?</h1>
 <p style="position:absolute;left:80px;bottom:62px;width:660px;margin:0;font-weight:600;font-size:30px;line-height:1.3">Libra checks each Stellar deposit against the customer it was credited to.</p>
 <svg style="position:absolute;right:56px;top:120px" width="400" height="400" viewBox="0 0 32 32">${scale(OLIVE,{strings:.9})}${coin(8,A,'A',OLIVE)}${coin(24,B,'B',A)}</svg>
</div>`,1200,630));

await browser.close();rmSync(dir,{recursive:true,force:true});
console.log('Wrote web/logo.svg, web/favicon.svg, web/favicon.ico, web/apple-touch-icon.png, web/og.png');
