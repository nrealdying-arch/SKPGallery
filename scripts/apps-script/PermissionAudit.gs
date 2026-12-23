/**
 * ตรวจสิทธิ์การแชร์ของโฟลเดอร์หลักและโฟลเดอร์ย่อยทุกชั้น
 *
 * ให้สร้างเป็นโปรเจกต์ Apps Script แยกจาก Code.gs เพราะไฟล์นี้ขอสิทธิ์แก้ไข Drive
 * ส่วน API ที่เปิดสาธารณะควรมีแค่สิทธิ์อ่าน
 * ก่อนรัน: เมนู Services (+) → เพิ่ม Google Drive API v3
 *
 *   auditPermissions()  ตรวจอย่างเดียว ไม่แก้อะไร → รายงานลง Log และ Google Sheets
 *   fixPermissions()    ลองตั้งสิทธิ์ให้โฟลเดอร์ที่ยังไม่แชร์ (ซ้อมก่อนเมื่อ DRY_RUN = true)
 */

const AUDIT_ROOT_ID = 'PUT_FOLDER_ID_HERE';

const DRY_RUN = true;    // true = แสดงว่าจะแก้อะไรบ้างโดยยังไม่แก้จริง

// fixPermissions() จะไม่เปิดโฟลเดอร์ที่ชื่อ (หรือชื่อโฟลเดอร์แม่) ตรงกับรายการนี้
const NEVER_SHARE = [/ไม่พร้อมเผยแพร่/, /ใบปพ/, /งานศพ|อภิธรรม/, /ตรวจสุขภาพ|วัคซีน/];

const STATUS = {
  OK: 'ผ่าน: ทุกคนที่มีลิงก์ดูได้',
  CLOSED: 'ยังไม่เปิด: คนทั่วไปดูไม่ได้',
  TOO_OPEN: 'เปิดเกินไป: ทุกคนที่มีลิงก์แก้ไข/แสดงความเห็นได้',
  OPEN_ROLE_UNKNOWN: 'เปิดอยู่ แต่บัญชีนี้ดูบทบาทไม่ได้',
  UNKNOWN: 'ตรวจไม่ได้ ให้เปิดดูใน Drive'
};

function auditPermissions() {
  const result = scanFolders_();
  const count = {};
  result.rows.forEach(r => { count[r.status] = (count[r.status] || 0) + 1; });
  const problems = result.rows.filter(r => r.status !== 'OK' && r.status !== 'OPEN_ROLE_UNKNOWN');

  const lines = ['ตรวจ ' + result.rows.length + ' โฟลเดอร์' + (result.complete ? '' : ' (ยังไม่ครบ หมดเวลาก่อน)')];
  Object.keys(count).forEach(s => lines.push('  ' + STATUS[s] + ' = ' + count[s]));
  problems.slice(0, 100).forEach(r => lines.push('- [' + STATUS[r.status] + '] ' + r.path + '\n  ' + r.url));
  if (problems.length > 100) lines.push('...ที่เหลือดูใน Google Sheets');
  console.log(lines.join('\n'));

  try {
    console.log('รายงานฉบับเต็ม: ' + writeSheet_(result));
  } catch (err) {
    console.warn('เขียน Google Sheets ไม่ได้: ' + err.message);
  }
  printAdvice_();
}

