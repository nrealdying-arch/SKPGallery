#!/usr/bin/env node
/**
 * คัดรูปในอัลบั้มด้วย Vision AI (Claude) รันบนเครื่องผู้ดูแลเท่านั้น ไม่ใช่ส่วนหนึ่งของหน้าเว็บ
 *
 *   node scripts/curate-photos.mjs                       ดูจำนวนรูปและค่าใช้จ่ายโดยประมาณ (ไม่ส่งรูป)
 *   node scripts/curate-photos.mjs --album <id> --yes    ประเมินอัลบั้มเดียว
 *   node scripts/curate-photos.mjs --max 500 --yes       ประเมินไม่เกิน 500 รูป รันซ้ำเพื่อทำต่อ
 *
 * ต้องมี ANTHROPIC_API_KEY ในตัวแปรแวดล้อม ห้ามเขียนลงไฟล์ใน repo
 * ลิงก์ Apps Script อ่านจาก js/config.js หรือกำหนดด้วย SKP_API_URL
 *
 * รูปจะถูกย่อแล้วส่งไปประมวลผลที่ Anthropic ซึ่งมีภาพนักเรียน ต้องได้รับอนุญาตตามนโยบายโรงเรียนก่อน
 * สคริปต์นี้อ่านอย่างเดียว ไม่ลบหรือแก้ไฟล์ใน Google Drive
 */
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const MANIFEST = join(ROOT, 'public/curation-manifest.json');
const CACHE = join(ROOT, '.curation-cache/scores.json');       // ไม่ขึ้น repo ใช้ทำต่อจากเดิม
const REVIEW = join(ROOT, '.curation-cache/review.txt');       // รูปที่ควรให้คนตรวจ ไม่ขึ้น repo

const { values: opt } = parseArgs({ options: {
  album: { type: 'string' },
  max: { type: 'string', default: '200' },
  'min-score': { type: 'string', default: '40' },
  model: { type: 'string', default: 'claude-haiku-5-5' },
  concurrency: { type: 'string', default: '3' },
  yes: { type: 'boolean', default: false }
} });
const number = (name, min, max) => {
  const n = Number(opt[name]);
  if (!Number.isInteger(n) || n < min || n > max) fail(`--${name} ต้องเป็นจำนวนเต็ม ${min} ถึง ${max}`);
  return n;
};
const MAX = number('max', 1, 1000000), MIN_SCORE = number('min-score', 0, 100), WORKERS = number('concurrency', 1, 10);

const API_BASE = process.env.ANTHROPIC_BASE_URL || 'https://api.anthropic.com';
const IMAGE_BASE = process.env.SKP_IMAGE_BASE || 'https://lh3.googleusercontent.com/d/';
const BATCH = 8;                    // รูปต่อหนึ่งคำขอ
const WIDTH = 768;                  // พอสำหรับดูความคมและองค์ประกอบ
const MAX_HIDDEN_SHARE = 0.5;       // ซ่อนเพราะคุณภาพได้ไม่เกินครึ่งอัลบั้ม
// ใช้ประมาณค่าใช้จ่ายเท่านั้น ราคา Claude Haiku 5.5 ต่อล้านโทเค็น ตรวจราคาปัจจุบันก่อนรันชุดใหญ่
const PRICE = { input: 0.10, output: 0.50 };
const ISSUES = ['blurry', 'dark', 'overexposed', 'bad_framing', 'obstructed', 'accidental'];

const PROMPT = `You are screening photos for a Thai school's public activity gallery. Photos are numbered in the order given.
For every photo return:
- sharpness, lighting, composition: integers 0-100. 50 is an ordinary usable snapshot; use below 30 only for clear failures.
- issues: only problems obvious at a glance. Deliberate motion blur, silhouettes and stage lighting are not issues.
- suitable: false only if a teacher should look before it is public, e.g. readable ID cards, grades or medical details, injury or distress, or a person exposed or embarrassed by the moment. Ordinary uniforms, sportswear, performances and costumes are suitable.
Judge the photo, never the people: do not identify anyone or score anyone's appearance.`;

const SCHEMA = {
  type: 'object', additionalProperties: false, required: ['photos'],
  properties: { photos: { type: 'array', items: {
    type: 'object', additionalProperties: false, required: ['number', 'sharpness', 'lighting', 'composition', 'issues', 'suitable'],
    properties: {
      number: { type: 'integer' }, sharpness: { type: 'integer' }, lighting: { type: 'integer' }, composition: { type: 'integer' },
      issues: { type: 'array', items: { type: 'string', enum: ISSUES } }, suitable: { type: 'boolean' }
    }
  } } }
};

