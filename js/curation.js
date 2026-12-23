/* ผลคัดรูปที่สร้างด้วย scripts/curate-photos.mjs
     public/curation-manifest.json   ปกและจำนวนของทุกอัลบั้ม (โหลดตอนเปิดเว็บ)
     public/curation/<id>.json       รูปที่เลือก รูปที่ตกเกณฑ์ คะแนน เหตุผล (โหลดเมื่อเปิดอัลบั้ม)
   ถ้ายังไม่ได้รันสคริปต์ หรือโหลดไม่ได้ เว็บจะเลือก 20 ถึง 50 รูปเองจาก js/select.js */
(function () {
  const REASONS = {
    blurry: 'เบลอ', dark: 'มืดเกินไป', overexposed: 'สว่างเกินไป', bad_framing: 'องค์ประกอบไม่ดี', obstructed: 'มีสิ่งบัง',
    accidental: 'ถ่ายพลาด', low_score: 'คะแนนรวมต่ำ', review: 'ควรให้คนตรวจ'
  };
  const details = new Map();
  let albums = {};

  async function getJson(path, signal) {
    const ctrl = new AbortController();
    const abort = () => ctrl.abort();
    const timer = setTimeout(abort, 8000);
    if (signal) signal.addEventListener('abort', abort, { once: true });
    try {
      const res = await fetch(path, { cache: 'no-cache', signal: ctrl.signal });
      const data = res.ok ? await res.json() : null;
      return data && data.version === 1 ? data : null;
    } catch (e) { return null; } finally {
      clearTimeout(timer);
      if (signal) signal.removeEventListener('abort', abort);
    }
  }

  const ready = getJson('./public/curation-manifest.json').then(d => { if (d && d.albums && typeof d.albums === 'object') albums = d.albums; });
  const of = id => (Object.prototype.hasOwnProperty.call(albums, id) ? albums[id] : null);

  window.SkpCuration = {
    ready,
    /** { coverPhotoId, total, selected } หรือ null */
    of,
    /** { selectedPhotoIds, hiddenPhotoIds, scores, reasons } หรือ null */
    detail: id => details.get(id) || null,
    async load(id, signal) {
      await ready;
      if (!of(id) || details.has(id)) return;
      const d = await getJson(`./public/curation/${encodeURIComponent(id)}.json`, signal);
      if (d && Array.isArray(d.selectedPhotoIds) && Array.isArray(d.hiddenPhotoIds)) details.set(id, d);
    },
    reasonText: (id, photoId) => (((details.get(id) || {}).reasons || {})[photoId] || []).map(r => REASONS[r] || 'อื่นๆ').join(', ')
  };
})();
