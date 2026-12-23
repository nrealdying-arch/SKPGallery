# SKP GALLERY

เว็บแกลเลอรี่ภาพกิจกรรม โรงเรียนนวมินทราชินูทิศ สวนกุหลาบวิทยาลัย ปทุมธานี
เป็นเว็บ static ล้วน (HTML, Tailwind CSS, Vanilla JS) ดึงอัลบั้มจาก Google Drive ผ่าน Google Apps Script

เว็บ: https://nrealdying-arch.github.io/SKPGallery/

## เชื่อมต่อ Google Drive

1. สร้างโปรเจกต์ที่ script.google.com แล้ววาง `apps-script/Code.gs` และ `apps-script/appsscript.json`
2. ใส่ ID โฟลเดอร์หลักที่ `ROOT_FOLDER_ID` **ในหน้า Apps Script เท่านั้น** (ID คือส่วนท้ายของลิงก์ `drive.google.com/drive/folders/<ID>`)
   repo นี้เป็นสาธารณะ และใครได้ ID ไปจะเปิดดูได้ทั้งโฟลเดอร์ จึงไม่เก็บไว้ที่นี่
3. รันฟังก์ชัน `setup` หนึ่งครั้ง
4. Deploy > New deployment > Web app: Execute as **Me**, Who has access **Anyone**
5. นำลิงก์ที่ลงท้ายด้วย `/exec` ไปใส่ใน `js/config.js` แล้ว push:

```js
API_URL: 'https://script.google.com/macros/s/XXXX/exec',
```

ถ้า `API_URL` ว่าง เว็บจะแสดงข้อมูลตัวอย่าง

## โหมดแอดมิน

กดไอคอนโปรไฟล์มุมขวาบนแล้วล็อกอิน เพื่อซ่อนหรือปักหมุดอัลบั้ม ซ่อนหรือกู้คืนรูป เลือกหน้าปก ปรับสีและการ์ด และรีเฟรชแคช

**การเปลี่ยนแปลงเป็นฉบับร่างในเบราว์เซอร์ของคุณ** ให้ทุกคนเห็นได้โดยกด Export JSON แล้วอัปโหลด `settings.json` ทับไฟล์เดิมที่ root ของ repo เว็บจะอัปเดตเองภายในไม่กี่นาที

> **ข้อจำกัด:** หน้าล็อกอินนี้ไม่ใช่ระบบรักษาความปลอดภัย เว็บเป็น static ทุกคนอ่านโค้ดและข้ามหน้าล็อกอินได้ มันกันได้แค่การกดเล่น
> - ห้ามใช้รหัสผ่านนี้ซ้ำกับบัญชีอื่น และห้ามเก็บความลับใน repo
> - การซ่อนอัลบั้มแค่ไม่แสดงบนหน้าเว็บ ข้อมูลยังอยู่ใน API และ Google Drive ถ้าห้ามเผยแพร่จริง ให้ใช้ `HIDE_ALBUMS` ใน `Code.gs` และย้ายออกจากโฟลเดอร์ที่แชร์
> - ผู้ที่เปลี่ยนเว็บจริงได้คือคนที่ push เข้า repo ได้เท่านั้น

เปลี่ยนรหัสผ่าน: แก้ `LOGIN_HASH` ใน `js/admin.js` ด้วยค่าจาก `printf 'user:pass' | sha256sum`

## คัดรูปด้วย AI (ไม่บังคับ รันบนเครื่องเท่านั้น)

ต้องใช้ Node 22 ขึ้นไป และเชื่อม Apps Script แล้ว ตั้ง `ANTHROPIC_API_KEY` เป็นตัวแปรแวดล้อม ห้ามใส่ใน repo

```bash
node scripts/curate-photos.mjs                     # ดูจำนวนรูปและค่าใช้จ่ายโดยประมาณ ยังไม่ส่งรูป
node scripts/curate-photos.mjs --max 500 --yes     # ประเมิน 500 รูป รันซ้ำเพื่อทำต่อ
```

ผลอยู่ใน `public/curation-manifest.json` ตรวจในโหมดแอดมินแล้วจึง push รูปต้นฉบับใน Drive ไม่ถูกแตะ
รูปที่ส่งประเมินมีภาพนักเรียน ต้องได้รับอนุญาตตามนโยบายโรงเรียนก่อน

## ก่อน push

```bash
bash scripts/preflight.sh
```

รายละเอียดการติดตั้ง สิทธิ์ Drive แคช และวิธีแก้ปัญหา อยู่ใน [docs/SETUP.md](docs/SETUP.md)
