#!/usr/bin/env node
/**
 * คัดรูปให้เหลือ 20 ถึง 50 รูปต่ออัลบั้ม รันบนเครื่องผู้ดูแลเท่านั้น ไม่ใช่ส่วนหนึ่งของหน้าเว็บ
 *
 *   node scripts/curate-photos.mjs                        dry-run: ดูจำนวนรูปและค่าใช้จ่ายโดยประมาณ ไม่ดาวน์โหลดรูป
 *   node scripts/curate-photos.mjs --local                คัดด้วยเกณฑ์ในเครื่อง (เบลอ มืด สว่างเกิน) ฟรี ไม่ส่งรูปให้ AI
 *   node scripts/curate-photos.mjs --ai --school-permission   คัดในเครื่องก่อน แล้วส่งเฉพาะรูปที่ผ่านให้ AI
 *
 * เลือกเป็นชุด:  --album id1,id2   --category sport   --search "กีฬาสี"   --albums 5   --max 500
 *
 * ประเมินเฉพาะตัวแทนช่วงละ 4 รูป (--candidates) ไม่ใช่ทุกรูป เพื่อลดเวลาและค่าใช้จ่าย
 *
 * โหมด --ai ต้องมี ANTHROPIC_API_KEY ในตัวแปรแวดล้อม ห้ามเขียนลงไฟล์ใน repo
 * ลิงก์ Apps Script อ่านจาก settings.json, js/config.js หรือ SKP_API_URL
 *
 * !!! โหมด --ai ส่งภาพนักเรียน (ผู้เยาว์) ไปประมวลผลภายนอกที่ Anthropic
 *     ต้องได้รับอนุญาตจากโรงเรียนและเป็นไปตามกฎหมายคุ้มครองข้อมูลส่วนบุคคล (PDPA) ก่อน
 * สคริปต์นี้อ่านอย่างเดียว ไม่ลบหรือแก้ไฟล์ใน Google Drive
 */
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import jpeg from 'jpeg-js';
import '../js/select.js';                                       // กติกา 20 ถึง 50 รูป ใช้ร่วมกับหน้าเว็บ

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const DETAILS = join(ROOT, 'public/curation');
const MANIFEST = join(ROOT, 'public/curation-manifest.json');
const CACHE = join(ROOT, '.curation-cache/scores.json');       // ไม่ขึ้น repo ใช้ทำต่อจากเดิม
const REVIEW = join(ROOT, '.curation-cache/review.txt');       // รูปที่ควรให้คนตรวจ ไม่ขึ้น repo

const { values: opt } = parseArgs({ options: {
  album: { type: 'string' },
  category: { type: 'string' },
  search: { type: 'string' },
  albums: { type: 'string', default: '1000' },
  max: { type: 'string', default: '200' },
  candidates: { type: 'string', default: '4' },
  'min-score': { type: 'string', default: '40' },
  model: { type: 'string', default: 'claude-haiku-5-5' },
  concurrency: { type: 'string', default: '3' },
  'dry-run': { type: 'boolean', default: false },
  local: { type: 'boolean', default: false },
  ai: { type: 'boolean', default: false },
  'school-permission': { type: 'boolean', default: false }
} });
const number = (name, min, max) => {
  const n = Number(opt[name]);
  if (!Number.isInteger(n) || n < min || n > max) fail(`--${name} ต้องเป็นจำนวนเต็ม ${min} ถึง ${max}`);
  return n;
};
const MODE = opt['dry-run'] ? 'dry' : opt.ai ? 'ai' : opt.local ? 'local' : 'dry';
const MAX = number('max', 1, 1000000), ALBUM_LIMIT = number('albums', 1, 100000), CANDIDATES = number('candidates', 1, 50), MIN_SCORE = number('min-score', 0, 100), WORKERS = number('concurrency', 1, 10);

