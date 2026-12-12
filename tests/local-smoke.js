// Run with `node tests/local-smoke.js`. No LIVE connection or Ollama model needed.
const assert = require('node:assert/strict');
const http = require('node:http');
const { spawn } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');
const vm = require('node:vm');
const { replyMood } = require('../reply-mood');
const { normalizeGift, normalizeLike } = require('../gift-event');

const base = 'http://127.0.0.1:8787';
const requests = [];
let retryCount = 0;
const mock = http.createServer(async (req, res) => {
  let raw = '';
  for await (const chunk of req) raw += chunk;
  const data = JSON.parse(raw);
  requests.push(data);
  const question = data.messages[1].content;
  const latest = question.match(/Penonton bernama [^\n]+ menulis: ([^\n]+)/)?.[1] || question;
  const content = latest.includes('huruf lain')
    ? ++retryCount === 1 ? '你好' : 'Ih, itu bukan bahasa Indonesia. Coba lagi ya.'
    : latest.includes('lagi sedih') ? 'Duh, berat ya. Aku dengerin kamu kok.'
    : latest.includes('bot jelek') ? 'Ih, jangan ngejek gitu dong, aku bisa ngambek.'
    : latest.includes('bot ya?') ? 'Iya, aku VTuber AI. Tapi ngobrol sama kamu tetap seru kok.'
    : latest.includes('film apa') ? 'Aku lagi pengin nonton film yang seru, kamu punya rekomendasi?'
    : latest.includes('game apa') ? 'Ini Country Push, kamu pilih tim lewat chat. Seru kalau timnya saling susul!'
    : 'Aku 21 tahun, suka game interaktif dan ngobrol sama kamu.';
  res.writeHead(200, { 'content-type':'application/json' });
  res.end(JSON.stringify({ message:{ content }, total_duration:100000000 }));
});

function checkOverlayMouth() {
  const source = fs.readFileSync(path.join(__dirname, '..', 'overlay.html'), 'utf8')
    .match(/<script>([\s\S]*?)<\/script>/)[1];
  const ids = ['idle','talk','happy','happyClosed','surprised','surprisedClosed'];
  const images = Object.fromEntries(ids.map(id => [id, { id, hidden:id !== 'idle' }]));
  const avatar = { dataset:{} };
  let eventHandler;
  let tick;
  class EventSource { set onmessage(fn) { eventHandler = fn; } }
  vm.runInNewContext(source, { document:{ querySelector:() => avatar, getElementById:id => images[id] },
    EventSource, setInterval:fn => { tick = fn; return 1; }, clearInterval:() => { tick = null; },
    setTimeout:() => 1, clearTimeout:() => {} });
  const visible = () => ids.filter(id => !images[id].hidden);
  for (const [mood, opened, closed] of [['normal','talk','idle'],['excited','happy','happyClosed'],
    ['hype','surprised','surprisedClosed'],['soft','talk','idle'],['annoyed','talk','idle']]) {
    eventHandler({ data:JSON.stringify({ type:'avatar', mood, speaking:true }) });
    assert.deepEqual(visible(), [opened]);
    tick();
    assert.deepEqual(visible(), [closed]);
    eventHandler({ data:JSON.stringify({ type:'avatar', mood, speaking:false }) });
    assert.deepEqual(visible(), [closed]);
  }
}

async function post(route, data) {
  const response = await fetch(base + route, { method:'POST', headers:{'content-type':'application/json'}, body:JSON.stringify(data) });
  const body = await response.json();
  assert.equal(response.status, 200, JSON.stringify(body));
  return body;
}

