export type Kind = 'tcp' | 'http' | 'https' | 'icmp';
export interface Target { id: string; name: string; host: string; port: number; kind: Kind }
export interface Probe { up: boolean | null; ms: number | null; at: number; error?: string }
export type Mode = 'cloud' | 'local';
export const DEMO: Target[] = [
  { id:'d1', name:'Cloudflare DNS', host:'1.1.1.1', port:53, kind:'tcp' },
  { id:'d2', name:'Google DNS', host:'8.8.8.8', port:53, kind:'tcp' },
  { id:'d3', name:'GitHub', host:'github.com', port:443, kind:'https' },
  { id:'d4', name:'Vercel', host:'vercel.com', port:443, kind:'https' }
];
export function privateIP(host:string) {
  const parts=host.split('.');
  if(parts.length!==4 || parts.some(p=>! /^(0|[1-9][0-9]{0,2})$/.test(p)||Number(p)>255)) return false;
  const [a,b]=parts.map(Number);
  return a===10 || (a===172 && b>=16 && b<=31) || (a===192 && b===168);
}

export interface LinkState {source:string; name:string; state:'up'|'down'|'disabled'|'unknown'; detail:string; at:number}

export interface StoredEvent extends Probe {target:string}
export interface DeviceStats {target:string;samples:number;known:number;successes:number;avg:number|null;min:number|null;max:number|null}
export interface InterfaceInfo {name:string;address:string;netmask:string}
