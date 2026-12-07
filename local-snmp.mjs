import dgram from 'node:dgram';
import {randomInt} from 'node:crypto';
import {privateIP} from './local-network.mjs';
function tlv(tag,value){const n=value.length;const len=n<128?Buffer.from([n]):n<256?Buffer.from([129,n]):Buffer.from([130,n>>8,n&255]);return Buffer.concat([Buffer.from([tag]),len,value]);}
const seq=(...items)=>tlv(0x30,Buffer.concat(items));
function integer(n){const v=Buffer.alloc(4);v.writeInt32BE(n);let i=0;while(i<3&&v[i]===0&&!(v[i+1]&128))i++;return tlv(2,v.subarray(i));}
function oid(s){const a=s.split('.').map(Number),out=[];for(const n of [a[0]*40+a[1],...a.slice(2)]){let x=n,bytes=[x%128];while((x=Math.floor(x/128))>0)bytes.unshift((x%128)|128);out.push(...bytes);}return tlv(6,Buffer.from(out));}
function read(buf,off=0){if(off+2>buf.length)throw Error('short BER');const tag=buf[off++];let size=buf[off++];if(size&128){const n=size&127;if(n<1||n>3||off+n>buf.length)throw Error('bad length');size=0;for(let i=0;i<n;i++)size=size*256+buf[off++];}if(off+size>buf.length)throw Error('short value');return {tag,v:buf.subarray(off,off+size),next:off+size};}
function children(buf){const out=[];for(let p=0;p<buf.length;){const v=read(buf,p);out.push(v);p=v.next;}return out;}
function number(item){if(item?.tag!==2||item.v.length<1||item.v.length>4)throw Error('bad integer');return item.v.readIntBE(0,item.v.length);}
function oidText(item){if(item.tag!==6)throw Error('bad oid');const out=[];let n=0;for(const b of item.v){n=n*128+(b&127);if(!(b&128)){out.push(n);n=0;}}const first=out.shift();if(first===undefined)throw Error('empty oid');const a=Math.min(2,Math.floor(first/40));return [a,first-a*40,...out].join('.');}
export function request(community,id,oids){return seq(integer(1),tlv(4,Buffer.from(community)),tlv(0xa0,Buffer.concat([integer(id),integer(0),integer(0),seq(...oids.map(o=>seq(oid(o),tlv(5,Buffer.alloc(0)))))])));}
export function response(packet,community,id,oids){const outer=read(packet);if(outer.tag!==0x30||outer.next!==packet.length)throw Error('bad SNMP message');const [version,secret,pdu]=children(outer.v);if(number(version)!==1||secret.tag!==4||secret.v.toString()!==community||pdu.tag!==0xa2)throw Error('bad response');const [rid,error,,list]=children(pdu.v);if(number(rid)!==id||number(error)!==0||list.tag!==0x30)throw Error('SNMP error');const values=new Map();for(const vb of children(list.v)){const [key,val]=children(vb.v);const name=oidText(key);if(oids.includes(name))values.set(name,val.tag===2?number(val):val.tag===4?val.v.toString('utf8'):null);}return oids.map(o=>values.get(o)??null);}
function get(host,community,oids){return new Promise((resolve,reject)=>{const id=randomInt(1,0x7fffffff),socket=dgram.createSocket('udp4');let ended=false;const finish=(e,v)=>{if(ended)return;ended=true;clearTimeout(timer);try{socket.close();}catch{};e?reject(e):resolve(v);};const timer=setTimeout(()=>finish(Error('SNMP timeout')),2500);socket.on('error',e=>finish(e));socket.on('message',buf=>{try{finish(null,response(buf,community,id,oids));}catch{finish(Error('invalid SNMP response'));}});socket.connect(161,host,()=>socket.send(request(community,id,oids),e=>{if(e)finish(e);}));});}
export async function remoteLinks(){
 const host=process.env.NETWATCH_SNMP_HOST||'',community=process.env.NETWATCH_SNMP_COMMUNITY||'';
 const indexes=[...new Set((process.env.NETWATCH_SNMP_INDEXES||'').split(',').filter(Boolean).map(Number))].filter(x=>Number.isInteger(x)&&x>0&&x<=2147483647).slice(0,48);
 if(!privateIP(host)||!community||Buffer.byteLength(community)>128||!indexes.length)return [];
 const results=[];for(let i=0;i<indexes.length;i+=8){results.push(...await Promise.all(indexes.slice(i,i+8).map(async index=>{try{const [name,admin,oper]=await get(host,community,['1.3.6.1.2.1.2.2.1.2.'+index,'1.3.6.1.2.1.2.2.1.7.'+index,'1.3.6.1.2.1.2.2.1.8.'+index]);return {source:host,name:typeof name==='string'?name:'ifIndex '+index,state:admin===2?'disabled':oper===1?'up':oper===2||oper===7?'down':'unknown',detail:'SNMP · ifIndex '+index,at:Date.now()};}catch{return {source:host,name:'ifIndex '+index,state:'unknown',detail:'Нет ответа SNMP',at:Date.now()};}})));}
 return results;
}
