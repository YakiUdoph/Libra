// Serves dist/ on the loopback interface only. Static files, GET only, no logging of request bodies.
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {extname,join,normalize} from 'node:path';
const root=join(import.meta.dirname,'..','dist'),port=Number(process.env.PORT||4173);
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.txt':'text/plain; charset=utf-8','.woff2':'font/woff2','.svg':'image/svg+xml','.png':'image/png','.ico':'image/x-icon'};
export const server=createServer(async(req,res)=>{
 let file,body;
 try{file=join(root,normalize(decodeURIComponent(new URL(req.url,'http://x').pathname)).replace(/^([/\\])+/,'')||'index.html');}catch{}
 if(req.method!=='GET'||!file?.startsWith(root)||!types[extname(file)]){res.writeHead(404).end();return;}
 try{body=await readFile(file);}catch{res.writeHead(404).end();return;}
 res.writeHead(200,{'content-type':types[extname(file)],'x-content-type-options':'nosniff','cache-control':'no-store'}).end(body);
});
if(process.argv[1]===import.meta.filename)server.listen(port,'127.0.0.1',()=>console.log('Libra on http://127.0.0.1:'+port+'/'));
