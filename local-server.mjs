import http from 'node:http';
import {readFile,mkdir} from 'node:fs/promises';
import {resolve,sep,extname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {randomUUID} from 'node:crypto';
import {DatabaseSync} from 'node:sqlite';
import {privateIP,ping,tcp,discover,localLinks,interfaces,ipText} from './local-network.mjs';
import {remoteLinks} from './local-snmp.mjs';
const root=fileURLToPath(new URL('./dist/',import.meta.url));
const port=Number(process.env.PORT||3000);
if(!Number.isInteger(port)||port<1024||port>65535)throw Error('Invalid PORT');
const hosts=new Set(['127.0.0.1:'+port,'localhost:'+port]);
const dataDir=process.env.NETWATCH_DATA_DIR?resolve(process.env.NETWATCH_DATA_DIR):fileURLToPath(new URL('./data/',import.meta.url));await mkdir(dataDir,{recursive:true});
const db=new DatabaseSync(resolve(dataDir,'netwatch.sqlite'));
db.exec('PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; CREATE TABLE IF NOT EXISTS targets(id TEXT PRIMARY KEY,name TEXT NOT NULL,host TEXT NOT NULL,port INTEGER NOT NULL,kind TEXT NOT NULL,UNIQUE(host,port,kind)); CREATE TABLE IF NOT EXISTS probes(id INTEGER PRIMARY KEY,target TEXT NOT NULL REFERENCES targets(id) ON DELETE CASCADE,at INTEGER NOT NULL,up INTEGER,ms REAL,error TEXT); CREATE INDEX IF NOT EXISTS probes_by_target ON probes(target,at DESC); CREATE TABLE IF NOT EXISTS settings(key TEXT PRIMARY KEY,value TEXT);');
const targets=()=>db.prepare('SELECT * FROM targets ORDER BY rowid').all();
const get=(k,d)=>db.prepare('SELECT value FROM settings WHERE key=?').get(k)?.value??d;
const put=(k,v)=>db.prepare('INSERT INTO settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value').run(k,String(v));
function add(t){if(!t||!privateIP(t.host)||!['icmp','tcp'].includes(t.kind)||typeof t.name!=='string')return false;const p=t.kind==='icmp'?0:Number(t.port);if(t.kind==='tcp'&&(!Number.isInteger(p)||p<1||p>65535))return false;if(targets().length>=20)return false;return db.prepare('INSERT OR IGNORE INTO targets(id,name,host,port,kind) VALUES(?,?,?,?,?)').run(randomUUID(),t.name.trim().slice(0,60)||t.host,t.host,p,t.kind).changes>0;}
let running=false,discovering=false,lastRun=0,lastComplete=0,cycleError='',links=[],discoveryMessage='';
const noInit=process.env.NETWATCH_TEST_NO_INIT==='1';
async function runDiscovery(active){if(discovering)return;discovering=true;try{const r=await discover(active);let n=0;for(const t of r.devices)if(add(t))n++;discoveryMessage='Найдено: '+r.devices.length+' · добавлено: '+n+(r.scanned?' · проверено адресов: '+r.scanned:'')+' · максимум 20 узлов';}catch{discoveryMessage='Не удалось обнаружить сеть';}finally{discovering=false;}}
async function run(){
 if(running)return;running=true;lastRun=Date.now();
 try{
  const batch=targets();const results=await Promise.all(batch.map(async t=>{try{return {t,p:await (t.kind==='icmp'?ping(t.host):tcp(t.host,t.port))};}catch{return {t,p:{up:null,ms:null,error:'probe failed'}};}}));
  const insert=db.prepare('INSERT INTO probes(target,at,up,ms,error) SELECT ?,?,?,?,? WHERE EXISTS(SELECT 1 FROM targets WHERE id=?)');
  db.exec('BEGIN');try{for(const {t,p} of results)insert.run(t.id,Date.now(),p.up===null?null:p.up?1:0,p.ms,p.error??null,t.id);db.prepare('DELETE FROM probes WHERE at<?').run(Date.now()-30*86400000);db.exec('COMMIT');summaryCache=null;}catch(e){db.exec('ROLLBACK');throw e;}
  const sources=await Promise.allSettled([localLinks(),remoteLinks()]);links=sources.flatMap(x=>x.status==='fulfilled'?x.value:[]);lastComplete=Date.now();cycleError='';
 }catch(e){cycleError='Ошибка цикла мониторинга';console.error('Monitoring cycle:',e.message);}finally{running=false;}
}
let summaryCache=null,summaryAt=0;
function snapshot(){const list=targets(),history={};const stmt=db.prepare('SELECT at,up,ms,error FROM probes WHERE target=? ORDER BY at DESC,id DESC LIMIT 120');for(const t of list)history[t.id]=stmt.all(t.id).reverse().map(p=>({...p,up:p.up===null?null:!!p.up}));if(!summaryCache||Date.now()-summaryAt>10000){const events=db.prepare('WITH timeline AS (SELECT target,at,up,ms,error,id,LAG(up) OVER (PARTITION BY target ORDER BY at,id) AS previous,ROW_NUMBER() OVER (PARTITION BY target ORDER BY at,id) AS rn FROM probes) SELECT target,at,up,ms,error FROM timeline WHERE rn>1 AND previous IS NOT up ORDER BY at DESC,id DESC LIMIT 500').all().map(p=>({target:p.target,at:p.at,up:p.up===null?null:!!p.up,ms:p.ms,error:p.error}));
const stats=db.prepare('SELECT target,COUNT(*) AS samples,COUNT(up) AS known,COALESCE(SUM(CASE WHEN up=1 THEN 1 ELSE 0 END),0) AS successes,AVG(CASE WHEN up=1 THEN ms END) AS avg,MIN(CASE WHEN up=1 THEN ms END) AS min,MAX(CASE WHEN up=1 THEN ms END) AS max FROM probes WHERE at>=? GROUP BY target').all(Date.now()-86400000);summaryCache={events,stats};summaryAt=Date.now();}
return {targets:list,history,...summaryCache,every:Number(get('every',30)),auto:get('auto','1')==='1',busy:running,discovering,discoveryMessage,links,lastComplete,cycleError,interfaces:interfaces().map(i=>({name:i.name,address:i.address,netmask:ipText(i.mask)})),count:db.prepare('SELECT COUNT(*) AS n FROM probes').get().n};}
function body(req){return new Promise((ok,bad)=>{let s='';req.setEncoding('utf8');req.on('data',c=>{s+=c;if(s.length>16384){bad(Error('too large'));req.destroy();}});req.on('end',()=>{try{ok(JSON.parse(s));}catch(e){bad(e);}});req.on('error',bad);});}
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.svg':'image/svg+xml','.png':'image/png','.ico':'image/x-icon','.woff2':'font/woff2'};
const server=http.createServer(async(req,res)=>{
 res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');
 const json=(code,data)=>{res.writeHead(code,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(data));};
 if(!hosts.has(req.headers.host))return json(403,{error:'forbidden'});
 let u;try{u=new URL(req.url,'http://127.0.0.1:'+port);}catch{return json(400,{error:'bad URL'});}
 if(u.pathname==='/api/mode'&&req.method==='GET')return json(200,{mode:'local'});
 if(u.pathname.startsWith('/api/')){
  if(req.headers['x-netwatch-local']!=='1'||(req.headers.origin&&!hosts.has(req.headers.origin.replace(/^http:\/\//,''))))return json(403,{error:'local requests only'});
  if(u.pathname==='/api/state'&&req.method==='GET')return json(200,snapshot());
  if(u.pathname==='/api/action'&&req.method==='POST'){
   try{const a=await body(req);switch(a.type){
    case 'add':if(!add(a.target))return json(400,{error:'Некорректный адрес, дубликат или лимит 20'});break;
    case 'rename':if(typeof a.name!=='string'||!a.name.trim()||a.name.trim().length>60)return json(400,{error:'Название: от 1 до 60 символов'});if(!db.prepare('UPDATE targets SET name=? WHERE id=?').run(a.name.trim(),String(a.id)).changes)return json(404,{error:'Устройство не найдено'});break;
    case 'remove':db.prepare('DELETE FROM targets WHERE id=?').run(String(a.id));summaryCache=null;break;
    case 'settings':if([15,30,60,120].includes(a.every))put('every',a.every);if(typeof a.auto==='boolean')put('auto',a.auto?1:0);break;
    case 'clear':db.exec('DELETE FROM probes');summaryCache=null;break;
    case 'run':void run();break;
    case 'discover':if(discovering)return json(409,{error:'Поиск уже выполняется'});void runDiscovery(a.active===true);break;
    default:return json(400,{error:'unknown action'});
   }return json(200,snapshot());}catch{return json(400,{error:'invalid request'});}
  }
  if(u.pathname==='/api/export'&&req.method==='GET'){const rows=db.prepare('SELECT t.name,t.host,t.kind,p.at,p.up,p.ms FROM probes p JOIN targets t ON t.id=p.target ORDER BY p.at DESC').all();const cell=v=>{let s=String(v??'');if(/^[=+\-@\t\r]/.test(s))s="'"+s;return '"'+s.replaceAll('"','""')+'"';};const csv='\uFEFF'+[['Устройство','Адрес','Метод','Время','Статус','Задержка мс'],...rows.map(p=>[p.name,p.host,p.kind,new Date(p.at).toISOString(),p.up===null?'Нет данных':p.up?'В сети':'Нет ответа',p.ms])].map(r=>r.map(cell).join(';')).join('\r\n');res.writeHead(200,{'Content-Type':'text/csv; charset=utf-8','Content-Disposition':'attachment; filename="netwatch-report.csv"'});return res.end(csv);}
  return json(404,{error:'not found'});
 }
 if(req.method!=='GET')return json(405,{error:'method not allowed'});
 try{const pathname=decodeURIComponent(u.pathname);const path=resolve(root,'.'+(pathname==='/'?'/index.html':pathname));if(!path.startsWith(resolve(root)+sep))return json(403,{error:'forbidden'});const data=await readFile(path);res.writeHead(200,{'Content-Type':mime[extname(path)]||'application/octet-stream'});res.end(data);}catch{json(404,{error:'File not found. Run npm run build first.'});}
});
server.listen(port,'127.0.0.1',()=>{console.log('NetWatch: http://127.0.0.1:'+port);void(async()=>{if(noInit){if(get('initialized','0')!=='1'){put('auto',0);put('initialized',1);}return;}if(get('initialized','0')!=='1'){await runDiscovery(false);put('initialized',1);}if(get('auto','1')==='1')void run();})();});
const timer=setInterval(()=>{if(!noInit&&get('auto','1')==='1'&&Date.now()-lastRun>=Number(get('every',30))*1000)void run();},1000);
for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>{clearInterval(timer);server.close(()=>process.exit(0));setTimeout(()=>process.exit(0),1500).unref();});
