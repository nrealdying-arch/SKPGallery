---
name: skp-gallery-static
description: ดูแลและพัฒนาเว็บ SKP GALLERY แกลเลอรี่รูปกิจกรรมโรงเรียนแบบ static ล้วนบน GitHub Pages ที่ดึงข้อมูลจาก Google Drive ผ่าน Apps Script ใช้ทุกครั้งที่แก้หน้าตา อัลบั้ม ค้นหา ฟิลเตอร์ Lightbox แคช การเรียก API, Code.gs, สิทธิ์รูปใน Drive หรือเตรียม deploy ของโปรเจกต์นี้
---

# SKP GALLERY (Static)

## Summary

เว็บ HTML + Tailwind (คอมไพล์แล้ว) + Vanilla JS ไม่มีเซิร์ฟเวอร์ของตัวเอง
ข้อมูลไหลทางเดียว: Google Drive -> Apps Script Web App (JSON) -> เบราว์เซอร์

| ไฟล์ | หน้าที่ |
|---|---|
| `index.html` | โครงหน้า, ไอคอน SVG, `<dialog>` ของ Lightbox |
| `js/config.js` | ค่าที่ผู้ดูแลแก้ได้: `API_URL`, `PAGE_SIZE`, `CACHE_MINUTES`, ช่องทางติดต่อ |
| `js/api.js` | จุดเดียวที่เรียกเครือข่ายและจัดการแคช (`window.SkpApi`) |
| `js/app.js` | hash route, การแสดงผล, Lightbox, หน้า `#/admin` |
| `settings.json` | ค่าที่เผยแพร่: ธีม, `hidden`, `pinned` ทุกคนเห็นเหมือนกัน |
| `js/settings.js` | รวมฉบับเผยแพร่กับฉบับร่างใน `localStorage` และกรองค่าที่นำเข้า |
| `js/select.js` | กติกาคัด 20 ถึง 50 รูป ใช้ร่วมกันทั้งเว็บและสคริปต์ ห้ามเขียนซ้ำที่อื่น |
| `js/curation.js` | อ่าน `public/curation-manifest.json` ถ้าไม่มีให้แสดงรูปทั้งหมด |
| `scripts/curate-photos.mjs` | คัดรูปด้วย Vision AI บนเครื่อง (คีย์อยู่ใน env เท่านั้น) |
| `js/admin.js` | แผงแอดมิน (`<dialog id="drawer">`) และ session |
| `js/demo-data.js` | ข้อมูลตัวอย่างเมื่อ `API_URL` ว่าง |
| `src/input.css` -> `assets/style.css` | CSS ต้นทาง -> ไฟล์ที่หน้าเว็บใช้ |
| `scripts/apps-script/Code.gs` | JSON API (สิทธิ์อ่าน Drive เท่านั้น) |
| `scripts/apps-script/PermissionAudit.gs` | ตรวจสิทธิ์โฟลเดอร์ ต้องอยู่คนละโปรเจกต์กับ `Code.gs` |

### กฎที่ห้ามละเมิด

1. **Static เท่านั้น** ห้ามเพิ่ม Next.js API Routes, Server Actions, SSR, Node backend หรือ serverless function ถ้างานต้องใช้ฝั่งเซิร์ฟเวอร์ ให้ทำใน `Code.gs`
2. **ห้ามฝัง secret หรือ token** ใน HTML, JS, config, repo หรือ URL ที่ commit ส่วน `API_URL` เปิดเผยได้
3. **คงดีไซน์เดิม** เว้นแต่ผู้ใช้สั่งเปลี่ยน:
   - โลโก้วงกลมตราโรงเรียน (`assets/skp-emblem.png`) คู่กับชื่อ SKP GALLERY ใน Navbar ใส่ `src` ใน HTML โดยตรงพร้อม `onerror` สำรอง ห้ามให้ JS เป็นคนใส่
   - หัวข้อใหญ่ "SKP GALLERY" ใน Hero และช่องค้นหา
   - ธีมชมพู-ฟ้าสวนกุหลาบ: คลื่นชมพู `#F472B6` ฟ้า `#7DD3FC` บนพื้นขาว สีหลักกรมท่า `#1E3A7B` (คลาส `brand`) ฟอนต์ Prompt ข้อความต้องมี contrast อย่างน้อย 4.5:1
   - การ์ดอัลบั้ม: ปก 4:3, ยอดวิว/ถูกใจซ้ายบน, ป้ายหมวดขวาบน, ชื่อไม่เกิน 2 บรรทัด, วันที่และจำนวนรูป
   - ฟิลเตอร์หมวดหมู่แบบ pill, ปุ่ม "ดูอัลบั้มเพิ่มเติม", Pagination และ Footer
   - กริด: มือถือ 1, แท็บเล็ต 2 ถึง 3, เดสก์ท็อป 4 คอลัมน์
