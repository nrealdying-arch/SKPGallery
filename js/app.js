/* หน้าเว็บ SKP GALLERY */
(function () {
  const cfg = window.SKP_CONFIG;
  const api = window.SkpApi;
  const $ = s => document.querySelector(s);

  const CATEGORIES = {
    sport: { name: 'กีฬาสี & นันทนาการ', color: 'bg-sky-700' },
    acad: { name: 'งานวิชาการ & นิทรรศการ', color: 'bg-green-700' },
    camp: { name: 'ทัศนศึกษา & ค่าย', color: 'bg-teal-700' },
    cere: { name: 'พิธีการ & วันสำคัญ', color: 'bg-orange-700' },
    vol: { name: 'กิจกรรมจิตอาสา', color: 'bg-rose-700' },
    train: { name: 'การอบรม & สัมมนา', color: 'bg-indigo-700' },
    gen: { name: 'ทั่วไป', color: 'bg-stone-600' }
  };
  const LATEST_COUNT = 12;

  let albums = null;               // null = กำลังโหลด
  let failed = false;
  let query = '';
  let page = 1, extraPages = 0;    // extraPages = จำนวนครั้งที่กด "ดูอัลบั้มเพิ่มเติม"
  let photos = [], current = 0;    // รูปของอัลบั้มที่เปิดอยู่
  let warning = null;              // permissionWarning จาก API
  let albumRequest = null;         // AbortController ของอัลบั้มที่กำลังโหลด
  const settings = window.SkpSettings;
  const curation = window.SkpCuration;
  let admin = window.SkpAdmin.isIn();   // แค่เปลี่ยนสิ่งที่แสดง ไม่ใช่สิทธิ์ความปลอดภัย (ดู js/admin.js)
  let ui = settings.current(admin);     // ธีม รายการซ่อน และรายการปักหมุดที่ใช้อยู่
  let adminFilter = 'all';
  let skipped = [];                // อัลบั้มที่ API ข้ามพร้อมเหตุผล
  let allPhotos = [];              // รูปทั้งอัลบั้มก่อนคัด (photos คือชุดที่แสดงอยู่)
  let photoFilter = 'shown';
  const box = $('#lightbox'), lbImg = $('#lbImg');
  const liked = new Set(api.store.get('skp:liked', []));

  // ───── ตัวช่วย ─────
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const num = n => Number(n || 0).toLocaleString('th-TH');
  const icon = (name, cls = 'h-4 w-4') => `<svg class="icon ${cls}" aria-hidden="true"><use href="#i-${name}"/></svg>`;
  const catOf = a => CATEGORIES[a.category] || CATEGORIES.gen;

  const MONTHS = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
  function dateText(a) {
    if (!a.date) return 'ไม่ระบุวันที่';
    const [y, m, d] = a.date.split('-').map(Number);
    const end = a.dateEnd ? '-' + Number(a.dateEnd.split('-')[2]) : '';
    return `${d}${end} ${MONTHS[m - 1]} ${cfg.BUDDHIST_YEAR ? y + 543 : y}`;
  }
  const countText = a => {
    if (a.status === 'error' && a.photoCount == null) return 'อ่านอัลบั้มไม่ได้';
    if (a.photoCount == null) return api.isDemo ? 'ตัวอย่าง' : 'กำลังนับรูป';
    const shown = shownCount(a);
    // ข้อมูลตัวอย่างบางอัลบั้มใส่รูปไว้ไม่ครบ ต้องไม่เรียกว่าคัดแล้ว
    const word = api.isDemo && shown < Math.min(window.SkpSelect.MIN, a.photoCount) ? 'ตัวอย่าง' : 'คัด';
    return shown < a.photoCount ? `${word} ${num(shown)} จาก ${num(a.photoCount)} รูป` : num(a.photoCount) + ' รูป';
  };

  /** หมวดที่ไม่รู้จักให้เป็น "ทั่วไป" เพื่อไม่ให้อัลบั้มหายจากทุกปุ่มกรอง */
  function normalize(a) {
    const key = CATEGORIES[a.category] ? a.category
      : Object.keys(CATEGORIES).find(k => a.category && CATEGORIES[k].name.includes(a.category)) || 'gen';
    const covers = (a.coverIds && a.coverIds.length ? a.coverIds : [a.coverId]).filter(Boolean);
    return { ...a, title: a.title || 'ภาพกิจกรรม', category: key, coverIds: covers, status: a.status || (a.photoCount === 0 ? 'empty' : 'ok') };
  }

  // ───── คัดรูปในอัลบั้ม: ผลของแอดมินมาก่อนผลของ AI ─────
  const overrides = id => ui.photos[id] || { cover: null, hidden: [], shown: [] };
  const autoHidden = new Map();     // รหัสอัลบั้ม -> รูปที่ระบบคัดออก รู้เมื่อเปิดอัลบั้มแล้ว
  const removed = new Map();        // รหัสอัลบั้ม -> รูปที่ซ่อนไว้ใน Apps Script (เห็นเฉพาะแอดมินที่มีรหัส)
  const removedPhotos = id => removed.get(id) || new Set();
  /** รูปที่แอดมินลบออกจากเว็บเอง ไม่รวมที่ระบบคัดออก */
  const isTrashed = (id, photoId) => removedPhotos(id).has(photoId) || overrides(id).hidden.includes(photoId);
  function hiddenPhotos(id) {
    const o = overrides(id);
    const set = new Set([...(autoHidden.get(id) || []), ...o.hidden]);
    o.shown.forEach(x => set.delete(x));
    removedPhotos(id).forEach(x => set.add(x));
    return set;
  }
  /** คัดให้เหลือ 20 ถึง 50 รูป ใช้ผลจากสคริปต์ถ้ามีและยังตรงกับจำนวนรูปปัจจุบัน ไม่อย่างนั้นคัดจากคะแนนไฟล์ */
  function selectPhotos(a, list) {
    const d = curation.detail(a.id), entry = curation.of(a.id);
    const ids = list.map(p => p.id);
    let keep;
    if (d && entry && entry.total === ids.length) keep = d.selectedPhotoIds;
    else {
      const score = new Map(list.map(p => [p.id, p.q != null ? p.q : p.width > p.height ? 1 : 0]));
      const cover = coverChain(a)[0];
      if (cover) score.set(cover, 1000);           // ปกต้องอยู่ในชุดที่แสดง
      const review = d ? d.hiddenPhotoIds.filter(id => ((d.reasons || {})[id] || []).includes('review')) : [];
      keep = window.SkpSelect.pick(ids, new Set(d ? d.hiddenPhotoIds : []), id => score.get(id), new Set(review));
    }
    const set = new Set(keep);
    autoHidden.set(a.id, new Set(ids.filter(id => !set.has(id))));
  }
  /** จำนวนที่คนทั่วไปเห็น คำนวณได้โดยไม่ต้องโหลดรายการรูป */
  function shownCount(a) {
    if (api.isDemo) return a.photos.length;
    const entry = curation.of(a.id), o = overrides(a.id);
    const auto = autoHidden.has(a.id) ? a.photoCount - autoHidden.get(a.id).size
      : entry && entry.total === a.photoCount ? entry.selected : window.SkpSelect.target(a.photoCount);
    return Math.max(0, Math.min(a.photoCount, auto + o.shown.length - o.hidden.length));
  }
  /** มีรูปแต่ไม่มีปกที่เปิดได้: อ่านรายการรูปในอัลบั้มแล้วใช้รูปแรกที่เหลือ ทำทีละอัลบั้มเพื่อไม่ยิงคำขอพร้อมกัน */
  let recovery = Promise.resolve();
  function recoverCover(a) {
    if (a.recovered || api.isDemo || !a.photoCount) return;
    a.recovered = true;
    const failed = new Set(a.coverIds);
    recovery = recovery.then(() => api.photos(a.id, data => {
      const hidden = hiddenPhotos(a.id);
      const next = data.photos.map(p => p.id).filter(id => !hidden.has(id) && !failed.has(id)).slice(0, 3);
      if (!next.length || !albums.includes(a)) return;
      a.coverIds = next;
      a.brokenCover = false;
      const el = document.querySelector(`[data-card="${CSS.escape(a.id)}"]`);
      if (el) el.outerHTML = card(a);
      renderAdminBar();
    }, undefined, a.photoRev)).catch(() => {});
  }
  /** ลำดับปก: แอดมินเลือก → AI เลือก → คะแนนจากข้อมูลไฟล์ */
  function coverChain(a) {
    const hidden = hiddenPhotos(a.id);
    return [...new Set([overrides(a.id).cover, (curation.of(a.id) || {}).coverPhotoId, ...a.coverIds])].filter(id => id && !hidden.has(id));
  }

  const imgTag = (id, w, cls, alt, next = []) =>
    `<img src="${esc(api.image(id, w))}" data-id="${esc(id)}" data-w="${w}" data-next="${esc(next.join(','))}" alt="${esc(alt)}" loading="lazy" decoding="async" referrerpolicy="no-referrer" class="${cls}">`;

  /* รูปโหลดไม่ได้ → ลองลิงก์สำรองหนึ่งครั้ง → ถ้ายังไม่ได้
     คนทั่วไป: ซ่อนรูปนั้น   โหมดแอดมิน: แสดงป้ายเตือนตรงตำแหน่งรูป */
  document.addEventListener('error', e => {
    const img = e.target;
    if (!(img instanceof HTMLImageElement) || !img.dataset.id) return;
    if (img.dataset.retried) {
      const [next, ...rest] = (img.dataset.next || '').split(',').filter(Boolean);
      if (!next) { onBroken(img); return; }
      img.dataset.id = next;                       // รูปปก: ลองรูปที่คะแนนรองลงมา
      img.dataset.next = rest.join(',');
      delete img.dataset.retried;
      img.src = api.image(next, img.dataset.w);
      return;
    }
    img.dataset.retried = '1';
    img.src = api.imageBackup(img.dataset.id, img.dataset.w);
  }, true);

  const BROKEN_TEXT = 'เปิดรูปไม่ได้ ตรวจสิทธิ์โฟลเดอร์';
  function onBroken(img) {
    if (img === lbImg) {
      delete img.dataset.id;
      img.src = './assets/skp-emblem.png';          // ภาพสำรอง ไม่ปล่อยให้เป็นรูปเสีย
      $('#lbCount').textContent += '   (เปิดรูปนี้ไม่ได้)';
      return;
    }
    img.style.visibility = 'hidden';
    const cardEl = img.closest('[data-card]');
    if (cardEl) {
      const a = albums.find(x => x.id === cardEl.dataset.card);
      if (a) { a.brokenCover = true; recoverCover(a); renderAdminBar(); }
      return;
    }
    const tile = img.closest('[data-photo]');
    if (tile) {
      photos[Number(tile.dataset.photo)].broken = true;
      if (!admin) tile.closest('.photo').hidden = true;
      if (photos.every(p => p.broken)) $('#albumNote').textContent = 'ยังดูรูปในอัลบั้มนี้ไม่ได้ในขณะนี้ กรุณาลองใหม่ภายหลัง';
    }
    if (admin) img.insertAdjacentHTML('afterend', `<span class="absolute inset-0 grid place-items-center bg-amber-100 p-2 text-center text-xs font-medium text-amber-950">${BROKEN_TEXT}</span>`);
  }

  // ───── เส้นทาง (#/albums, #/category/sport, #/album/xxxx) ─────
  function route() {
    const [name = '', arg = ''] = location.hash.replace(/^#\/?/, '').split('/');
    return { name: name || 'home', arg: decodeURIComponent(arg) };
  }
  const isList = r => ['home', 'albums', 'latest', 'liked', 'category'].includes(r.name);

  // ───── คัดกรองอัลบั้ม ─────
  const isHidden = a => a.hidden === true || ui.hidden.includes(a.id);   // ซ่อนที่ Apps Script หรือใน settings.json
  const isPinned = a => ui.pinned.includes(a.id);
  const isEmpty = a => (api.isDemo ? !a.photos.length : a.photoCount === 0);
  /** อัลบั้มที่คนที่กำลังดูอยู่ควรเห็น: แอดมินเห็นทั้งหมด */
  const visible = () => (admin ? albums : albums.filter(a => !isHidden(a) && a.photoCount !== 0 && !(a.status === 'error' && a.photoCount == null)));
  const ADMIN_FILTERS = {
    all: ['ที่แสดง', a => !isHidden(a)],
    hidden: ['ถังขยะเว็บ', isHidden],
    empty: ['ไม่มีรูป', isEmpty],
    pinned: ['ปักหมุด', isPinned],
    warn: ['เตือนสิทธิ์', a => a.permissionWarning || a.brokenCover],
    error: ['อ่านไม่ได้', a => a.status === 'error']
  };
  const pinnedFirst = list => {
    const rank = a => { const i = ui.pinned.indexOf(a.id); return i < 0 ? Infinity : i; };
    return ui.pinned.length ? list.slice().sort((a, b) => (rank(a) === rank(b) ? 0 : rank(a) - rank(b))) : list;
  };

  // ───── รายการอัลบั้ม ─────
  function visibleAlbums(r) {
    let list = visible();
    if (admin) list = list.filter(ADMIN_FILTERS[adminFilter][1]);
    if (r.name === 'latest') list = list.slice(0, LATEST_COUNT);
    if (r.name === 'liked') list = list.filter(a => liked.has(a.id));
    if (r.name === 'category') list = list.filter(a => a.category === r.arg);
    if (r.name !== 'latest') list = pinnedFirst(list);
    const words = query.toLowerCase().split(/\s+/).filter(Boolean);
    if (words.length) {
      list = list.filter(a => {
        const text = `${a.title} ${catOf(a).name} ${dateText(a)}`.toLowerCase();
        return words.every(w => text.includes(w));
      });
    }
    return list;
  }

  function likeInner(a) {
    const on = liked.has(a.id);
    return `${icon('heart', 'h-4 w-4' + (on ? ' liked text-rose-300' : ''))}<span>${num(a.likes)}</span>`;
  }
  const likeButton = (a, cls) =>
    `<button type="button" data-like="${esc(a.id)}" aria-pressed="${liked.has(a.id)}" aria-label="ถูกใจ ${esc(a.title)}" class="${cls}">${likeInner(a)}</button>`;

  const hideText = a => (isHidden(a) ? 'กู้คืน' : 'ลบออกจากเว็บ');
  const EVERYONE = 'ซ่อนจากทุกคนแล้ว', LOCAL = 'ซ่อนเฉพาะเครื่องนี้';
  const hideStatus = a => (a.hidden || settings.current(false).hidden.includes(a.id) ? EVERYONE : LOCAL);
  const adminControls = a => (admin ? `<div class="relative z-10 flex gap-2 border-t border-stone-200 p-3">
      <button type="button" class="btn-line flex-1 !px-2" data-hide="${esc(a.id)}" aria-pressed="${isHidden(a)}">${hideText(a)}</button>
      <button type="button" class="btn-line flex-1 !px-2" data-pin="${esc(a.id)}" aria-pressed="${isPinned(a)}">${isPinned(a) ? 'เลิกปักหมุด' : 'ปักหมุด'}</button>
    </div>` : '');
  const ADMIN_STATUS = {
    error: 'สคริปต์อ่านโฟลเดอร์นี้ไม่ได้ในรอบล่าสุด', empty: 'โฟลเดอร์ว่าง ไม่มีไฟล์รูปหรือวิดีโอ', video_only: 'มีแต่วิดีโอ ยังไม่มีรูป', forbidden_only: 'มีแต่โฟลเดอร์ห้ามเผยแพร่'
  };
  const ratioClass = () => (ui.cardRatio === '16/9' ? 'aspect-video' : 'aspect-[4/3]');

  function card(a) {
    const c = catOf(a);
    const covers = coverChain(a);
    return `<article data-card="${esc(a.id)}" class="group relative overflow-hidden rounded-xl bg-white shadow-soft transition duration-200 focus-within:ring-2 focus-within:ring-brand hover:-translate-y-0.5 hover:scale-[1.02] hover:shadow-lg">
      <div class="relative ${ratioClass()} ${admin && isHidden(a) ? 'opacity-40' : ''} bg-gradient-to-br from-[#FCE7F3] to-[#E0F2FE]">
        <span class="absolute inset-0 flex flex-col items-center justify-center gap-2 text-sm text-slate-600"><img src="./assets/skp-emblem.png" alt="" width="80" height="80" loading="lazy" decoding="async" class="h-20 w-20 opacity-50">${isEmpty(a) ? 'ไม่มีรูป' : ''}</span>
        ${covers.length ? imgTag(covers[0], 640, 'relative h-full w-full object-cover', '', covers.slice(1)) : ''}
        ${ui.showStats ? `<div class="absolute left-2 top-2 z-10 flex items-center rounded-full bg-black/60 text-xs text-white">
          <span class="flex items-center gap-1 py-1.5 pl-2.5 pr-1.5" title="ยอดเข้าชม">${icon('eye')}<span class="sr-only">เข้าชม</span>${num(a.views)}</span>
          ${likeButton(a, 'flex items-center gap-1 rounded-full py-1.5 pl-1.5 pr-2.5 hover:bg-white/20')}
        </div>` : ''}
        <span class="absolute right-2 top-2 max-w-[60%] rounded-full text-right ${c.color} px-2.5 py-1.5 text-xs font-medium text-white">${esc(c.name)}</span>
        ${isPinned(a) ? `<span class="absolute bottom-2 left-2 flex items-center gap-1 rounded-full bg-white px-2.5 py-1 text-xs font-medium text-brand shadow">${icon('pin', 'h-3.5 w-3.5')}อัลบั้มเด่น</span>` : ''}
        ${admin && a.permissionWarning ? '<span class="absolute inset-x-0 bottom-0 bg-amber-100 px-3 py-1.5 text-xs font-medium text-amber-950">บางโฟลเดอร์ยังไม่เปิดสิทธิ์</span>' : ''}
      </div>
      <div class="p-4">
        <h3 class="min-h-[3rem] break-words font-semibold leading-6"><a href="#/album/${encodeURIComponent(a.id)}" class="outline-none after:absolute after:inset-0">${esc(a.title)}</a></h3>
        <p class="mt-1.5 text-sm text-stone-600">${dateText(a)} • ${countText(a)}</p>
        ${admin && ADMIN_STATUS[a.status] ? `<p class="mt-1 text-sm font-medium text-red-700">${ADMIN_STATUS[a.status]}${a.videoCount ? ` (${num(a.videoCount)} วิดีโอ)` : ''}</p>` : ''}
        ${admin && isHidden(a) ? `<p class="mt-2 w-fit rounded-full px-3 py-1 text-xs font-medium text-white ${hideStatus(a) === LOCAL ? 'bg-amber-800' : 'bg-red-700'}">${hideStatus(a)}</p>` : ''}
      </div>
      ${adminControls(a)}
    </article>`;
  }

  const skeletonCard = () => `<div class="overflow-hidden rounded-xl bg-white shadow-soft"><div class="skeleton ${ratioClass()}"></div><div class="space-y-3 p-4"><div class="skeleton h-4 w-4/5 rounded"></div><div class="skeleton h-3 w-1/2 rounded"></div></div></div>`;

  function renderPills(r) {
    const used = albums ? new Set(visible().map(a => a.category)) : null;
    const pill = (href, text, on) => `<a class="pill" href="${href}" aria-current="${on}">${esc(text)}</a>`;
    $('#pills').innerHTML = pill(r.name === 'home' ? '#/' : '#/albums', 'ทั้งหมด (All)', r.name === 'home' || r.name === 'albums') +
      Object.entries(CATEGORIES)
        .filter(([k]) => k !== 'gen' || (used && used.has('gen')))
        .map(([k, c]) => pill('#/category/' + k, c.name, r.name === 'category' && r.arg === k)).join('');
  }

  function renderAdminBar() {
    $('#adminBar').hidden = !admin || !albums;
    if (!admin || !albums) return;
    $('#adminBar').innerHTML = '<span class="font-medium">โหมดแอดมิน แสดง:</span>' + Object.entries(ADMIN_FILTERS).map(([k, [name, test]]) =>
      `<button type="button" class="pill !px-3 !py-1.5" data-admin-filter="${k}" aria-current="${k === adminFilter}">${name} ${num(albums.filter(test).length)}</button>`).join('');
  }

  function renderList() {
    const r = route();
    renderPills(r);
    renderAdminBar();
    if (failed && !albums) {
      $('#stats').textContent = '';
      $('#grid').innerHTML = `<div class="col-span-full py-12 text-center"><p class="mb-5">โหลดอัลบั้มไม่ได้ ตรวจสอบอินเทอร์เน็ตแล้วลองอีกครั้ง</p><button type="button" class="btn" data-reload>ลองใหม่</button></div>`;
      $('#pager').innerHTML = '';
      return;
    }
    if (!albums) {
      $('#stats').textContent = 'กำลังโหลดอัลบั้ม...';
      $('#grid').innerHTML = skeletonCard().repeat(8);
      $('#pager').innerHTML = '';
      return;
    }
    const list = visibleAlbums(r);
    const size = ui.pageSize;
    const pages = Math.max(1, Math.ceil(list.length / size));
    page = Math.min(page, pages);
    const last = Math.min(page + extraPages, pages);

    const total = list.reduce((n, a) => n + (a.photoCount || 0), 0);
    const cats = new Set(list.map(a => a.category)).size;
    $('#stats').innerHTML = [[list.length, 'อัลบั้ม'], [total, 'รูปภาพ'], [cats, 'หมวดหมู่']]
      .map(([n, t]) => `<strong class="font-semibold text-brand">${num(n)}</strong> ${t}`).join('<span class="mx-3 text-stone-300">|</span>');

    const empty = r.name === 'liked' && !query ? 'ยังไม่มีอัลบั้มที่ถูกใจ กดรูปหัวใจบนการ์ดเพื่อเก็บไว้ที่นี่' : 'ไม่พบอัลบั้มที่ตรงกับการค้นหา ลองใช้คำที่สั้นลง';
    $('#grid').innerHTML = list.slice((page - 1) * size, last * size).map(card).join('') ||
      `<p class="col-span-full py-12 text-center text-stone-600">${empty}</p>`;
    renderPager(last, pages);
    list.slice((page - 1) * size, last * size).filter(a => !coverChain(a).length).forEach(recoverCover);
  }

  function renderPager(now, pages) {
    if (pages < 2) { $('#pager').innerHTML = ''; return; }
    const nums = [...new Set([1, now - 1, now, now + 1, pages, ...(now < 4 ? [2, 3, 4] : [])])].filter(n => n >= 1 && n <= pages).sort((a, b) => a - b);
    let prev = 0;
    const buttons = nums.map(n => {
      const gap = n - prev > 1 ? '<span class="px-1 text-stone-500">…</span>' : '';
      prev = n;
      return `${gap}<button type="button" class="page-btn" data-page="${n}" ${n === now ? 'aria-current="page"' : ''} aria-label="หน้า ${n}">${n}</button>`;
    }).join('');
    $('#pager').innerHTML = `<span class="hidden lg:block"></span>
      <div class="text-center">${now < pages ? '<button type="button" class="btn" data-more>ดูอัลบั้มเพิ่มเติม</button>' : ''}</div>
      <nav aria-label="เปลี่ยนหน้า" class="flex items-center justify-center gap-1 lg:justify-end">
        <button type="button" class="page-btn" data-page="${now - 1}" aria-label="หน้าก่อนหน้า" ${now === 1 ? 'disabled' : ''}>${icon('left')}</button>
        ${buttons}
        <button type="button" class="page-btn" data-page="${now + 1}" aria-label="หน้าถัดไป" ${now === pages ? 'disabled' : ''}>${icon('right')}</button>
      </nav>`;
  }

  // ───── หน้าอัลบั้ม ─────
  const BATCH = 40;
  let observer;

  async function renderAlbum(id) {
    const view = $('#pageView');
    if (observer) observer.disconnect();
    photos = [];
    if (!albums) {
      view.innerHTML = failed
        ? '<div class="py-16 text-center"><p class="mb-5">โหลดอัลบั้มไม่ได้</p><button type="button" class="btn" data-reload>ลองใหม่</button></div>'
        : `<div class="skeleton mb-6 h-9 w-2/3 rounded"></div>${photoSkeleton()}`;
      return;
    }
    const a = visible().find(x => x.id === id);
    if (!a) {
      view.innerHTML = '<div class="py-16 text-center"><p class="mb-5">ไม่พบอัลบั้มนี้ อาจถูกย้ายหรือลบไปแล้ว</p><a class="btn" href="#/albums">ดูอัลบั้มทั้งหมด</a></div>';
      return;
    }
    document.title = `${a.title} | SKP GALLERY`;
    const c = catOf(a);
    view.innerHTML = `
      <a href="#/albums" data-back class="inline-flex items-center gap-1 py-2 font-medium text-brand hover:underline">${icon('left')} กลับไปหน้าอัลบั้ม</a>
      <div class="mb-6 mt-3 flex flex-wrap items-end justify-between gap-4">
        <div class="max-w-3xl">
          <span class="inline-block rounded-full ${c.color} px-3 py-1 text-xs font-medium text-white">${esc(c.name)}</span>
          <h1 class="mt-3 text-2xl font-bold leading-snug text-brand sm:text-3xl">${esc(a.title)}</h1>
          <p id="albumMeta" class="mt-1 text-stone-600">${dateText(a)} • ${countText(a)}</p>
        </div>
        ${likeButton(a, 'flex items-center gap-2 rounded-full bg-brand px-5 py-2.5 text-white hover:bg-brand-dark')}
      </div>
      ${admin ? `<div class="mb-5 max-w-sm rounded-xl bg-white shadow-soft">${adminControls(a)}</div>` : ''}
      <div id="photoBox">${photoSkeleton()}</div>`;
    countView(a);
    const request = albumRequest = new AbortController();
    let shown = false;
    photoFilter = 'shown';
    try {
      await curation.load(id, request.signal);   // ต้องรู้ผลคัดรูปก่อนแสดง
      if (request.signal.aborted) return;
      await api.photos(id, data => {
        if (request.signal.aborted || (shown && box.open)) return;   // ไม่สลับรูปขณะดูเต็มจอ
        shown = true;
        showPhotos(a, data);
      }, request.signal, a.photoRev);
    } catch (e) {
      if (request.signal.aborted || shown) return;                   // ผู้ใช้ไปหน้าอื่นแล้ว หรือมีรูปจากแคชแสดงอยู่
      $('#photoBox').innerHTML = '<div class="py-12 text-center"><p class="mb-5">โหลดรูปไม่ได้ในขณะนี้</p><button type="button" class="btn" data-retry>ลองใหม่</button></div>';
    }
  }

  function showPhotos(a, data) {
    allPhotos = data.photos.map(p => ({ ...p }));
    if (!data.keepSelection) {
      removed.set(a.id, new Set(allPhotos.filter(p => p.hidden).map(p => p.id)));
      const usable = allPhotos.filter(p => !p.hidden);
      if (!api.isDemo) a.photoCount = usable.length;         // จำนวนจริงล่าสุด
      selectPhotos(a, usable);
      $('#albumMeta').textContent = `${dateText(a)} • ${countText(a)}`;
    }
    const hidden = hiddenPhotos(a.id);
    const keep = { all: () => true, shown: p => !hidden.has(p.id), trash: p => isTrashed(a.id, p.id), auto: p => hidden.has(p.id) && !isTrashed(a.id, p.id) }[admin ? photoFilter : 'shown'];
    photos = allPhotos.filter(keep);
    const holder = $('#photoBox');
    if (!photos.length && !(admin && allPhotos.length)) {
      holder.innerHTML = `<p class="py-12 text-center text-stone-600">${api.isDemo ? 'อัลบั้มตัวอย่างนี้ไม่มีรูปแนบไว้' : 'ยังไม่มีรูปในอัลบั้มนี้'}</p>`;
      return;
    }
    const pw = data.permissionWarning;
    holder.innerHTML = (admin && pw ? warnBox(`ซ่อน ${num(pw.hiddenPhotos)} รูปใน ${num(pw.blockedFolders)} โฟลเดอร์ย่อย เพราะยังไม่ได้เปิดสิทธิ์`) : '') +
      (admin ? photoBar(a, hidden) : '') +
      '<p id="albumNote" class="text-stone-600"></p>' +
      '<div class="photo-row"></div><div id="sentinel" class="h-px"></div>';
    if (observer) observer.disconnect();
    observer = new IntersectionObserver(es => { if (es.some(e => e.isIntersecting)) appendPhotos(a); }, { rootMargin: '900px' });
    appendPhotos(a);
  }

  const photoSkeleton = () => `<div class="photo-row">${[1.5, 1.5, 0.67, 1.5, 1.5, 0.67, 1.5, 1.5].map(r => `<div class="photo skeleton rounded-lg" style="--r:${r}"></div>`).join('')}</div>`;

  const photoBar = (a, hidden) => {
    const n = allPhotos.filter(p => hidden.has(p.id)).length;
    const trash = allPhotos.filter(p => isTrashed(a.id, p.id)).length;
    const pills = [['shown', 'ที่แสดง', allPhotos.length - n], ['trash', 'ถังขยะเว็บ', trash], ['auto', 'ระบบคัดออก', n - trash], ['all', 'ทั้งหมด', allPhotos.length]];
    return `<div class="mb-4 flex flex-wrap items-center gap-2 rounded-lg bg-amber-100 px-4 py-2 text-sm text-amber-950"><span class="font-medium">รูปในอัลบั้ม:</span>${
      pills.map(([k, t, c]) => `<button type="button" class="pill !px-3 !py-1.5" data-photo-filter="${k}" aria-current="${k === photoFilter}">${t} ${num(c)}</button>`).join('')}</div>`;
  };

  function photoTile(a, i) {
    const p = photos[i];
    const ratio = p.width && p.height ? Math.min(3, Math.max(0.5, p.width / p.height)) : 1.5;
    let tools = '', off = false;
    if (admin) {
      off = hiddenPhotos(a.id).has(p.id);
      const isCover = coverChain(a)[0] === p.id;
      const pinned = overrides(a.id).cover === p.id;
      const label = !off ? '' : isTrashed(a.id, p.id) ? (removedPhotos(a.id).has(p.id) || ((settings.current(false).photos[a.id] || {}).hidden || []).includes(p.id) ? EVERYONE : LOCAL) : `คัดออก: ${curation.reasonText(a.id, p.id) || 'เกินจำนวน'}`;
      const chip = 'rounded-full bg-white/95 px-2.5 py-1 text-xs font-medium text-brand shadow hover:bg-brand hover:text-white';
      tools = `<span class="pointer-events-none absolute inset-x-1.5 top-1.5 flex flex-wrap gap-1 text-xs font-medium">${p.raw ? '<span class="rounded-full bg-slate-700 px-2 py-1 text-white">RAW</span>' : ''}${isCover ? '<span class="rounded-full bg-brand px-2 py-1 text-white">ปก</span>' : ''}${off ? `<span class="rounded-full bg-red-700 px-2 py-1 text-white">${esc(label)}</span>` : ''}</span>
        <span class="absolute inset-x-1.5 bottom-1.5 flex flex-wrap gap-1">
          <button type="button" class="${chip}" data-photo-act="${off ? 'show' : 'hide'}" data-index="${i}">${off ? 'กู้คืน' : 'ลบออกจากเว็บ'}</button>
          ${off ? '' : `<button type="button" class="${chip}" data-photo-act="cover" data-index="${i}">${pinned ? 'เลิกตั้งเป็นปก' : 'ตั้งเป็นปก'}</button>`}
        </span>`;
    }
    return `<div style="--r:${ratio.toFixed(3)}" class="photo relative overflow-hidden rounded-lg bg-stone-200"><button type="button" data-photo="${i}" class="relative block h-full w-full ${off ? 'opacity-35' : ''}" aria-label="เปิดรูปที่ ${i + 1}">${imgTag(p.id, 600, 'h-full w-full object-cover transition duration-200 hover:scale-105', `${a.title} รูปที่ ${i + 1}`)}</button>${tools}</div>`;
  }

  /** action: hide | show | cover   มีรหัส = ซ่อนที่ Apps Script มีผลกับทุกคน   ไม่มี = ฉบับร่างในเครื่องนี้ */
  async function photoAction(photoId, action, confirmed) {
    const a = albums.find(x => x.id === route().arg);
    if (!a || !admin) return;
    if (action === 'hide' && !confirmed && !await ask('ลบรูปนี้ออกจากเว็บ?', 'รูปจะหายจากอัลบั้มและหน้าดูเต็มจอ กู้คืนได้จากถังขยะเว็บ ไฟล์ต้นฉบับใน Google Drive ไม่ถูกลบ', 'photo')) return;
    let message = '';
    if (action === 'cover') settings.setPhoto(a.id, photoId, action);
    else {
      const gone = removedPhotos(a.id), hide = action === 'hide';
      if (hide ? api.canPublish : gone.has(photoId)) {
        try { a.photoRev = (await api.setHiddenPhotos(a.id, [photoId], hide)).photoRev; } catch (err) {
          toast(`${hide ? 'ยังลบไม่สำเร็จ' : 'ยังกู้คืนไม่สำเร็จ'}: ${err.message}`);
          return;
        }
        removed.set(a.id, new Set(hide ? [...gone, photoId] : [...gone].filter(x => x !== photoId)));
        a.photoCount = Math.max(0, a.photoCount + (hide ? -1 : 1));
        if (hide && overrides(a.id).cover === photoId) settings.setPhoto(a.id, photoId, 'cover');
        if (!hide && overrides(a.id).hidden.includes(photoId)) settings.setPhoto(a.id, photoId, 'show');
        message = hide ? 'ลบรูปออกจากเว็บสำหรับทุกคนแล้ว' : 'กู้คืนรูปให้ทุกคนแล้ว';
      } else {
        settings.setPhoto(a.id, photoId, action);
        message = hide ? 'ซ่อนเฉพาะเครื่องนี้ คนอื่นยังเห็นรูปนี้ ใส่รหัสเผยแพร่ หรือ Export settings.json ขึ้น GitHub' : 'กู้คืนแล้วเฉพาะเครื่องนี้';
      }
      a.recovered = false;                         // ปกถูกซ่อนหมด ให้หารูปใหม่มาแทนได้อีก
    }
    ui = settings.current(admin);
    if (api.connected) api.keepAlbums(albums);
    if (route().name !== 'album' || route().arg !== a.id) return;
    // วาดใหม่โดยคงตำแหน่งและจำนวนรูปที่เลื่อนดูไว้
    const old = $('#photoBox .photo-row'), count = old ? old.children.length : 0, y = window.scrollY;
    showPhotos(a, { photos: allPhotos, permissionWarning: null, keepSelection: true });
    const row = $('#photoBox .photo-row');
    while (row && row.children.length < Math.min(count, photos.length)) appendPhotos(a);
    window.scrollTo({ top: y, behavior: 'instant' });
    $('#albumMeta').textContent = `${dateText(a)} • ${countText(a)}`;
    if (message) toast(message, () => photoAction(photoId, action === 'hide' ? 'show' : 'hide', true));
  }

  function appendPhotos(a) {
    const row = $('#photoBox .photo-row');
    const from = row.children.length;
    row.insertAdjacentHTML('beforeend', photos.slice(from, from + BATCH).map((p, i) => photoTile(a, from + i)).join(''));
    if (row.children.length >= photos.length) { observer.disconnect(); return; }
    // สังเกตใหม่ เผื่อจอสูงจนตัวท้ายยังมองเห็นอยู่
    const s = $('#sentinel');
    observer.unobserve(s);
    observer.observe(s);
  }

  /** นับหนึ่งวิวต่ออัลบั้มต่อการเปิดเบราว์เซอร์หนึ่งครั้ง */
  function countView(a) {
    const key = 'skp:seen:' + a.id;
    try { if (sessionStorage.getItem(key)) return; sessionStorage.setItem(key, '1'); } catch (e) { /* นับตามปกติ */ }
    a.views = (a.views || 0) + 1;
    api.view(a.id).then(v => { if (v != null) { a.views = v; api.keepAlbums(albums); } }).catch(() => {});
  }

  function toggleLike(id) {
    const a = albums.find(x => x.id === id);
    if (!a) return;
    const on = !liked.has(id);
    on ? liked.add(id) : liked.delete(id);
    a.likes = Math.max(0, (a.likes || 0) + (on ? 1 : -1));
    api.store.set('skp:liked', [...liked]);
    const paint = () => document.querySelectorAll('[data-like]').forEach(b => {
      if (b.dataset.like !== id) return;
      b.innerHTML = likeInner(a);
      b.setAttribute('aria-pressed', liked.has(id));
    });
    paint();
    api.like(id, on).then(v => { if (v != null) { a.likes = v; paint(); api.keepAlbums(albums); } }).catch(() => {});
  }

  // ───── Lightbox ─────
  /** รูปถัดไปในทิศทางนั้นที่เปิดได้ (-1 = ไม่มี) */
  function nextOk(from, step) {
    for (let i = from + step; i >= 0 && i < photos.length; i += step) if (!photos[i].broken) return i;
    return -1;
  }
  function showPhoto(i) {
    if (i < 0 || i >= photos.length) return;
    current = i;
    const p = photos[i];
    setZoom(false);
    lbImg.classList.add('loading');
    lbImg.style.visibility = '';
    delete lbImg.dataset.retried;
    lbImg.dataset.id = p.id;
    lbImg.dataset.w = 2000;
    lbImg.alt = 'รูปที่ ' + (i + 1);
    lbImg.src = api.image(p.id, 2000);
    $('#lbCount').textContent = `${i + 1} / ${photos.length}   ${p.name}${p.raw ? '   (ภาพพรีวิวจากไฟล์ RAW)' : ''}`;
    $('#lbSave').href = api.download(p.id);
    $('#lbPrev').disabled = nextOk(i, -1) < 0;
    $('#lbNext').disabled = nextOk(i, 1) < 0;
    [1, -1].forEach(step => {                     // พรีโหลดรูปข้างเคียงเฉพาะตอนเปิดดู
      const k = nextOk(i, step);
      if (k >= 0) { const n = new Image(); n.referrerPolicy = 'no-referrer'; n.src = api.image(photos[k].id, 2000); }
    });
    if (!box.open) { box.showModal(); document.body.style.overflow = 'hidden'; }
  }
  function setZoom(on) {
    lbImg.classList.toggle('zoomed', on);
    $('#lbZoom').setAttribute('aria-pressed', on);
    const s = $('#lbStage');
    if (on) { s.scrollLeft = (s.scrollWidth - s.clientWidth) / 2; s.scrollTop = (s.scrollHeight - s.clientHeight) / 2; }
  }
  const isZoomed = () => lbImg.classList.contains('zoomed');
  lbImg.addEventListener('load', () => lbImg.classList.remove('loading'));
  lbImg.addEventListener('click', () => setZoom(!isZoomed()));
  $('#lbZoom').addEventListener('click', () => setZoom(!isZoomed()));
  $('#lbPrev').addEventListener('click', () => showPhoto(nextOk(current, -1)));
  $('#lbNext').addEventListener('click', () => showPhoto(nextOk(current, 1)));
  $('#lbClose').addEventListener('click', () => box.close());
  box.addEventListener('close', () => {
    document.body.style.overflow = '';
    const t = document.querySelector(`[data-photo="${current}"]`);
    if (t) t.focus();
  });
  box.addEventListener('keydown', e => {
    if (e.key === 'ArrowLeft') { e.preventDefault(); showPhoto(nextOk(current, -1)); }
    if (e.key === 'ArrowRight') { e.preventDefault(); showPhoto(nextOk(current, 1)); }
  });
  let touchX = null;
  $('#lbStage').addEventListener('touchstart', e => { touchX = e.touches.length === 1 && !isZoomed() ? e.touches[0].clientX : null; }, { passive: true });
  $('#lbStage').addEventListener('touchend', e => {
    if (touchX === null) return;
    const dx = e.changedTouches[0].clientX - touchX;
    if (Math.abs(dx) > 50) showPhoto(nextOk(current, dx < 0 ? 1 : -1));
  });

  // ───── หน้าอื่น ─────
  function renderCategories() {
    $('#pageView').innerHTML = `<h1 class="mb-6 text-3xl font-bold text-brand">หมวดหมู่</h1><div class="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">${
      Object.entries(CATEGORIES).map(([k, c]) => {
        const n = albums ? visible().filter(a => a.category === k).length : null;
        return `<a href="#/category/${k}" class="flex items-center gap-4 rounded-xl bg-white p-5 shadow-soft hover:shadow-lg"><span class="grid h-12 w-12 place-items-center rounded-full ${c.color} text-white">${icon('image', 'h-6 w-6')}</span><span><span class="block font-semibold">${esc(c.name)}</span><span class="text-sm text-stone-600">${n == null ? 'กำลังโหลด' : num(n) + ' อัลบั้ม'}</span></span></a>`;
      }).join('')}</div>`;
  }
  function renderAbout() {
    $('#pageView').innerHTML = `<div class="mx-auto max-w-2xl"><img src="./assets/skp-emblem.png" alt="ตราโรงเรียน" decoding="async" onerror="this.remove()" width="160" height="160" class="mb-6 h-40 w-40"><h1 class="mb-4 text-3xl font-bold text-brand">เกี่ยวกับเรา</h1><p class="leading-8">SKP GALLERY รวบรวมภาพกิจกรรมของ${esc(cfg.SCHOOL_NAME)} ให้นักเรียน ผู้ปกครอง และครู กลับมาดูและดาวน์โหลดได้จากที่เดียว</p></div>`;
  }
  function renderContact() {
    const c = cfg.CONTACT;
    const rows = [
      c.address && ['ที่อยู่', esc(c.address)],
      c.phone && ['โทรศัพท์', `<a class="text-brand underline" href="tel:${esc(c.phone.replace(/[^\d+]/g, ''))}">${esc(c.phone)}</a>`],
      c.email && ['อีเมล', `<a class="text-brand underline" href="mailto:${esc(c.email)}">${esc(c.email)}</a>`]
    ].filter(Boolean);
    $('#pageView').innerHTML = `<div class="mx-auto max-w-2xl"><h1 class="mb-4 text-3xl font-bold text-brand">ติดต่อเรา</h1><p class="mb-5 font-medium">${esc(cfg.SCHOOL_NAME)}</p>${
      rows.length ? `<dl class="space-y-4">${rows.map(([k, v]) => `<div><dt class="text-sm text-stone-600">${k}</dt><dd>${v}</dd></div>`).join('')}</dl>`
        : '<p class="text-stone-600">ยังไม่ได้ใส่ข้อมูลติดต่อ</p>'}</div>`;
  }

  const warnBox = text => `<p class="mb-5 rounded-lg bg-amber-100 px-4 py-3 text-sm text-amber-950">${text}</p>`;
  function renderAdmin() {
    const w = warning;
    const status = api.isDemo ? 'ยังไม่ได้เชื่อม Apps Script จึงตรวจสิทธิ์อัตโนมัติไม่ได้'
      : !albums ? 'กำลังตรวจ...'
      : w ? `พบ ${num(w.blockedFolders)} โฟลเดอร์ที่คนทั่วไปเปิดรูปไม่ได้ (ปิดทั้งอัลบั้ม ${num(w.closedAlbums)} อัลบั้ม ปิดบางส่วน ${num(w.partialAlbumIds.length)} อัลบั้ม) ให้รัน auditPermissions() เพื่อดูชื่อและลิงก์`
      : 'ไม่พบโฟลเดอร์ที่ปิดอยู่ในอัลบั้มที่ตรวจแล้ว';
    $('#pageView').innerHTML = `<div class="mx-auto max-w-2xl">
      <h1 class="mb-4 text-3xl font-bold text-brand">คู่มือแอดมิน</h1>
      ${warnBox('<strong>ก่อนเผยแพร่:</strong> โฟลเดอร์หลักและโฟลเดอร์ย่อยทั้งหมดต้องตั้งเป็น "ทุกคนที่มีลิงก์" และ "ผู้มีสิทธิ์อ่าน" มิฉะนั้นรูปจะไม่ขึ้นบนเว็บ')}
      <h2 class="mb-1 font-semibold">ผลตรวจสิทธิ์ล่าสุด</h2>
      <p class="mb-6">${status}</p>
      <h2 class="mb-2 font-semibold">วิธีตรวจใน Google Drive</h2>
      <ol class="list-decimal space-y-2 pl-6 leading-7">
        <li>คลิกขวาที่โฟลเดอร์ เลือก "แชร์" แล้วดูหัวข้อ "การเข้าถึงทั่วไป"</li>
        <li>เลือก "ทุกคนที่มีลิงก์" และบทบาท "ผู้มีสิทธิ์อ่าน" ห้ามใช้ "เอดิเตอร์" เพราะใครก็ลบหรือแก้รูปได้</li>
        <li>เปิดลิงก์โฟลเดอร์ในหน้าต่างไม่ระบุตัวตน ถ้าเห็นรูปโดยไม่ต้องล็อกอิน แสดงว่าใช้ได้</li>
      </ol>
      </div>`;
  }

  const SOCIAL_ICONS = {
    facebook: ['Facebook', '<path d="M14 8h3V4h-3c-2.8 0-4 1.7-4 4v3H7v4h3v6h4v-6h3l1-4h-4V8.5c0-.3.2-.5.5-.5z"/>'],
    x: ['X', '<path d="M4 4l16 16M20 4 4 20"/>'],
    youtube: ['YouTube', '<rect x="2.5" y="5.5" width="19" height="13" rx="4"/><path d="m10 9 5 3-5 3z"/>'],
    instagram: ['Instagram', '<rect x="4" y="4" width="16" height="16" rx="5"/><circle cx="12" cy="12" r="3.5"/><path d="M16.5 7.5h.01"/>']
  };
  /** ป้ายสถานะการเชื่อมต่อ คนทั่วไปเห็นเฉพาะตอนเป็นข้อมูลตัวอย่างหรือเชื่อมต่อไม่ได้ */
  function renderNote() {
    let closed = false;
    try { closed = sessionStorage.getItem('skp:note-closed') === '1'; } catch (e) { /* แสดงตามปกติ */ }
    const broken = Boolean(api.url) && api.isDemo;
    const [text, dot, action] = broken ? ['เชื่อมต่อคลังภาพไม่ได้ กำลังแสดงข้อมูลตัวอย่าง', 'bg-red-600', 'ลองใหม่']
      : !api.url ? [admin ? 'กำลังแสดงข้อมูลตัวอย่าง ใส่ลิงก์ Apps Script ในแผงแอดมินเพื่อดึงอัลบั้มจริงทั้งหมด' : 'กำลังแสดงตัวอย่างบางส่วนของคลังภาพ', 'bg-amber-500', '']
      : !albums ? ['กำลังเชื่อมต่อ Google Drive', 'bg-sky-500', '']
      : failed ? ['เชื่อมต่อไม่ได้ กำลังแสดงข้อมูลที่บันทึกไว้', 'bg-red-600', 'ลองใหม่']
      : ['เชื่อมต่อ Google Drive แล้ว', 'bg-green-600', 'ทดสอบ'];
    $('#demoNote').hidden = !admin && (broken ? false : api.isDemo ? closed : true);
    $('#demoText').textContent = text;
    $('#noteDot').className = 'h-2.5 w-2.5 shrink-0 rounded-full ' + dot;
    $('#noteAction').hidden = !action;
    $('#noteAction').textContent = action;
    $('#demoClose').hidden = admin || broken;
  }
  $('#noteAction').addEventListener('click', async e => {
    const b = e.currentTarget;
    if (b.textContent === 'ลองใหม่') { b.disabled = true; await load(true); b.disabled = false; return; }
    b.disabled = true;
    b.textContent = 'กำลังทดสอบ';
    let text;
    try {
      const r = await api.test(api.url);
      text = `เชื่อมต่อได้ใน ${(r.ms / 1000).toFixed(1)} วินาที พบ ${num(r.albums)} อัลบั้ม ${num(r.photos)} รูป`;
    } catch (err) { text = err.message; }
    b.disabled = false;
    renderNote();
    $('#demoText').textContent = text;
  });
  $('#demoClose').addEventListener('click', () => {
    try { sessionStorage.setItem('skp:note-closed', '1'); } catch (e) { /* ปิดเฉพาะครั้งนี้ */ }
    $('#demoNote').hidden = true;
  });

  function renderFrame() {
    renderNote();
    $('#footLinks').innerHTML = Object.entries(CATEGORIES).filter(([k]) => k !== 'gen').map(([k, c]) => `<a class="py-1 hover:text-brand hover:underline" href="#/category/${k}">${esc(c.name)}</a>`).join('');
    // ช่องทางที่ยังไม่ใส่ลิงก์จะเห็นเฉพาะในโหมดตัวอย่าง
    $('#social').innerHTML = Object.entries(SOCIAL_ICONS).map(([k, [name, path]]) => {
      const svg = `<svg class="icon h-5 w-5" viewBox="0 0 24 24" aria-hidden="true">${path}</svg>`;
      const cls = 'grid h-10 w-10 place-items-center rounded-full bg-brand/10 text-brand';
      if (cfg.SOCIAL[k]) return `<a class="${cls} hover:bg-brand hover:text-white" href="${esc(cfg.SOCIAL[k])}" target="_blank" rel="noopener" aria-label="${name}">${svg}</a>`;
      return api.isDemo ? `<span class="${cls}" title="${name}: ยังไม่ได้ใส่ลิงก์">${svg}</span>` : '';
    }).join('');
  }

  // ───── แสดงหน้าให้ตรงกับเส้นทาง ─────
  function render() {
    if (albumRequest) { albumRequest.abort(); albumRequest = null; }
    const r = route();
    const list = isList(r);
    document.title = 'SKP GALLERY | คลังภาพกิจกรรมและความประทับใจ';
    $('#hero').hidden = r.name !== 'home';
    $('#listView').hidden = !list;
    $('#pageView').hidden = list;
    const titles = { albums: 'อัลบั้มทั้งหมด', latest: 'กิจกรรมล่าสุด', liked: 'อัลบั้มที่ถูกใจ', category: (CATEGORIES[r.arg] || {}).name || 'หมวดหมู่' };
    $('#listTitle').hidden = r.name === 'home';
    $('#listTitle').textContent = titles[r.name] || '';
    const nav = { category: 'categories', album: 'albums' }[r.name] || r.name;
    document.querySelectorAll('[data-nav]').forEach(a => (a.dataset.nav === nav ? a.setAttribute("aria-current", "page") : a.removeAttribute('aria-current')));
    if (list) renderList();
    else if (r.name === 'album') renderAlbum(r.arg);
    else if (r.name === 'categories') renderCategories();
    else if (r.name === 'about') renderAbout();
    else if (r.name === 'contact') renderContact();
    else if (r.name === 'admin' && admin) renderAdmin();
    else if (r.name === 'admin') { location.replace('#/'); window.SkpAdmin.open(); }
    else location.replace('#/');
  }

  // จำตำแหน่งในหน้ารายการ เพื่อกลับมาที่เดิมหลังดูอัลบั้ม
  let lastList = null;
  let lastHash = location.hash;
  window.addEventListener('hashchange', () => {
    if (location.hash === '#main') { history.replaceState(null, '', lastHash || '#/'); $('#main').setAttribute('tabindex', '-1'); $('#main').focus(); return; }
    if (box.open) box.close();
    menu(false);
    const back = lastList && lastList.hash === (location.hash || '#/');
    if (isList(route()) && !back) { page = 1; extraPages = 0; }
    lastHash = location.hash;
    render();
    window.scrollTo({ top: back ? lastList.y : 0, behavior: 'instant' });
    if (isList(route())) lastList = null;
  });

  function menu(open) {
    $('#nav').classList.toggle('hidden', !open);
    $('#nav').classList.toggle('flex', open);
    $('#menuBtn').setAttribute('aria-expanded', open);
  }
  $('#menuBtn').addEventListener('click', () => menu($('#nav').classList.contains('hidden')));

  document.addEventListener('click', e => {
    const t = e.target.closest('[data-like],[data-page],[data-more],[data-photo],[data-reload],[data-retry],[data-back],[data-hide],[data-pin],[data-admin-filter],[data-photo-act],[data-photo-filter],[data-undo],a[href^="#/album/"]');
    if (!t) return;
    const d = t.dataset;
    if (d.like) toggleLike(d.like);
    else if (d.hide || d.pin) {
      if (d.hide) { toggleHidden(d.hide); return; }
      settings.toggle('pinned', d.pin);
      refreshUi(true);
      const again = document.querySelector(`[data-pin="${CSS.escape(d.pin)}"]`);
      if (again) again.focus({ preventScroll: true });
    }
    else if (d.adminFilter) setAdminFilter(d.adminFilter);
    else if ('undo' in d) { const f = undo; $('#toast').hidden = true; if (f) f(); }
    else if (d.photoAct) photoAction(photos[Number(d.index)].id, d.photoAct);
    else if (d.photoFilter) { photoFilter = d.photoFilter; showPhotos(albums.find(x => x.id === route().arg), { photos: allPhotos, permissionWarning: null, keepSelection: true }); }
    else if (d.page) { page = Number(d.page); extraPages = 0; renderList(); $('#pills').scrollIntoView({ block: 'center' }); }
    else if ('more' in d) { extraPages++; renderList(); }
    else if (d.photo) showPhoto(Number(d.photo));
    else if ('reload' in d) { failed = false; render(); load(); }
    else if ('retry' in d) render();
    else if ('back' in d) { if (lastList) { e.preventDefault(); location.hash = lastList.hash; } }
    else lastList = { hash: location.hash || '#/', y: window.scrollY };
  });

  $('#heroSearch').addEventListener('submit', e => {
    e.preventDefault();
    $('#listView').scrollIntoView();
  });

  let timer;
  document.querySelectorAll('[data-search]').forEach(input => input.addEventListener('input', () => {
    document.querySelectorAll('[data-search]').forEach(o => { if (o !== input) o.value = input.value; });
    clearTimeout(timer);
    timer = setTimeout(() => {
      query = input.value.trim();
      page = 1; extraPages = 0;
      if (isList(route())) renderList(); else location.hash = '#/albums';
    }, 120);
  }));

  function notice(text) {
    $('#notice').textContent = text || '';
    $('#notice').hidden = !text;
  }

  let loadSeq = 0;
  async function load(force) {
    const wasFallback = Boolean(api.url) && api.isDemo;
    api.useDemo(false);
    const mine = ++loadSeq;                      // ผลจากลิงก์เก่าที่มาช้าต้องไม่ทับของใหม่
    failed = false;
    if (!albums) render();
    try {
      await api.albums((data, info) => {
        if (mine !== loadSeq) return;
        const first = !albums || wasFallback;
        const old = JSON.stringify(warning);
        albums = data.albums.map(normalize);
        skipped = data.skippedAlbums || [];
        warning = data.permissionWarning;
        cachedAt = info.cached ? info.fetchedAt : null;
        window.SkpAdmin.sync();
        // กำลังดูอัลบั้มอยู่ไม่ต้องวาดทับ
        if (first || isList(route()) || route().name === 'categories' || (route().name === 'admin' && old !== JSON.stringify(warning))) render();
      }, { force });
      if (mine === loadSeq) { notice(''); renderNote(); }
    } catch (e) {
      if (mine !== loadSeq) return;
      console.error(e);
      failed = true;
      if (albums && !wasFallback) {
        notice(`เชื่อมต่อ Google Drive ไม่ได้ กำลังแสดงข้อมูลที่บันทึกไว้${cachedAt ? 'เมื่อ ' + new Date(cachedAt).toLocaleString(cfg.BUDDHIST_YEAR ? 'th-TH' : 'th-TH-u-ca-gregory', { dateStyle: 'medium', timeStyle: 'short' }) : ''}`);
      } else {                                    // ไม่มีแคชเลย ใช้ข้อมูลตัวอย่างแทนหน้าว่าง
        api.useDemo(true);
        albums = window.SKP_DEMO.map(normalize);
        skipped = [];
        render();
      }
      renderNote();
    }
  }
  let cachedAt = null;

  function useApi() {
    const u = ui.apiUrl || (cfg.API_URL || '').trim();
    if (u && !api.validUrl(u)) console.warn('API_URL ต้องเป็นลิงก์ Web App ที่ลงท้ายด้วย /exec จึงใช้ข้อมูลตัวอย่างแทน');
    if (!api.setUrl(api.validUrl(u) ? u : '')) return false;
    albums = null; warning = null; skipped = [];
    autoHidden.clear();
    return true;
  }
  /** ใช้ค่าตั้งค่าล่าสุดกับหน้าเว็บ (keep = อยู่หน้าเดิม ไม่ย้อนไปหน้า 1) */
  function refreshUi(keep) {
    const was = admin;
    admin = window.SkpAdmin.isIn();
    api.setAdmin(admin);
    ui = settings.current(admin);
    settings.applyTheme(ui);
    const switched = useApi();
    renderFrame();
    if (!admin) adminFilter = 'all';
    if (!keep) { page = 1; extraPages = 0; }
    const r = route();
    if (switched) { notice(''); render(); load(); return; }
    if (admin && !was && api.canPublish) load(true);   // โหลดอัลบั้มที่ซ่อนไว้มาให้แอดมินเห็นด้วย
    if (r.name === 'album' && keep) {            // ไม่โหลดรูปใหม่ แค่เปลี่ยนปุ่ม
      document.querySelectorAll('#pageView [data-hide]').forEach(b => { const a = albums.find(x => x.id === b.dataset.hide); if (a) { b.disabled = false; b.textContent = hideText(a); b.setAttribute('aria-pressed', isHidden(a)); } });
      document.querySelectorAll('[data-pin]').forEach(b => { b.textContent = ui.pinned.includes(b.dataset.pin) ? 'เลิกปักหมุด' : 'ปักหมุด'; });
    } else render();
  }
  let toastTimer, undo = null;
  function toast(text, onUndo) {
    undo = onUndo || null;
    $('#toast').innerHTML = `<span>${esc(text)}</span>${undo ? '<button type="button" class="shrink-0 font-semibold underline" data-undo>เลิกทำ</button>' : ''}`;
    $('#toast').hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { $('#toast').hidden = true; }, 9000);
  }
  /** กล่องยืนยันก่อนลบ   skipKey = ให้เลือกไม่ถามซ้ำได้จนกว่าจะโหลดหน้าใหม่ */
  const skipAsk = new Set();
  function ask(title, text, skipKey) {
    if (skipAsk.has(skipKey)) return Promise.resolve(true);
    const d = $('#confirm');
    $('#confirmTitle').textContent = title;
    $('#confirmText').textContent = text;
    $('#confirmSkipRow').hidden = !skipKey;
    $('#confirmSkip').checked = false;
    d.returnValue = '';
    d.showModal();
    return new Promise(done => d.addEventListener('close', () => {
      const yes = d.returnValue === 'yes';
      if (yes && skipKey && $('#confirmSkip').checked) skipAsk.add(skipKey);
      done(yes);
    }, { once: true }));
  }
  /** มีรหัส = บันทึกที่ Apps Script มีผลกับทุกคน   ไม่มีรหัส = ฉบับร่างในเครื่องนี้ */
  async function toggleHidden(id, confirmed) {
    const a = albums && albums.find(x => x.id === id);
    if (!a || !admin) return;
    const hide = !isHidden(a);
    if (hide && !confirmed && !await ask(`ลบ "${a.title}" ออกจากเว็บ?`, 'อัลบั้มจะย้ายไปถังขยะเว็บและกู้คืนได้ โฟลเดอร์และรูปใน Google Drive ไม่ถูกลบ')) return;
    const back = () => toggleHidden(id, true);
    if (hide ? api.canPublish : a.hidden) {
      document.querySelectorAll(`[data-hide="${CSS.escape(id)}"]`).forEach(b => { b.disabled = true; b.textContent = 'กำลังบันทึก'; });
      try { await api.setHidden([id], hide); } catch (err) {
        refreshUi(true);
        toast(`${hide ? 'ยังลบไม่สำเร็จ' : 'ยังกู้คืนไม่สำเร็จ'}: ${err.message}`);
        return;
      }
      if (hide) a.hidden = true; else delete a.hidden;
      api.keepAlbums(albums);
      if (!hide && ui.hidden.includes(id)) {
        settings.toggle('hidden', id);
        toast('อัลบั้มนี้ถูกซ่อนไว้ใน settings.json ด้วย ให้ Export แล้วอัปโหลดทับใน repo ทุกคนจึงจะเห็น', back);
      } else toast(hide ? `ลบ "${a.title}" ออกจากเว็บสำหรับทุกคนแล้ว` : `กู้คืน "${a.title}" ให้ทุกคนแล้ว`, back);
    } else {
      const wasPublic = settings.current(false).hidden.includes(id);
      settings.toggle('hidden', id);
      toast(hide ? 'ซ่อนเฉพาะเครื่องนี้ คนอื่นยังเห็นอยู่ ใส่รหัสเผยแพร่ หรือ Export settings.json ขึ้น GitHub'
        : wasPublic ? 'กู้คืนเฉพาะเครื่องนี้ ให้ Export settings.json ขึ้น GitHub ทุกคนจึงจะเห็น' : 'กู้คืนแล้ว', back);
    }
    refreshUi(true);
  }
  function setAdminFilter(key) {
    adminFilter = key;
    page = 1; extraPages = 0;
    if (isList(route())) renderList(); else location.hash = '#/albums';
  }

  window.SkpAdmin.init({
    refresh: () => refreshUi(false),
    /** ตรวจรหัส แล้วย้ายรายการซ่อนที่ค้างในเบราว์เซอร์นี้ขึ้นไปให้มีผลกับทุกคน */
    async publishHidden(key) {
      await api.saveKey(key);
      const local = settings.localOnly();
      const mine = local.albums.filter(id => albums.some(a => a.id === id));
      if (mine.length) { await api.setHidden(mine, true); settings.dropLocal(mine); }
      let n = 0;
      for (const [id, list] of Object.entries(local.photos)) {
        if (!albums.some(a => a.id === id)) continue;
        await api.setHiddenPhotos(id, list, true);
        settings.dropLocal([], id, list);
        n += list.length;
      }
      ui = settings.current(admin);
      await load(true);
      refreshUi(false);                            // วาดหน้าอัลบั้มใหม่ด้วยรายการรูปชุดแอดมิน
      return { albums: mine.length, photos: n };
    },
    filter: setAdminFilter,
    skipped: () => skipped,
    counts: () => Object.fromEntries(Object.entries(ADMIN_FILTERS).map(([k, [, test]]) => [k, albums ? num(albums.filter(test).length) : ''])),
    async reload() {
      const cleared = await api.clearCache();
      await load(true);
      if (!api.url) return 'ล้างแคชในเบราว์เซอร์แล้ว ยังไม่ได้เชื่อม Apps Script';
      if (failed) return 'ล้างแคชในเบราว์เซอร์แล้ว แต่เชื่อมต่อ Apps Script ไม่ได้';
      return cleared ? 'ล้างแคชทุกชั้นและโหลดข้อมูลใหม่แล้ว' : 'โหลดข้อมูลใหม่แล้ว แต่ Apps Script ไม่ได้ล้างแคช ตรวจรหัสล้างแคช หรือรอ 1 นาทีแล้วลองใหม่';
    }
  });
  $('#profileBtn').addEventListener('click', () => window.SkpAdmin.open());

  api.setAdmin(admin);
  settings.applyTheme(ui);
  useApi();
  renderFrame();
  render();
  // ต้องรู้รายการซ่อนก่อนแสดงอัลบั้ม
  settings.load().then(() => { ui = settings.current(admin); settings.applyTheme(ui); useApi(); renderFrame(); load(); });
  curation.ready.then(() => { if (albums && isList(route())) renderList(); });
})();
