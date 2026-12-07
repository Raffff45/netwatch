import http from 'node:http';
import net from 'node:net';
import {execFile} from 'node:child_process';
import {readFile} from 'node:fs/promises';
import {resolve,sep,extname} from 'node:path';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('./dist/',import.meta.url));
const port=Number(process.env.PORT||3000);
if(!Number.isInteger(port)||port<1024||port>65535)throw new Error('Invalid PORT');
const hosts=new Set(['127.0.0.1:'+port,'localhost:'+port]);
function privateIP(host){if(net.isIP(host)!==4)return false;const [a,b]=host.split('.').map(Number);return a===10||(a===172&&b>=16&&b<=31)||(a===192&&b===168);}
function tcp(host,port){return new Promise(resolve=>{const start=performance.now(),s=new net.Socket();let finished=false;const end=(up,error)=>{if(finished)return;finished=true;s.destroy();resolve({up,ms:up?Math.round(performance.now()-start):null,error});};s.setTimeout(3000);s.once('connect',()=>end(true));s.once('timeout',()=>end(false,'timeout'));s.once('error',e=>end(false,e.code||'unreachable'));s.connect(port,host);});}
function ping(host){return new Promise(resolve=>{const windows=process.platform==='win32';const args=windows?['-n','1','-w','1500',host]:process.platform==='darwin'?['-n','-c','1','-W','1500',host]:['-n','-c','1','-W','2',host];execFile('ping',args,{timeout:3500,windowsHide:true,encoding:'buffer'},(err,out)=>{if(err?.code==='ENOENT'){resolve({up:null,ms:null,error:'ping executable unavailable'});return;}const raw=out.toString('latin1');const match=raw.match(/(?:time|\xE2\xE0\xA5\xAC\xEF)\s*[=<]\s*(\d+(?:[.,]\d+)?)\s*(?:ms|\xAC\xE1)/i)||raw.match(/[=<]\s*(\d+(?:[.,]\d+)?)\s*(?:ms|\xAC\xE1)/i);const up=!err&&!!match;resolve({up,ms:up?Number(match[1].replace(',','.')):null,error:up?undefined:err?'no reply':'unrecognized ping output'});});});}
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.svg':'image/svg+xml','.png':'image/png','.ico':'image/x-icon','.woff2':'font/woff2'};
let inflight=0;
const server=http.createServer(async(req,res)=>{
 res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');
 const json=(code,data)=>{res.writeHead(code,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(data));};
 if(!hosts.has(req.headers.host)||req.method!=='GET')return json(403,{error:'forbidden'});
 let u;try{u=new URL(req.url,'http://127.0.0.1:'+port);}catch{return json(400,{error:'bad URL'});}
 if(u.pathname==='/api/mode')return json(200,{mode:'local'});
 if(u.pathname==='/api/check'){
  if(req.headers['x-netwatch-local']!=='1'||(req.headers.origin&&!hosts.has(req.headers.origin.replace(/^http:\/\//,''))))return json(403,{error:'local requests only'});
  const host=u.searchParams.get('host')||'',kind=u.searchParams.get('kind'),p=Number(u.searchParams.get('port'));
  if(!privateIP(host)||!['icmp','tcp'].includes(kind)||(kind==='tcp'&&(!Number.isInteger(p)||p<1||p>65535)))return json(400,{error:'only private IPv4 and ICMP/TCP allowed'});
  if(inflight>=20)return json(429,{error:'too many checks'});
  inflight++;try{return json(200,kind==='icmp'?await ping(host):await tcp(host,p));}catch{return json(500,{error:'probe failed'});}finally{inflight--;}
 }
 if(u.pathname.startsWith('/api/'))return json(404,{error:'not found'});
 try{const pathname=decodeURIComponent(u.pathname);const path=resolve(root,'.'+(pathname==='/'?'/index.html':pathname));if(!path.startsWith(resolve(root)+sep))return json(403,{error:'forbidden'});const data=await readFile(path);res.writeHead(200,{'Content-Type':mime[extname(path)]||'application/octet-stream'});res.end(data);}catch{json(404,{error:'File not found. Run npm run build first.'});}
});
server.listen(port,'127.0.0.1',()=>console.log('NetWatch: http://127.0.0.1:'+port));
