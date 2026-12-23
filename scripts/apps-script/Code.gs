/**
 * SKP GALLERY - JSON API จาก Google Drive
 *
 *   ?action=albums&offset=0&limit=500        รายชื่ออัลบั้ม + สถิติ
 *   ?action=album&id=KEY&offset=0&limit=2000 รูปในอัลบั้ม
 *     ทั้งสองแบบแบ่งหน้าได้ ถ้ายังไม่หมดจะมี nextOffset ให้ขอหน้าถัดไป
 *   ?action=view&id=KEY       เพิ่มยอดวิว
 *   ?action=like&id=KEY&on=1  ถูกใจ (on=0 คือยกเลิก)
 *   ?action=clearCache        ล้างแคช (เพิ่ม &token=... ถ้าตั้งรหัสไว้)
 *   POST (ต้องมีรหัสจาก createAdminKey) ซ่อน/แสดงอัลบั้มและรูปให้มีผลกับทุกคน ไม่แตะไฟล์ใน Drive
 *
 * เรื่อง CORS: ContentService ไม่มีคำสั่งให้ตั้ง Access-Control-Allow-Origin เอง
 * Google เป็นผู้ใส่ให้ตอน redirect ไป script.googleusercontent.com
 * หน้าเว็บจึงต้องเรียกแบบ GET ธรรมดา และ Web App ต้องตั้ง Who has access = Anyone
 *
 * ความเป็นส่วนตัว
 *   - อ่านเฉพาะโฟลเดอร์ใต้ ROOT_FOLDER_ID ไม่ตามทางลัด (shortcut) ออกไปนอกโฟลเดอร์
 *   - สิทธิ์ที่ขอเป็นแบบอ่านอย่างเดียว และติดต่อเฉพาะเซิร์ฟเวอร์ของ Google ไม่ส่งภาพไปบริการอื่น
 *   - อัลบั้มและโฟลเดอร์ที่เข้าเงื่อนไข SENSITIVE ถูกตัดที่นี่ ไม่มีชื่อ รหัส หรือลิงก์รูปออกไปกับ JSON
 *     ตรวจได้ด้วยการรัน checkPrivacy()
 *   - การตัดนี้มีผลกับเว็บเท่านั้น คนที่มีลิงก์ Drive ยังเปิดโฟลเดอร์ได้ ของที่ห้ามเผยแพร่ต้องย้ายออกจากโฟลเดอร์ที่แชร์
 *
 * วิธีติดตั้ง
 *   1. script.google.com > New project > ตั้งชื่อ SKP GALLERY API
 *   2. Project Settings > ติ๊ก Show "appsscript.json" manifest file in editor
 *   3. กลับมาที่ Editor วางไฟล์นี้ทับ Code.gs และวาง appsscript.json ทับของเดิม แล้วบันทึก
 *      (appsscript.json เปิดบริการ Drive API v3 และกำหนดสิทธิ์แบบอ่านอย่างเดียวให้แล้ว)
 *   4. ใส่ ID โฟลเดอร์หลักที่ ROOT_FOLDER_ID ด้านล่าง ในหน้า Apps Script เท่านั้น
 *      repo เป็นสาธารณะ และใครได้ ID จะเปิดดูได้ทั้งโฟลเดอร์
 *   5. เลือก checkPrivacy > Run > อนุญาตสิทธิ์ แล้วอ่านรายชื่ออัลบั้มที่ถูกตัดใน log
 *   6. เลือก setup > Run หนึ่งครั้ง เริ่มนับรูปและเลือกปก แล้วทำต่อเองเบื้องหลังจนครบ
 *   7. Deploy > New deployment > Web app
 *      Execute as: Me   Who has access: Anyone   แล้วคัดลอกลิงก์ที่ลงท้ายด้วย /exec
 *   8. ใส่ลิงก์ใน js/config.js แล้ว push:  API_URL: 'https://script.google.com/macros/s/.../exec'
 *      หรือวางในแผงแอดมินของเว็บ กด "ทดสอบการเชื่อมต่อ"
 *
 * แก้โค้ดภายหลัง (ลิงก์ /exec เป็นอันเดิม):
 *   วางทับ > Ctrl+S > Deploy > Manage deployments > เลือกรายการเดิม > รูปดินสอ > Version: New version > Deploy
 *   แล้วเลือก setup > Run   เปิดลิงก์ /exec ต้องเห็น "version" ตรงกับ CODE_VERSION ด้านล่าง
 *   อัลบั้มไหนยังขึ้นว่าไม่มีรูป ให้รัน diagnoseAlbum แล้วดู log
 */

// ───────────── ตั้งค่า ─────────────
const CODE_VERSION = 6;             // ส่งไปกับ JSON ใช้ตรวจว่า /exec รันโค้ดรุ่นนี้แล้ว
const ROOT_FOLDER_ID = 'PUT_FOLDER_ID_HERE';
const FOLDER_CACHE_SECONDS = 300;   // อัลบั้มใหม่ขึ้นเว็บภายใน 5 นาที
const PHOTO_CACHE_SECONDS = 21600;  // รูปใหม่ในอัลบั้มเดิมขึ้นภายใน 6 ชม. หรือทันทีเมื่อกดล้างแคช
const EMPTY_CACHE_SECONDS = 300;    // ผลที่ว่างหรืออ่านไม่ครบเก็บสั้นๆ ไม่ให้อัลบั้มหายค้างหลายชั่วโมง
const ALBUMS_PER_PAGE = 500;
const PHOTOS_PER_PAGE = 2000;

