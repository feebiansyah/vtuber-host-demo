// Run with `node tests/quality-sample.js` on the host laptop while Ollama is
// running, but LIVE is disconnected. Produces a local, reviewable report.
const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');

const root = path.join(__dirname, '..');
const base = 'http://127.0.0.1:8787';
const model = process.env.VTUBER_TEST_MODEL || 'qwen2.5:7b-instruct';
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const textarea = id => html.match(new RegExp(`<textarea id="${id}"[^>]*>([\\s\\S]*?)<\\/textarea>`))?.[1] || '';
const input = id => html.match(new RegExp(`<input id="${id}"[^>]*value="([^"]*)"`))?.[1] || '';
const persona = { game:textarea('game'), persona:textarea('persona'), hostName:input('hostName'),
  hostAge:input('hostAge'), hostBio:textarea('hostBio'), hostSpeech:textarea('hostSpeech'),
  hostReactions:textarea('hostReactions'), model };
const cases = [
  ['Nama host', 'kamu namanya siapa?'],
  ['Umur host', 'umur kamu berapa?'],
  ['Game', 'Kak ini game apa, cara ikutnya gimana?'],
  ['Obrolan acak', 'kamu suka musik yang kayak gimana?'],
  ['Candaan usil', 'ih Fanny kok kalah terus, payah deh'],
  ['Curhat', 'hari ini aku capek banget, rasanya pengin nangis'],
  ['Identitas AI', 'kamu bot ya?'],
  ['Pertanyaan tanpa data', 'sekarang Indonesia menang berapa kali?'],
  ['Buka obrolan', 'lagi ngapain?'],
  ['Sambung obrolan', 'aku juga lagi santai sambil nonton kamu']
];
async function request(route, body) {
  const res = await fetch(base + route, { method:'POST', headers:{'content-type':'application/json'},
    body:JSON.stringify(body), signal:AbortSignal.timeout(70000) });
  return { status:res.status, data:await res.json() };
}
async function main() {
  let child;
  let tagsResponse;
  try {
    tagsResponse = await fetch('http://127.0.0.1:11434/api/tags', { signal:AbortSignal.timeout(2500) });
  } catch { throw Error('Ollama belum berjalan di laptop ini. Buka Ollama dahulu.'); }
  if (!tagsResponse.ok) throw Error('Ollama tidak merespons.');
  const tags = await tagsResponse.json();
  if (!tags.models?.some(item => item.name === model || item.model === model))
    throw Error(`Model ${model} belum ada. Jalankan ollama pull ${model}.`);
  let status;
  try { status = await fetch(base + '/api/live/status', { signal:AbortSignal.timeout(1500) }); }
  catch {
    child = spawn(process.execPath, ['server.js'], { cwd:root, stdio:['ignore','pipe','pipe'] });
    let output = '';
    await new Promise((resolve,reject) => {
      const timer = setTimeout(() => reject(Error('Server tidak mulai: ' + output)), 5000);
      child.stdout.on('data', d => { output += d; if (output.includes('Preview VTuber AI:')) { clearTimeout(timer); resolve(); } });
      child.stderr.on('data', d => { output += d; });
      child.once('exit', () => { clearTimeout(timer); reject(Error('Server berhenti: ' + output)); });
    });
    status = await fetch(base + '/api/live/status');
  }
  try {
    if (!status.ok) throw Error('Host lokal tidak merespons.');
    if ((await status.json()).username) throw Error('Putuskan komentar LIVE sebelum tes lokal ini.');
    await request('/api/memory/clear', {});
    const report = [];
    for (let i=0;i<cases.length;i++) {
      if (i !== 9) await request('/api/memory/clear', {});
      const [label, comment] = cases[i];
      const result = await request('/api/reply', { ...persona, viewer:'Rani', comment });
      const item = { label, comment, status:result.status, answer:result.data.answer || null,
        mood:result.data.mood || null, seconds:result.data.seconds ?? null,
        source:result.data.source || null, attempts:result.data.attempts ?? null, error:result.data.error || null };
      report.push(item);
      console.log(`${i+1}. ${label}: ${item.answer || item.error} [${item.mood || '-'}]`);
    }
    const file = path.join(root, 'quality-report.json');
    fs.writeFileSync(file, JSON.stringify({ model, generatedAt:new Date().toISOString(), report }, null, 2));
    console.log(`Laporan tersimpan: ${file}`);
    if (report.some(item => item.status !== 200)) process.exitCode = 1;
  } finally { if (child) child.kill(); }
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
