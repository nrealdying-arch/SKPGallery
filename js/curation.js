/* ผลคัดรูปจาก AI (public/curation-manifest.json) สร้างบนเครื่องด้วย scripts/curate-photos.mjs
   ถ้ายังไม่ได้รันสคริปต์ หรือโหลดไฟล์ไม่ได้ เว็บจะแสดงรูปทั้งหมดตามปกติ */
(function () {
  const NONE = { coverPhotoId: null, hiddenPhotoIds: [], scores: {}, reasons: {} };
  const REASONS = {
    blurry: 'เบลอ', dark: 'มืดเกินไป', overexposed: 'สว่างเกินไป', bad_framing: 'องค์ประกอบไม่ดี', obstructed: 'มีสิ่งบัง',
    accidental: 'ถ่ายพลาด', low_score: 'คะแนนรวมต่ำ', review: 'ควรให้คนตรวจ'
  };
  let albums = {};

  const ready = (async () => {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 8000);
    try {
      const res = await fetch('./public/curation-manifest.json', { cache: 'no-cache', signal: ctrl.signal });
      const data = res.ok ? await res.json() : null;
      if (data && data.version === 1 && data.albums && typeof data.albums === 'object') albums = data.albums;
    } catch (e) { /* แสดงรูปทั้งหมด */ } finally { clearTimeout(timer); }
  })();

  window.SkpCuration = {
    ready,
    of(id) {
      const a = Object.prototype.hasOwnProperty.call(albums, id) ? albums[id] : null;
      return a ? { ...NONE, ...a, hiddenPhotoIds: Array.isArray(a.hiddenPhotoIds) ? a.hiddenPhotoIds : [] } : NONE;
    },
    reasonText: (entry, photoId) => ((entry.reasons || {})[photoId] || []).map(r => REASONS[r] || r).join(', ')
  };
})();