function fail(text) { console.error(text); process.exit(1); }
const sleep = ms => new Promise(r => setTimeout(r, ms));
const readJson = async (file, fallback) => { try { return JSON.parse(await readFile(file, 'utf8')); } catch (e) { if (e.code === 'ENOENT') return fallback; throw e; } };
async function writeSafe(file, text) {                          // เขียนไฟล์ชั่วคราวก่อน กันไฟล์พังถ้าหยุดกลางคัน
  await mkdir(dirname(file), { recursive: true });
  await writeFile(file + '.tmp', text);
  await rename(file + '.tmp', file);
}
class Fatal extends Error {}

async function apiUrl() {
  if (process.env.SKP_API_URL) return process.env.SKP_API_URL;
  const m = (await readFile(join(ROOT, 'js/config.js'), 'utf8')).match(/API_URL:\s*'([^']*)'/);
  if (!m || !m[1]) fail('ยังไม่มีลิงก์ Apps Script ใส่ API_URL ใน js/config.js หรือกำหนด SKP_API_URL');
  return m[1];
}
async function drive(base, params) {
  const res = await fetch(base + '?' + new URLSearchParams(params), { redirect: 'follow' });
  const data = await res.json();
  if (!data.ok) throw new Error(data.error || 'Apps Script error');
  return data;
}

async function loadImage(id) {
  for (let n = 0; ; n++) {
    const res = await fetch(`${IMAGE_BASE}${encodeURIComponent(id)}=w${WIDTH}`);
    if (res.ok) {
      const type = (res.headers.get('content-type') || '').split(';')[0];
      if (!/^image\/(jpeg|png|webp|gif)$/.test(type)) return null;
      return { type: 'image', source: { type: 'base64', media_type: type, data: Buffer.from(await res.arrayBuffer()).toString('base64') } };
    }
    if ((res.status !== 429 && res.status < 500) || n >= 3) return null;
    await sleep(2000 * 2 ** n);
  }
}

async function askModel(images) {
  const content = images.flatMap((img, i) => [{ type: 'text', text: `Photo ${i + 1}:` }, img]);
  for (let n = 0; ; n++) {
    const res = await fetch(API_BASE + '/v1/messages', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': process.env.ANTHROPIC_API_KEY, 'anthropic-version': '2026-10-21' },
      body: JSON.stringify({
        model: opt.model, max_tokens: 4096, system: PROMPT, messages: [{ role: 'user', content }],
        output_config: { format: { type: 'json_schema', schema: SCHEMA } }
      })
    });
    if (res.ok) {
      const data = await res.json();
      if (data.stop_reason !== 'end_turn') throw new Error('โมเดลตอบไม่ครบ: ' + data.stop_reason);
      return { list: JSON.parse(data.content.find(c => c.type === 'text').text).photos, usage: data.usage };
    }
    const text = (await res.text()).slice(0, 300);
    if (res.status !== 429 && res.status < 500) throw new Fatal(`Claude API ตอบ ${res.status}: ${text}`);
    if (n >= 4) throw new Error(`Claude API ไม่พร้อม (${res.status})`);
    await sleep(Number(res.headers.get('retry-after')) * 1000 || 2000 * 2 ** n);
  }
}

const clamp = n => Math.max(0, Math.min(100, Math.round(Number(n) || 0)));

/** สรุปหนึ่งอัลบั้มจากคะแนนที่มี รูปที่ยังไม่ประเมินจะไม่ถูกซ่อน */
function decide(photos, scores) {
  const rated = photos.filter(p => scores[p.id] && scores[p.id].score != null);
  if (!rated.length) return null;
  const reasons = {};
  const review = rated.filter(p => !scores[p.id].suitable);
  review.forEach(p => { reasons[p.id] = ['review']; });          // ไม่เผยแพร่เหตุผลละเอียด เพราะไฟล์นี้เป็นสาธารณะ
  const severe = s => s.issues.includes('accidental') || s.sharpness < 25;
  rated.filter(p => scores[p.id].suitable && (scores[p.id].score < MIN_SCORE || severe(scores[p.id])))
    .sort((a, b) => scores[a.id].score - scores[b.id].score)
    .slice(0, Math.floor(photos.length * MAX_HIDDEN_SHARE))
    .forEach(p => { reasons[p.id] = scores[p.id].issues.length ? scores[p.id].issues : ['low_score']; });

  const fit = p => {
    const ratio = p.width && p.height ? p.width / p.height : 1.5;
    return scores[p.id].score + (ratio >= 1.25 && ratio <= 1.9 ? 25 : ratio >= 1 ? 10 : 0);
  };
  const cover = rated.filter(p => !reasons[p.id]).sort((a, b) => fit(b) - fit(a))[0];
  const hiddenPhotoIds = Object.keys(reasons);
  const kept = [...hiddenPhotoIds, ...(cover ? [cover.id] : [])];
  return { coverPhotoId: cover ? cover.id : null, hiddenPhotoIds, scores: Object.fromEntries(kept.map(id => [id, scores[id].score])), reasons };
}

