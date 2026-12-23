/**
 * SKP GALLERY - JSON API จาก Google Drive
 *
 *   ?action=albums            รายชื่ออัลบั้ม + สถิติ
 *   ?action=album&id=KEY      รูปทั้งหมดในอัลบั้ม
 *   ?action=view&id=KEY       เพิ่มยอดวิว
 *   ?action=like&id=KEY&on=1  ถูกใจ (on=0 คือยกเลิก)
 *   ?action=clearCache        ล้างแคช (เพิ่ม &token=... ถ้าตั้งรหัสไว้)
 *
 * เรื่อง CORS: ContentService ไม่มีคำสั่งให้ตั้ง Access-Control-Allow-Origin เอง
 * Google เป็นผู้ใส่ให้ตอน redirect ไป script.googleusercontent.com
 * หน้าเว็บจึงต้องเรียกแบบ GET ธรรมดา และ Web App ต้องตั้ง Who has access = Anyone
 *
 * ครั้งแรก: เลือกฟังก์ชัน setup แล้วกด Run หนึ่งครั้ง
 */

// ───────────── ตั้งค่า ─────────────
const ROOT_FOLDER_ID = 'PUT_FOLDER_ID_HERE';
const FOLDER_CACHE_SECONDS = 300;   // อัลบั้มใหม่ขึ้นเว็บภายใน 5 นาที
const PHOTO_CACHE_SECONDS = 3600;   // รูปใหม่ในอัลบั้มเดิมขึ้นภายใน 1 ชม.

// อัลบั้มที่ชื่อตรงกับรายการนี้จะไม่ขึ้นเว็บ (ลบบรรทัดที่ต้องการให้แสดงได้)
const HIDE_ALBUMS = [
  /รูปใบปพ/,
  /งานศพ|อภิธรรม|วันสุดท้าย อ\./,
  /งานแต่ง/,
  /ตรวจสุขภาพ|วัคซีน/,
  /ทดลองกล้อง|ถ่ายเล่น|\(เล่น\)|ไม่รู้/,
  /ฝ้าหอประชุมถล่ม/
];

// โฟลเดอร์ซ้อนข้างในอัลบั้มที่จะข้าม
const SKIP_SUBFOLDERS = [/^(raw|arw|dng|cr2|cr3|nef)$/i, /ไม่พร้อมเผยแพร่/, /ยังไม่แต่ง/];

const CATEGORY_NAMES = {
  sport: 'กีฬาสี & นันทนาการ',
  acad: 'งานวิชาการ & นิทรรศการ',
  camp: 'ทัศนศึกษา & ค่าย',
  cere: 'พิธีการ & วันสำคัญ',
  vol: 'กิจกรรมจิตอาสา',
  train: 'การอบรม & สัมมนา',
  gen: 'ทั่วไป'
};

// ตรวจจากบนลงล่าง ข้อแรกที่ตรงคือหมวดของอัลบั้ม
// ถ้าต้องการระบุเอง ให้ตั้งชื่อโฟลเดอร์เช่น "69-12-19 [กีฬาสี] แข่งขันกีฬาสีครู"
const CATEGORY_RULES = [
  ['gen', /วันเกิด|หาเสียง/],
  ['vol', /จิตอาสา|บริจาค|ปลูกป่า|สอนน้อง|พงไพร|ช้างเผือก/],
  ['train', /^(การ)?ประชุม|ผอ\.ประชุม/],
  ['camp', /ค่าย|camp|ทัศนศึกษา|ศึกษาดูงาน|ลูกเสือ|ฉงชิ่ง/i],
  ['train', /อบรม|อมรม|สัมมนา|workshop|เวิร์กช|แนะแนว|บรรยาย|PLC|ติว|t-?cas|ปรับพื้นฐาน|(^|[^ม])นิเทศ(?!ศาสตร์|ฯ)/i],
  ['sport', /กีฬา|ฟุตบอล|ฟุตซอล|บาส|บอล ?7|วอลเล่|หมากรุก|rov|free ?fire|ลีลาศ|เชียร์|แปรอักษร|หลีด|party|snowman|นันทนาการ|สนามเด็กเล่น|first meet/i],
  ['acad', /แข่ง|สอบ|วิทยาศาสตร์|วิทย์|วิชาการ|นิทรรศการ|open ?house|ศิลปหั|หุ่นยนต์|ละคร|ห้องสมุด|o-?net|คัดลายมือ|หนังสั้น|ภาพยนตร์|การสอน|ทำนองเสนาะ|สอวน|สสวท|ประเมิน|mepils|บอร์ดเกม|best practice|ร้องเพลงภาษา|หลักสูตร|ทดสอบ/i],
  ['cere', /^วัน|พิธี|ไหว้|เทียน|ตักบาตร|เฉลิม|รำลึก|ราชสดุดี|ปัจฉิม|จากเหย้า|เกษียณ|มุทิตา|ปฐมนิเทศ|มอบ|รางวัล|เกียรติ|เกียรต์|รับทุน|ต้อนรับ|เครื่องราช|ปริญญา|เปิดภาคเรียน|เลี้ยง|ส่งครู|ผ้าไตร|บรรพชา|ตรุษจีน|พระราช|ก่อตั้ง|ยินดี/]
];

