import { useCallback, useEffect, useRef, useState } from 'react';
import { DEMO, type Mode, type Target, type Probe } from './types';
type History=Record<string,Probe[]>;
function read<T>(key:string,fallback:T):T {try {return JSON.parse(localStorage.getItem(key)||'null')??fallback;} catch{return fallback;}}
function save(key:string,value:unknown){try{localStorage.setItem(key,JSON.stringify(value));}catch{}}
export function useMonitor(){
  const [mode,setMode]=useState<Mode|null>(null);
  const [targets,setTargets]=useState<Target[]>([]);
  const [history,setHistory]=useState<History>({});
  const [every,setEvery]=useState(()=>{const n=read('nw.every',30);return [15,30,60,120].includes(n)?n:30;});
  const [auto,setAuto]=useState(true);
  const [busy,setBusy]=useState(false);
  const lock=useRef(false);
  const current=useRef(targets);current.current=targets;
  useEffect(()=>{let alive=true;
    (async()=>{let m:Mode='cloud';try{const r=await fetch('/api/mode',{signal:AbortSignal.timeout(3000)});if(r.ok&&(await r.json()).mode==='local')m='local';}catch{}
      if(!alive)return;
      const stored=read<Target[]>('nw.targets.'+m,m==='cloud'?DEMO:[]);
      setTargets(m==='cloud'?DEMO.filter(d=>!Array.isArray(stored)||stored.some(t=>t.id===d.id)):Array.isArray(stored)?stored.slice(0,20):[]);
      setHistory(read<History>('nw.history.'+m,{}));setMode(m);
    })();return()=>{alive=false;};
  },[]);
  useEffect(()=>{if(mode){save('nw.targets.'+mode,targets);save('nw.history.'+mode,history);} },[mode,targets,history]);
  useEffect(()=>save('nw.every',every),[every]);
  const run=useCallback(async()=>{
    if(!mode||lock.current||!current.current.length)return;
    lock.current=true;setBusy(true);
    try{
      const batch=current.current.slice();
      const results=await Promise.all(batch.map(async t=>{
        let p:Probe;
        try{
          const q=new URLSearchParams({host:t.host,port:String(t.port),kind:t.kind});
          const r=await fetch('/api/check?'+q,{headers:{'X-NetWatch-Local':'1'},signal:AbortSignal.timeout(6500)});
          if(!r.ok)throw new Error('API '+r.status);
          const j=await r.json();
          if(typeof j.up!=='boolean')throw new Error('Некорректный ответ');
          p={up:j.up,ms:j.up&&typeof j.ms==='number'&&Number.isFinite(j.ms)?j.ms:null,at:Date.now(),error:j.error};
        }catch(e){p={up:null,ms:null,at:Date.now(),error:e instanceof Error?e.message:'Ошибка проверки'};}
        return {id:t.id,p};
      }));
      const ids=new Set(current.current.map(t=>t.id));
      setHistory(old=>{const next={...old};for(const {id,p} of results)if(ids.has(id))next[id]=[...(next[id]||[]),p].slice(-120);return next;});
    }finally{lock.current=false;setBusy(false);}
  },[mode]);
  useEffect(()=>{if(!mode||!auto)return;void run();const i=setInterval(()=>void run(),every*1000);return()=>clearInterval(i);},[run,mode,auto,every,targets.length]);
  const add=(t:Omit<Target,'id'>)=>setTargets(x=>x.length>=20?x:[...x,{...t,id:crypto.randomUUID()}]);
  const remove=(id:string)=>{setTargets(x=>x.filter(t=>t.id!==id));setHistory(x=>{const n={...x};delete n[id];return n;});};
  return {mode,targets,history,every,setEvery,auto,setAuto,busy,run,add,remove,restore:()=>setTargets(DEMO),clear:()=>setHistory({})};
}
