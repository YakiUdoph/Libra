// npm start: build dist/ if it is missing or out of date, then serve it on 127.0.0.1 (PORT, default 4173).
// "Out of date" is decided by a SHA-256 over every build input, so it does not depend on file times.
import {createHash} from 'node:crypto';
import {readFileSync,readdirSync,existsSync,writeFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {join} from 'node:path';
process.chdir(join(import.meta.dirname,'..')); // paths below are from the repository root
const J=f=>JSON.parse(readFileSync(f,'utf8'));
function inputs(){
 const web=[...readdirSync('web').filter(f=>/\.(js|html|css)$/.test(f)).map(f=>'web/'+f),...readdirSync('web/fonts').map(f=>'web/fonts/'+f)];
 const runs=J('data/runs.json').flatMap(r=>['input','routes','evidence','journal','envelopes'].map(k=>r.folder+'/'+k+'.json'));
 const wallets=J('data/wallets.json').flatMap(w=>[w.dir+'/'+w.evidence+'/scan.json',w.dir+'/'+w.evidence+'/envelopes.json',w.dir+'/routes.json',w.dir+'/journal.json']);
 const src=readdirSync('src').filter(f=>f.endsWith('.mjs')).map(f=>'src/'+f); // the checker and the shared reader, all bundled
 return ['tools/build.mjs',...src,'data/runs.json','data/wallets.json','package-lock.json',...web,...runs,...wallets].sort();
}
const h=createHash('sha256');
for(const f of inputs()){h.update(f+'\0');h.update(readFileSync(f));h.update('\0');}
const want=h.digest('hex'),stamp='dist/.build-inputs.sha256';
const fresh=existsSync(stamp)&&readFileSync(stamp,'utf8').trim()===want&&['index.html','wallet.html','styles.css','app.js','wallet-app.js'].every(f=>existsSync('dist/'+f));
if(fresh)console.log('dist/ is up to date.');
else{console.log('Building dist/ ...');execFileSync(process.execPath,['tools/build.mjs'],{stdio:'inherit'});writeFileSync(stamp,want+'\n');}
const {server}=await import('./serve.mjs');
const port=Number(process.env.PORT||4173);
server.listen(port,'127.0.0.1',()=>console.log('Libra on http://127.0.0.1:'+port+'/  (first screen: run 3 · wallet check: http://127.0.0.1:'+port+'/wallet.html#proof)  Ctrl+C to stop.'));