// ───────────── จุดเริ่มต้น ─────────────

/** รันครั้งเดียวหลังวางโค้ด: ขอสิทธิ์ ตั้งเวลาอัปเดต และเริ่มนับรูป */
function setup() {
  ScriptApp.getProjectTriggers().forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('refreshStats').timeBased().everyHours(2).create();
  refreshStats();
}

/** ล้างแคชทั้งหมด โดยเปลี่ยนเลขรุ่นที่ใช้นำหน้าคีย์ (รันเองจากหน้า Apps Script ก็ได้) */
function clearCache() {
  PropertiesService.getScriptProperties().setProperty('cacheVersion', String(Date.now()));
  cacheVersion_ = null;
}

/**
 * ตั้งรหัสได้ที่ Project Settings → Script Properties ชื่อ CLEAR_CACHE_TOKEN
 * ถ้าไม่ตั้ง ใครก็กดล้างได้ แต่จำกัดนาทีละครั้งเพื่อไม่ให้โควตาหมด
 */
function clearCacheResponse_(token) {
  const props = PropertiesService.getScriptProperties();
  const secret = props.getProperty('CLEAR_CACHE_TOKEN');
  if (secret && token !== secret) return { ok: false, error: 'Invalid token' };
  if (!secret && Date.now() - Number(props.getProperty('cacheVersion') || 0) < 60000) return { ok: false, error: 'Try again in a minute' };
  clearCache();
  return { ok: true };
}

function doGet(e) {
  const p = (e && e.parameter) || {};
  try {
    switch (p.action || 'albums') {
      case 'albums': return json_(albumsResponse_());
      case 'album': return json_(albumResponse_(p.id));
      case 'view': return json_(bump_('v', p.id, 1));
      case 'like': return json_(bump_('l', p.id, p.on === '0' ? -1 : 1));
      case 'clearCache': return json_(clearCacheResponse_(p.token));
      default: return json_({ ok: false, error: 'Unknown action' });
    }
  } catch (err) {
    console.error(err);
    return json_({ ok: false, error: 'Server error' });
  }
}

// ───────────── คำตอบของ API ─────────────

function albumsResponse_() {
  const props = PropertiesService.getScriptProperties().getProperties();
  const albums = [];
  const partial = [];
  let closedAlbums = 0, blockedFolders = 0;
  getFolders_().forEach(f => {
    const s = readStat_(props, f.key);
    if (s) blockedFolders += s.blocked;
    if (s && s.count === 0 && s.blocked) {    // ยังไม่เปิดสิทธิ์ทั้งอัลบั้ม ไม่ส่งชื่อออกไป
      closedAlbums++;
      return;
    }                                         // ไม่มีรูปเลย (photoCount = 0) หน้าเว็บแสดงให้แอดมินเท่านั้น
    if (s && s.blocked) partial.push(f.key);
    albums.push({
      id: f.key, title: f.title, category: f.category, date: f.date, dateEnd: f.dateEnd,
      photoCount: s ? s.count : null,         // null = ยังนับไม่ถึง
      coverId: s ? s.cover : null,
      views: Number(props['v:' + f.key] || 0),
      likes: Number(props['l:' + f.key] || 0),
      permissionWarning: Boolean(s && s.blocked)
    });
  });
  return {
    ok: true,
    updatedAt: new Date().toISOString(),
    stats: {
      albumCount: albums.length,
      photoCount: albums.reduce((n, a) => n + (a.photoCount || 0), 0),
      categoryCount: new Set(albums.map(a => a.category)).size
    },
    categories: CATEGORY_NAMES,
    // ส่งเฉพาะจำนวนและรหัสอัลบั้ม เพราะ API นี้เปิดสาธารณะ ดูชื่อและลิงก์โฟลเดอร์ได้จาก auditPermissions()
    permissionWarning: blockedFolders ? {
      message: 'พบโฟลเดอร์ที่คนทั่วไปเปิดรูปไม่ได้ ให้รัน auditPermissions() เพื่อดูรายชื่อ',
      blockedFolders: blockedFolders,
      closedAlbums: closedAlbums,             // อัลบั้มที่ปิดทั้งอัลบั้ม จึงไม่อยู่ใน albums
      partialAlbumIds: partial                // อัลบั้มที่มีบางโฟลเดอร์ปิดอยู่
    } : null,
    albums: albums
  };
}

