# คู่มือติดตั้ง SKP GALLERY

เว็บ static ล้วน (HTML + Tailwind + Vanilla JS) ดึงอัลบั้มจาก Google Drive ผ่าน Google Apps Script
เปิด `index.html` ดูได้เลย ถ้ายังไม่ใส่ลิงก์ API จะเห็นข้อมูลตัวอย่าง

## ไฟล์ในโปรเจกต์

| ไฟล์ | หน้าที่ |
|---|---|
| `index.html` | โครงหน้าเว็บ |
| `js/config.js` | **ไฟล์เดียวที่ต้องแก้:** ลิงก์ API ข้อมูลติดต่อ โซเชียล |
| `settings.json` | ธีม รายการซ่อน และรายการปักหมุดที่ทุกคนเห็น (Export จากแผงแอดมิน) |
| `js/settings.js`, `js/admin.js` | ฉบับร่างของแอดมิน และแผงแอดมิน |
| `js/select.js` | กติกาคัด 20 ถึง 50 รูป |
| `js/curation.js`, `public/curation-manifest.json`, `public/curation/` | ผลคัดรูปจากสคริปต์ |
| `scripts/curate-photos.mjs` | สคริปต์คัดรูป รันบนเครื่องเท่านั้น |
| `js/api.js` | เรียก Apps Script และแคช 2 ชั้น |
| `js/app.js` | การแสดงผลและการทำงานทั้งหมด |
| `js/demo-data.js` | ข้อมูลตัวอย่าง |
| `assets/` | โลโก้ และ CSS ที่คอมไพล์แล้ว |
| `scripts/apps-script/Code.gs`, `appsscript.json` | API |
| `scripts/apps-script/PermissionAudit.gs` | ตรวจสิทธิ์โฟลเดอร์ (แยกเป็นอีกโปรเจกต์) |
| `src/input.css`, `tailwind.config.js`, `package.json` | ใช้เมื่อแก้คลาส Tailwind เท่านั้น |

## 1. ตั้งสิทธิ์ Google Drive

โฟลเดอร์หลักและโฟลเดอร์ย่อยทั้งหมดต้องเป็น **ทุกคนที่มีลิงก์ → ผู้มีสิทธิ์อ่าน**
อย่าใช้ "เอดิเตอร์" เพราะทุกคนที่มีลิงก์จะลบหรือแก้รูปได้

ตรวจทั้งหมดในครั้งเดียว:

1. ไปที่ script.google.com → **New project** (แยกจาก API) แล้ววาง `PermissionAudit.gs`
2. กด **+** ข้าง Services → เลือก **Google Drive API** v3 → Add
3. เลือก `auditPermissions` → Run ผลอยู่ใน Execution log และ Google Sheets (ลิงก์อยู่ใน log)
4. ถ้าต้องการให้สคริปต์ตั้งสิทธิ์ ให้รัน `fixPermissions` ค่าเริ่มต้นเป็นโหมดซ้อม แก้ `DRY_RUN` เป็น `false` เมื่อตรวจรายการแล้ว

บัญชีที่รันต้องเป็นเจ้าของหรือเอดิเตอร์จึงจะเห็นบทบาทและตั้งสิทธิ์ได้

## 2. ติดตั้ง API

1. script.google.com → **New project**
2. Project Settings → ติ๊ก **Show "appsscript.json" manifest file in editor**
3. วาง `appsscript.json` และ `Code.gs` ทับของเดิม แล้วบันทึก
   แก้ `ROOT_FOLDER_ID` ใน Apps Script เป็น ID ของโฟลเดอร์หลัก (อย่า commit ID จริง เพราะ repo เป็นสาธารณะ) `PermissionAudit.gs` ก็เช่นกันที่ `AUDIT_ROOT_ID`
4. เลือกฟังก์ชัน `setup` → **Run** → อนุญาตสิทธิ์
   สคริปต์จะนับรูปและหาหน้าปก รอบละไม่เกิน 4.5 นาที แล้วทำต่อเองจนครบ รูปมีมาก รอบแรกอาจใช้เวลาหลายรอบ ระหว่างนั้นการ์ดจะขึ้นว่า "กำลังนับรูป"
5. **Deploy → New deployment → Web app**: Execute as = **Me**, Who has access = **Anyone**
6. คัดลอกลิงก์ที่ลงท้ายด้วย `/exec` ไปวางในแผงแอดมินแล้วกดทดสอบ หรือใส่ `API_URL` ใน `js/config.js`

### อัปเดต `Code.gs` ภายหลัง (ลิงก์ `/exec` ไม่เปลี่ยน)