function fixPermissions() {
  const result = scanFolders_();
  const closed = result.rows.filter(r => r.status === 'CLOSED');
  const targets = closed.filter(r => !NEVER_SHARE.some(re => re.test(r.path)));
  console.log('ยังไม่เปิด ' + closed.length + ' โฟลเดอร์ จะตั้งสิทธิ์ ' + targets.length + ' ข้ามตาม NEVER_SHARE ' + (closed.length - targets.length));
  console.warn('การแชร์โฟลเดอร์มีผลกับทุกไฟล์และโฟลเดอร์ย่อยข้างในด้วย รวมถึงโฟลเดอร์ที่อยู่ใน NEVER_SHARE');

  let done = 0, failed = 0;
  for (const r of targets) {
    if (DRY_RUN) { console.log('[ซ้อม] จะเปิด: ' + r.path + '\n  ' + r.url); continue; }
    const hidden = result.rows.find(x => x.path.indexOf(r.path + ' / ') === 0 && NEVER_SHARE.some(re => re.test(x.path)));
    if (hidden) { console.warn('ข้าม ' + r.path + ' เพราะข้างในมี ' + hidden.path); continue; }
    try {
      Drive.Permissions.create({ type: 'anyone', role: 'reader' }, r.id, { supportsAllDrives: true });
      done++;
    } catch (err) {
      failed++;
      const why = explainError_(err);
      console.error('ตั้งสิทธิ์ไม่ได้: ' + r.path + '\n  ' + why.text + '\n  ' + r.url);
      if (why.stop) break;       // ติดนโยบายองค์กรหรือโควตา ลองต่อก็ได้ผลเดิม
    }
  }
  console.log(DRY_RUN ? 'โหมดซ้อม ยังไม่ได้แก้อะไร เปลี่ยน DRY_RUN เป็น false แล้วรันอีกครั้งเพื่อตั้งสิทธิ์จริง' : 'ตั้งสำเร็จ ' + done + ' ไม่สำเร็จ ' + failed);
  printAdvice_();
}

// ───────────── ภายใน ─────────────

function scanFolders_() {
  const started = Date.now();
  const fields = 'id,name,webViewLink,parents,permissions(type,role)';
  const root = Drive.Files.get(AUDIT_ROOT_ID, { fields: fields, supportsAllDrives: true });
  const rows = [toRow_(root, root.name)];
  const pathOf = {};
  pathOf[root.id] = root.name;
  let level = [root.id];
  let complete = true;

  while (level.length && complete) {
    const next = [];
    for (let i = 0; i < level.length; i += 30) {
      if (Date.now() - started > 4 * 60 * 1000) { complete = false; break; }
      const q = '(' + level.slice(i, i + 30).map(id => "'" + id + "' in parents").join(' or ') + ") and trashed = false and mimeType = 'application/vnd.google-apps.folder'";
      let pageToken;
      do {
        const res = Drive.Files.list({ q: q, pageSize: 1000, pageToken: pageToken, fields: 'nextPageToken, files(' + fields + ')', supportsAllDrives: true, includeItemsFromAllDrives: true });
        (res.files || []).forEach(f => {
          if (pathOf[f.id]) return;
          const parent = (f.parents || []).find(p => pathOf[p]);
          pathOf[f.id] = (parent ? pathOf[parent] + ' / ' : '') + f.name;
          rows.push(toRow_(f, pathOf[f.id]));
          next.push(f.id);
        });
        pageToken = res.nextPageToken;
      } while (pageToken);
    }
    level = next;
  }
  probeUnknown_(rows.filter(r => r.status === 'UNKNOWN'), started);
  return { rows: rows, complete: complete };
}

function toRow_(f, path) {
  let status = 'UNKNOWN';                    // Drive ไม่ส่ง permissions ให้บัญชีที่เป็นแค่ผู้อ่าน
  if (f.permissions && f.permissions.length) {
    const anyone = f.permissions.filter(p => p.type === 'anyone');
    if (!anyone.length) status = 'CLOSED';
    else status = anyone.every(p => p.role === 'reader') ? 'OK' : 'TOO_OPEN';
  }
  return { id: f.id, path: path, url: f.webViewLink || 'https://drive.google.com/drive/folders/' + f.id, status: status };
}