4. **ห้ามใช้ em-dash และ en-dash** ทั้งในข้อความ โค้ด และคอมเมนต์ ช่วงวันที่ใช้ `-`

## When to Use

- แก้หรือเพิ่มฟีเจอร์ใน SKP GALLERY
- แก้ `Code.gs`, รูปแบบ JSON หรือการแคช
- ไล่ปัญหา: รูปไม่ขึ้น, CORS error, ข้อมูลไม่อัปเดต, path เสียหลัง deploy
- เตรียม push ขึ้น GitHub Pages

ไม่ใช้กับเว็บอื่น หรืองานที่ผู้ใช้ตั้งใจย้ายออกจากสถาปัตยกรรม static

## Steps

### 1. อ่านก่อนแก้

อ่านไฟล์ที่เกี่ยวข้องจากตารางด้านบน แก้เฉพาะจุดที่ขอ และไม่เพิ่ม dependency ที่ต้องรันบนหน้าเว็บ

### 2. เรียก API

ทุกคำขอผ่าน `call()` ใน `js/api.js` เท่านั้น เป็น simple GET ไม่มี custom header

| คำขอ | ผลลัพธ์ |
|---|---|
| `?action=albums` | `{ ok, stats, categories, permissionWarning, skippedAlbums[], page, albums[] }` |
| `?action=album&id=<id>` | `{ ok, page, album: { photos[], permissionWarning, ... } }` |
| `?action=clearCache` | `{ ok }` แนบ `&token=` เมื่อผู้ดูแลกรอกไว้ในแผงแอดมิน |
| `?action=view&id=<id>` และ `?action=like&id=<id>&on=1` | `{ ok, value }` |

รายการยาวแบ่งหน้าด้วย `offset`/`limit` ใช้ `callPaged()` ซึ่งขอต่อจน `page.nextOffset` เป็น `null`

```js
const res = await fetch(url + '?' + new URLSearchParams(params), {
  method: 'GET', redirect: 'follow', signal: ctrl.signal
});
const data = await res.json();
if (!data.ok) throw new Error(data.error || 'API error');
```

- ใช้ `AbortController` ยกเลิกคำขออัลบั้มเมื่อเปลี่ยนหน้า และตั้ง timeout
- ค้นหาและกรองหมวดทำในเครื่องจากรายการที่โหลดแล้ว ห้ามยิง API ทุกครั้งที่พิมพ์
- คำขอที่ถูกยกเลิกไม่ใช่ข้อผิดพลาด ห้ามแสดงข้อความ error
- เครือข่ายล่ม: มีแคชให้แสดงแคชพร้อมแจ้งเวลาที่บันทึก ไม่มีแคชให้ใช้ข้อมูลตัวอย่างพร้อมป้ายสถานะและปุ่ม "ลองใหม่"
- ลิงก์ API ใช้ `apiUrl` ใน `settings.json` ก่อน แล้วจึง `API_URL` ใน `js/config.js` ต้องผ่าน `validUrl()`

### 3. แคช

ฝั่งเบราว์เซอร์ (อ่านตามลำดับ):

1. `Map` ในหน่วยความจำ
2. `localStorage` คีย์ `skp:cache:<key>` เก็บ `{ url, payload, fetchedAt, ttl }` อายุ 15 ถึง 30 นาที (ค่าเริ่มต้น 20)

ยังไม่หมดอายุให้ใช้แคชโดยไม่ยิงคำขอ หมดอายุแล้วให้แสดงของเดิมทันทีแล้วอัปเดตเบื้องหลัง (stale-while-revalidate)
ครอบ `localStorage` ด้วย try/catch เสมอ และจำกัดจำนวนอัลบั้มที่เก็บ

ฝั่ง Apps Script:

- `CacheService` คีย์ `albums` และ `album_<id>` ผ่าน `cachePut_` / `cacheGet_` ซึ่งบีบอัดและแบ่งชิ้นให้ไม่เกิน 100 KB ต่อคีย์
- สถิติ (จำนวนรูป ปก วิว ถูกใจ) อยู่ใน Script Properties และอัปเดตด้วย trigger
- `clearCache` เปลี่ยนเลขรุ่นนำหน้าคีย์ ถ้าตั้ง `CLEAR_CACHE_TOKEN` ให้เก็บใน Script Properties เท่านั้น
- เปลี่ยนรูปแบบ JSON แล้วต้องแก้ `Code.gs`, `js/api.js` และ `js/demo-data.js` ให้ตรงกัน และเปลี่ยนค่า `PREFIX` ใน `js/api.js` เพื่อไม่ให้อ่านแคชรูปแบบเก่า

### 4. รูปภาพ

- รูปในกริดใส่ `loading="lazy"`, `decoding="async"`, `referrerpolicy="no-referrer"` (ใช้ `imgTag()`)
- ล็อกสัดส่วนกรอบก่อนรูปโหลด: ปก `aspect-[4/3]`, รูปในอัลบั้มใช้ `aspect-ratio` จาก `width`/`height`
- รูปในอัลบั้มแสดงเป็นชุดด้วย `IntersectionObserver`
- พรีโหลดรูปก่อนหน้าและถัดไปเฉพาะตอนเปิด Lightbox
- ลิงก์หลัก `https://lh3.googleusercontent.com/d/<id>=w<กว้าง>` ลิงก์สำรอง `https://drive.google.com/thumbnail?id=<id>&sz=w<กว้าง>`
- ปกอัลบั้มใช้ `coverChain()`: แอดมิน > AI > คะแนนไฟล์จาก Apps Script
- รูปที่ซ่อนใช้ `hiddenPhotos()`: ค่าของแอดมินมาก่อนผล AI เสมอ แล้วจึงเป็นผลจากสคริปต์หรือ `SkpSelect.pick()` เหตุผลละเอียดของรูปที่ไม่เหมาะสมห้ามอยู่ในไฟล์สาธารณะ ให้ใช้ `review`
- โหลดไม่ได้: ลองลิงก์สำรอง 1 ครั้ง แล้วซ่อนรูป โหมดแอดมินให้แสดงป้ายเตือนแทน (`onBroken()`) และ Lightbox ต้องข้ามรูปนั้น

### 5. โหมดแอดมิน

- ล็อกอินเป็น client-side gate เท่านั้น สถานะอยู่ใน `sessionStorage` ห้ามให้สิทธิ์ใดๆ ที่กระทบคนอื่นจากสถานะนี้ และห้ามเขียนรหัสผ่านเป็นข้อความตรงๆ ใน repo
- ฉบับร่างอยู่ใน `skp_hidden_albums`, `skp_pinned_albums`, `skp_photo_overrides`, `skp_theme_v2` ใช้เฉพาะตอนล็อกอิน ผู้ใช้ทั่วไปได้ค่าจาก `settings.json` เสมอ
- รายการที่ผู้ใช้เห็นต้องผ่าน `visible()` ใน `js/app.js` รวมถึงสถิติ จำนวนในหมวด และลิงก์ตรงไปอัลบั้ม
- เพิ่มค่าตั้งค่าใหม่ต้องเพิ่มใน `clean()` ของ `js/settings.js` ด้วย เพื่อกรองไฟล์ที่นำเข้า
- สีหลักใช้ตัวแปร CSS `--brand` ห้ามเขียนรหัสสีตรงๆ ในคลาส

### 6. GitHub Pages

- ใช้ path แบบ `./` เสมอ ห้ามขึ้นต้นด้วย `/` เพราะเว็บอยู่ใต้ `/<repo>/`
- ใช้ hash route (`#/album/<id>`) เพราะ Pages ไม่มี rewrite
- push เข้า `main` แล้ว `.github/workflows/deploy.yml` จะ build และเผยแพร่เอง โดยส่งเฉพาะ `index.html`, `settings.json`, `assets/`, `js/`, `public/` ถ้าเพิ่มโฟลเดอร์ที่หน้าเว็บใช้ ต้องแก้ขั้น Collect ใน workflow ด้วย
- ไฟล์ JS และ CSS ใน `index.html` ต้องมี `?v=dev` ต่อท้าย workflow จะเปลี่ยนเป็นเลข commit กันเบราว์เซอร์ใช้ JS เก่ากับ HTML ใหม่จนเว็บพัง
- workflow เป็น job เดียว และเรียก `deploy-pages` ซ้ำเมื่อล้ม ห้ามลบขั้น retry เพราะ GitHub บางครั้งยังไม่เห็น artifact ที่เพิ่งอัปโหลด (วัดแล้วล้ม 2 ใน 6 รอบ)
- คง `.nojekyll` และ `index.html` ไว้ที่ root
- เพิ่มหรือเปลี่ยนคลาส Tailwind แล้วรัน `npm install` และ `npm run css` จากนั้น commit `assets/style.css`