async function main() {
  await new Promise(resolve => mock.listen(0, '127.0.0.1', resolve));
  const address = mock.address();
  const child = spawn(process.execPath, ['server.js'], { cwd:path.join(__dirname, '..'),
    env:{ ...process.env, OLLAMA_URL:`http://127.0.0.1:${address.port}/api/chat` }, stdio:['ignore','pipe','pipe'] });
  let errors = '';
  child.stderr.on('data', data => { errors += data; });
  try {
    await new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('Server did not start: ' + errors)), 5000);
      child.once('exit', code => { clearTimeout(timeout); reject(new Error('Server exited: ' + code + ' ' + errors)); });
      child.stdout.on('data', chunk => {
        if (String(chunk).includes('Preview VTuber AI:')) { clearTimeout(timeout); resolve(); }
      });
    });
    for (const [route, type] of [['/','text/html'],['/overlay#tiktok.studio','text/html'],
      ['/senang.webp','image/webp'],['/senang-diam.webp','image/webp'],['/kaget.webp','image/webp'],['/kaget-diam.webp','image/webp']]) {
      const response = await fetch(base + route);
      assert.equal(response.status, 200, route);
      assert.ok(response.headers.get('content-type').includes(type), route);
      assert.ok((await response.arrayBuffer()).byteLength > 100, route);
    }
    const input = { game:'Country Push. Pilih tim Indonesia atau Malaysia.', persona:'Fanny agak jahil dan perhatian.',
      hostName:'Fanny', hostAge:'21', hostBio:'Fanny suka game interaktif.',
      hostSpeech:'Pakai aku-kamu.', hostReactions:'Boleh pura-pura sebal jika diledek.',
      viewer:'Rani', model:'qwen2.5:7b-instruct' };
    const name = await post('/api/reply', { ...input, comment:'nama kamu siapa?' });
    assert.match(name.answer, /Fanny/);
    assert.equal(requests.length, 0, 'Name should not call model');
    const age = await post('/api/reply', { ...input, comment:'umur kamu berapa?' });
    assert.match(age.answer, /21/);
    assert.match(requests.at(-1).messages[0].content, /Umur karakter host adalah 21 tahun/);
    assert.match(requests.at(-1).messages[0].content, /Pakai aku-kamu/);
    assert.match(requests.at(-1).messages[1].content, /nama kamu siapa/);
    const sadness = await post('/api/reply', { ...input, comment:'aku lagi sedih' });
    assert.equal(sadness.mood, 'soft');
    const tease = await post('/api/reply', { ...input, comment:'kamu bot jelek' });
    assert.equal(tease.mood, 'annoyed');
    const identity = await post('/api/reply', { ...input, comment:'kamu bot ya?' });
    assert.match(identity.answer, /AI/);
    const viewerName = await post('/api/reply', { ...input, comment:'sebut nama aku' });
    assert.match(viewerName.answer, /Rani/);
    const offTopic = await post('/api/reply', { ...input, comment:'film apa yang seru?' });
    assert.doesNotMatch(offTopic.answer, /country push|tim indonesia|tim malaysia/i);
    const game = await post('/api/reply', { ...input, comment:'ini game apa?' });
    assert.match(game.answer, /Country Push/);
    const nonLatin = await post('/api/reply', { ...input, comment:'coba jawab pakai huruf lain' });
    assert.ok(!/[\u3400-\u9fff]/.test(nonLatin.answer));
    assert.equal(retryCount, 2);
    assert.equal(replyMood('aku lagi sedih', 'Aku dengerin kamu.'), 'soft');
    assert.equal(replyMood('kamu bot jelek', 'Ih, jangan ngejek gitu.'), 'annoyed');
    assert.equal(normalizeGift({ giftDetails:{ giftType:1, diamondCount:20 }, repeatCount:2 }), null);
    assert.equal(normalizeGift({ giftDetails:{ giftType:1, giftName:'Rose', diamondCount:20 },
      repeatCount:2, repeatEnd:true, user:{ uniqueId:'Rani' } }).totalCoins, 40);
    assert.equal(normalizeLike({ count:50, user:{ uniqueId:'Rani' } }).count, 50);
    checkOverlayMouth();
    const eventStream = await fetch(base + '/api/events');
    assert.equal(eventStream.status, 200);
    const reader = eventStream.body.getReader();
    await reader.read(); // initial ready marker
    await post('/api/avatar', { speaking:true, mood:'annoyed' });
    const eventText = new TextDecoder().decode((await reader.read()).value);
    assert.match(eventText, /"mood":"annoyed"/);
    await reader.cancel();
    await post('/api/memory/clear', {});
    console.log('PASS: assets, profile, memory, context, topic, moods, language retry, gift, like, avatar stream, overlay frames');
  } finally {
    child.kill();
    mock.close();
  }
}
main().catch(error => { console.error(error); process.exitCode = 1; });