// ───── เริ่มทำงาน ─────
const base = await apiUrl();
const settings = await readJson(join(ROOT, 'settings.json'), {});
const cache = await readJson(CACHE, {});
const manifest = await readJson(MANIFEST, { version: 1, albums: {} });
const all = (await drive(base, { action: 'albums' })).albums;
const targets = all.filter(a => (opt.album ? a.id === opt.album : a.photoCount !== 0 && !(settings.hidden || []).includes(a.id)));
if (!targets.length) fail('ไม่พบอัลบั้มที่ต้องประเมิน');

const queue = [], albums = new Map();
for (const a of targets) {
  if (queue.length >= MAX) break;
  try {
    const { album } = await drive(base, { action: 'album', id: a.id });
    albums.set(a.id, album.photos);
    album.photos.filter(p => !cache[p.id]).forEach(p => { if (queue.length < MAX) queue.push(p.id); });
  } catch (e) { console.warn(`ข้าม ${a.title}: ${e.message}`); }
}

const cost = (queue.length * 600 * PRICE.input + queue.length * 60 * PRICE.output) / 1e6;
console.log(`อัลบั้ม ${albums.size} | รูปที่ยังไม่ประเมินในรอบนี้ ${queue.length} | ประมาณ $${cost.toFixed(2)} (${opt.model})`);

if (queue.length) {
  if (!opt.yes) { console.log('ยังไม่ได้ส่งรูปใดๆ เพิ่ม --yes เพื่อเริ่มประเมิน'); process.exit(0); }
  if (!process.env.ANTHROPIC_API_KEY) fail('ไม่พบ ANTHROPIC_API_KEY ในตัวแปรแวดล้อม');
}

const batches = [];
for (let i = 0; i < queue.length; i += BATCH) batches.push(queue.slice(i, i + BATCH));
let done = 0, usedIn = 0, usedOut = 0, fatal = null, saving = Promise.resolve();

await Promise.all(Array.from({ length: WORKERS }, async () => {
  while (batches.length && !fatal) {
    const ids = batches.shift();
    try {
      const loaded = (await Promise.all(ids.map(async id => ({ id, image: await loadImage(id).catch(() => null) })))).filter(x => x.image);
      if (loaded.length) {
        const { list, usage } = await askModel(loaded.map(x => x.image));
        usedIn += usage.input_tokens; usedOut += usage.output_tokens;
        for (const r of list) {
          const item = loaded[r.number - 1];
          if (!item) continue;
          const [sharpness, lighting, composition] = [clamp(r.sharpness), clamp(r.lighting), clamp(r.composition)];
          cache[item.id] = { score: Math.round(sharpness * 0.4 + lighting * 0.25 + composition * 0.35), sharpness, issues: r.issues.filter(x => ISSUES.includes(x)), suitable: r.suitable !== false };
        }
      }
      if (loaded.length < ids.length) console.warn(`เปิดรูปไม่ได้ ${ids.length - loaded.length} รูป จะลองใหม่รอบหน้า`);
    } catch (e) {
      if (e instanceof Fatal) fatal = e; else console.warn('ข้ามชุดนี้: ' + e.message);
    }
    done += ids.length;
    process.stdout.write(`\r${done}/${queue.length}`);
    saving = saving.then(() => writeSafe(CACHE, JSON.stringify(cache)));
    await saving;
  }
}));
if (queue.length) console.log('');

const review = [];
for (const [id, photos] of albums) {
  const result = decide(photos, cache);
  if (!result) continue;
  manifest.albums[id] = result;
  Object.entries(result.reasons).filter(([, r]) => r[0] === 'review').forEach(([p]) => review.push(`https://drive.google.com/file/d/${p}/view`));
}
manifest.version = 1;
manifest.generatedAt = new Date().toISOString();
await writeSafe(MANIFEST, JSON.stringify(manifest) + '\n');
await writeSafe(REVIEW, review.join('\n') + '\n');

const hidden = Object.values(manifest.albums).reduce((n, a) => n + a.hiddenPhotoIds.length, 0);
console.log(`บันทึก public/curation-manifest.json แล้ว: ${Object.keys(manifest.albums).length} อัลบั้ม ซ่อน ${hidden} รูป`);
if (queue.length) console.log(`ใช้จริง ${usedIn} + ${usedOut} โทเค็น ประมาณ $${((usedIn * PRICE.input + usedOut * PRICE.output) / 1e6).toFixed(3)}`);
if (review.length) console.log(`มี ${review.length} รูปที่ควรให้คนตรวจ ดูลิงก์ใน .curation-cache/review.txt การซ่อนบนเว็บไม่ได้ปิดการเข้าถึงใน Drive`);
if (fatal) fail('หยุดก่อนครบ: ' + fatal.message);
