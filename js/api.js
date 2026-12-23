/* ติดต่อ Apps Script Web App + แคช 2 ชั้น (Map ในหน่วยความจำ → localStorage)
   เรียกด้วย GET ธรรมดา ไม่ใส่ header เพิ่ม เบราว์เซอร์จึงไม่ส่ง preflight ซึ่ง Apps Script ตอบไม่ได้ */
(function () {
  const cfg = window.SKP_CONFIG;
  const url = (cfg.API_URL || '').trim();
  const TTL = (cfg.CACHE_MINUTES || 20) * 60 * 1000;
  const TIMEOUT = 45000;           // ครั้งแรกหลังแคชหมด Apps Script อาจใช้เวลาหลายวินาที
  const MAX_STORED_ALBUMS = 8;     // localStorage มีที่ราว 5 MB จึงเก็บเฉพาะอัลบั้มล่าสุด
  const PREFIX = 'skp:cache2:';
  const memory = new Map();

  // localStorage อาจถูกปิดในบางเบราว์เซอร์
  const store = {
    get(k, fallback) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : fallback; } catch (e) { return fallback; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (e) { return false; } },
    remove(k) { try { localStorage.removeItem(k); } catch (e) { /* ไม่มีอะไรให้ลบ */ } }
  };

  // ───── แคช: { url, payload, fetchedAt, ttl } ─────
  function readCache(key) {
    let entry = memory.get(key);
    if (!entry) {
      entry = store.get(PREFIX + key, null);
      if (!entry || entry.url !== url) return null;
      memory.set(key, entry);
    }
    return { payload: entry.payload, fetchedAt: entry.fetchedAt, fresh: Date.now() - entry.fetchedAt < entry.ttl };
  }
  function writeCache(key, payload, fetchedAt = Date.now()) {
    const entry = { url, payload, fetchedAt, ttl: TTL };
    memory.set(key, entry);
    if (key !== 'albums') {
      const recent = store.get('skp:recent', []).filter(k => k !== key);
      recent.unshift(key);
      recent.splice(MAX_STORED_ALBUMS).forEach(k => store.remove(PREFIX + k));
      store.set('skp:recent', recent);
    }
    // พื้นที่ไม่พอ: ลบอัลบั้มที่ไม่ได้เปิดนานที่สุดแล้วลองใหม่ ถ้ายังไม่พอให้ใช้แค่ในหน่วยความจำ
    while (!store.set(PREFIX + key, entry)) {
      const old = store.get('skp:recent', []).filter(k => k !== key).pop();
      if (!old) break;
      store.remove(PREFIX + old);
      store.set('skp:recent', store.get('skp:recent', []).filter(k => k !== old));
    }
  }
  function dropCache() {
    memory.clear();
    store.get('skp:recent', []).forEach(k => store.remove(PREFIX + k));
    store.remove('skp:recent');
    store.remove(PREFIX + 'albums');
  }

  async function call(params, signal) {
    const ctrl = new AbortController();
    const abort = () => ctrl.abort();
    if (signal) { if (signal.aborted) abort(); else signal.addEventListener('abort', abort, { once: true }); }
    const timer = setTimeout(abort, TIMEOUT);
    try {
      const res = await fetch(url + '?' + new URLSearchParams(params), { method: 'GET', redirect: 'follow', signal: ctrl.signal });
      const data = await res.json();
      if (!data.ok) throw new Error(data.error || 'API error');
      return data;
    } finally {
      clearTimeout(timer);
      if (signal) signal.removeEventListener('abort', abort);
    }
  }

  /** ยังไม่หมดอายุ → ใช้แคช   หมดอายุแล้ว → แสดงแคชก่อน แล้วโหลดใหม่และเรียก onData อีกครั้ง */
  async function swr(key, load, onData, force) {
    const hit = readCache(key);
    if (hit) onData(hit.payload, { cached: true, fetchedAt: hit.fetchedAt });
    if (hit && hit.fresh && !force) return;
    const payload = await load();
    const same = hit && JSON.stringify(hit.payload) === JSON.stringify(payload);
    writeCache(key, payload);
    if (!same) onData(payload, { cached: false, fetchedAt: Date.now() });
  }

  window.SkpApi = {
    store,
    isDemo: !url,

    async albums(onData, { force = false } = {}) {
      if (!url) return onData({ albums: window.SKP_DEMO, permissionWarning: null, skippedAlbums: [] }, { cached: false });
      return swr('albums', async () => {
        const d = await call({ action: 'albums' });
        return { albums: d.albums || [], permissionWarning: d.permissionWarning || null, skippedAlbums: d.skippedAlbums || [] };
      }, onData, force);
    },
    async photos(id, onData, signal) {
      if (!url) {
        const a = window.SKP_DEMO.find(x => x.id === id);
        return onData({ photos: a ? a.photos : [], permissionWarning: null }, { cached: false });
      }
      return swr('album_' + id, async () => {
        const { album } = await call({ action: 'album', id }, signal);
        return { photos: album.photos, permissionWarning: album.permissionWarning || null };
      }, onData);
    },
    /** บันทึกยอดวิว/ถูกใจที่เพิ่งเปลี่ยนลงแคช โดยไม่ต่ออายุแคช */
    keepAlbums(albums) {
      const hit = url && readCache('albums');
      if (hit) writeCache('albums', { ...hit.payload, albums }, hit.fetchedAt);
    },
    /** ล้างแคช 2 ชั้นฝั่งเว็บเสมอ และขอให้ Apps Script ล้างด้วย คืน false ถ้าเซิร์ฟเวอร์ไม่ล้างให้ */
    async clearCache() {
      dropCache();
      if (!url) return false;
      const token = store.get('skp:token', '');
      return call(token ? { action: 'clearCache', token } : { action: 'clearCache' }).then(() => true, () => false);
    },
    view: id => (url ? call({ action: 'view', id }).then(r => r.value) : Promise.resolve(null)),
    like: (id, on) => (url ? call({ action: 'like', id, on: on ? 1 : 0 }).then(r => r.value) : Promise.resolve(null)),
    image: (id, w) => `https://lh3.googleusercontent.com/d/${encodeURIComponent(id)}=w${w}`,
    imageBackup: (id, w) => `https://drive.google.com/thumbnail?id=${encodeURIComponent(id)}&sz=w${w}`,
    download: id => `https://drive.google.com/uc?export=download&id=${encodeURIComponent(id)}`
  };
})();
