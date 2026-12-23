/* ข้อมูลตัวอย่าง ใช้เมื่อยังไม่ได้ใส่ API_URL
   ชื่ออัลบั้มและจำนวนรูปมาจาก Drive จริง แต่ใส่รูปไว้อัลบั้มละ 6 รูปเท่านั้น */
(function () {
  const rows = [
    ['รูปหลีดกรีฑาสวนกุหลาบสัมพันธ์', 'sport', '2026-12-22', null, 98, '1zu28Q3mPtRWJHeJnx5zek2TBvOIlAg85 1do3PvyD0c6CoZhEhvfOcKZ4PXzCrbIAf 1AN6TrYkuOxUcXDErOT_dUaUgBahBfXcB 1aPsZ6yLXTDq_WBL6VYJ84E2Z3t0OvokM 1zBufa0fBv--4UnvL-oKBfGTZebuQF1SW 1pHz8sF2NaEKIHxxWx3Y5O0GOoLZey9Lv'],
    ['อบรมบริหารธุรกิจ MUT', 'train', '2026-12-09', null, 136, '1ZeeqV8uLY329H6FLDJTBcYHsXvqNeqwk 1OVzrX-ORhlolY8D8v4Y0ve5xQN2rQezs 1ZylA-nGVp5VXUOi_v_HlwwmUxxTZJ-iO 1CZJ0-bNoUBbgPcKvYBO-T9Uw6Z2KArzf 1nkQheBokRo0WiT_Yte5bMqRXW5aM0jxq 1-NH9sS9ZbBaemMVsjI5HkrTwoAyyBGAs'],
    ['เดินขบวนพระราชทาน', 'cere', '2026-12-06', null, 175, '10iZe_qbPg20UOJU_KJoFT8nuZ3bMchng 1lD5wRftjR1Fo_emxKVjYyX2wXnzk5osO 15djqDi7757jkORvBeVGJ4MTPwwbhg-OV 1hK091Enu28WPQiNib9svHExjlK_0v5Sw 1bHmd84EXLVdZ47Lm_SzxjsxaY0LzTv8z 1l86hUOfqPNlmAM70E_WCMvykvd_4LcbB'],
    ['ลูกเสือ (พิธีถวายราชสดุดี)', 'camp', '2026-11-24', null, 81, '1hTgqpwkNXJ4UrXadCVmXSS68RBteeuOF 1Ur7hMTgL6zdctHRcmD5cJdcOfDZAgXdV 1F0Zbq5EhZAfupaDy9-VXKoim44m1e2nu 1l5GV9FQYXVjnkdRAi7a4jb0CGZ4HrSUJ 1xPkoAf7OUnpuhQob6zzKKMVmakGefjSN 1GVNZcaQoxYK4wR799uXdM3_mmKVzMtcL'],
    ['แข่งขันบอล 7 สี สวนปทุม', 'sport', '2026-11-17', null, 190, '1FezQDPOjnrtphHNG-q_jmGUa9BHjsDxy 1YfT-H14Xp3w4uK2N7fNqLA9sQuQIh9Hr 1QAms_N-92vmbToCqJ5_YWHd7KMWjpRkB 1sNz_FdFSqEg6XTU8gZV6v_1enlQu7g8O 1pB97Bh3t0RX-Xgxkbj5DzGZ2Gys--TN- 1fTGzD_q6Z_WtT_TRKSEakkXzazMwLGmE'],
    ['ทัศนศึกษา มจพ 506', 'camp', '2026-11-06', null, 18, '1q_XC777X73pRa6WugMdNRbhot5fAcYfV 16ztlQRwinECJ1loIvxiHxPy7mqbZwA5I 1nT1JLQvcr8H1WbNBqeV5lRueH9PfuRpP 1JmIKfWVcpQ69ufRSqMP1xrvEyX9MvEfs 1Zl31et5d1eBe5XP67Fcvp8JfXv0NPV0C 16dfi7TyQQemoBSrC8Bt8l9mbXj3wrCxy'],
    ['วันปิยมหาราช/นวมินทราชินีรำลึก', 'cere', '2026-10-23', null, 588, '1csOurU8E6lnaxs8bm0Iac115_FkMUEf3 1ZzM9xavBuLwyVIXNfePRTJGsQMDcBPJB 1fLDsuveTIyyxHdcRiAVV_3cFafbaL0vi 1fj3iPL4IlwfiY0GhEih2gZKD_qgRwmB9 1IjefwAqSVqdOZQexB2o5bxZOgMin3wSV 1nXEAfkWxdwaBxJdwVjmrwq6roxMmzZHo'],
    ['สอวน.คอม', 'acad', '2026-09-20', null, 151, '1abOVjTjMP7nQx6-ib6EWiPML92yfP0pe 1wV2n6TFpgAO1paZnNljfc-pGf-e23Per 1OP6M6zNzU29QlQtgQPoML3zKq-T5XvCr 1HYZAnTm-Bmq2nPfXqAdVMaGzu8BkLQ1B 1owaQUYe6Ei-S6rFzfuJJt4I_lqXW3RTJ 13-ZACgUoyibyfSkrz-EaYDnxfKDCJ6RD'],
    ['แข่งหมากรุกชิงแชมป์ประเทศไทย', 'sport', '2026-08-29', null, 175, '1ZvONwYztgo739umqzDS735vSV_aI8nX8 1lmEP3ktH5fYa9lyU8KOlBc-tTgB0agsq 1nOLp8ehB34abRdc2ki0m18ECEzdhXNcX 1n_cVt6DZ64D--3cxtHeWsAZ89POezCp8 1hn75Kd5zMoQq2DuyaTAj4oAXAiBX5Nu9 1SQf94Zh2MBaNTagtq2AV_lScwOcdFJTv'],
    ['สวนปทุมเกม/กีฬาสี 2569', 'sport', '2026-10-27', '2026-10-30', null, ''],
    ['ค่าย stem pre engineering', 'camp', '2026-12-10', '2026-12-11', null, ''],
    ['งานสัปดาห์วิทยาศาสตร์', 'acad', '2026-08-17', null, null, ''],
    ['บริจาคเลือด', 'vol', '2026-08-19', null, null, ''],
    ['ปลูกป่า+ค่ายผู้นำนวมินทร์', 'vol', '2026-08-27', '2026-08-29', null, ''],
    ['พิธีไหว้ครู', 'cere', '2026-06-18', null, null, ''],
    ['ค่ายลูกเสือสวนกุหลาบสัมพันธ์ ครั้งที่ 30', 'camp', '2026-01-04', '2026-01-09', null, ''],
    ['เปิดบ้านวิชาการ skp open house 69', 'acad', '2026-02-06', null, null, ''],
    ['เลือกตั้งสภานักเรียน', 'gen', '2026-01-27', null, null, '']
  ];
  window.SKP_DEMO = rows
    .map((r, i) => ({
      id: 'demo' + i, title: r[0], category: r[1], date: r[2], dateEnd: r[3], photoCount: r[4], views: 0, likes: 0,
      photos: r[5] ? r[5].split(' ').map((id, n) => ({ id, name: 'ภาพที่ ' + (n + 1), width: null, height: null })) : []
    }))
    .map(a => ({ ...a, coverId: a.photos.length ? a.photos[0].id : null }))
    .sort((a, b) => b.date.localeCompare(a.date));
})();