/**
 * ข้อมูลอ่อนไหว: ใช้กับชื่ออัลบั้ม โฟลเดอร์ย่อยทุกชั้น และชื่อไฟล์
 * เทียบหลังตัดช่องว่าง จุด ขีด และอักขระล่องหนออกแล้ว "ใบ ปพ." กับ "ใบปพ" จึงตรงเหมือนกัน
 * ข้อควรระวัง: อย่าใส่คำว่า "สำเนา" เดี่ยวๆ เพราะ Drive เติม "สำเนาของ" หน้าไฟล์ที่ก็อปเอง
 *              และอย่าใส่ "ลับ" เพราะตรงกับ "กลับบ้าน"
 */
const SENSITIVE = [
  /ศพ|อภิธรรม|ฌาปนกิจ|ไว้อาลัย|วันสุดท้ายอ(?!บ)/,                     // งานศพ
  /งานแต่ง(?!ตัว|หน้า)|งานสมรส|มงคลสมรส/,                           // งานส่วนตัว
  /ตรวจสุขภาพ|วัคซีน|ใบรับรองแพทย์|เวชระเบียน|ตรวจปัสสาวะ/,          // สุขภาพ
  /บัตรประชาชน|บัตรปชช|ทะเบียนบ้าน|สูติบัตร|พาสปอร์ต|passport|idcard/i,
  /สำเนา(บัตร|ทะเบียน|เอกสาร|ใบ)|เอกสารส่วนตัว|เอกสารสำคัญ|ข้อมูลส่วน(ตัว|บุคคล)/,
  /ความลับ|ห้ามเผยแพร่|ไม่เผยแพร่|ไม่พร้อมเผยแพร่|confidential/i,
  /ผลการเรียน|ใบเกรด|เกรดเฉลี่ย|transcript|ทัณฑ์บน/i
];
// ใบ ปพ. ต้องเทียบกับชื่อเดิม เพราะ "ปพ" อยู่ในคำปกติอย่าง "รูปพิธี" ด้วย
const TRANSCRIPT = /ใบ\s*ป\.?\s?พ|(^|[^ก-๙])ป\.?พ(?![ก-ฮะ-๎])|ป\.?พ\.?\s*[\d๐-๙]/;
function isSensitive_(name) {
  if (TRANSCRIPT.test(String(name).normalize('NFC'))) return true;
  const plain = String(name).normalize('NFC').replace(/[\s._\-\u200B-\u200D\uFEFF]/g, '');
  return SENSITIVE.some(re => re.test(plain));
}

// อัลบั้มที่ไม่อ่อนไหวแต่ไม่ต้องการให้ขึ้นเว็บ เทียบกับชื่อเต็ม
const HIDE_ALBUMS = [
  /ทดลองกล้อง|ถ่ายเล่น|\(เล่น\)|ไม่รู้/,
  /ฝ้าหอประชุมถล่ม/
];
const isHiddenAlbum_ = name => isSensitive_(name) || HIDE_ALBUMS.some(re => re.test(name));

// โฟลเดอร์ระบบในการ์ดกล้อง (Sony เก็บภาพย่อของวิดีโอไว้ใน PRIVATE) ไม่ใช่รูปกิจกรรม
const CAMERA_SUBFOLDERS = /^(private|m4root|thmbnl|avf_info)$/i;
// โฟลเดอร์ซ้อนที่เป็นต้นฉบับ ใช้เฉพาะเมื่ออัลบั้มไม่มีรูปที่แต่งแล้วเลย
const DRAFT_SUBFOLDERS = [/^(raw|arw|dng|cr2|cr3|nef)$/i, /ยังไม่แต่ง/];
// โฟลเดอร์ที่มักเป็นรูปคัดแล้ว ได้คะแนนเพิ่มตอนเลือกหน้าปก
const SELECTED_SUBFOLDERS = /แต่งแล้ว|(^|[^่])พร้อมเผยแพร่|ลงเพจ|ลงเฟส|เลือก/;
const MAX_DEPTH = 10;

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
  clearCache();
  refreshStats();
}

/**
 * ดูว่าแต่ละโฟลเดอร์ของอัลบั้มอ่านได้กี่ไฟล์ ผลอยู่ใน log เท่านั้น
 * เปลี่ยนชื่ออัลบั้มที่ต้องการตรวจในบรรทัดล่างแล้วกด Run ใช้ได้ก่อน Deploy
 */
