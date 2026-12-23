/* ตั้งค่าเว็บไซต์ทั้งหมดอยู่ในไฟล์นี้ */
window.SKP_CONFIG = {
  /* ลิงก์ Web App ของ scripts/apps-script/Code.gs (Deploy > New deployment > Web app)
     Execute as: Me   Who has access: Anyone   ลิงก์ต้องลงท้ายด้วย /exec
     ตัวอย่าง: API_URL: 'https://script.google.com/macros/s/AKfycb.../exec',

     เว้นว่างหรือเชื่อมต่อไม่ได้ = แสดงข้อมูลตัวอย่าง   ถ้า settings.json มี apiUrl จะใช้ค่านั้นก่อน
     ลิงก์นี้เปิดเผยได้ แต่ห้ามใส่ Folder ID, token หรือรหัสผ่านในไฟล์นี้ เพราะทุกคนอ่านได้
     Folder ID ใส่ที่ ROOT_FOLDER_ID ในหน้า Apps Script เท่านั้น */
  API_URL: 'https://script.google.com/macros/s/AKfycbwZMKWxnlvwd60e6XIe7c3FvThOKREslCGq4ivaAiP2993fUwjo64GbFis7AbWl4_SB/exec',

  SCHOOL_NAME: 'โรงเรียนนวมินทราชินูทิศ สวนกุหลาบวิทยาลัย ปทุมธานี',
  PAGE_SIZE: 12,                // จำนวนอัลบั้มต่อหน้า
  CACHE_MINUTES: 20,            // อายุแคชในเบราว์เซอร์ (แนะนำ 15-30 นาที)
  BUDDHIST_YEAR: false,         // true = แสดงปี พ.ศ. (2569)

  // หน้าอัปโหลด settings.json ที่ Export จากแผงแอดมิน
  REPO_UPLOAD_URL: 'https://github.com/nrealdying-arch/SKPGallery/upload/main',

  CONTACT: { address: '', phone: '', email: '' },
  SOCIAL: { facebook: '', x: '', youtube: '', instagram: '' }
};
