// Local bridge: browser -> Ollama, with optional read-only TikTok LIVE comments.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { spawn } = require('node:child_process');
const { randomUUID } = require('node:crypto');

const HOST = '127.0.0.1';
const PORT = 8787;
const ROOT = __dirname;
const MODEL = 'qwen2.5:7b-instruct';
let busy = false;
let larasBusy = false;
let liveConnection = null;
let liveUsername = '';
const listeners = new Set();
const viewerHistory = new Map();
const recentAnswers = [];

function emit(event) {
  const line = `data: ${JSON.stringify(event)}\n\n`;
  for (const client of listeners) client.write(line);
}

async function readJson(req) {
  let raw = '';
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > 8192) throw new Error('Pesan terlalu panjang.');
  }
  return JSON.parse(raw);
}

function send(res, status, body, type = 'application/json; charset=utf-8') {
  res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  res.end(type.startsWith('application/json') ? JSON.stringify(body) : body);
}

function validSpokenIndonesian(answer) {
  // Never send non-Latin script from the model to speech synthesis during LIVE.
  return Boolean(answer) && answer.length <= 240 &&
    !/[^\p{Script=Latin}\p{Script=Common}\p{Script=Inherited}]/u.test(answer) &&
    !/[\u0000-\u001f]/.test(answer);
}

function isGameComment(comment) {
  return /\b(country push|game|permainan|main apa|cara (ikut|main)|tim|indonesia|malaysia|bus|skor|like|gift|rose|menang|kalah)\b/i.test(comment);
}

function safeViewerName(viewer) {
  return viewer.replace(/[^\p{Script=Latin}\p{Number} ._-]/gu, '').slice(0, 25) || 'kak';
}

function relevantAnswer(answer, gameRelated, idle) {
  return validSpokenIndonesian(answer) &&
    (idle || gameRelated || !/\b(country push|indonesia|malaysia|tim|bus|gift|like|skor)\b/i.test(answer));
}