function diagnoseAlbum() {
  const NAME = 'แข่งขันกีฬาสีครู';
  const album = getFolders_().find(f => f.title.indexOf(NAME) !== -1);
  if (!album) { console.log('ไม่พบอัลบั้ม ' + NAME); return null; }
  const lines = [];
  let level = [{ id: album.id, path: album.title }];
  for (let depth = 0; depth < MAX_DEPTH && level.length; depth++) {
    const next = [];
    listByFolder_(level.map(x => x.id), CHILD_FILTER, IMAGE_FIELDS).forEach((r, i) => {
      const folders = r.files.filter(f => f.mimeType === FOLDER_MIME);
      lines.push(level[i].path + ': รูป ' + r.files.filter(f => imageKind_(f)).length + ' โฟลเดอร์ย่อย ' + folders.length + (r.error ? ' อ่านไม่ได้: ' + r.error : ''));
      folders.forEach(f => next.push({ id: f.id, path: level[i].path + ' / ' + f.name }));
    });
    level = next;
  }
  const listed = listImages_(album.id);
  const found = splitByAccess_(listed.images);
  lines.push('ผลที่เว็บจะได้: ' + found.open.length + ' รูป ยังไม่เปิดสิทธิ์ ' + found.hidden + ' รูป อ่านไม่ได้ ' + listed.unreadable + ' โฟลเดอร์');
  console.log('Code.gs รุ่น ' + CODE_VERSION + '\n' + lines.join('\n'));
  return found.open.length;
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

/** ตรวจว่าอัลบั้มที่ต้องตัดไม่หลุดไปกับ JSON รันจากหน้า Apps Script แล้วดู log */
function checkPrivacy() {
  const all = driveList_("'" + ROOT_FOLDER_ID + "' in parents and trashed = false and mimeType = '" + FOLDER_MIME + "'", 'id,name');
  const hidden = all.filter(f => isHiddenAlbum_(f.name));
  const body = JSON.stringify(albumsResponse_());
  const leaked = hidden.filter(f => body.indexOf(publicKey_(f.id)) !== -1 || body.indexOf(f.id) !== -1 || albumResponse_(publicKey_(f.id)).ok);
  const rootLeaked = body.indexOf(ROOT_FOLDER_ID) !== -1;
  console.log('อัลบั้มทั้งหมด ' + all.length + ' ตัดออก ' + hidden.length + '\n' + hidden.map(f => '- ' + f.name).join('\n'));
  if (leaked.length || rootLeaked) console.error('พบข้อมูลหลุด: ' + leaked.map(f => f.name).join(', ') + (rootLeaked ? ' และ ID โฟลเดอร์หลัก' : ''));
  else console.log('ผ่าน: ไม่มีอัลบั้มที่ตัดออกอยู่ใน response');
  return !leaked.length && !rootLeaked;
}

/**
 * สร้างรหัสสำหรับซ่อนอัลบั้มจากหน้าเว็บ รันแล้วคัดลอกรหัสจาก log ไปวางในแผงแอดมิน
 * รหัสเก็บใน Script Properties เท่านั้น รันซ้ำ = ได้รหัสใหม่และรหัสเก่าใช้ไม่ได้ทันที
 */
function createAdminKey() {
  const key = Utilities.getUuid();
  PropertiesService.getScriptProperties().setProperty('ADMIN_KEY', key);
  console.log('รหัสเผยแพร่การซ่อน: ' + key);
}

/** รหัสส่งมาใน body ไม่อยู่ใน URL และหน้าเว็บส่งเป็นข้อความธรรมดา จึงไม่มี preflight */
function doPost(e) {
  try {
    let p;
    try { p = JSON.parse(e.postData.contents); } catch (err) { return json_({ ok: false, error: 'Bad request' }); }
    const key = PropertiesService.getScriptProperties().getProperty('ADMIN_KEY');
    if (!key) return json_({ ok: false, error: 'Admin key is not set' });
    if (!p || p.key !== key) return json_({ ok: false, error: 'Invalid admin key' });
    switch (p.action) {
      case 'albums': return json_(albumsResponse_(p.offset, p.limit, true));
      case 'album': return json_(albumResponse_(p.id, p.offset, p.limit, true));
      case 'setHidden': return json_(setHidden_(p.ids, p.on === true));
      case 'setHiddenPhotos': return json_(setHiddenPhotos_(p.id, p.ids, p.on === true));
      default: return json_({ ok: false, error: 'Unknown action' });
    }
  } catch (err) {
    console.error(err);
    return json_({ ok: false, error: 'Server error' });
  }
}

/** รหัสอัลบั้มที่แอดมินซ่อน */
function hiddenKeys_(raw) {
  try { return JSON.parse(raw || '[]'); } catch (err) { return []; }
}

/**
 * รูปที่แอดมินซ่อน เก็บเป็น "เวลาแก้ล่าสุด|ท้ายรหัสรูป,ท้ายรหัสรูป" แยกค่าละอัลบั้ม
 * ใช้ 12 ตัวท้ายของรหัส เพราะ Script Properties จำกัด 9 KB ต่อค่า
 */
const PHOTO_TAIL = 12, MAX_HIDDEN_PHOTOS = 650;
function hiddenPhotos_(raw) {
  const v = String(raw || '').split('|');
  return { rev: v[0] || '', tails: new Set(v[1] ? v[1].split(',') : []) };
}
const isHiddenPhoto_ = (h, id) => h.tails.has(String(id).slice(-PHOTO_TAIL));

function setHiddenPhotos_(key, ids, on) {
  if (!findFolder_(key, true)) return { ok: false, error: 'Album not found' };
  const wanted = (Array.isArray(ids) ? ids : []).filter(id => /^[\w-]{20,100}$/.test(id)).map(id => id.slice(-PHOTO_TAIL));
  if (!wanted.length) return { ok: false, error: 'Photo not found' };
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) return { ok: false, error: 'Busy' };
  try {
    const store = PropertiesService.getScriptProperties();
    const now = hiddenPhotos_(store.getProperty('hp:' + key)).tails;
    wanted.forEach(t => { if (on) now.add(t); else now.delete(t); });
    if (now.size > MAX_HIDDEN_PHOTOS) return { ok: false, error: 'Too many hidden photos' };
    const rev = String(Date.now());
    store.setProperty('hp:' + key, rev + '|' + [...now].join(','));
    return { ok: true, photoRev: rev, hiddenPhotoCount: now.size };
  } finally {
    lock.releaseLock();
  }
}