function albumResponse_(key) {
  const f = findFolder_(key);
  if (!f) return { ok: false, error: 'Album not found' };
  let data = cacheGet_('album_' + key);
  if (!data) {
    const found = splitByAccess_(listImages_(f.id, true));
    const photos = found.open.map(i => {
      const m = i.imageMediaMetadata || {};
      const turned = (m.rotation || 0) % 2 === 1;
      return { id: i.id, name: i.name, width: (turned ? m.height : m.width) || null, height: (turned ? m.width : m.height) || null };
    });
    data = {
      photos: photos,
      permissionWarning: found.blockedFolders ? {
        message: 'บางโฟลเดอร์ในอัลบั้มนี้ยังไม่ได้เปิดสิทธิ์ให้คนทั่วไปดู',
        blockedFolders: found.blockedFolders,
        hiddenPhotos: found.hidden
      } : null
    };
    cachePut_('album_' + key, data, PHOTO_CACHE_SECONDS);
  }
  return { ok: true, album: { id: key, title: f.title, category: f.category, date: f.date, dateEnd: f.dateEnd, photos: data.photos, permissionWarning: data.permissionWarning } };
}

function bump_(prefix, key, delta) {
  if (!findFolder_(key)) return { ok: false, error: 'Album not found' };
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(5000)) return { ok: false, error: 'Busy' };
  try {
    const props = PropertiesService.getScriptProperties();
    const name = prefix + ':' + key;
    const value = Math.max(0, Number(props.getProperty(name) || 0) + delta);
    props.setProperty(name, String(value));
    return { ok: true, value: value };
  } finally {
    lock.releaseLock();
  }
}

// ───────────── อ่านชื่อโฟลเดอร์ ─────────────

/** "69-10-27_30 สวนปทุมเกม" → { title, category, date: '2026-10-27', dateEnd: '2026-10-30' } */
function parseFolderName_(rawName) {
  let title = rawName.trim().replace(/เเ/g, 'แ');
  let date = null, dateEnd = null;

  const m = title.match(/^(\d{2})-\s*(\d{1,2})-\s*(\d{1,2})(?:\s*(?:-|_|ถึง)\s*(\d{1,2})(?!\d))?\s*/);
  if (m) {
    let y = Number(m[1]), d = Number(m[3]);
    const mo = Number(m[2]);
    if (y <= 31 && d >= 60) { const t = y; y = d; d = t; }   // เผื่อพิมพ์สลับเป็น วัน-เดือน-ปี
    if (y >= 60 && mo >= 1 && mo <= 12 && d >= 1 && d <= 31) {
      const iso = day => (1957 + y) + '-' + String(mo).padStart(2, '0') + '-' + String(day).padStart(2, '0');
      date = iso(d);
      if (m[4] && Number(m[4]) > d && Number(m[4]) <= 31) dateEnd = iso(Number(m[4]));
      title = title.slice(m[0].length);
    }
  }
  title = title.replace(/^0+\s*/, '').trim();

  let category = null;
  const tag = title.match(/^\[([^\]]+)\]\s*(.*)$/);
  if (tag) {
    category = Object.keys(CATEGORY_NAMES).find(k => CATEGORY_NAMES[k].indexOf(tag[1].trim()) !== -1) || null;
    if (category) title = tag[2];
  }
  if (!category) category = (CATEGORY_RULES.find(r => r[1].test(title)) || ['gen'])[0];
  return { title: title || 'ภาพกิจกรรม', category: category, date: date, dateEnd: dateEnd };
}

// ───────────── Google Drive ─────────────