async function reply(req, res) {
  if (busy) return send(res, 429, { error: 'AI masih menjawab komentar sebelumnya. Tunggu sebentar.' });
  busy = true;
  try {
    const input = await readJson(req);
    const comment = String(input.comment || '').trim().slice(0, 300);
    const viewer = String(input.viewer || 'penonton').trim().slice(0, 40);
    const game = String(input.game || '').trim().slice(0, 800);
    const idle = input.idle === true;
    const gameRelated = idle || isGameComment(comment);
    if (!comment || !game) return send(res, 400, { error: 'Isi komentar dan keterangan game dahulu.' });
    const historyKey = viewer.toLowerCase();
    const earlier = (viewerHistory.get(historyKey) || []).filter(item => Date.now() - item.at < 20 * 60 * 1000);
    const context = earlier.filter(item => gameRelated || !item.gameRelated)
      .map(item => `Penonton: ${item.comment}\nHost: ${item.answer}`).join('\n');
    const system = [
      'Kamu host VTuber perempuan dewasa yang sedang live game, hangat, spontan, sedikit jahil, seperti ngobrol langsung dengan teman.',
      'Komentar TERAKHIR penonton adalah prioritas utama. Jawab maksudnya secara langsung, jangan alihkan ke topik lain.',
      'Tanggapi isi komentar secara spesifik, bukan kalimat template. Boleh bereaksi dulu lalu menjawab. Variasikan panjang dan pembuka kalimat.',
      'Gunakan bahasa Indonesia sehari-hari, satu atau dua kalimat pendek, sekitar 8 sampai 30 kata. Boleh bertanya balik sesekali jika memang nyambung.',
      'Sesekali boleh tertawa kecil dengan kata hehe bila situasinya lucu; jangan memaksa tawa di setiap balasan atau terus mengulang nama penonton.',
      'Tulis hanya ucapan yang akan dibacakan: tanpa emoji, petunjuk panggung, daftar, atau tanda kutip.',
      'Gunakan hanya huruf Latin dan bahasa Indonesia. Jangan sisipkan terjemahan atau aksara bahasa lain.',
      'Pakai nama penonton bila cocok. Jangan menyalin pertanyaan mentah atau mengulang persis jawaban sebelumnya.',
      'Jangan mengulang kata kasar atau informasi pribadi dari komentar.',
      'Jika menyapa tanpa komentar baru, jangan menyebut chat sepi, jangan mengaku ada penonton atau hadiah yang baru masuk.',
      gameRelated
        ? `Jika komentar tentang game, gunakan fakta ini saja dan jangan mengarang mekaniknya: ${game}`
        : 'Ini obrolan santai di luar game. Jawab pertanyaan pribadi secara langsung seperti teman ngobrol; jangan sebut tim, bus, negara, hadiah, atau ajak memilih tim kecuali penonton sendiri menanyakannya.'
    ].join(' ');
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 60000);
    let data;
    try {
      for (let attempt = 0; attempt < 2; attempt++) {
        const response = await fetch('http://127.0.0.1:11434/api/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            model: MODEL,
            stream: false,
            think: false,
            keep_alive: '15m',
            options: { num_ctx: 2048, num_predict: 100, temperature: attempt ? 0.35 : 0.7 },
            messages: [
              { role: 'system', content: system },
              { role: 'user', content: idle
                ? `Buat ucapan pendek untuk menghidupkan LIVE tanpa mengaku menanggapi komentar. Tema: ${comment}\nBeberapa ucapan host terakhir yang tidak boleh diulang: ${recentAnswers.slice(-3).join(' | ')}${attempt ? '\nTulis ulang hanya dalam bahasa Indonesia dengan huruf Latin.' : ''}`
                : `${context ? `Obrolan sebelumnya dengan penonton ini:\n${context}\n` : ''}${gameRelated ? `Beberapa ucapan host terakhir yang tidak boleh diulang: ${recentAnswers.slice(-3).join(' | ')}\n` : ''}Penonton bernama ${viewer} menulis: ${comment}\nBalas komentar terakhir ini secara langsung.${attempt ? ' Jawaban sebelumnya melenceng atau bukan bahasa Indonesia; tulis ulang tanpa mengalihkan ke game.' : ''}` }
            ]
          }),
          signal: controller.signal
        });
        if (!response.ok) throw new Error(`Ollama mengembalikan HTTP ${response.status}.`);
        data = await response.json();
        if (relevantAnswer(String(data.message?.content || '').trim(), gameRelated, idle)) break;
      }
    } finally { clearTimeout(timeout); }
    const candidate = String(data.message?.content || '').trim();
    const answer = relevantAnswer(candidate, gameRelated, idle)
      ? candidate
      : idle ? 'Yuk, ikut main bareng aku dan tulis pilihanmu di chat!'
        : !gameRelated && /ngantuk|tidur/i.test(comment) ? 'Belum nih, masih asyik ngobrol. Kamu sendiri udah ngantuk?'
        : !gameRelated && /nama|panggil/i.test(comment) ? `Aku panggil kamu ${safeViewerName(viewer)} ya?`
        : !gameRelated ? 'Hehe, aku dengerin kok. Cerita lagi dong.'
        : `Hai ${safeViewerName(viewer)}, yuk ikutan seru-seruan di sini!`;
    recentAnswers.push(answer);
    if (recentAnswers.length > 8) recentAnswers.shift();
    if (!idle) {
      viewerHistory.delete(historyKey);
      viewerHistory.set(historyKey, [...earlier.slice(-2), { comment, answer, gameRelated, at: Date.now() }]);
      if (viewerHistory.size > 50) viewerHistory.delete(viewerHistory.keys().next().value);
    }
    send(res, 200, { answer, seconds: Math.round((data.total_duration || 0) / 1e8) / 10 });
  } catch (err) {
    const message = err.cause?.code === 'ECONNREFUSED'
      ? 'Ollama belum berjalan. Buka Ollama lalu coba lagi.'
      : err.name === 'AbortError' ? 'Jawaban AI melewati 60 detik.' : err.message;
    send(res, 500, { error: message });
  } finally { busy = false; }
}

