/* ติดต่อ Apps Script Web App + แคช 2 ชั้น (Map ในหน่วยความจำ → localStorage)
   เรียกด้วย GET ธรรมดา ไม่ใส่ header เพิ่ม เบราว์เซอร์จึงไม่ส่ง preflight ซึ่ง Apps Script ตอบไม่ได้ */
(function () {
  const cfg = window.SKP_CONFIG;
  let fallback = false;            // เชื่อมต่อไม่ได้และไม่มีแคช จึงใช้ข้อมูลตัวอย่างชั่วคราว
  let url = '';                    // กำหนดด้วย setUrl() จาก settings.json หรือ js/config.js
  const URL_FORMAT = /^https:\/\/script\.google\.com\/(?:a\/macros\/[\w.-]+|macros)\/s\/[\w-]{10,}\/exec$/;
  const TTL = (cfg.CACHE_MINUTES || 20) * 60 * 1000;
  const LIST_TTL = 2 * 60 * 1000;  // รายชื่ออัลบั้มแสดงจากแคชทันที แต่ตรวจใหม่เบื้องหลังบ่อยกว่า อัลบั้มที่เพิ่งซ่อนจึงหายเร็ว
  const TIMEOUT = 45000;           // ครั้งแรกหลังแคชหมด Apps Script อาจใช้เวลาหลายวินาที
  const MAX_STORED_ALBUMS = 8;     // localStorage มีที่ราว 5 MB จึงเก็บเฉพาะอัลบั้มล่าสุด
  const PREFIX = 'skp:cache2:';
  const ADMIN_KEY = 'skp_admin_key';   // รหัสจาก createAdminKey() เก็บเฉพาะในเบราว์เซอร์ของแอดมิน
  let adminMode = false;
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
    const entry = { url, payload, fetchedAt, ttl: key === 'albums' ? LIST_TTL : TTL };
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

  /** ขอทีละหน้าจน nextOffset เป็น null รวมผลจาก pick(data) ถ้าจำนวนรวมเปลี่ยนระหว่างทางให้เริ่มใหม่หนึ่งครั้ง */
  async function callPaged(params, pick, signal, base) {
    for (let attempt = 0; ; attempt++) {
      const first = await call(params, signal, base);
      const items = pick(first).slice();
      let next = first.page ? first.page.nextOffset : null, changed = false;
      while (next != null) {
        const d = await call({ ...params, offset: next }, signal, base);
        if (!d.page || d.page.total !== first.page.total || (d.page.nextOffset != null && d.page.nextOffset <= next)) { changed = true; break; }
        items.push(...pick(d));
        next = d.page.nextOffset;
      }
      if (!changed) return { first, items };
      if (attempt) throw new Error('Album list changed while loading');
    }
  }

  const auth = () => { const key = adminMode && store.get(ADMIN_KEY, ''); return key ? { key } : {}; };

  /** มี key = ส่งแบบ POST เพื่อไม่ให้รหัสอยู่ใน URL   body เป็นข้อความธรรมดาจึงไม่มี preflight */
  async function call(params, signal, base = url) {
    const ctrl = new AbortController();
    const abort = () => ctrl.abort();
    if (signal) { if (signal.aborted) abort(); else signal.addEventListener('abort', abort, { once: true }); }
    const timer = setTimeout(abort, TIMEOUT);
    try {
      const res = params.key
        ? await fetch(base, { method: 'POST', body: JSON.stringify(params), redirect: 'follow', signal: ctrl.signal })
        : await fetch(base + '?' + new URLSearchParams(params), { method: 'GET', redirect: 'follow', signal: ctrl.signal });
      const data = await res.json();
      if (!data.ok) throw new Error(data.error || 'API error');
      return data;
    } finally {
      clearTimeout(timer);
      if (signal) signal.removeEventListener('abort', abort);
    }
  }

  async function publish(params) {
    try { return await call(params); } catch (e) {
      const known = {
        'Invalid admin key': 'รหัสไม่ถูกต้อง หรือถูกเปลี่ยนไปแล้ว',
        'Admin key is not set': 'ยังไม่ได้สร้างรหัส ให้รัน createAdminKey ใน Apps Script',
        'Album not found': 'ไม่พบอัลบั้มนี้ใน Google Drive แล้ว',
        'Photo not found': 'ไม่พบรูปนี้',
        'Too many hidden photos': 'ซ่อนรูปในอัลบั้มนี้ครบจำนวนสูงสุดแล้ว ให้ซ่อนทั้งอัลบั้มแทน',
        Busy: 'ระบบกำลังบันทึกรายการอื่น ลองอีกครั้ง'
      };
      throw new Error(known[e.message] || 'บันทึกไม่ได้ ตรวจอินเทอร์เน็ต และตรวจว่า Code.gs เป็นรุ่น 6 ขึ้นไป');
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
    get isDemo() { return !url || fallback; },
    get connected() { return Boolean(url) && !fallback; },
    get url() { return url; },
    useDemo(on) { fallback = Boolean(on && url); },
    validUrl: u => URL_FORMAT.test(u),
    /** คืน true เมื่อเปลี่ยนแหล่งข้อมูล ผู้เรียกต้องโหลดอัลบั้มใหม่ */
    setUrl(next) {
      const u = (next || '').trim();
      if (u === url) return false;
      url = u;
      fallback = false;
      memory.clear();
      return true;
    },
    /** ลองลิงก์โดยไม่บันทึกและไม่ใช้แคช คืนสรุป หรือ throw พร้อมข้อความที่บอกวิธีแก้ */
    CODE_VERSION: 6,                 // ต้องตรงกับ CODE_VERSION ใน Code.gs
    async test(u, signal) {
      if (!URL_FORMAT.test(u)) throw new Error('ลิงก์ต้องขึ้นต้นด้วย https://script.google.com/macros/s/ และลงท้ายด้วย /exec (ไม่ใช่ /dev หรือลิงก์หน้าแก้ไขโค้ด)');
      const started = Date.now();
      let d;
      try {
        const r = await callPaged({ action: 'albums' }, x => x.albums || [], signal, u);
        d = { ...r.first, albums: r.items };
      } catch (e) {
        if (signal && signal.aborted) throw e;
        if (e.name === 'AbortError') throw new Error('Apps Script ไม่ตอบภายใน 45 วินาที ให้รัน setup ใน Apps Script ก่อน แล้วลองใหม่');
        if (e.message === 'ROOT_FOLDER_ID is not set') throw new Error('ยังไม่ได้ใส่ ROOT_FOLDER_ID ใน Code.gs');
        if (e.message === 'Cannot read root folder') throw new Error('สคริปต์อ่านโฟลเดอร์หลักไม่ได้ ตรวจ ROOT_FOLDER_ID และบริการ Drive API v3');
        throw new Error('เชื่อมต่อไม่ได้ ตรวจว่า Web app ตั้ง Execute as: Me และ Who has access: Anyone แล้ว Deploy เป็น New version');
      }
      const list = d.albums || [];
      return {
        version: d.version || 0, albums: list.length, pending: list.filter(a => a.photoCount == null).length,
        photos: list.reduce((n, a) => n + (a.photoCount || 0), 0), skipped: (d.skippedAlbums || []).length, ms: Date.now() - started
      };
    },

    async albums(onData, { force = false } = {}) {
      if (!url) return onData({ albums: window.SKP_DEMO, permissionWarning: null, skippedAlbums: [] }, { cached: false });
      return swr('albums', async () => {
        const list = extra => callPaged({ action: 'albums', ...extra }, x => x.albums || []);
        const key = auth();                      // รหัสใช้ไม่ได้ ต้องยังเห็นอัลบั้มแบบคนทั่วไป
        const { first: d, items } = key.key ? await list(key).catch(() => list({})) : await list({});
        return { albums: items, permissionWarning: d.permissionWarning || null, skippedAlbums: d.skippedAlbums || [] };
      }, onData, force);
    },
    /** rev = photoRev จากรายชื่ออัลบั้ม ถ้าไม่ตรงกับแคช แปลว่ามีการซ่อน/กู้คืนรูป ห้ามแสดงแคชเก่า */
    async photos(id, onData, signal, rev) {
      if (!url || fallback) {
        const a = window.SKP_DEMO.find(x => x.id === id);
        return onData({ photos: a ? a.photos : [], permissionWarning: null }, { cached: false });
      }
      const key = 'album_' + id + (auth().key ? ':admin' : '');   // ชุดของแอดมินมีรูปที่ซ่อนอยู่ด้วย
      const hit = readCache(key);
      if (hit && (hit.payload.rev || '') !== (rev || '')) { memory.delete(key); store.remove(PREFIX + key); }
      return swr(key, async () => {
        const { first, items } = await callPaged({ action: 'album', id, ...auth() }, x => x.album.photos || [], signal);
        return { photos: items, permissionWarning: first.album.permissionWarning || null, rev: first.album.photoRev || '' };
      }, onData);
    },
    setAdmin(on) { adminMode = on; },
    get canPublish() { return Boolean(url && !fallback && auth().key); },
    forgetKey() { store.remove(ADMIN_KEY); },
    /** ตรวจรหัสกับ Apps Script แล้วจึงจำไว้ */
    async saveKey(key) {
      if (!url || fallback) throw new Error('ยังไม่ได้เชื่อมต่อ Apps Script');
      await publish({ action: 'albums', limit: 1, key });
      store.set(ADMIN_KEY, key);
    },
    /** ซ่อนหรือแสดงอัลบั้มสำหรับทุกคน */
    setHiddenPhotos: (id, ids, on) => publish({ action: 'setHiddenPhotos', id, ids, on, ...auth() }),
    setHidden: (ids, on) => publish({ action: 'setHidden', ids, on, ...auth() }),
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
    view: id => (url && !fallback ? call({ action: 'view', id }).then(r => r.value) : Promise.resolve(null)),
    like: (id, on) => (url && !fallback ? call({ action: 'like', id, on: on ? 1 : 0 }).then(r => r.value) : Promise.resolve(null)),
    image: (id, w) => `https://lh3.googleusercontent.com/d/${encodeURIComponent(id)}=w${w}`,
    imageBackup: (id, w) => `https://drive.google.com/thumbnail?id=${encodeURIComponent(id)}&sz=w${w}`,
    download: id => `https://drive.google.com/uc?export=download&id=${encodeURIComponent(id)}`
  };
})();
