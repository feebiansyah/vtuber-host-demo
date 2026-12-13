const assert = require('node:assert/strict');
const http = require('node:http');
const path = require('node:path');
const { spawn } = require('node:child_process');

const slowModel = http.createServer((_req, res) => {
  setTimeout(() => { if (!res.destroyed) res.end(JSON.stringify({ message:{ content:'Terlambat.' } })); }, 500);
});
(async () => {
  await new Promise(resolve => slowModel.listen(0,'127.0.0.1',resolve));
  const server = spawn(process.execPath,['server.js'], { cwd:path.join(__dirname,'..'),
    env:{ ...process.env, OLLAMA_URL:`http://127.0.0.1:${slowModel.address().port}/api/chat`, VTUBER_REPLY_TIMEOUT_MS:'80' },
    stdio:['ignore','pipe','pipe'] });
  try {
    await new Promise((resolve,reject) => {
      const timer=setTimeout(()=>reject(Error('Host did not start')),5000);
      server.stdout.on('data',data=>{if(String(data).includes('Preview VTuber AI:')){clearTimeout(timer);resolve();}});
      server.once('exit',code=>reject(Error(`Host stopped: ${code}`)));
    });
    async function ask(comment,idle=false) {
      const response=await fetch('http://127.0.0.1:8787/api/reply', { method:'POST',headers:{'content-type':'application/json'},
        body:JSON.stringify({ game:'Country Push',viewer:'Rani',comment,idle }) });
      assert.equal(response.status,200);
      const data=await response.json();
      assert.equal(data.source,'timeout-fallback');
      return data.answer;
    }
    assert.match(await ask('Chat lagi sepi, ajak penonton ngobrol',true), /chat|tim|Indonesia|Malaysia/i);
    assert.match(await ask('Kamu suka film apa?'), /kirim ulang/i);
    console.log('PASS: slow Ollama yields spoken fallback for idle and viewer chat');
  } finally { server.kill(); slowModel.close(); }
})().catch(error=>{console.error(error);process.exitCode=1});