// The desktop binary also supports a headless command. Keep the reference
// recording on the user's computer; only a short generated WAV reaches Chrome.
async function synthesizeLaras(req, res) {
  if (larasBusy) return send(res, 429, { error: 'Laras masih membuat suara sebelumnya.' });
  larasBusy = true;
  let output;
  try {
    const input = await readJson(req);
    const text = String(input.text || '').trim();
    const executable = String(input.executable || '').trim();
    const reference = String(input.reference || '').trim();
    const models = String(input.models || '').trim();
    if (!text || text.length > 500 || /[\u0000-\u001f]/.test(text)) throw new Error('Teks suara tidak valid.');
    if (!path.win32.isAbsolute(executable) || path.win32.basename(executable).toLowerCase() !== 'laras-desktop.exe' || !fs.existsSync(executable)) {
      throw new Error('Pilih laras-desktop.exe dari folder Laras yang sudah diekstrak.');
    }
    if (!path.win32.isAbsolute(reference) || !/\.(wav|mp3|m4a)$/i.test(reference) || !fs.existsSync(reference)) {
      throw new Error('Pilih file rekaman referensi WAV/MP3/M4A yang ada di laptop.');
    }
    if (models && (!path.win32.isAbsolute(models) || !fs.existsSync(path.win32.join(models, 'config.json')))) {
      throw new Error('Folder model harus berisi config.json.');
    }
    output = path.join(os.tmpdir(), `vtuber-laras-${randomUUID()}.wav`);
    const args = ['--sintesis', text, '--keluar', output, '--suara', reference];
    if (models) args.push('--models', models);
    await new Promise((resolve, reject) => {
      const child = spawn(executable, args, { windowsHide: true, cwd: path.win32.dirname(executable), stdio: ['ignore', 'ignore', 'pipe'] });
      let errorText = '';
      const timer = setTimeout(() => { child.kill(); reject(new Error('Laras melewati 90 detik. Coba lagi dengan teks pendek.')); }, 90000);
      child.stderr.on('data', chunk => { errorText = (errorText + chunk.toString()).slice(-1200); });
      child.on('error', err => { clearTimeout(timer); reject(err); });
      child.on('close', code => {
        clearTimeout(timer);
        if (code === 0) resolve();
        else reject(new Error(`Laras gagal (${code}). ${errorText.trim()}`));
      });
    });
    const sound = await fs.promises.readFile(output);
    if (!sound.length || sound.length > 15 * 1024 * 1024) throw new Error('Hasil suara Laras kosong atau terlalu besar.');
    send(res, 200, sound, 'audio/wav');
  } catch (err) {
    console.error('Laras:', err.message);
    send(res, 500, { error: err.message });
  } finally {
    if (output) await fs.promises.unlink(output).catch(() => {});
    larasBusy = false;
  }
}

async function connectLive(req, res) {
  try {
    const input = await readJson(req);
    const username = String(input.username || '').trim().replace(/^@/, '');
    if (!/^[A-Za-z0-9._]{2,30}$/.test(username)) return send(res, 400, { error: 'Masukkan username TikTok tanpa @.' });
    if (liveConnection) await liveConnection.disconnect();
    liveConnection = null;
    liveUsername = '';
    let sdk;
    try { sdk = await import('tiktok-live-connector'); }
    catch { return send(res, 500, { error: 'Konektor belum terpasang. Jalankan setup.bat sekali dahulu.' }); }
    const { TikTokLiveConnection } = sdk;
    const connection = new TikTokLiveConnection(username, { processInitialData: false });
    liveConnection = connection;
    let chatCount = 0;
    let websocketMessages = 0;
    connection.on('websocketConnected', () => {
      console.log('TikTok: sambungan WebSocket terbuka.');
    });
    connection.on('websocketData', () => {
      websocketMessages++;
      if (websocketMessages === 1) console.log('TikTok: data WebSocket pertama diterima.');
    });
    connection.on('chat', data => {
      if (liveConnection !== connection) return;
      chatCount++;
      console.log(`TikTok: event chat diterima (${chatCount}).`);
      const viewer = String(data.user?.uniqueId || data.user?.nickname || 'penonton').slice(0, 40);
      // TikTok payloads may provide chat text as `content` instead of `comment`.
      const text = (typeof data.comment === 'string' && data.comment)
        || (typeof data.content === 'string' && data.content)
        || '';
      const comment = text.slice(0, 300);
      if (comment) emit({ type: 'chat', viewer, comment });
      else console.log('TikTok: event chat kosong; kolom tersedia:', Object.keys(data || {}).join(', '));
    });
    connection.on('disconnected', () => {
      if (liveConnection === connection) {
        liveConnection = null;
        liveUsername = '';
        console.log('TikTok: sambungan terputus.');
        emit({ type: 'status', message: 'Koneksi TikTok terputus. Klik Hubungkan lagi.' });
      }
    });
    connection.on('error', err => {
      console.error('TikTok:', err?.message || err);
      if (liveConnection === connection) emit({ type: 'status', message: `Konektor TikTok melaporkan masalah: ${err?.message || 'lihat jendela server'}` });
    });
    const state = await connection.connect();
    console.log(`TikTok: terhubung ke room ${state?.roomId || '(ID tidak tersedia)'}. Menunggu event chat.`);
    liveUsername = username;
    emit({ type: 'status', message: `Terhubung ke LIVE @${username}.` });
    send(res, 200, { message: `Terhubung ke LIVE @${username}.` });
  } catch (err) {
    if (liveConnection) { try { await liveConnection.disconnect(); } catch {} }
    liveConnection = null;
    liveUsername = '';
    send(res, 500, { error: `Belum bisa terhubung: ${err.message}. Pastikan akun sedang LIVE.` });
  }
}

