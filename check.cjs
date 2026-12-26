const assert=require('node:assert/strict');
const {transform}=require('./engine.js');
const notice='--- This script has been obfuscated with AntiLuaVoid.\n';
const header=transform('return 1').slice(0,-'return 1'.length);
assert(header.startsWith(notice+'--[[\n'));
const words=header.split('\n').slice(2,-2).join('\n').split('\n\n');
assert.equal(words.length,2);
for(const word of words){
 const lines=word.split('\n');
 assert.equal(lines.length,7);
 assert(lines.every(line=>/^[ █]+$/.test(line)&&line.length<=70));
}
assert(words[0].length<words[1].length);
assert(header.endsWith(']]\n'));
assert.equal(transform(header+'return 1',{tokens:true,comments:true}),header+'return 1');
assert.equal(transform((header+'return 1').replaceAll('\n','\r\n')),header+'return 1');
function t(source,options){
 const result=transform(source,options);
 assert(result.startsWith(header));
 return result.slice(header.length);
}
assert.equal(transform('#!/usr/bin/lua\nreturn 1',{tokens:true}),'#!/usr/bin/lua\n'+header+'return 1');
assert.equal(transform(header+'return 1',{comments:false}),header+'return 1');
assert.equal(t('print("Hi")',{strings:true}),'print("\\072\\105")');
assert.equal(t('print("\\x41")',{strings:true}),'print("\\x41")');
assert.equal(t('local s="--keep" --remove\nreturn s',{comments:true}),'local s="--keep"         \nreturn s');
assert.equal(t('--!strict\nreturn [[--keep]]',{comments:true}),'--!strict\nreturn [[--keep]]');
assert.equal(t('return `hello -- world`',{comments:true,strings:true}),'return `hello -- world`');
assert.equal(t('return "한"',{strings:true}),'return "\\237\\149\\156"');
assert.throws(()=>t('return "open',{strings:true}));
assert.equal(t('local  a = 1\n\n  return  a  ',{compact:true}),'local a = 1\nreturn a');
assert.equal(t('return "a  b"',{compact:true}),'return "a  b"');
assert.equal(t('return [=[a  b\n\n c]=]',{compact:true}),'return [=[a  b\n\n c]=]');
assert.equal(t('--!strict\nlocal a=1 -- trailing\nreturn a',{compact:true,comments:true}),'--!strict\nlocal a=1\nreturn a');
console.log('11 transformation checks passed');