const API_BASE = process.env.ANTHROPIC_BASE_URL || 'https://api.anthropic.com';
const IMAGE_BASE = process.env.SKP_IMAGE_BASE || 'https://lh3.googleusercontent.com/d/';
// เกณฑ์ในเครื่องที่ความกว้าง 512 px วัดจากรูปจริงของโรงเรียน 54 รูป: รูปคมได้ 772 ขึ้นไป พอทำให้เบลอ 1 px เหลือไม่เกิน 281
// ตั้งไว้ต่ำเพื่อให้ตัดเฉพาะรูปที่เสียชัดเจน งานกลางคืนที่ถ่ายดีมีความสว่างเฉลี่ยราว 22
const LOCAL = { width: 512, minSharp: 150, minMean: 12, maxMean: 238, maxClip: 0.65 };
const BATCH = 8;                    // รูปต่อหนึ่งคำขอ
const WIDTH = 768;                  // พอสำหรับดูความคมและองค์ประกอบ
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
  const published = await readJson(join(ROOT, 'settings.json'), {});
  if (published.apiUrl) return published.apiUrl;
  const m = (await readFile(join(ROOT, 'js/config.js'), 'utf8')).match(/API_URL:\s*'([^']*)'/);
  if (!m || !m[1]) fail('ยังไม่มีลิงก์ Apps Script ใส่ API_URL ใน js/config.js หรือกำหนด SKP_API_URL');
  return m[1];
}
/** ขอทุกหน้าของ albums หรือ album */
async function driveAll(base, params, pick) {
  const items = [];
  for (let offset = 0; offset != null;) {
    const d = await drive(base, { ...params, offset });
    items.push(...pick(d));
    const next = d.page ? d.page.nextOffset : null;
    if (next != null && next <= offset) throw new Error('nextOffset ไม่ถูกต้อง');
    offset = next;
  }
  return items;
}
async function drive(base, params) {
  const res = await fetch(base + '?' + new URLSearchParams(params), { redirect: 'follow' });
  const data = await res.json();
  if (!data.ok) throw new Error(data.error || 'Apps Script error');
  return data;
}

async function download(id, width) {
  for (let n = 0; ; n++) {
    const res = await fetch(`${IMAGE_BASE}${encodeURIComponent(id)}=w${width}`);
    if (res.ok) {
      const type = (res.headers.get('content-type') || '').split(';')[0];
      if (!/^image\/(jpeg|png|webp|gif)$/.test(type)) return null;
      return { type, data: Buffer.from(await res.arrayBuffer()) };
    }
    if ((res.status !== 429 && res.status < 500) || n >= 3) return null;
    await sleep(2000 * 2 ** n);
  }
}

/** ความคม = ความแปรปรวนของ Laplacian เฉลี่ย 3 ช่องที่คมที่สุดจาก 16 ช่อง รูปหน้าชัดหลังเบลอจึงไม่ถูกตัด */
function measure({ type, data }) {
  if (type !== 'image/jpeg') return null;
  const { width: w, height: h, data: d } = jpeg.decode(data, { useTArray: true, maxMemoryUsageInMB: 256 });
  const g = new Float32Array(w * h);
  let sum = 0, clipped = 0;
  for (let i = 0; i < g.length; i++) {
    g[i] = 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2];
    sum += g[i];
    if (g[i] > 250) clipped++;
  }
  const tiles = [];
  for (let ty = 0; ty < 4; ty++) for (let tx = 0; tx < 4; tx++) {
    let n = 0, m = 0, q = 0;
    for (let y = Math.max(1, ty * h >> 2); y < Math.min(h - 1, (ty + 1) * h >> 2); y++) {
      for (let x = Math.max(1, tx * w >> 2); x < Math.min(w - 1, (tx + 1) * w >> 2); x++) {
        const i = y * w + x, l = 4 * g[i] - g[i - 1] - g[i + 1] - g[i - w] - g[i + w];
        n++; m += l; q += l * l;
      }
    }
    tiles.push(n ? q / n - (m / n) ** 2 : 0);
  }
  tiles.sort((a, b) => b - a);
  return { sharp: Math.round((tiles[0] + tiles[1] + tiles[2]) / 3), mean: Math.round(sum / g.length), clip: Number((clipped / g.length).toFixed(2)) };
}
function localIssues(m) {
  if (!m) return [];
  if (m.mean < LOCAL.minMean) return ['dark'];
  if (m.mean > LOCAL.maxMean || m.clip > LOCAL.maxClip) return ['overexposed'];
  return m.sharp < LOCAL.minSharp ? ['blurry'] : [];
}
const localScore = m => Math.round(Math.min(1, m.sharp / 3000) * 60 + Math.max(0, 1 - Math.abs(m.mean - 130) / 130) * 40);