### 7. เช็กลิสต์ก่อน push

รันในเทอร์มินัล:

```bash
for f in js/*.js; do node --check "$f" || echo "FAIL $f"; done
git ls-files | xargs node -e 'const fs=require("fs");for(const f of process.argv.slice(1)){if(/\.(png|jpe?g|ico)$/.test(f))continue;const t=fs.readFileSync(f,"utf8");if(/[\u2013\u2014]/.test(t))console.log("FAIL ขีดยาว",f);if(t.includes("\uFFFD"))console.log("FAIL ตัวอักษรเสีย",f)}'
grep -nE '(src|href)="/' index.html && echo "FAIL พบ path แบบ absolute"
grep -rniE 'AIza[0-9A-Za-z_-]{30}|(token|secret|password) *[:=] *["'"'"'][^"'"'"']+' js index.html && echo "ตรวจว่าเป็น secret หรือไม่"
```

จากนั้นรัน `bash scripts/preflight.sh` ก่อน `git add` ทุกครั้ง สคริปต์เตือนไฟล์เกิน 50 MB และหยุดเมื่อพบไฟล์ตั้งแต่ 100 MB, `.env*`, ไฟล์บีบอัด, ไฟล์ RAW หรือรหัสลับ
แสดงรายการไฟล์และขนาดให้ผู้ใช้ยืนยันก่อน `git commit` และ `git push` เสมอ รูปกิจกรรมอยู่ใน Google Drive จึงไม่จำเป็นต้องใช้ Git LFS

ตรวจใน DevTools ผ่าน local server (`python3 -m http.server`):

- [ ] Console ไม่มี error
- [ ] Network: คำขอ `exec` เป็น GET ไม่มี OPTIONS และจบที่ 200
- [ ] โหลดซ้ำภายในอายุแคช: ไม่มีคำขอ `action=albums`
- [ ] ไม่ล็อกอิน: ไม่เห็นปุ่มแอดมินและอัลบั้มที่ซ่อน
- [ ] ล็อกอิน: ซ่อน ปักหมุด ปรับธีม Export แล้ว Import กลับได้ค่าเดิม
- [ ] กด "รีเฟรชข้อมูล (clearCache)" ในแผงแอดมิน: เห็น `clearCache` ตามด้วย `albums`
- [ ] เปิดอัลบั้มแล้วรีบกลับ: คำขอขึ้น (canceled) และไม่มีข้อความ error
- [ ] ตั้งเป็น Offline: ยังเห็นข้อมูลจากแคชพร้อมคำเตือน
- [ ] กรอง Img แล้วเลื่อน: รูปทยอยโหลด และกรอบไม่ขยับ
- [ ] Lightbox: ลูกศร, Esc, ซูม, ดาวน์โหลด และพรีโหลดเฉพาะรูปข้างเคียง
- [ ] จอกว้าง 375 px ไม่มีการเลื่อนแนวนอน
- [ ] เปิดผ่าน subpath จำลอง `/<repo>/` แล้วไฟล์โหลดครบ
- [ ] เปิดรูปตัวอย่างจาก Drive ในหน้าต่างไม่ระบุตัวตนได้

## Gotchas