1. วาง `Code.gs` ใหม่ทับของเดิมทั้งไฟล์ และตรวจว่า `ROOT_FOLDER_ID` เป็น ID จริง
2. กด **Ctrl+S** ถ้าไม่บันทึก ตัวที่ Deploy จะเป็นโค้ดเก่า
3. **Deploy → Manage deployments** → เลือกรายการเดิม → รูปดินสอ → Version: **New version** → **Deploy**
4. เลือกฟังก์ชัน `setup` → **Run**
5. เปิดลิงก์ `/exec?action=albums&limit=1` ต้องเห็น `"version":6` ถ้าไม่มี แปลว่ายังเป็นโค้ดเก่า

### ลบหรือซ่อนอัลบั้มและรูปออกจากเว็บ

ปุ่ม "ลบออกจากเว็บ" ในโหมดแอดมินย้ายอัลบั้มหรือรูปไปถังขยะเว็บและกู้คืนได้ ไม่ลบไฟล์ใน Google Drive ถ้าขึ้นว่า "ซ่อนเฉพาะเครื่องนี้" แปลว่าคนอื่นยังเห็น ทำให้มีผลกับทุกคนได้ 2 ทาง

- **รหัสเผยแพร่ (แนะนำ ต้องใช้ Code.gs รุ่น 6):** รัน `createAdminKey` ใน Apps Script คัดลอกรหัสจาก log แล้ววางในแผงแอดมิน > คัดกรองอัลบั้ม API จะตัดออกตั้งแต่ต้นทาง
- **settings.json:** กด Export settings.json ในแผงแอดมิน แล้วอัปโหลดทับไฟล์เดิมที่ root ของ repo เว็บจะกรองออกทุกหน้า แต่ชื่ออัลบั้มยังอยู่ใน JSON ของ API

ห้ามใส่รหัสใน repo ถ้ารหัสหลุดให้รัน `createAdminKey` อีกครั้ง ทั้งสองทางไม่ปิดลิงก์ Drive เรื่องส่วนตัวต้องย้ายออกจากโฟลเดอร์ที่แชร์

อัลบั้มไหนยังขึ้นว่าไม่มีรูป ให้ใส่ชื่อใน `diagnoseAlbum` แล้วกด Run จะเห็นจำนวนรูปของทุกโฟลเดอร์ย่อยใน log

ปรับได้ที่ต้นไฟล์ `Code.gs`: `SENSITIVE` (ข้อมูลอ่อนไหว ตัดทั้งอัลบั้ม โฟลเดอร์ย่อย และไฟล์), `HIDE_ALBUMS` (อัลบั้มที่ไม่ต้องการแสดง), `DRAFT_SUBFOLDERS`, `CATEGORY_RULES`
ระบุหมวดเองได้ในชื่อโฟลเดอร์ เช่น `69-12-19 [กีฬาสี] แข่งขันกีฬาสีครู`

**ตรวจความเป็นส่วนตัว:** รัน `checkPrivacy` ก่อน Deploy และทุกครั้งที่แก้ `SENSITIVE` log จะบอกอัลบั้มที่ถูกตัด และยืนยันว่าไม่มีหลุดใน JSON การตัดนี้มีผลเฉพาะเว็บ คนที่มีลิงก์ Drive ยังเปิดได้ ของที่ห้ามเผยแพร่ต้องย้ายออกจากโฟลเดอร์ที่แชร์

**คลังขนาดใหญ่:** `refreshStats` นับทีละรอบไม่เกิน 4.5 นาทีและทำต่อเอง API แบ่งหน้าได้ด้วย `offset` และ `limit` (อัลบั้ม 500 ต่อหน้า รูป 2,000 ต่อหน้า) หน้าเว็บขอต่อเองจน `nextOffset` เป็น `null`

**รหัสล้างแคช (ไม่บังคับ):** Project Settings → Script Properties → เพิ่ม `CLEAR_CACHE_TOKEN` แล้วใส่รหัสเดียวกันในแผงแอดมินของเว็บ ถ้าไม่ตั้ง ใครก็กดล้างได้ แต่จำกัดนาทีละครั้ง

## 3. ขึ้น GitHub Pages

ก่อน push ทุกครั้งให้รัน `bash scripts/preflight.sh` (Windows ใช้ Git Bash) เพื่อตรวจขนาดไฟล์และไฟล์ที่ไม่ควรขึ้น repo

1. Settings > Pages > Source: **GitHub Actions** (ตั้งครั้งเดียว)
2. push เข้า `main` แล้ว `.github/workflows/deploy.yml` จะคอมไพล์ CSS และเผยแพร่ให้เอง ดูผลได้ที่แท็บ Actions
3. เปิด https://nrealdying-arch.github.io/SKPGallery/

