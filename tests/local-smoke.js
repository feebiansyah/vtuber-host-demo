// Run with `node tests/local-smoke.js`. No LIVE connection or Ollama model needed.
const assert = require('node:assert/strict');
const http = require('node:http');
const { spawn } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');
const vm = require('node:vm');
const { replyMood } = require('../reply-mood');
const { normalizeGift, normalizeLike } = require('../gift-event');
const { normalizeJoin } = require('../live-member');

const base = 'http://127.0.0.1:8787';
const requests = [];
let retryCount = 0;
const attempts = new Map();
const mock = http.createServer(async (req, res) => {
  let raw = '';
  for await (const chunk of req) raw += chunk;
  const data = JSON.parse(raw);
  requests.push(data);
  const question = data.messages[1].content;
  const latest = question.match(/Penonton bernama [^\n]+ menulis: ([^\n]+)/)?.[1] || question;
  const attemptKey = latest.includes('Tema usulan: Uji suasana sepi') ? 'idle-sepi' : latest;
  const attempt = (attempts.get(attemptKey) || 0) + 1;
  attempts.set(attemptKey, attempt);
  const content = latest.includes('huruf lain')
    ? ++retryCount === 1 ? '你好' : 'Ih, itu bukan bahasa Indonesia. Coba lagi ya.'
    : latest.includes('Tema usulan: Uji suasana sepi') ? attempt === 1
      ? 'Makasih gift barusan, Rani! Ayo tim Indonesia semangat!'
      : 'Chat lagi adem nih, kalian lagi dukung tim Indonesia atau Malaysia?'
    : latest.includes('capek banget') ? attempt === 1
      ? 'Rani, udah capek ya? Aku ngerti, tadi game juga seru-seru gitu kan. Aih, rasanya aku juga pengin nangis sama kamu.'
      : 'Duh, berat ya. Istirahat sebentar nggak apa-apa, aku temenin ngobrol.'
    : latest.includes('Fanny kok kalah') ? attempt === 1
      ? 'Ih Rani, jangan ngeledek dulu, aku lagi nyari cara buat comeback nih. Kamu udah coba bantu-bantu ngambil point?'
      : 'Ih, jangan ngeledek dulu, aku masih bisa comeback kok.'
    : latest.includes('hari ini sedih banget') ? attempt === 1
      ? 'Hari ini udah nggak enak ya, Rani? Istirahat sebentar aja, kita obrolin hal lain dulu biar moodnya baik lagi.'
      : 'Duh, kedengarannya berat ya. Kalau mau cerita, aku dengerin.'
    : latest.includes('aku juga udah santai') ? attempt === 1
      ? 'Aku juga udah santainya, Rani. Sambil nonton biasanya kamu ngemil apa?'
      : 'Asik, temenin aku di sini ya. Sambil nonton biasanya kamu ngemil apa?'
    : latest.includes('lagi ngapain') ? attempt === 1
      ? 'Hai Rani, lagi nih santai sambil ngobrol sama kalian di live. Kamu sih?'
      : 'Lagi nemenin kamu di sini. Eh, hari kamu gimana?'
    : latest.includes('santai sambil nonton') ? attempt === 1
      ? 'Oh senang banget, Rani! Aku baru nyedot mie instan, enak gitu loh. Serius? Kamu juga lagi santai aja ya?'
      : 'Lagi nih Rani, sama kamu di sini. Kamu lagi ngapain?'
    : latest.includes('suka musik') ? attempt === 1
      ? 'Aku suka banget sama musik yang nggak bikin ngegas aja, tapi udah bikin mood aku semangat di game. Kamu suka jenis musik apa, Rani?'
      : 'Aku suka musik pop yang bikin semangat. Kamu lagi sering dengerin apa?'
    : latest.includes('lagi sedih') ? 'Duh, berat ya. Aku dengerin kamu kok.'
    : latest.includes('bot jelek') ? 'Ih, jangan ngejek gitu dong, aku bisa ngambek.'
    : latest.includes('bot ya?') ? 'Iya, aku VTuber AI. Tapi ngobrol sama kamu tetap seru kok.'
    : latest.includes('kenapa bisa hujan') ? attempt === 1
      ? 'Hujan karena awan membawa air, udah biasa aja, nggak usah mikirinnya terus.'
      : 'Air menguap, membentuk awan, lalu turun lagi sebagai hujan saat tetesnya cukup berat.'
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
    assert.equal(requests.length, 0, 'Known age should be answered immediately');
    const sadness = await post('/api/reply', { ...input, comment:'aku lagi sedih' });
    assert.equal(sadness.mood, 'soft');
    assert.match(requests.at(-1).messages[0].content, /Pakai aku-kamu/);
    const curhat = await post('/api/reply', { ...input, comment:'hari ini aku capek banget, rasanya pengin nangis' });
    assert.equal(curhat.mood, 'soft');
    assert.doesNotMatch(curhat.answer, /game|aku juga pengin nangis/i);
    assert.equal(attempts.get('hari ini aku capek banget, rasanya pengin nangis'), 2);
    const sadRedirect = await post('/api/reply', { ...input, comment:'hari ini sedih banget' });
    assert.equal(sadRedirect.mood, 'soft');
    assert.doesNotMatch(sadRedirect.answer, /obrolin hal lain|moodnya baik/i);
    assert.equal(sadRedirect.attempts, 2);
    const tease = await post('/api/reply', { ...input, comment:'kamu bot jelek' });
    assert.equal(tease.mood, 'annoyed');
    const gameTease = await post('/api/reply', { ...input, comment:'ih Fanny kok kalah terus, payah deh' });
    assert.match(gameTease.answer, /aku/);
    assert.equal(attempts.get('ih Fanny kok kalah terus, payah deh'), 2);
    assert.doesNotMatch(gameTease.answer, /\bpoint\b/i);
    const identity = await post('/api/reply', { ...input, comment:'kamu bot ya?' });
    assert.match(identity.answer, /AI/);
    const viewerName = await post('/api/reply', { ...input, comment:'sebut nama aku' });
    assert.match(viewerName.answer, /Rani/);
    const offTopic = await post('/api/reply', { ...input, comment:'film apa yang seru?' });
    assert.doesNotMatch(offTopic.answer, /country push|tim indonesia|tim malaysia/i);
    const music = await post('/api/reply', { ...input, comment:'kamu suka musik yang kayak gimana?' });
    assert.doesNotMatch(music.answer, /\bgame\b/i);
    assert.match(music.answer, /musik|pop/i);
    assert.equal(music.attempts, 2);
    const game = await post('/api/reply', { ...input, comment:'ini game apa?' });
    assert.match(game.answer, /Country Push/);
    assert.match(game.answer, /ketik Indonesia atau Malaysia/i);
    const stoppedCar = await post('/api/reply', { ...input, viewer:'Abdurohman', comment:'kok mobilnya nga gerak' });
    assert.match(stoppedCar.answer, /Indonesia atau Malaysia/i);
    assert.doesNotMatch(stoppedCar.answer, /dijepit|pasti bisa bergerak/i);
    assert.equal(stoppedCar.source, 'direct');
    assert.equal(attempts.has('kok mobilnya nga gerak'), false, 'Known game question should not be sent to the model');
    const newcomer = await post('/api/reply', { ...input, comment:'aku baru join, di sini lagi ngapain?' });
    assert.match(newcomer.answer, /Country Push.*Indonesia atau Malaysia/i);
    const teamEffect = await post('/api/reply', { ...input, comment:'kalau aku ketik malaysia, apa yang terjadi?' });
    assert.match(teamEffect.answer, /memilih tim Malaysia/);
    assert.doesNotMatch(teamEffect.answer, /meter|skor.*naik/i);
    const losing = await post('/api/reply', { ...input, comment:'kenapa Indonesia kalah?' });
    assert.match(losing.answer, /belum tahu penyebab/i);
    const teamSupport = await post('/api/reply', { ...input, comment:'aku tim Malaysia, jangan marah ya' });
    assert.match(teamSupport.answer, /dukung Malaysia/i);
    assert.equal(teamSupport.source, 'direct');
    const leaving = await post('/api/reply', { ...input, comment:'aku capek, mau tidur dulu' });
    assert.match(leaving.answer, /Istirahat.*Rani/i);
    assert.doesNotMatch(leaving.answer, /belum.*ngantuk/i);
    const time = await post('/api/reply', { ...input, comment:'jam berapa sekarang?' });
    assert.match(time.answer, /pukul \d\d[.:]\d\d WIB/);
    assert.equal(time.source, 'direct');
    const screenUnknown = await post('/api/reply', { ...input, comment:'apa kamu bisa lihat layar game?' });
    assert.match(screenUnknown.answer, /belum ada data layar/i);
    const screenKnown = await post('/api/reply', { ...input, comment:'apa kamu bisa lihat layar game?',
      scores:{ indonesia:1, malaysia:0, at:Date.now() } });
    assert.match(screenKnown.answer, /sebagian indikator/i);
    const color = await post('/api/reply', { ...input, comment:'warna kesukaanmu apa?' });
    assert.match(color.answer, /ungu/i);
    assert.equal(color.source, 'direct');
    const rain = await post('/api/reply', { ...input, comment:'kenapa bisa hujan?' });
    assert.match(rain.answer, /Air menguap/i);
    assert.equal(rain.attempts, 2);
    assert.match(requests.at(-1).messages[0].content, /Air menguap, berkumpul jadi awan/,
      'Fanny playbook example should be present for a matching question');
    const feedback = await post('/api/reply', { ...input, comment:'Jawaban kamu tadi nggak nyambung.' });
    assert.match(feedback.answer, /yang tadi meleset/i);
    assert.equal(feedback.source, 'direct');
    const teasing = await post('/api/reply', { ...input, comment:'Gombalin aku dong.' });
    assert.match(teasing.answer, /salting/i);
    assert.equal(teasing.source, 'direct');
    const idle = await post('/api/reply', { ...input, viewer:'penonton', comment:'Uji suasana sepi', idle:true });
    assert.doesNotMatch(idle.answer, /makasih gift|barusan/i);
    assert.equal(idle.attempts, 2);
    const score = await post('/api/reply', { ...input, comment:'sekarang Indonesia menang berapa kali?' });
    assert.match(score.answer, /belum kebaca/i);
    const leaderUnknown = await post('/api/reply', { ...input, comment:'tim mana unggul sekarang?' });
    assert.match(leaderUnknown.answer, /belum bisa memastikan/i);
    assert.equal(leaderUnknown.source, 'direct');
    const leaderKnown = await post('/api/reply', { ...input, comment:'tim mana unggul sekarang?',
      scene:{ leader:'malaysia', at:Date.now() } });
    assert.match(leaderKnown.answer, /Malaysia lagi unggul/i);
    assert.match(leaderKnown.answer, /belum berarti menang ronde/i);
    const distance = await post('/api/reply', { ...input, comment:'berapa meter lagi finish?' });
    assert.match(distance.answer, /belum terbaca/i);
    const sender = await post('/api/reply', { ...input, comment:'siapa yang baru gift?' });
    assert.match(sender.answer, /belum melihat info gift/i);
    assert.equal(sender.source, 'direct');
    const recentGift = await post('/api/reply', { ...input, comment:'gift apa yang barusan masuk?' });
    assert.match(recentGift.answer, /belum melihat info gift/i);
    const recentFollow = await post('/api/reply', { ...input, comment:'siapa yang baru follow?' });
    assert.match(recentFollow.answer, /belum melihat nama/i);
    const recentJoin = await post('/api/reply', { ...input, comment:'siapa yang baru join?' });
    assert.match(recentJoin.answer, /belum melihat nama/i);
    const viewers = await post('/api/reply', { ...input, comment:'berapa penonton sekarang?' });
    assert.match(viewers.answer, /belum terbaca/i);
    const knownScore = await post('/api/reply', { ...input, comment:'sekarang Indonesia menang berapa kali?',
      scores:{ indonesia:2, malaysia:1, at:Date.now() } });
    assert.match(knownScore.answer, /Indonesia 2, Malaysia 1/);
    const snapshot = await post('/api/reply', { ...input, idle:true,
      comment:'Data HUD yang baru terverifikasi: Wins Indonesia 2, Malaysia 1; mobil pendorong Indonesia 4, Malaysia 0.',
      scores:{ indonesia:2, malaysia:1, at:Date.now() },
      scene:{ carsIndonesia:4, carsMalaysia:0, leader:'indonesia', at:Date.now() } });
    assert.equal(snapshot.source, 'direct');
    assert.match(snapshot.answer, /Wins Indonesia 2, Malaysia 1.*mobil pendorong 4 lawan 0.*indonesia lagi unggul/i);
    const carHighlight = await post('/api/reply', { ...input, idle:true, event:true,
      comment:'Mobil pendorong Indonesia 3 menjadi 4; Malaysia 0 menjadi 0. Jangan mengarang penyebabnya.',
      scene:{ carsIndonesia:4, carsMalaysia:0, leader:'indonesia', at:Date.now() } });
    assert.equal(carHighlight.source, 'direct');
    assert.match(carHighlight.answer, /Indonesia 4, Malaysia 0/);
    const casual = await post('/api/reply', { ...input, comment:'lagi ngapain?' });
    assert.doesNotMatch(casual.answer, /lagi nih|kamu sih\?/i);
    const followup = await post('/api/reply', { ...input, comment:'aku juga lagi santai sambil nonton kamu' });
    assert.doesNotMatch(followup.answer, /mie instan|aku baru|kamu lagi ngapain/i);
    assert.equal(followup.source, 'fallback');
    const awkwardFollowup = await post('/api/reply', { ...input, comment:'aku juga udah santai di sini' });
    assert.doesNotMatch(awkwardFollowup.answer, /udah santainya/i);
    assert.equal(awkwardFollowup.attempts, 2);
    assert.equal(replyMood('lagi ngapain?', 'Serius? Kamu lagi santai?'), 'normal');
    const nonLatin = await post('/api/reply', { ...input, comment:'coba jawab pakai huruf lain' });
    assert.ok(!/[\u3400-\u9fff]/.test(nonLatin.answer));
    assert.equal(retryCount, 2);
    assert.equal(replyMood('aku lagi sedih', 'Aku dengerin kamu.'), 'soft');
    assert.equal(replyMood('kamu bot jelek', 'Ih, jangan ngejek gitu.'), 'annoyed');
    assert.equal(normalizeGift({ giftDetails:{ giftType:1, diamondCount:20 }, repeatCount:2 }), null);
    assert.equal(normalizeGift({ giftDetails:{ giftType:1, giftName:'Rose', diamondCount:20 },
      repeatCount:2, repeatEnd:true, user:{ uniqueId:'Rani' } }).totalCoins, 40);
    assert.equal(normalizeLike({ count:50, user:{ uniqueId:'Rani' } }).count, 50);
    assert.deepEqual(normalizeJoin({ user:{ id:'123', displayId:'rani123', nickname:'Rani' } }), { id:'123', viewer:'Rani' });
    assert.deepEqual(normalizeJoin({ uniqueId:'rani123', nickname:'Rani' }), { id:'rani123', viewer:'Rani' });
    assert.equal(normalizeJoin({ user:{} }), null);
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
