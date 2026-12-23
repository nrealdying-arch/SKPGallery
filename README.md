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

## ก่อน push

```bash
bash scripts/preflight.sh
```

รายละเอียดการติดตั้ง สิทธิ์ Drive แคช และวิธีแก้ปัญหา อยู่ใน [docs/SETUP.md](docs/SETUP.md)
