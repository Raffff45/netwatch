import {useCallback,useEffect,useRef,useState} from 'react';
import {DEMO,type Mode,type Target,type Probe,type LinkState} from './types';
type History=Record<string,Probe[]>;
type Snapshot={targets:Target[];history:History;every:number;auto:boolean;busy:boolean;discovering:boolean;discoveryMessage:string;links:LinkState[];count:number};
function read<T>(key:string,fallback:T):T{try{return JSON.parse(localStorage.getItem(key)||'null')??fallback;}catch{return fallback;}}
function save(key:string,value:unknown){try{localStorage.setItem(key,JSON.stringify(value));}catch{}}
const headers={'X-NetWatch-Local':'1'};
export function useMonitor(){
 const [mode,setMode]=useState<Mode|null>(null),[targets,setTargets]=useState<Target[]>([]),[history,setHistory]=useState<History>({});
 const [every,setEveryState]=useState(()=>{const n=read('nw.every',30);return [15,30,60,120].includes(n)?n:30;});
 const [auto,setAutoState]=useState(()=>read('nw.auto',true)),[busy,setBusy]=useState(false),[discovering,setDiscovering]=useState(false),[discoveryMessage,setDiscoveryMessage]=useState(''),[links,setLinks]=useState<LinkState[]>([]),[total,setTotal]=useState(0),[serverError,setServerError]=useState('');
 const lock=useRef(false),current=useRef(targets);current.current=targets;
 const revision=useRef(0);
 const apply=useCallback((s:Snapshot)=>{setTargets(s.targets);setHistory(s.history);setEveryState(s.every);setAutoState(s.auto);setBusy(s.busy);setDiscovering(s.discovering);setDiscoveryMessage(s.discoveryMessage);setLinks(s.links);setTotal(s.count);setServerError('');},[]);
 const refresh=useCallback(async()=>{const n=++revision.current;try{const r=await fetch('/api/state',{headers,signal:AbortSignal.timeout(5000)});if(!r.ok)throw Error('API '+r.status);const s=await r.json();if(n===revision.current)apply(s);}catch{if(n===revision.current)setServerError('Локальный сервер недоступен.');}},[apply]);
 const action=useCallback(async(a:Record<string,unknown>)=>{const n=++revision.current;try{const r=await fetch('/api/action',{method:'POST',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify(a),signal:AbortSignal.timeout(7000)});const s=await r.json();if(!r.ok)throw Error(s.error||'API '+r.status);if(n===revision.current)apply(s);return true;}catch(e){setServerError(e instanceof Error?e.message:'Ошибка сервера');return false;}},[apply]);
 useEffect(()=>{let alive=true;(async()=>{let m:Mode='cloud';try{const r=await fetch('/api/mode',{signal:AbortSignal.timeout(3000)});if(r.ok&&(await r.json()).mode==='local')m='local';}catch{}if(!alive)return;if(m==='cloud'){const stored=read<Target[]>('nw.targets.cloud',DEMO);setTargets(DEMO.filter(d=>!Array.isArray(stored)||stored.some(t=>t.id===d.id)));setHistory(read<History>('nw.history.cloud',{}));}setMode(m);})();return()=>{alive=false;};},[]);
 useEffect(()=>{if(mode!=='local')return;void refresh();const i=setInterval(()=>void refresh(),2500);return()=>clearInterval(i);},[mode,refresh]);
 useEffect(()=>{if(mode==='cloud'){save('nw.targets.cloud',targets);save('nw.history.cloud',history);save('nw.every',every);save('nw.auto',auto);}},[mode,targets,history,every,auto]);
 const run=useCallback(async()=>{if(mode==='local'){await action({type:'run'});return;}if(mode!=='cloud'||lock.current||!current.current.length)return;lock.current=true;setBusy(true);try{const batch=current.current.slice();const results=await Promise.all(batch.map(async t=>{let p:Probe;try{const q=new URLSearchParams({host:t.host,port:String(t.port),kind:t.kind});const r=await fetch('/api/check?'+q,{signal:AbortSignal.timeout(6500)});if(!r.ok)throw Error('API '+r.status);const j=await r.json();if(typeof j.up!=='boolean')throw Error('Некорректный ответ');p={up:j.up,ms:j.up&&typeof j.ms==='number'&&Number.isFinite(j.ms)?j.ms:null,at:Date.now(),error:j.error};}catch(e){p={up:null,ms:null,at:Date.now(),error:e instanceof Error?e.message:'Ошибка проверки'};}return {id:t.id,p};}));const ids=new Set(current.current.map(t=>t.id));setHistory(old=>{const next={...old};for(const {id,p} of results)if(ids.has(id))next[id]=[...(next[id]||[]),p].slice(-120);return next;});}finally{lock.current=false;setBusy(false);}},[mode,action]);
 useEffect(()=>{if(mode!=='cloud'||!auto)return;void run();const i=setInterval(()=>void run(),every*1000);return()=>clearInterval(i);},[run,mode,auto,every,targets.length]);
 const add=(target:Omit<Target,'id'>)=>{if(mode==='local')void action({type:'add',target});};
 const remove=(id:string)=>{if(mode==='local'){void action({type:'remove',id});return;}setTargets(x=>x.filter(t=>t.id!==id));setHistory(x=>{const n={...x};delete n[id];return n;});};
 const discover=(active=false)=>{if(mode==='local')void action({type:'discover',active});};
 const setEvery=(v:number)=>{if(mode==='local')void action({type:'settings',every:v});else setEveryState(v);};
 const setAuto=(v:boolean)=>{if(mode==='local')void action({type:'settings',auto:v});else setAutoState(v);};
 const clear=()=>{if(mode==='local')void action({type:'clear'});else setHistory({});};
 const exportAll=async()=>{try{const r=await fetch('/api/export',{headers});if(!r.ok)throw Error('Ошибка экспорта');const url=URL.createObjectURL(await r.blob());const a=document.createElement('a');a.href=url;a.download='netwatch-report.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);}catch(e){setServerError(e instanceof Error?e.message:'Ошибка экспорта');}};
 return {mode,targets,history,every,setEvery,auto,setAuto,busy,run,add,remove,discover,discovering,discoveryMessage,links,total,serverError,exportAll,restore:()=>{if(mode==='cloud')setTargets(DEMO);},clear};
}