function setHidden_(ids, on) {
  const known = new Set(getFolders_().map(f => f.key));
  const wanted = (Array.isArray(ids) ? ids : []).filter(id => known.has(id));
  if (!wanted.length) return { ok: false, error: 'Album not found' };
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) return { ok: false, error: 'Busy' };
  try {
    const store = PropertiesService.getScriptProperties();
    const now = new Set(hiddenKeys_(store.getProperty('hiddenAlbums')).filter(id => known.has(id)));
    wanted.forEach(id => { if (on) now.add(id); else now.delete(id); });
    if (now.size > 550) return { ok: false, error: 'Too many hidden albums' };   // Script Properties จำกัด 9 KB ต่อค่า
    store.setProperty('hiddenAlbums', JSON.stringify([...now]));
    return { ok: true, hidden: [...now] };
  } finally {
    lock.releaseLock();
  }
}

function doGet(e) {
  const p = (e && e.parameter) || {};
  if (ROOT_FOLDER_ID === 'PUT_FOLDER_' + 'ID_HERE') return json_({ ok: false, error: 'ROOT_FOLDER_ID is not set' });
  try {
    switch (p.action || 'albums') {
      case 'albums': return json_(albumsResponse_(p.offset, p.limit));
      case 'album': return json_(albumResponse_(p.id, p.offset, p.limit));
      case 'view': return json_(bump_('v', p.id, 1));
      case 'like': return json_(bump_('l', p.id, p.on === '0' ? -1 : 1));
      case 'clearCache': return json_(clearCacheResponse_(p.token));
      default: return json_({ ok: false, error: 'Unknown action' });
    }
  } catch (err) {
    console.error(err);
    return json_({ ok: false, error: /not found|File not/i.test(err.message) ? 'Cannot read root folder' : 'Server error' });
  }
}

// ───────────── คำตอบของ API ─────────────

/** ตัดรายการตาม offset/limit คืน { items, page } โดย page.nextOffset เป็น null เมื่อหมดแล้ว */
function paginate_(list, offset, limit, max) {
  const from = Math.max(0, Math.floor(Number(offset)) || 0);
  const size = Math.min(max, Math.max(1, Math.floor(Number(limit)) || max));
  const next = from + size;
  return { items: list.slice(from, next), page: { total: list.length, offset: from, nextOffset: next < list.length ? next : null } };
}