workflow ส่งขึ้นเว็บเฉพาะ `index.html`, `settings.json`, `assets/`, `js/` และ `public/` (`.nojekyll` มีไว้เผื่อเปลี่ยนไป deploy จาก branch)
ทุก path เป็นแบบ relative จึงใช้กับ subpath ได้เลย
Vercel: Import repository → Framework Preset: **Other** → ใน Build and Output Settings ให้ Override **Build Command** เป็นค่าว่าง และ **Output Directory** เป็น `.` → Deploy

`API_URL` เปิดเผยในหน้าเว็บได้ เพราะ API อ่านได้อย่างเดียวและไม่ส่ง ID โฟลเดอร์ออกไป อย่าใส่รหัสใดๆ ใน `config.js`

## 4. การแคช

| ชั้น | เก็บอะไร | อายุ |
|---|---|---|
| Map ในหน่วยความจำ | ทุกอย่างที่โหลดแล้ว | จนปิดแท็บ |
| localStorage | รายชื่ออัลบั้ม + 8 อัลบั้มล่าสุด | 20 นาที (`CACHE_MINUTES`) |
| CacheService | `albums`, `album_<id>` (บีบอัดและแบ่งชิ้นละไม่เกิน 100 KB) | 5 นาที / 6 ชม. |
| Script Properties | สถิติ: จำนวนรูป ปก วิว ถูกใจ | ถาวร อัปเดตทุก 2 ชม. |

สถิติไม่ได้เก็บใน CacheService เพราะแคชอยู่ได้ไม่เกิน 6 ชม. และการนับใหม่ใช้เวลานาน
แคชหมดอายุแล้วเว็บจะแสดงของเดิมทันที แล้วอัปเดตเบื้องหลัง

## 5. วิธีทดสอบ (F12 → Network)

- **API:** เปิด `<ลิงก์ /exec>?action=albums` ต้องได้ JSON ที่ขึ้นต้นด้วย `{"ok":true`
- **ไม่มี preflight:** กรอง `exec` ต้องเห็นเฉพาะ GET (302 แล้ว 200) ไม่มี OPTIONS
- **แคช:** โหลดหน้าซ้ำภายใน 20 นาที ต้องไม่มีคำขอ `action=albums`
- **ล้างแคช:** ล็อกอินแอดมินแล้วกด "รีเฟรชข้อมูล (clearCache)" ต้องเห็น `clearCache` ตามด้วย `albums`
- **ยกเลิกคำขอ:** เปิดอัลบั้มแล้วรีบกดกลับ คำขอ `action=album` ต้องขึ้น (canceled) ส่วนการค้นหาและเปลี่ยนหมวดกรองในเครื่อง ไม่ส่งคำขอใหม่
- **Lazy loading:** กรอง Img แล้วเลื่อนลง รูปจะทยอยโหลด
- **สิทธิ์รูป:** เปิด `https://lh3.googleusercontent.com/d/<FILE_ID>=w600` ในหน้าต่างไม่ระบุตัวตน

## 6. ปัญหาที่พบบ่อย

- **ขึ้น CORS error:** ส่วนใหญ่เป็นเพราะ Web App ไม่ได้ตั้งเป็น Anyone หรือสคริปต์ error แล้วส่งหน้า HTML กลับมา `ContentService` ตั้ง `Access-Control-Allow-Origin` เองไม่ได้ Google เป็นผู้ใส่ให้เมื่อสคริปต์ตอบสำเร็จ
- **ไม่มีตัวเลือก Anyone:** บัญชีโรงเรียนอาจถูกผู้ดูแลระบบจำกัด ให้ผู้ดูแลเปิดให้
- **บางรูปไม่ขึ้น:** ล็อกอินแอดมินแล้วเปิดอัลบั้มนั้น รูปที่เปิดไม่ได้จะมีป้ายกำกับ ถ้าเป็นทุกรูปพร้อมกัน อาจเป็น Google จำกัดการโหลดชั่วคราว
- **อัลบั้มหาย:** ล็อกอินแอดมินแล้วดู "อัลบั้มที่ผู้ใช้ทั่วไปไม่เห็น" หรือเปิด `?action=albums` แล้วดู `skippedAlbums` ซึ่งบอกเหตุผล: `empty` ไม่มีไฟล์, `video_only` มีแต่วิดีโอ, `blocked` ยังไม่เปิดสิทธิ์, `error` อ่านไม่ได้ (พร้อม `videoCount`), `forbidden_only` มีแต่โฟลเดอร์ห้ามเผยแพร่ และดู `HIDE_ALBUMS`
- **หน้าปก:** เลือกตามลำดับ แอดมินตั้งเอง, AI, คะแนนจากข้อมูลไฟล์ (แนวนอน ความละเอียด ความคม) ถ้าปกแรกเปิดไม่ได้จะใช้รูปถัดไปเอง
- **แก้คลาส Tailwind:** รัน `npm install` แล้ว `npm run css`