- **สคริปต์คัดรูปโหมด `--ai`:** ส่งภาพผู้เยาว์ออกภายนอก ห้ามรันแทนผู้ใช้โดยไม่ได้ยืนยันว่าโรงเรียนอนุญาต ใช้ `--local` ก่อนเสมอ
- **แทนที่ข้อความไทยทั้งไฟล์:** ใช้เครื่องมือที่รองรับ UTF-8 ห้ามใช้ `sed` กับอักขระ Unicode ใน locale C เพราะจะทำให้ตัวอักษรไทยเสีย
- **CORS:** `ContentService` ตั้ง `Access-Control-Allow-Origin` เองไม่ได้ Google ใส่ให้เมื่อสคริปต์ตอบสำเร็จ CORS error จึงมักแปลว่า Web App ไม่ได้ตั้งเป็น Anyone หรือสคริปต์พัง
- **Preflight:** การใส่ header เช่น `Content-Type: application/json` หรือ `Authorization` ทำให้เกิด OPTIONS ซึ่ง Apps Script ตอบไม่ได้
- **HTTP status:** Apps Script กำหนด status เองไม่ได้ ให้ตรวจที่ `ok` ใน JSON
- **แก้ `Code.gs` แล้วเว็บไม่เปลี่ยน:** ต้อง Deploy > Manage deployments > Edit > New version การ deploy ใหม่ทั้งหมดจะได้ URL ใหม่
- **ชื่อโฟลเดอร์:** ขึ้นต้นด้วย ปี-เดือน-วัน แบบ พ.ศ. 2 หลัก เช่น `69-10-27_30` ห้ามแยกหมวดด้วยขีด เพราะจะได้หมวด "69"
- **รูปซ้อนหลายชั้น:** อัลบั้มเกือบครึ่งไม่มีรูปอยู่ชั้นนอก ต้องไล่โฟลเดอร์ย่อยเสมอ
- **ไฟล์ขยะ macOS:** ไฟล์ขึ้นต้นด้วย `._` นามสกุล JPG แต่ไม่ใช่รูป ต้องกรองออก
- **ปริมาณ:** มีรูปราว 158,000 ไฟล์ ห้ามสแกนทั้งหมดใน `doGet` เพราะ Apps Script จำกัดเวลารัน 6 นาที ใช้ `refreshStats` ที่แบ่งทำเป็นรอบ
- **ข้อมูลอ่อนไหว:** ตัดที่ `SENSITIVE`, `TRANSCRIPT` และ `HIDE_ALBUMS` ใน `Code.gs` เท่านั้น ห้ามพึ่งการซ่อนฝั่งหน้าเว็บ ห้ามลบรายการโดยไม่ถามผู้ใช้ แก้แล้วรัน `checkPrivacy()` เสมอ อย่าใส่ "สำเนา", "ลับ" หรือ "ปพ" เดี่ยวๆ เพราะตรงกับ "สำเนาของ", "กลับ", "รูปพิธี"
- **ลบออกจากเว็บ (อัลบั้ม/รูป):** ปุ่มในโหมดแอดมินส่ง POST (body ข้อความธรรมดา) พร้อมรหัสจาก `createAdminKey()` ไปเก็บใน Script Properties `hiddenAlbums` และ `hp:<id>` ถ้าไม่มีรหัสจะเป็นแค่ฉบับร่างในเบราว์เซอร์นั้น
- **ถาม Drive ทีละโฟลเดอร์:** ใช้ `listByFolder_()` ห้ามรวมหลาย `in parents` ด้วย `or` เพราะกับโฟลเดอร์ที่แชร์ผ่านลิงก์ Drive ตอบว่างโดยไม่แจ้ง error
- **ขอบเขตการอ่าน:** อ่านเฉพาะใต้ `ROOT_FOLDER_ID` ห้ามตาม shortcut และห้ามส่งภาพไปบริการนอก Google จาก `Code.gs`
- **การซ่อนมีผลแค่บนเว็บ:** คนที่มีลิงก์ Drive ยังเปิดโฟลเดอร์ได้
- **ID โฟลเดอร์:** API ส่งรหัสที่แฮชแล้ว ห้ามส่ง ID หรือชื่อโฟลเดอร์ที่ถูกซ่อนออกไป
- **ID โฟลเดอร์หลัก:** repo เป็นสาธารณะ ให้ใช้ `PUT_FOLDER_ID_HERE` ใน repo และใส่ ID จริงเฉพาะในหน้า Apps Script
- **สิทธิ์ Drive:** ต้องเป็น "ทุกคนที่มีลิงก์" + "ผู้มีสิทธิ์อ่าน" ห้ามเป็นเอดิเตอร์
- **รูปเสียพร้อมกันหลายรูป:** อาจเป็น Google จำกัดการโหลดชั่วคราว (429) ไม่ใช่เรื่องสิทธิ์เสมอไป
- **โหมดแอดมินไม่ใช่ระบบรักษาความปลอดภัย:** ห้ามแสดงข้อมูลลับในแผงแอดมินหรือ `#/admin` token ที่กรอกเก็บใน `localStorage` ของผู้ดูแลเท่านั้น
- **repo เป็นสาธารณะ:** ห้ามเขียนข้อมูลลับในไฟล์ใดๆ แม้ไฟล์นั้นจะไม่ถูกส่งขึ้นเว็บ