/** all = รวมอัลบั้มที่แอดมินซ่อน ใช้เฉพาะคำขอที่มีรหัสแอดมิน */
function albumsResponse_(offset, limit, all) {
  const props = PropertiesService.getScriptProperties().getProperties();
  const hidden = new Set(hiddenKeys_(props.hiddenAlbums));
  const albums = [], skipped = [], partial = [];
  let closedAlbums = 0, blockedFolders = 0;
  getFolders_().forEach(f => {
    if (hidden.has(f.key) && !all) return;      // ไม่ส่งทั้งชื่อ รหัส และปก
    try {                                       // อัลบั้มเดียวพังต้องไม่ทำให้ทั้ง endpoint พัง
      const s = readStat_(props, f.key);
      const status = s ? s.status : 'pending';
      const warn = Boolean(s && (s.blocked || s.unreadable));
      if (s) blockedFolders += s.blocked;
      if (s && s.count === 0) skipped.push(status === 'blocked' ? { id: f.key, reason: status } : { id: f.key, title: f.title, reason: status, videoCount: s.videos });
      if (status === 'blocked') { closedAlbums++; return; }   // ยังไม่เปิดสิทธิ์ทั้งอัลบั้ม ไม่ส่งชื่อออกไป
      if (warn) partial.push(f.key);
      const hp = hiddenPhotos_(props['hp:' + f.key]);
      const covers = s ? s.covers.filter(id => !isHiddenPhoto_(hp, id)) : [];   // ปกที่ถูกซ่อนใช้รูปคะแนนรองลงมาแทน
      albums.push(Object.assign(hidden.has(f.key) ? { hidden: true } : {}, {
        id: f.key, title: f.title, category: f.category, date: f.date, dateEnd: f.dateEnd,
        status: status,                         // ok | pending | error | empty | video_only | forbidden_only
        photoCount: s && !(status === 'error' && !s.count) ? Math.max(0, s.count - hp.tails.size) : null,
        photoRev: hp.rev,                       // เปลี่ยนเมื่อซ่อน/กู้คืนรูป เว็บจะไม่ใช้แคชเก่าของอัลบั้มนี้
        coverId: covers[0] || null,
        coverIds: covers,            // ตัวสำรองเรียงตามคะแนน ใช้เมื่อปกแรกเปิดไม่ได้
        views: Number(props['v:' + f.key] || 0),
        likes: Number(props['l:' + f.key] || 0),
        videoCount: s ? s.videos : 0,           // นับเฉพาะอัลบั้มที่ไม่มีรูป
        permissionWarning: warn
      }));
    } catch (err) {
      console.warn(f.title + ': ' + err.message);
      skipped.push({ id: f.key, title: f.title, reason: 'error' });
    }
  });
  const cut = paginate_(albums, offset, limit, ALBUMS_PER_PAGE);
  return {
    ok: true,
    version: CODE_VERSION,
    updatedAt: new Date().toISOString(),
    stats: {
      albumCount: albums.filter(a => a.photoCount !== 0).length,
      photoCount: albums.reduce((n, a) => n + (a.photoCount || 0), 0),
      categoryCount: new Set(albums.map(a => a.category)).size
    },
    categories: CATEGORY_NAMES,
    skippedAlbums: skipped,
    // ส่งเฉพาะจำนวนและรหัสอัลบั้ม เพราะ API นี้เปิดสาธารณะ ดูชื่อและลิงก์โฟลเดอร์ได้จาก auditPermissions()
    permissionWarning: blockedFolders || partial.length ? {
      message: 'พบโฟลเดอร์ที่คนทั่วไปเปิดรูปไม่ได้หรือสคริปต์อ่านไม่ได้ ให้รัน auditPermissions() เพื่อดูรายชื่อ',
      blockedFolders: blockedFolders,
      closedAlbums: closedAlbums,
      partialAlbumIds: partial
    } : null,
    page: cut.page,
    albums: cut.items
  };
}

function albumResponse_(key, offset, limit, all) {
  const f = findFolder_(key, all);                 // อัลบั้มที่ถูกตัดไม่อยู่ในรายการ จึงขอด้วยรหัสตรงๆ ก็ไม่ได้
  if (!f) return { ok: false, error: 'Album not found' };
  let data = cacheGet_('album_' + key);
  if (!data) {
    const listed = listImages_(f.id);
    data = albumData_(listed, splitByAccess_(listed.images));
    cachePut_('album_' + key, data, data.photos.length && !listed.unreadable ? PHOTO_CACHE_SECONDS : EMPTY_CACHE_SECONDS);
  }
  const hp = hiddenPhotos_(PropertiesService.getScriptProperties().getProperty('hp:' + key));
  const list = all ? data.photos.map(p => (isHiddenPhoto_(hp, p.id) ? Object.assign({ hidden: true }, p) : p))
    : data.photos.filter(p => !isHiddenPhoto_(hp, p.id));
  const cut = paginate_(list, offset, limit, PHOTOS_PER_PAGE);
  return { ok: true, page: cut.page, album: { id: key, photoRev: hp.rev, title: f.title, category: f.category, date: f.date, dateEnd: f.dateEnd, photos: cut.items, permissionWarning: data.permissionWarning } };
}

function albumData_(listed, found) {
  const score = scorer_(found.open);
  return {
    photos: found.open.map(i => {
      const m = i.imageMediaMetadata || {};
      const turned = (m.rotation || 0) % 2 === 1;
      const raw = imageKind_(i) === 'raw' ? { raw: true } : {};
      return Object.assign(raw, { id: i.id, name: i.name, width: (turned ? m.height : m.width) || null, height: (turned ? m.width : m.height) || null, q: Math.round(score(i)) });
    }),
    permissionWarning: found.blockedFolders || listed.unreadable ? {
      message: 'บางโฟลเดอร์ในอัลบั้มนี้ยังไม่ได้เปิดสิทธิ์ให้คนทั่วไปดู',
      blockedFolders: found.blockedFolders + listed.unreadable,
      hiddenPhotos: found.hidden
    } : null
  };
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

const FOLDER_MIME = 'application/vnd.google-apps.folder';

function getFolders_() {
  const cached = cacheGet_('albums');
  if (cached) return cached;
  const folders = driveList_("'" + ROOT_FOLDER_ID + "' in parents and trashed = false and mimeType = '" + FOLDER_MIME + "'", 'id,name')
    .filter(f => !isHiddenAlbum_(f.name))
    .map(f => Object.assign({ id: f.id, key: publicKey_(f.id) }, parseFolderName_(f.name)))
    .sort((a, b) => (b.date || '').localeCompare(a.date || ''));
  cachePut_('albums', folders, FOLDER_CACHE_SECONDS);
  return folders;
}

function findFolder_(key, all) {
  if (!key || (!all && hiddenKeys_(PropertiesService.getScriptProperties().getProperty('hiddenAlbums')).indexOf(key) !== -1)) return undefined;
  return getFolders_().find(f => f.key === key);
}

/** รหัสอัลบั้มที่ส่งออกเว็บ ไม่ใช่ ID โฟลเดอร์จริง คนดูจึงเปิดโฟลเดอร์ใน Drive จากรหัสนี้ไม่ได้ */
function publicKey_(id) {
  return Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, id)).slice(0, 12);
}