async function disconnectLive(res) {
  try { if (liveConnection) await liveConnection.disconnect(); }
  catch (err) { console.error('Disconnect:', err?.message || err); }
  liveConnection = null;
  liveUsername = '';
  emit({ type: 'status', message: 'Koneksi TikTok dihentikan.' });
  send(res, 200, { message: 'Koneksi TikTok dihentikan.' });
}

const unknownUrls = new Set();
http.createServer((req, res) => {
  // LIVE Studio can append a query string or encode its #tiktok.studio marker
  // as part of the request path. Route by normalized pathname instead.
  let pathname;
  try {
    pathname = decodeURIComponent(new URL(req.url, `http://${HOST}:${PORT}`).pathname)
      .split('#')[0].replace(/\/+$/, '') || '/';
    if (pathname.startsWith('/overlay')) pathname = '/overlay';
  } catch { return send(res, 400, { error: 'URL tidak valid.' }); }
  if (pathname === '/api/reply' && req.method === 'POST') return void reply(req, res);
  if (pathname === '/api/laras' && req.method === 'POST') return void synthesizeLaras(req, res);
  if (pathname === '/api/live/connect' && req.method === 'POST') return void connectLive(req, res);
  if (pathname === '/api/live/disconnect' && req.method === 'POST') return void disconnectLive(res);
  if (pathname === '/api/live/status' && req.method === 'GET') return send(res, 200, { username: liveUsername });
  if (pathname === '/api/avatar' && req.method === 'POST') {
    return void readJson(req).then(data => {
      emit({ type: 'avatar', speaking: data.speaking === true });
      send(res, 200, { ok: true });
    }).catch(err => send(res, 400, { error: err.message }));
  }
  if (pathname === '/api/events' && req.method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
    res.write(': ready\n\n');
    listeners.add(res);
    const keepAlive = setInterval(() => res.write(': heartbeat\n\n'), 20000);
    req.on('close', () => { clearInterval(keepAlive); listeners.delete(res); });
    return;
  }
  const names = { '/': ['index.html', 'text/html; charset=utf-8'], '/overlay': ['overlay.html', 'text/html; charset=utf-8'], '/diam.png': ['diam.png', 'image/png'], '/bicara.png': ['bicara.png', 'image/png'] };
  const item = names[pathname];
  if (!item || req.method !== 'GET') {
    if (!unknownUrls.has(req.url) && unknownUrls.size < 10 && pathname !== '/favicon.ico') {
      unknownUrls.add(req.url);
      console.log('Alamat tidak dikenal dari LIVE Studio:', req.url);
    }
    return send(res, 404, { error: 'Tidak ditemukan.' });
  }
  fs.readFile(path.join(ROOT, item[0]), (err, contents) => {
    if (err) return send(res, 404, { error: `${item[0]} tidak ditemukan di folder ini.` });
    send(res, 200, contents, item[1]);
  });
}).listen(PORT, HOST, () => {
  console.log(`Preview VTuber AI: http://${HOST}:${PORT}`);
  console.log('Biarkan jendela ini terbuka. Tekan Ctrl+C untuk berhenti.');
});
