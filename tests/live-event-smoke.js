const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');
const root = path.join(__dirname,'..');
const target = path.join(root,'server-integration-local.js');
const source = fs.readFileSync(path.join(root,'server.js'),'utf8');
fs.writeFileSync(target, source.replace("await import('tiktok-live-connector')", "await import('./tests/fake-live-connector.mjs')"));
const child = spawn(process.execPath,[target],{cwd:root,stdio:['ignore','pipe','pipe']});
const base='http://127.0.0.1:8787';
async function post(route,body={}) { const r=await fetch(base+route,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});return {status:r.status,data:await r.json()}; }
(async()=>{
  await new Promise((resolve,reject)=>{child.stdout.on('data',data=>{if(data.toString().includes('Preview VTuber AI:'))resolve();});child.once('exit',reject);});
  try {
    const connected=await post('/api/live/connect',{username:'testhost'});
    assert.equal(connected.status,200);
    await new Promise(resolve=>setTimeout(resolve,50));
    const ask=async comment => (await post('/api/reply',{game:'Country Push',viewer:'Rani',comment})).data.answer;
    assert.match(await ask('siapa yang baru join?'), /Bima/);
    assert.match(await ask('siapa yang baru gift?'), /Cici.*Rose/);
    assert.match(await ask('siapa yang baru follow?'), /Dina/);
    await post('/api/live/disconnect');
    assert.match(await ask('siapa yang baru gift?'), /belum melihat info gift/i);
    console.log('PASS: recent join, gift, follow facts; cleared after disconnect');
  } finally { child.kill(); }
})().catch(err=>{console.error(err);process.exitCode=1}).finally(()=>fs.unlinkSync(target));
