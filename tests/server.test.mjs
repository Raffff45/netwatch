import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createServer} from 'node:net';
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
async function freePort(){const s=createServer();await new Promise(r=>s.listen(0,'127.0.0.1',r));const p=s.address().port;await new Promise(r=>s.close(r));return p;}
test('local server: permissions, SQLite CRUD and restart persistence',{timeout:30000},async()=>{
 const dir=await mkdtemp(join(tmpdir(),'netwatch-test-')),port=await freePort(),url='http://127.0.0.1:'+port;let child;
 const headers={'X-NetWatch-Local':'1','Content-Type':'application/json'};
 const start=async()=>{child=spawn(process.execPath,['local-server.mjs'],{env:{...process.env,NETWATCH_TEST_NO_INIT:'1',NETWATCH_DATA_DIR:dir,PORT:String(port),NETWATCH_SNMP_HOST:'',NETWATCH_SNMP_COMMUNITY:'',NETWATCH_SNMP_INDEXES:''},stdio:['ignore','pipe','pipe']});let err='';child.stderr.on('data',b=>err+=b);for(let i=0;i<100;i++){if(child.exitCode!==null)throw Error(err);try{const r=await fetch(url+'/api/mode');if(r.ok)return;}catch{}await sleep(100);}throw Error('server startup failed '+err);};
 const stop=async()=>{if(!child||child.exitCode!==null||child.signalCode!==null)return;const exited=new Promise(r=>child.once('exit',r));child.kill();await exited;};
 const action=async a=>fetch(url+'/api/action',{method:'POST',headers,body:JSON.stringify(a)});
 try{await start();assert.equal((await fetch(url+'/api/state')).status,403);
 assert.equal((await fetch(url+'/api/state',{headers:{...headers,Origin:'https://example.com'}})).status,403);
 assert.equal((await action({type:'add',target:{host:'8.8.8.8',kind:'icmp',name:'blocked',port:0}})).status,400);
 assert.equal((await action({type:'settings',every:60,auto:false})).status,200);
 const addr='192.168.250.253';let r=await action({type:'add',target:{host:addr,kind:'tcp',name:'CI device',port:443}});assert.equal(r.status,200);let state=await r.json();const id=state.targets.find(x=>x.host===addr).id;assert.equal((await action({type:'add',target:{host:addr,kind:'tcp',name:'duplicate',port:443}})).status,400);assert.equal((await action({type:'rename',id,name:'Renamed device'})).status,200);assert.equal((await action({type:'rename',id,name:''})).status,400);assert.equal(state.every,60);assert.equal(state.auto,false);assert.equal((await fetch(url+'/api/export',{headers})).status,200);
 await stop();await start();state=await (await fetch(url+'/api/state',{headers})).json();assert.ok(state.targets.some(t=>t.id===id&&t.name==='Renamed device'));assert.ok(Array.isArray(state.events));assert.ok(Array.isArray(state.stats));assert.equal(state.auto,false);
 r=await action({type:'remove',id});assert.equal(r.status,200);assert.ok(!(await r.json()).targets.some(t=>t.id===id));
 }finally{await stop();await rm(dir,{recursive:true,force:true});}
});