function getFolders_() {
  const cached = cacheGet_('albums');
  if (cached) return cached;
  const folders = driveList_("'" + ROOT_FOLDER_ID + "' in parents and trashed = false and mimeType = 'application/vnd.google-apps.folder'", 'id,name')
    .filter(f => !HIDE_ALBUMS.some(re => re.test(f.name)))
    .map(f => Object.assign({ id: f.id, key: publicKey_(f.id) }, parseFolderName_(f.name)))
    .sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  cachePut_('albums', folders, FOLDER_CACHE_SECONDS);
  return folders;
}

function findFolder_(key) {
  return key ? getFolders_().find(f => f.key === key) : undefined;
}

/** รหัสอัลบั้มที่ส่งออกเว็บ ไม่ใช่ ID โฟลเดอร์จริง คนดูจึงเปิดโฟลเดอร์ใน Drive จากรหัสนี้ไม่ได้ */
function publicKey_(id) {
  return Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, id)).slice(0, 12);
}

/** รูปทั้งหมดในอัลบั้ม รวมโฟลเดอร์ซ้อน เรียงตามโฟลเดอร์แล้วตามชื่อไฟล์ */
function listImages_(albumId, withSize) {
  const path = {};
  path[albumId] = '';
  let level = [albumId];
  let images = [];
  for (let depth = 0; depth < 5 && level.length; depth++) {
    const next = [];
    for (let i = 0; i < level.length; i += 30) {
      const parents = '(' + level.slice(i, i + 30).map(id => "'" + id + "' in parents").join(' or ') + ')';
      driveList_(parents + " and trashed = false and (mimeType = 'application/vnd.google-apps.folder' or mimeType = 'image/jpeg' or mimeType = 'image/png' or mimeType = 'image/webp' or mimeType = 'image/gif' or mimeType = 'image/heif')",
        'id,name,mimeType,parents' + (withSize ? ',imageMediaMetadata(width,height,rotation)' : ''))
        .forEach(f => {
          if (f.name.startsWith('.')) return;    // ไฟล์ขยะจาก macOS เช่น ._A7307353.JPG เปิดเป็นรูปไม่ได้
          const parent = (f.parents || []).find(p => p in path);
          const base = parent ? path[parent] : '';
          if (f.mimeType === 'application/vnd.google-apps.folder') {
            if (SKIP_SUBFOLDERS.some(re => re.test(f.name.trim()))) return;
            path[f.id] = base + f.name + '/';
            next.push(f.id);
          } else {
            f.sortKey = base + f.name;
            f.folder = parent || albumId;
            images.push(f);
          }
        });
    }
    level = next;
  }
  return images.sort((a, b) => (a.sortKey < b.sortKey ? -1 : a.sortKey > b.sortKey ? 1 : 0));
}

/**
 * ลองเปิดรูปแบบไม่ล็อกอิน เหมือนที่คนเข้าเว็บเห็น โฟลเดอร์ละไม่เกิน 2 รูป
 * โฟลเดอร์ที่เปิดไม่ได้ทุกรูปถือว่ายังไม่ได้แชร์ และไม่ส่งรูปในนั้นออกไป
 */
function splitByAccess_(images) {
  const byFolder = {};
  images.forEach(i => { (byFolder[i.folder] = byFolder[i.folder] || []).push(i); });
  const tests = [];
  Object.keys(byFolder).forEach(folder => {
    const list = byFolder[folder];
    [...new Set([list[0].id, list[list.length - 1].id])].forEach(id => tests.push({ folder: folder, id: id }));
  });
  const open = {};
  for (let i = 0; i < tests.length; i += 20) {
    const part = tests.slice(i, i + 20);
    let codes;
    try {
      codes = UrlFetchApp.fetchAll(part.map(t => ({
        url: 'https://lh3.googleusercontent.com/d/' + t.id + '=w16', muteHttpExceptions: true, followRedirects: false
      }))).map(r => r.getResponseCode());
    } catch (err) {
      codes = part.map(() => 0);
    }
    // เฉพาะรหัสเหล่านี้คือถูกปฏิเสธ รหัสอื่น (429, 5xx) คือปัญหาชั่วคราว ให้ถือว่าเปิดได้ไว้ก่อน
    part.forEach((t, n) => { if ([301, 302, 401, 403, 404].indexOf(codes[n]) === -1) open[t.folder] = true; });
  }
  const ok = images.filter(i => open[i.folder]);
  return { open: ok, hidden: images.length - ok.length, blockedFolders: Object.keys(byFolder).filter(f => !open[f]).length };
}

