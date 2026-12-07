import test from 'node:test';
import assert from 'node:assert/strict';
import {privateIP,ipNum,ipText,onLink,parsePing} from '../local-network.mjs';
import {request,response} from '../local-snmp.mjs';
test('private IP allowlist',()=>{for(const ip of ['10.0.0.1','172.16.1.1','172.31.1.1','192.168.1.1'])assert.equal(privateIP(ip),true);for(const ip of ['127.0.0.1','8.8.8.8','169.254.1.1','172.32.1.1','192.168.1.256','::1','localhost','192.168.001.1'])assert.equal(privateIP(ip),false);});
test('subnet checks exclude network and broadcast',()=>{const i={mask:ipNum('255.255.255.0'),base:ipNum('192.168.1.0'),broadcast:ipNum('192.168.1.255')};assert.equal(onLink('192.168.1.42',[i]),true);for(const ip of ['192.168.1.0','192.168.1.255','192.168.2.1'])assert.equal(onLink(ip,[i]),false);assert.equal(ipText(ipNum('192.168.1.42')),'192.168.1.42');});
test('ping reply vs unreachable',()=>{assert.deepEqual(parsePing('Reply from 192.168.1.1: bytes=32 time<1ms TTL=64'),{up:true,ms:1});assert.deepEqual(parsePing('64 bytes from 192.168.1.1: icmp_seq=1 ttl=64 time=0.53 ms'),{up:true,ms:.53});assert.equal(parsePing('Destination host unreachable').up,false);assert.equal(parsePing('',{code:'ENOENT'}).up,null);});
test('SNMP GET BER request and response validation',()=>{const b=request('test',42,['1.3.6.1.2.1.2.2.1.8.1']);assert.equal(b[0],48);assert.equal(b.includes(160),true);assert.throws(()=>response(b,'test',42,['1.3.6.1.2.1.2.2.1.8.1']));});