async function askModel(images) {
  const content = images.flatMap((img, i) => [
    { type: 'text', text: `Photo ${i + 1}:` },
    { type: 'image', source: { type: 'base64', media_type: img.type, data: img.data.toString('base64') } }
  ]);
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

const { target, pick } = globalThis.SkpSelect;

/** ตัวแทนที่ต้องประเมิน: แบ่งช่วงเหมือนตอนเลือกจริง แล้วหยิบช่วงละไม่เกิน CANDIDATES รูป */
function candidates(photos) {
  const n = target(photos.length);
  if (photos.length <= n * CANDIDATES) return photos;
  const out = [];
  for (let i = 0; i < n; i++) {
    const part = photos.slice(Math.floor(i * photos.length / n), Math.floor((i + 1) * photos.length / n));
    for (let j = 0; j < CANDIDATES && j < part.length; j++) out.push(part[Math.floor((j + 0.5) * part.length / Math.min(CANDIDATES, part.length))]);
  }
  return out;
}
const needs = id => { const c = cache[id]; return MODE === 'local' ? !c || c.local === undefined : !c || (!c.ai && !localIssues(c.local).length); };

/** สรุปหนึ่งอัลบั้ม   cache[id] = { local, ai } */
function decide(photos) {
  const rated = photos.filter(p => cache[p.id] && (cache[p.id].local || cache[p.id].ai));
  if (!rated.length) return null;
  const byId = new Map(photos.map(p => [p.id, p]));
  const scoreOf = id => { const c = cache[id]; return !c ? 0 : c.ai ? c.ai.score : c.local ? localScore(c.local) : 0; };
  const reasons = {};
  for (const p of rated) {
    const c = cache[p.id], local = localIssues(c.local);
    if (c.ai && !c.ai.suitable) reasons[p.id] = ['review'];       // ไม่เผยแพร่เหตุผลละเอียด เพราะไฟล์นี้เป็นสาธารณะ
    else if (local.length) reasons[p.id] = local;
    else if (c.ai && (c.ai.score < MIN_SCORE || c.ai.sharpness < 25 || c.ai.issues.includes('accidental'))) reasons[p.id] = c.ai.issues.length ? c.ai.issues : ['low_score'];
  }
  const ratedIds = new Set(rated.map(p => p.id));
  const rejected = new Set(photos.map(p => p.id).filter(id => reasons[id] || !ratedIds.has(id)));   // รูปที่ไม่ได้ประเมินไม่ถูกเลือก
  const review = new Set(Object.keys(reasons).filter(id => reasons[id][0] === 'review'));
  const selected = pick(photos.map(p => p.id), rejected, scoreOf, review);
  const fit = id => {
    const p = byId.get(id), ratio = p.width && p.height ? p.width / p.height : 1.5;
    return scoreOf(id) + (reasons[id] ? -200 : 0) + (ratio >= 1.25 && ratio <= 1.9 ? 25 : ratio >= 1 ? 10 : 0);
  };
  const cover = selected.slice().sort((a, b) => fit(b) - fit(a))[0] || null;
  const hidden = Object.keys(reasons).filter(id => !selected.includes(id));
  return {
    entry: { coverPhotoId: cover, total: photos.length, selected: selected.length },
    detail: { version: 1, selectedPhotoIds: selected, hiddenPhotoIds: hidden, scores: Object.fromEntries([...selected, ...hidden].map(id => [id, scoreOf(id)])), reasons: Object.fromEntries(hidden.map(id => [id, reasons[id]])) }
  };
}

// ───── เริ่มทำงาน ─────
if (MODE === 'ai') {
  console.warn('คำเตือน: โหมดนี้ส่งภาพนักเรียนไปประมวลผลภายนอกที่ Anthropic ต้องได้รับอนุญาตจากโรงเรียนก่อน');
  if (!opt['school-permission']) fail('หยุด: ถ้าโรงเรียนอนุญาตแล้ว ให้เพิ่ม --school-permission หรือใช้ --local ซึ่งไม่ส่งรูปให้ AI');
  if (!process.env.ANTHROPIC_API_KEY) fail('ไม่พบ ANTHROPIC_API_KEY ในตัวแปรแวดล้อม');
}
const base = await apiUrl();
const settings = await readJson(join(ROOT, 'settings.json'), {});
const cache = await readJson(CACHE, {});
const manifest = await readJson(MANIFEST, { version: 1, albums: {} });
const all = await driveAll(base, { action: 'albums' }, d => d.albums);
const ids = opt.album ? opt.album.split(',').map(x => x.trim()) : null;
const targets = all
  .filter(a => (ids ? ids.includes(a.id) : a.photoCount !== 0 && !(settings.hidden || []).includes(a.id)))
  .filter(a => !opt.category || a.category === opt.category)
  .filter(a => !opt.search || a.title.toLowerCase().includes(opt.search.toLowerCase()))
  .slice(0, ALBUM_LIMIT);
if (!targets.length) fail('ไม่พบอัลบั้มที่ต้องประเมิน');

const queue = [], albums = new Map();
for (const a of targets) {
  if (queue.length >= MAX) break;
  try {
    const photos = await driveAll(base, { action: 'album', id: a.id }, d => d.album.photos);
    albums.set(a.id, photos);
    candidates(photos).filter(p => needs(p.id)).forEach(p => { if (queue.length < MAX) queue.push(p.id); });
  } catch (e) { console.warn(`ข้าม ${a.title}: ${e.message}`); }
}

const cost = (queue.length * 600 * PRICE.input + queue.length * 60 * PRICE.output) / 1e6;
console.log(`อัลบั้ม ${albums.size} | รูปที่ยังไม่ประเมินในรอบนี้ ${queue.length} | ${MODE === 'local' ? 'ฟรี ทำในเครื่อง' : `ถ้าใช้ AI ไม่เกินประมาณ $${cost.toFixed(2)} (${opt.model})`}`);
if (MODE === 'dry') { console.log('dry-run: ยังไม่ได้ดาวน์โหลดหรือส่งรูปใดๆ เลือก --local (ฟรี) หรือ --ai --school-permission'); process.exit(0); }

const batches = [];
for (let i = 0; i < queue.length; i += BATCH) batches.push(queue.slice(i, i + BATCH));
let done = 0, cut = 0, usedIn = 0, usedOut = 0, fatal = null, saving = Promise.resolve();

await Promise.all(Array.from({ length: WORKERS }, async () => {
  while (batches.length && !fatal) {
    const ids = batches.shift();
    try {
      let missing = 0;
      const pass = [];
      await Promise.all(ids.map(async id => {
        const entry = cache[id] = cache[id] || {};
        if (entry.local === undefined) {
          const small = await download(id, LOCAL.width).catch(() => null);
          if (!small) { missing++; delete cache[id]; return; }
          try { entry.local = measure(small); } catch (e) { entry.local = null; }
        }
        if (localIssues(entry.local).length) cut++;       // เสียชัดเจน ไม่ต้องจ่ายค่า AI
        else pass.push(id);
      }));
      if (MODE === 'ai' && pass.length) {
        const loaded = (await Promise.all(pass.map(async id => ({ id, image: await download(id, WIDTH).catch(() => null) })))).filter(x => x.image);
        missing += pass.length - loaded.length;
        if (loaded.length) {
          const { list, usage } = await askModel(loaded.map(x => x.image));
          usedIn += usage.input_tokens; usedOut += usage.output_tokens;
          for (const r of list) {
            const item = loaded[r.number - 1];
            if (!item) continue;
            const [sharpness, lighting, composition] = [clamp(r.sharpness), clamp(r.lighting), clamp(r.composition)];
            cache[item.id].ai = { score: Math.round(sharpness * 0.4 + lighting * 0.25 + composition * 0.35), sharpness, issues: r.issues.filter(x => ISSUES.includes(x)), suitable: r.suitable !== false };
          }
        }
      }
      if (missing) console.warn(`เปิดรูปไม่ได้ ${missing} รูป จะลองใหม่รอบหน้า`);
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

const review = [], titles = new Map(all.map(a => [a.id, a.title]));
let unfinished = 0;
for (const [id, photos] of albums) {
  const list = candidates(photos);
  if (list.filter(p => needs(p.id)).length > list.length * 0.1) { unfinished++; continue; }   // ยังประเมินไม่พอ รอรอบหน้า
  const result = decide(photos);
  if (!result || !/^[\w-]+$/.test(id)) continue;
  manifest.albums[id] = result.entry;
  await writeSafe(join(DETAILS, id + '.json'), JSON.stringify(result.detail) + '\n');
  console.log(`${String(photos.length).padStart(6)} -> ${String(result.entry.selected).padStart(2)} รูป  ${titles.get(id)}`);
  Object.entries(result.detail.reasons).filter(([, r]) => r[0] === 'review').forEach(([p]) => review.push(`https://drive.google.com/file/d/${p}/view`));
}
manifest.version = 1;
manifest.generatedAt = new Date().toISOString();
await writeSafe(MANIFEST, JSON.stringify(manifest) + '\n');
await writeSafe(REVIEW, review.join('\n') + '\n');
console.log(`บันทึก public/curation-manifest.json และ public/curation/ แล้ว รวม ${Object.keys(manifest.albums).length} อัลบั้ม`);
if (unfinished) console.log(`ยังประเมินไม่ครบ ${unfinished} อัลบั้ม รันซ้ำเพื่อทำต่อ`);
if (cut) console.log(`ตัดด้วยเกณฑ์ในเครื่อง ${cut} รูป`);
if (usedIn) console.log(`ใช้จริง ${usedIn} + ${usedOut} โทเค็น ประมาณ $${((usedIn * PRICE.input + usedOut * PRICE.output) / 1e6).toFixed(3)}`);
if (review.length) console.log(`มี ${review.length} รูปที่ควรให้คนตรวจ ดูลิงก์ใน .curation-cache/review.txt การซ่อนบนเว็บไม่ได้ปิดการเข้าถึงใน Drive`);
if (fatal) fail('หยุดก่อนครบ: ' + fatal.message);