function driveList_(q, fields) {
  const out = [];
  let pageToken;
  do {
    const res = Drive.Files.list({
      q: q, pageSize: 1000, pageToken: pageToken,
      fields: 'nextPageToken, files(' + fields + ')',
      supportsAllDrives: true, includeItemsFromAllDrives: true
    });
    (res.files || []).forEach(f => out.push(f));
    pageToken = res.nextPageToken;
  } while (pageToken);
  return out;
}

// ───────────── นับรูป/หาหน้าปกเบื้องหลัง ─────────────

/** ทำงานได้ครั้งละ 4.5 นาที ถ้ายังไม่ครบทุกอัลบั้มจะตั้งเวลาทำต่อเอง */
function refreshStats() {
  const lock = LockService.getUserLock();
  if (!lock.tryLock(1000)) return;
  try {
    ScriptApp.getProjectTriggers()
      .filter(t => t.getHandlerFunction() === 'continueStats')
      .forEach(t => ScriptApp.deleteTrigger(t));

    const started = Date.now();
    const store = PropertiesService.getScriptProperties();
    const props = store.getProperties();
    const age = f => { const s = readStat_(props, f.key); return s ? s.at : 0; };
    const queue = getFolders_().slice().sort((a, b) => age(a) - age(b));   // ยังไม่เคยนับมาก่อน แล้วเก่าสุด
    const missing = queue.filter(f => age(f) === 0).length;

    let done = 0;
    for (const f of queue) {
      if (Date.now() - started > 4.5 * 60 * 1000) break;
      try {
        const found = splitByAccess_(listImages_(f.id, false));
        const images = found.open;
        store.setProperty('s:' + f.key, [images.length, images.length ? images[0].id : '', Date.now(), found.blockedFolders].join('|'));
      } catch (err) {
        console.warn('ข้ามอัลบั้ม ' + f.title + ': ' + err.message);
      }
      done++;
    }
    console.log('นับแล้ว ' + done + ' อัลบั้ม เหลือที่ยังไม่เคยนับ ' + Math.max(0, missing - done));
    if (missing > done) ScriptApp.newTrigger('continueStats').timeBased().after(60 * 1000).create();
  } finally {
    lock.releaseLock();
  }
}

function continueStats() { refreshStats(); }

function readStat_(props, key) {
  const raw = props['s:' + key];
  if (!raw) return null;
  const v = raw.split('|');
  return { count: Number(v[0]), cover: v[1] || null, at: Number(v[2]), blocked: Number(v[3] || 0) };
}

// ───────────── แคช (บีบอัด + แบ่งชิ้น เพราะจำกัด 100KB ต่อคีย์) ─────────────

// คีย์: albums, album_<id>   ส่วนสถิติ (จำนวนรูป ปก วิว ถูกใจ) เก็บใน Script Properties
// เพราะแคชอยู่ได้นานสุด 6 ชม. และอาจหายก่อนกำหนด
let cacheVersion_ = null;
function cacheKey_(name) {
  if (cacheVersion_ === null) cacheVersion_ = PropertiesService.getScriptProperties().getProperty('cacheVersion') || '0';
  return cacheVersion_ + ':' + name;
}

function cachePut_(name, value, seconds) {
  name = cacheKey_(name);
  const packed = Utilities.base64Encode(Utilities.gzip(Utilities.newBlob(JSON.stringify(value), 'application/json')).getBytes());
  const parts = packed.match(/[\s\S]{1,90000}/g);
  const entries = {};
  parts.forEach((s, i) => { entries[name + ':' + i] = s; });
  entries[name + ':n'] = String(parts.length);
  try { CacheService.getScriptCache().putAll(entries, seconds); } catch (err) { console.warn(err.message); }
}

function cacheGet_(name) {
  name = cacheKey_(name);
  const cache = CacheService.getScriptCache();
  const n = Number(cache.get(name + ':n') || 0);
  if (!n) return null;
  const keys = Array.from({ length: n }, (_, i) => name + ':' + i);
  const got = cache.getAll(keys);
  if (keys.some(k => !got[k])) return null;
  try {
    const blob = Utilities.newBlob(Utilities.base64Decode(keys.map(k => got[k]).join('')), 'application/x-gzip');
    return JSON.parse(Utilities.ungzip(blob).getDataAsString());
  } catch (err) { return null; }
}

function json_(payload) {
  return ContentService.createTextOutput(JSON.stringify(payload)).setMimeType(ContentService.MimeType.JSON);
}