const RAW_EXT = /\.(arw|dng|cr2|cr3|nef|raf|orf|rw2)$/i;
const WEB_EXT = /\.(jpe?g|png|webp|gif|heic|heif|bmp|tiff?)$/i;
const WEB_MIME = /^image\/(jpeg|png|webp|gif|heic|heif|bmp|tiff)$/;
const IMAGE_FIELDS = 'id,name,mimeType,size,hasThumbnail,imageMediaMetadata(width,height,rotation,exposureTime,isoSpeed)';

/** 'web' = แสดงได้, 'raw' = ต้นฉบับกล้องที่ Drive มีภาพพรีวิว, null = ไม่ใช่รูป */
function imageKind_(f) {
  if (f.name.startsWith('.')) return null;      // ไฟล์ขยะจาก macOS เช่น ._A7307353.JPG
  if (WEB_MIME.test(f.mimeType) && !RAW_EXT.test(f.name)) return 'web';
  if (/^image\//.test(f.mimeType) && RAW_EXT.test(f.name)) return 'raw';
  // อัปโหลดมาแล้ว Drive ระบุชนิดไม่ถูก ใช้นามสกุลไฟล์ และต้องมีภาพย่อยืนยันว่าเปิดได้จริง
  if (f.mimeType === 'application/octet-stream' && f.hasThumbnail) return WEB_EXT.test(f.name) ? 'web' : RAW_EXT.test(f.name) ? 'raw' : null;
  return null;
}

/**
 * รูปทั้งหมดในอัลบั้ม ไล่ทุกชั้น เรียงตามโฟลเดอร์แล้วตามชื่อไฟล์
 * ลำดับที่เลือกใช้: รูปที่แต่งแล้ว → รูปในโฟลเดอร์ต้นฉบับ → ไฟล์ RAW (ใช้ภาพพรีวิวของ Drive)
 * คืน { images, unreadable, forbidden, videos }
 */
function listImages_(albumId) {
  const path = {};
  path[albumId] = '';
  const out = { web: [], raw: [], unreadable: 0, forbidden: 0, videos: 0 };
  const drafts = [];

  const walk = (start, collectDrafts) => {
    let level = start;
    for (let depth = 0; depth < MAX_DEPTH && level.length; depth++) {
      const next = [];
      listChildren_(level, out).forEach(f => {
        const parent = f.parentId;
        const base = path[parent];
        if (f.mimeType === FOLDER_MIME) {
          if (f.id in path) return;
          const name = f.name.trim();
          if (CAMERA_SUBFOLDERS.test(name)) return;
          if (isSensitive_(name)) { out.forbidden++; return; }
          path[f.id] = base + f.name + '/';
          if (collectDrafts && DRAFT_SUBFOLDERS.some(re => re.test(name))) drafts.push(f.id);
          else next.push(f.id);
          return;
        }
        if (/^video\//.test(f.mimeType)) { if (!f.name.startsWith('.')) out.videos++; return; }
        const kind = imageKind_(f);
        if (!kind) return;
        if (isSensitive_(f.name)) { out.forbidden++; return; }
        f.sortKey = base + f.name;
        f.folder = parent;
        out[kind].push(f);
      });
      level = next;
    }
  };

  walk([albumId], true);
  if (!out.web.length && drafts.length) walk(drafts, false);
  const images = out.web.length ? out.web : out.raw;
  images.sort((a, b) => (a.sortKey < b.sortKey ? -1 : a.sortKey > b.sortKey ? 1 : 0));
  return { images: images, unreadable: out.unreadable, forbidden: out.forbidden, videos: out.videos };
}

/**
 * ถามลูกของหลายโฟลเดอร์พร้อมกัน แยกคำขอละหนึ่งโฟลเดอร์
 * ห้ามรวมเป็น "'A' in parents or 'B' in parents" เพราะกับโฟลเดอร์ที่แชร์ผ่านลิงก์
 * พบว่ารายการอาจว่างโดยไม่แจ้ง error ทำให้รูปในโฟลเดอร์ซ้อนหาย
 * คืน [{ id, files, error }] ตามลำดับ ids
 */
function listByFolder_(ids, filter, fields) {
  const done = {};
  let jobs = ids.map(id => ({ id: id, pageToken: null, tries: 0 }));
  ids.forEach(id => { done[id] = { id: id, files: [], error: null }; });
  const headers = { Authorization: 'Bearer ' + ScriptApp.getOAuthToken() };
  while (jobs.length) {
    const batch = jobs.splice(0, 20);
    const responses = UrlFetchApp.fetchAll(batch.map(job => {
      const query = {
        q: "'" + job.id + "' in parents and trashed = false" + (filter ? ' and (' + filter + ')' : ''),
        pageSize: 1000, fields: 'nextPageToken,files(' + fields + ')', supportsAllDrives: true, includeItemsFromAllDrives: true
      };
      if (job.pageToken) query.pageToken = job.pageToken;
      return {
        url: 'https://www.googleapis.com/drive/v3/files?' + Object.keys(query).map(k => k + '=' + encodeURIComponent(query[k])).join('&'),
        headers: headers, muteHttpExceptions: true
      };
    }));
    let wait = 0;
    responses.forEach((res, i) => {
      const job = batch[i], code = res.getResponseCode(), text = res.getContentText();
      if (code === 200) {
        const data = JSON.parse(text);
        (data.files || []).forEach(f => done[job.id].files.push(f));
        if (data.nextPageToken) jobs.push({ id: job.id, pageToken: data.nextPageToken, tries: 0 });
      } else if (job.tries < 3 && (code === 429 || code >= 500 || (code === 403 && /rateLimit|quota/i.test(text)))) {
        job.tries++;
        wait = Math.max(wait, 1000 * Math.pow(2, job.tries));
        jobs.push(job);
      } else {
        // ทางสำรอง: ถามโฟลเดอร์เดียวกันผ่านบริการ Drive ของ Apps Script
        try { done[job.id].files = driveList_("'" + job.id + "' in parents and trashed = false" + (filter ? ' and (' + filter + ')' : ''), fields); }
        catch (err) { done[job.id].error = 'Drive ' + code + ': ' + text.slice(0, 200); }
      }
    });
    if (wait) Utilities.sleep(wait);
  }
  return ids.map(id => done[id]);
}

const CHILD_FILTER = "mimeType contains 'image/' or mimeType contains 'video/' or mimeType = '" + FOLDER_MIME + "' or mimeType = 'application/octet-stream'";

/** ลูกของทุกโฟลเดอร์ในชั้นนี้ โฟลเดอร์ที่อ่านไม่ได้จะถูกนับ ไม่ทำให้ทั้งอัลบั้มพัง */
function listChildren_(ids, out) {
  const files = [];
  listByFolder_(ids, CHILD_FILTER, IMAGE_FIELDS).forEach(r => {
    if (r.error) { out.unreadable++; console.warn(r.error); }
    r.files.forEach(f => { f.parentId = r.id; files.push(f); });
  });
  return files;
}

/** ฟังก์ชันให้คะแนนรูปจากข้อมูลไฟล์ (ไม่ได้เปิดดูภาพ) เทียบกับรูปอื่นในอัลบั้มเดียวกัน */
function scorer_(images) {
  const size = i => {
    const m = i.imageMediaMetadata || {};
    const turned = (m.rotation || 0) % 2 === 1;
    return { w: (turned ? m.height : m.width) || 0, h: (turned ? m.width : m.height) || 0 };
  };
  // ภาพเบลอหรือมืดบีบอัดได้เล็กกว่าภาพคมในอัลบั้มเดียวกัน จึงใช้ไบต์ต่อพิกเซลเทียบค่ากลาง
  const density = i => { const s = size(i); return s.w && s.h && i.size ? Number(i.size) / (s.w * s.h) : 0; };
  const known = images.map(density).filter(Boolean).sort((a, b) => a - b);
  const median = known.length ? known[Math.floor(known.length / 2)] : 0;

  return i => {
    const s = size(i), m = i.imageMediaMetadata || {};
    const ratio = s.h ? s.w / s.h : 0;
    let n = !ratio ? 15 : ratio >= 1.25 && ratio <= 1.9 ? 40 : ratio > 1.9 ? 15 : ratio >= 1 ? 25 : 0;
    n += Math.min(1, s.w * s.h / 6e6) * 20;
    n += median && density(i) ? Math.min(1.5, density(i) / median) / 1.5 * 25 : 10;
    if (m.exposureTime > 1 / 30) n -= 10;       // เสี่ยงภาพสั่น
    if (m.isoSpeed > 6400) n -= 5;              // นอยส์สูง
    if (SELECTED_SUBFOLDERS.test(i.sortKey)) n += 15;
    if (i.hasThumbnail === false) n -= 50;
    return n;
  };
}

/** รหัสรูปที่คะแนนสูงสุด 4 รูป */
function pickCovers_(images) {
  const score = scorer_(images);
  return images.map((i, n) => ({ id: i.id, s: score(i), n: n })).sort((a, b) => b.s - a.s || a.n - b.n).slice(0, 4).map(x => x.id);
}

/** ทำไมอัลบั้มนี้ไม่มีรูป พร้อมจำนวนวิดีโอ */
function emptyReason_(listed) {
  return { status: listed.forbidden ? 'forbidden_only' : listed.videos ? 'video_only' : 'empty', videos: listed.videos };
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
    let res;
    for (let attempt = 0; !res; attempt++) {
      try {
        res = Drive.Files.list({
          q: q, pageSize: 1000, pageToken: pageToken,
          fields: 'nextPageToken, files(' + fields + ')',
          supportsAllDrives: true, includeItemsFromAllDrives: true
        });
      } catch (err) {
        if (attempt >= 2 || !/rate|quota|internal|backend|timeout|timed out|empty response|5\d\d/i.test(err.message)) throw err;
        Utilities.sleep(1000 * Math.pow(2, attempt));     // ปัญหาชั่วคราว ลองใหม่
      }
    }
    (res.files || []).forEach(f => out.push(f));
    pageToken = res.nextPageToken;
  } while (pageToken);
  return out;
}

// ───────────── นับรูป/หาหน้าปกเบื้องหลัง ─────────────

/** ทำงานได้ครั้งละ 4.5 นาที ถ้ายังไม่ครบทุกอัลบั้มจะตั้งเวลาทำต่อเอง */
function refreshStats() {
  const lock = LockService.getUserLock();
  if (!lock.tryLock(1000)) {                 // รอบก่อน (อาจเป็นโค้ดรุ่นเก่า) ยังนับอยู่ ให้ลองใหม่เองแทนการหยุดเงียบๆ
    if (!ScriptApp.getProjectTriggers().some(t => t.getHandlerFunction() === 'continueStats')) ScriptApp.newTrigger('continueStats').timeBased().after(5 * 60 * 1000).create();
    console.log('มีรอบนับอื่นทำงานอยู่ จะเริ่มนับให้เองในอีก 5 นาที');
    return;
  }
  try {
    ScriptApp.getProjectTriggers()
      .filter(t => t.getHandlerFunction() === 'continueStats')
      .forEach(t => ScriptApp.deleteTrigger(t));

    const started = Date.now();
    const store = PropertiesService.getScriptProperties();
    const props = store.getProperties();
    const age = f => { const s = readStat_(props, f.key); return s ? s.at : 0; };
    // ยังไม่เคยนับมาก่อน แล้วเก่าสุด อัลบั้มที่เพิ่งนับไม่ถึง 20 ชม. ข้ามไป
    // เพื่อไม่ให้เกินโควตา UrlFetch 20,000 ครั้งต่อวัน ส่วนที่ว่างหรืออ่านไม่ครบนับซ้ำหลัง 1 ชม.
    const fresh = f => { const s = readStat_(props, f.key); return s && Date.now() - s.at < (s.count && !s.unreadable && s.status !== 'error' ? 20 : 1) * 3600 * 1000; };
    const queue = getFolders_().filter(f => !fresh(f)).sort((a, b) => age(a) - age(b));
    const missing = queue.filter(f => age(f) === 0).length;

    let done = 0;
    for (const f of queue) {
      if (Date.now() - started > 4.5 * 60 * 1000) break;
      try {
        const listed = listImages_(f.id);
        const found = splitByAccess_(listed.images);
        if (found.open.length) cachePut_('album_' + f.key, albumData_(listed, found), listed.unreadable ? EMPTY_CACHE_SECONDS : PHOTO_CACHE_SECONDS);   // อัลบั้มใหญ่จะเปิดได้ทันที
        const none = found.open.length ? { status: 'ok' } : found.blockedFolders ? { status: 'blocked' } : listed.unreadable ? { status: 'error' } : emptyReason_(listed);
        writeStat_(store, f.key, { count: found.open.length, covers: pickCovers_(found.open), blocked: found.blockedFolders, status: none.status, unreadable: listed.unreadable, videos: none.videos });
      } catch (err) {
        console.warn('อ่านอัลบั้มไม่ได้ ' + f.title + ': ' + err.message);
        const old = readStat_(props, f.key) || { count: 0, covers: [], blocked: 0 };   // คงจำนวนและปกเดิมไว้
        writeStat_(store, f.key, { count: old.count, covers: old.covers, blocked: old.blocked, status: 'error', unreadable: 1 });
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

function writeStat_(store, key, s) {
  store.setProperty('s4:' + key, [s.count, s.covers.join(','), Date.now(), s.blocked, s.status, s.unreadable, s.videos || 0].join('|'));
}

function readStat_(props, key) {
  const raw = props['s4:' + key];
  if (!raw) return null;
  const v = raw.split('|');
  return { count: Number(v[0]), covers: v[1] ? v[1].split(',') : [], at: Number(v[2]), blocked: Number(v[3]), status: v[4], unreadable: Number(v[5]), videos: Number(v[6] || 0) };
}

// ───────────── แคช (บีบอัด + แบ่งชิ้น เพราะจำกัด 100KB ต่อคีย์) ─────────────

// คีย์: albums, album_<id>   ส่วนสถิติ (จำนวนรูป ปก วิว ถูกใจ) เก็บใน Script Properties
// เพราะแคชอยู่ได้นานสุด 6 ชม. และอาจหายก่อนกำหนด
let cacheVersion_ = null;
let signature_ = null;
/** แก้รายการที่ต้องตัดแล้วแคชเก่าใช้ไม่ได้ทันที */
function configSignature_() {
  if (signature_ === null) {
    const text = ['v4', ROOT_FOLDER_ID, TRANSCRIPT].concat(SENSITIVE, HIDE_ALBUMS, DRAFT_SUBFOLDERS).map(String).join('|');
    signature_ = Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, text)).slice(0, 8);
  }
  return signature_;
}
function cacheKey_(name) {
  if (cacheVersion_ === null) cacheVersion_ = PropertiesService.getScriptProperties().getProperty('cacheVersion') || '0';
  return cacheVersion_ + ':' + configSignature_() + ':' + name;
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