/** บัญชีที่ดูรายการสิทธิ์ไม่ได้ ใช้วิธีลองเปิดโฟลเดอร์แบบไม่ล็อกอินแทน */
function probeUnknown_(rows, started) {
  for (let i = 0; i < rows.length; i += 20) {
    if (Date.now() - started > 5 * 60 * 1000) return;
    const part = rows.slice(i, i + 20);
    try {
      UrlFetchApp.fetchAll(part.map(r => ({
        url: 'https://drive.google.com/embeddedfolderview?id=' + r.id, muteHttpExceptions: true, followRedirects: false
      }))).forEach((res, n) => {
        const code = res.getResponseCode();
        if (code === 200) part[n].status = 'OPEN_ROLE_UNKNOWN';
        else if ([301, 302, 303, 401, 403, 404].indexOf(code) !== -1) part[n].status = 'CLOSED';
      });
    } catch (err) {
      console.warn('ลองเปิดแบบไม่ล็อกอินไม่ได้: ' + err.message);
    }
  }
}

function explainError_(err) {
  const m = String(err && err.message || err);
  if (/publishOutNotPermitted|domainPolicy|sharing outside|outside of|administrator|policy/i.test(m)) {
    return { stop: true, text: 'นโยบาย Google Workspace ไม่อนุญาตให้แชร์นอกองค์กร ต้องให้ผู้ดูแลระบบของโรงเรียนเปิดให้ (' + m + ')' };
  }
  if (/sharingRateLimitExceeded|rateLimitExceeded|quota/i.test(m)) return { stop: true, text: 'เกินโควตาการแชร์ชั่วคราว ให้รันใหม่ภายหลัง (' + m + ')' };
  if (/insufficient|forbidden|permission|cannotShare/i.test(m)) return { stop: false, text: 'บัญชีนี้ไม่มีสิทธิ์แชร์โฟลเดอร์ ต้องให้เจ้าของเป็นคนตั้ง (' + m + ')' };
  return { stop: false, text: m };
}

function writeSheet_(result) {
  const props = PropertiesService.getScriptProperties();
  let book;
  try { book = SpreadsheetApp.openById(props.getProperty('AUDIT_SHEET_ID')); } catch (err) {
    book = SpreadsheetApp.create('SKP GALLERY - รายงานสิทธิ์โฟลเดอร์');
    props.setProperty('AUDIT_SHEET_ID', book.getId());
  }
  const order = ['CLOSED', 'TOO_OPEN', 'UNKNOWN', 'OPEN_ROLE_UNKNOWN', 'OK'];
  const safe = s => (/^[=+\-@]/.test(s) ? "'" + s : s);     // กันชื่อโฟลเดอร์ถูกอ่านเป็นสูตร
  const values = [['สถานะ', 'โฟลเดอร์', 'ลิงก์']].concat(
    result.rows.slice().sort((a, b) => order.indexOf(a.status) - order.indexOf(b.status)).map(r => [STATUS[r.status], safe(r.path), r.url]));
  const sheet = book.getSheets()[0];
  sheet.clear();
  sheet.getRange(1, 1, values.length, 3).setValues(values);
  sheet.getRange(1, 1, 1, 3).setFontWeight('bold');
  sheet.setFrozenRows(1);
  sheet.setColumnWidth(1, 300).setColumnWidth(2, 520).setColumnWidth(3, 420);
  return book.getUrl();
}

function printAdvice_() {
  console.warn([
    'ข้อจำกัดที่ควรรู้',
    '1. เห็นรายการสิทธิ์ได้เฉพาะโฟลเดอร์ที่บัญชีนี้เป็นเจ้าของหรือเอดิเตอร์ นอกนั้นใช้การลองเปิดแบบไม่ล็อกอินแทน',
    '2. ตรวจระดับโฟลเดอร์เท่านั้น ไฟล์ที่ถูกตั้งสิทธิ์แยกรายไฟล์จะไม่อยู่ในรายงาน',
    '3. บัญชีโรงเรียน (Google Workspace) อาจถูกผู้ดูแลระบบห้ามแชร์ภายนอก สคริปต์แก้ข้อนี้ไม่ได้',
    'ตรวจด้วยตนเอง: เปิดลิงก์โฟลเดอร์ → แชร์ → การเข้าถึงทั่วไป → "ทุกคนที่มีลิงก์" + "ผู้มีสิทธิ์อ่าน" แล้วเปิดลิงก์ในหน้าต่างไม่ระบุตัวตนอีกครั้ง'
  ].join('\n'));
}
