import os from 'node:os';
import net from 'node:net';
import {execFile} from 'node:child_process';
import {readdir,readFile} from 'node:fs/promises';
export function privateIP(host){if(typeof host!=='string'||net.isIP(host)!==4)return false;const [a,b]=host.split('.').map(Number);return a===10||(a===172&&b>=16&&b<=31)||(a===192&&b===168);}
export const ipNum=s=>s.split('.').reduce((n,x)=>(n*256+Number(x))>>>0,0);
export const ipText=n=>[24,16,8,0].map(b=>(n>>>b)&255).join('.');
export function onLink(ip,ifs){if(!privateIP(ip))return false;const n=ipNum(ip);return ifs.some(i=>((n&i.mask)>>>0)===i.base&&n!==i.base&&n!==i.broadcast);}
export function interfaces(){return Object.entries(os.networkInterfaces()).flatMap(([name,entries])=>(entries||[]).filter(n=>!n.internal&&n.family==='IPv4'&&privateIP(n.address)&&net.isIP(n.netmask)===4).map(n=>({name,address:n.address,mask:ipNum(n.netmask),base:(ipNum(n.address)&ipNum(n.netmask))>>>0,broadcast:((ipNum(n.address)&ipNum(n.netmask))|~ipNum(n.netmask))>>>0})));}
function command(file,args){return new Promise(resolve=>execFile(file,args,{timeout:5000,windowsHide:true,maxBuffer:1024*1024},(e,out)=>resolve(e?'':out)));}
export function parsePing(raw,err){
 const reply=/\bttl\s*[=:]\s*\d+/i.test(raw);
 const match=raw.match(/[=<]\s*(\d+(?:[.,]\d+)?)\s*(?:ms|мс|\xAC\xE1)/i);
 if(reply&&match)return {up:true,ms:Number(match[1].replace(',','.'))};
 if(reply)return {up:true,ms:null,error:'response time not parsed'};
 if(err?.code==='ENOENT'||err?.code==='EACCES'||err?.code==='EPERM')return {up:null,ms:null,error:'ping unavailable'};
 return {up:false,ms:null,error:'no reply'};
}
export function ping(host){return new Promise(resolve=>{const win=process.platform==='win32';const args=win?['-n','1','-w','800',host]:process.platform==='darwin'?['-n','-c','1','-W','1000',host]:['-n','-c','1','-W','1',host];execFile(win?'ping.exe':'ping',args,{timeout:3000,windowsHide:true,encoding:'buffer'},(err,out)=>{const raw=(out||Buffer.alloc(0)).toString('utf8')+'\n'+(out||Buffer.alloc(0)).toString('latin1');resolve(parsePing(raw,err));});});}
export function tcp(host,port){return new Promise(resolve=>{const start=performance.now(),s=new net.Socket();let done=false;const end=(up,error)=>{if(done)return;done=true;s.destroy();resolve({up,ms:up?Math.round(performance.now()-start):null,error});};s.setTimeout(2500);s.once('connect',()=>end(true));s.once('timeout',()=>end(false,'timeout'));s.once('error',e=>end(false,e.code||'unreachable'));s.connect(port,host);});}
export async function discover(active=false){
 const ifs=interfaces(),found=new Map();
 const add=(host,name,priority)=>{if(!onLink(host,ifs))return;const old=found.get(host);if(!old||priority<old.priority)found.set(host,{host,name,priority});};
 for(const i of ifs)add(i.address,'Этот компьютер · '+i.address,1);
 const win=process.platform==='win32';
 const routes=await (win?command('route.exe',['print','-4']):process.platform==='darwin'?command('route',['-n','get','default']):command('ip',['-4','route','show','default']));
 const gateways=win?[...routes.matchAll(/^\s*0\.0\.0\.0\s+0\.0\.0\.0\s+(\d+\.\d+\.\d+\.\d+)\s+(\d+\.\d+\.\d+\.\d+)\s+(\d+)\s*$/gm)].sort((a,b)=>Number(a[3])-Number(b[3])).map(m=>m[1]):[...routes.matchAll(/(?:via\s+|gateway:\s*)(\d+\.\d+\.\d+\.\d+)/g)].map(m=>m[1]);
 for(const g of gateways)add(g,'Основной шлюз · '+g,0);
 const neighbors=await (win?command('arp.exe',['-a']):process.platform==='darwin'?command('arp',['-an']):command('ip',['-4','neigh','show']));
 for(const line of neighbors.split(/\r?\n/)){if(!/(?:[0-9a-f]{2}[:-]){5}[0-9a-f]{2}/i.test(line)||/FAILED|INCOMPLETE/i.test(line))continue;const ip=line.match(/\b\d{1,3}(?:\.\d{1,3}){3}\b/)?.[0];if(ip)add(ip,'Устройство · '+ip,2);}
 let scanned=0;
 if(active&&ifs.length){const nic=ifs.find(i=>gateways.some(g=>onLink(g,[i])))||ifs[0];const block=(ipNum(nic.address)&0xffffff00)>>>0;const candidates=Array.from({length:254},(_,i)=>ipText(block+i+1)).filter(ip=>onLink(ip,[nic])&&!found.has(ip));for(let k=0;k<candidates.length;k+=12){const batch=candidates.slice(k,k+12);scanned+=batch.length;await Promise.all(batch.map(async host=>{const p=await ping(host);if(p.up===true)add(host,'Устройство · '+host,3);}));}}
 return {devices:[...found.values()].sort((a,b)=>a.priority-b.priority||ipNum(a.host)-ipNum(b.host)).map(({host,name})=>({host,name,kind:'icmp',port:0})),scanned};
}
export async function localLinks(){
 const at=Date.now();
 if(process.platform==='win32'){
  const raw=await command('powershell.exe',['-NoProfile','-NonInteractive','-Command','Get-NetAdapter | Select-Object Name,Status,LinkSpeed | ConvertTo-Json -Compress']);
  try{const j=JSON.parse(raw);return (Array.isArray(j)?j:[j]).filter(Boolean).map(x=>({source:'Этот компьютер',name:String(x.Name),state:x.Status==='Up'?'up':x.Status==='Disabled'?'disabled':x.Status==='Disconnected'?'down':'unknown',detail:String(x.LinkSpeed||''),at}));}catch{return [];}
 }
 if(process.platform==='linux'){try{return await Promise.all((await readdir('/sys/class/net')).filter(n=>n!=='lo').map(async name=>{const state=(await readFile('/sys/class/net/'+name+'/operstate','utf8').catch(()=>'?')).trim();const speed=(await readFile('/sys/class/net/'+name+'/speed','utf8').catch(()=>'?')).trim();return {source:'Этот компьютер',name,state:state==='up'?'up':state==='down'?'down':'unknown',detail:Number(speed)>0?speed+' Mbps':'',at};}));}catch{return [];}}
 return [];
}
