/* แผงด้านขวา: เข้าสู่ระบบแอดมินและเครื่องมือจัดการหน้าเว็บ

   !!! คำเตือน: นี่ไม่ใช่ระบบยืนยันตัวตนที่ปลอดภัย !!!
   เว็บนี้เป็น static บน GitHub Pages โค้ดทั้งหมดเปิดอ่านได้ และใครก็ข้ามหน้าล็อกอินได้จาก DevTools
   มีไว้กันคนทั่วไปกดเล่นเท่านั้น สิ่งที่แอดมินทำได้จึงจำกัดอยู่ในเบราว์เซอร์ของตัวเอง
   ยกเว้นการซ่อนอัลบั้ม ซึ่งต้องใช้รหัสที่สร้างและตรวจใน Apps Script (createAdminKey)
   การเปลี่ยนเว็บจริงต้องมีสิทธิ์ push เข้า repo ซึ่ง GitHub เป็นผู้ตรวจ
   ห้ามเก็บความลับจริงใน bundle และห้ามใช้รหัสผ่านนี้ซ้ำกับบัญชีอื่น */
(function () {
  // SHA-256 ของ "ชื่อผู้ใช้:รหัสผ่าน" เลี่ยงการเขียนรหัสตรงๆ ใน repo แต่รหัสสั้นยังเดาย้อนกลับได้
  // สร้างค่าใหม่: printf 'user:pass' | sha256sum
  const LOGIN_HASH = '36e20829adf016964ae95adbeeb51bd61a1966043d8f9495279f0a4ffd2ac0e8';
  const SESSION = 'skp:admin-session';

  const api = window.SkpApi;
  const settings = window.SkpSettings;
  const drawer = document.querySelector('#drawer');
  const body = document.querySelector('#drawerBody');
  const $ = s => drawer.querySelector(s);
  let app;                         // ฟังก์ชันจาก app.js
  let memorySession = false;       // ใช้แทนเมื่อ sessionStorage ถูกปิด

  const PRESETS = [['#1E3A7B', 'กรมท่า'], ['#075985', 'ฟ้าเข้ม'], ['#9D174D', 'ชมพูเข้ม'], ['#5B2A6E', 'ม่วง'], ['#4A2346', 'พลัม']];

  const isIn = () => { try { return sessionStorage.getItem(SESSION) === '1'; } catch (e) { return memorySession; } };
  function setIn(on) {
    memorySession = on;
    try { on ? sessionStorage.setItem(SESSION, '1') : sessionStorage.removeItem(SESSION); } catch (e) { /* ใช้ memorySession */ }
  }
  async function sha256(text) {
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
    return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
  }

  // ───── ยังไม่ล็อกอิน ─────
  const LIKED_LINK = '<a href="#/liked" class="mb-6 flex items-center gap-3 rounded-xl bg-brand/10 p-4 font-medium text-brand"><svg class="icon h-5 w-5" aria-hidden="true"><use href="#i-heart"/></svg>อัลบั้มที่ฉันถูกใจ</a>';

  function loginView() {
    body.innerHTML = `${LIKED_LINK}
      <form id="loginForm" class="space-y-4">
        <h3 class="text-lg font-semibold">เข้าสู่ระบบแอดมิน</h3>
        <label class="block"><span class="field-label">ชื่อผู้ใช้</span><input name="username" class="field" autocomplete="username" autocapitalize="none" spellcheck="false" required></label>
        <label class="block"><span class="field-label">รหัสผ่าน</span><input name="password" type="password" class="field" autocomplete="current-password" required></label>
        <p id="loginMsg" role="alert" class="text-sm font-medium text-red-700"></p>
        <button class="btn w-full">เข้าสู่ระบบ</button>
        <p class="text-sm text-stone-600">สำหรับปรับการแสดงผลในเบราว์เซอร์นี้เท่านั้น ไม่ใช่ระบบรักษาความปลอดภัย</p>
      </form>`;
    $('#loginForm').addEventListener('submit', async e => {
      e.preventDefault();
      const f = e.target.elements;
      let ok = false;
      try { ok = await sha256(f.username.value.trim() + ':' + f.password.value) === LOGIN_HASH; } catch (err) {
        $('#loginMsg').textContent = 'เบราว์เซอร์นี้ใช้ล็อกอินไม่ได้ ให้เปิดเว็บผ่าน https';
        return;
      }
      if (!ok) {
        $('#loginMsg').textContent = 'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง';
        f.password.value = '';
        f.password.focus();
        return;
      }
      setIn(true);
      app.refresh();
      render();
    });
  }

  // ───── ล็อกอินแล้ว ─────
  const SKIPPED = { empty: 'โฟลเดอร์ว่าง', video_only: 'มีแต่วิดีโอ', forbidden_only: 'ห้ามเผยแพร่', blocked: 'ยังไม่เปิดสิทธิ์', error: 'อ่านไม่ได้' };
  const DRIVE_KEY = 'skp_drive_link';
  const text = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
  function skippedText() {
    const count = {};
    app.skipped().forEach(x => { count[x.reason] = (count[x.reason] || 0) + 1; });
    const parts = Object.entries(count).map(([k, n]) => `${SKIPPED[k] || 'อื่นๆ'} ${n}`);
    if (!parts.length) return '';
    const rows = app.skipped().map(x => `<li><span class="font-medium">${text(x.title || 'ไม่แสดงชื่อ (ดูจาก auditPermissions)')}</span><br>${SKIPPED[x.reason] || 'อื่นๆ'}${x.videoCount ? ` ${x.videoCount} ไฟล์` : ''}</li>`).join('');
    return `<details class="mt-3 text-sm text-stone-700"><summary class="cursor-pointer">อัลบั้มที่ผู้ใช้ทั่วไปไม่เห็น: ${parts.join(', ')}</summary><ul class="mt-2 list-disc space-y-2 pl-5">${rows}</ul></details>`;
  }

  function keyBox() {
    if (api.canPublish) {
      return `<div class="mb-3 rounded-xl bg-green-100 p-3 text-sm text-green-950"><p class="font-medium">ลบออกจากเว็บแล้วมีผลกับทุกคน</p>
        <button type="button" class="mt-1 underline" data-do="forgetKey">ลบรหัสออกจากเบราว์เซอร์นี้</button><p id="keyMsg" role="status" class="mt-1"></p></div>`;
    }
    const local = settings.localOnly();
    return `<div class="mb-3 rounded-xl bg-amber-100 p-3 text-sm text-amber-950"><p class="font-medium">ซ่อนเฉพาะเครื่องนี้: ${local.albums.length} อัลบั้ม ${local.photoCount} รูป</p>
        <p class="mt-1">คนอื่นยังเห็นอยู่ จนกว่าจะใส่รหัสด้านล่าง หรือ Export settings.json แล้วอัปโหลดขึ้น GitHub</p>
        <label class="mt-2 block"><span class="field-label">รหัสเผยแพร่ จาก createAdminKey ใน Apps Script</span><input id="adminKey" type="password" autocomplete="off" class="field"></label>
        <button type="button" class="btn-line mt-2" data-do="saveKey">ใช้รหัสนี้และซ่อนจากทุกคน</button><p id="keyMsg" role="status" class="mt-2"></p></div>`;
  }

  function adminView() {
    const s = settings.current(true);
    const c = app.counts();
    const dirty = settings.isDirty();
    const go = (key, label, n) => `<button type="button" class="pill" data-show="${key}">${label} ${n}</button>`;
    body.innerHTML = `
      <div class="mb-6 flex items-center justify-between gap-3"><p class="font-medium">กำลังใช้โหมดแอดมิน</p><button type="button" class="btn-line" data-do="logout">ออกจากระบบ</button></div>

      <section class="mb-7 rounded-xl ${dirty ? 'bg-amber-100 text-amber-950' : 'bg-stone-100'} p-4">
        <h3 class="font-semibold">${dirty ? 'มีการเปลี่ยนแปลงที่ยังไม่เผยแพร่' : 'ตรงกับฉบับที่เผยแพร่แล้ว'}</h3>
        <p class="mt-1 text-sm">${dirty ? 'ตอนนี้เห็นเฉพาะคุณในเบราว์เซอร์นี้ ให้ Export แล้วอัปโหลด settings.json ทับไฟล์เดิมใน repo ทุกคนจะเห็นภายในไม่กี่นาที' : 'สิ่งที่คุณเห็นคือสิ่งที่ผู้ใช้ทั่วไปเห็น ยกเว้นอัลบั้มที่ซ่อนและป้ายเตือน'}</p>
        <div class="mt-3 flex flex-wrap gap-2">
          <button type="button" class="btn-line" data-do="export">Export settings.json</button>
          <label class="btn-line cursor-pointer focus-within:ring-2 focus-within:ring-brand">Import JSON<input id="importFile" type="file" accept="application/json,.json" class="sr-only"></label>
          <a class="btn-line" href="${window.SKP_CONFIG.REPO_UPLOAD_URL}" target="_blank" rel="noopener">เปิดหน้าอัปโหลด</a>
          ${dirty ? '<button type="button" class="btn-line" data-do="discard">ทิ้งฉบับร่าง</button>' : ''}
        </div>
        <p id="fileMsg" role="status" class="mt-2 text-sm"></p>
      </section>

      <section class="mb-7">
        <h3 class="mb-1 font-semibold">เชื่อมต่อ Google Drive</h3>
        <p class="mb-3 text-sm text-stone-600">${api.connected ? 'เชื่อมต่อ Apps Script แล้ว' : api.url ? 'เชื่อมต่อไม่ได้ กำลังแสดงข้อมูลตัวอย่าง' : 'ยังไม่ได้เชื่อมต่อ กำลังแสดงข้อมูลตัวอย่าง'}</p>
        <label class="block"><span class="field-label">ลิงก์ Web App ของ Code.gs (/exec)</span><input id="apiUrl" type="url" class="field" placeholder="https://script.google.com/macros/s/.../exec" autocomplete="off" spellcheck="false"></label>
        <div class="mt-2 flex flex-wrap gap-2"><button type="button" class="btn-line" data-do="test">ทดสอบการเชื่อมต่อ</button><button type="button" class="btn-line" data-do="useApi">ใช้ลิงก์นี้</button></div>
        <p id="apiMsg" role="status" class="mt-2 text-sm"></p>
        <label class="mt-4 block"><span class="field-label">ลิงก์โฟลเดอร์ Drive (เก็บในเบราว์เซอร์นี้ ไม่ถูก Export)</span><input id="driveLink" type="url" class="field" placeholder="https://drive.google.com/drive/folders/..." autocomplete="off"></label>
        <a id="driveOpen" hidden class="btn-line mt-2" target="_blank" rel="noopener noreferrer">เปิดโฟลเดอร์ Drive</a>
      </section>

      <section class="mb-7">
        <h3 class="mb-1 font-semibold">คัดกรองอัลบั้ม</h3>
        <p class="mb-3 text-sm text-stone-600">ลบออกจากเว็บหรือปักหมุดได้จากปุ่มใต้การ์ด เปิดอัลบั้มเพื่อลบหรือกู้คืนทีละรูป และเลือกรูปปก ไฟล์ใน Google Drive ไม่ถูกลบ</p>
        ${keyBox()}
        <div class="flex flex-wrap gap-2">${go('all', 'ที่แสดง', c.all)}${go('hidden', 'ถังขยะเว็บ', c.hidden)}${go('empty', 'ไม่มีรูป', c.empty)}${go('pinned', 'ปักหมุด', c.pinned)}${go('warn', 'เตือนสิทธิ์', c.warn)}${go('error', 'อ่านไม่ได้', c.error)}</div>
        ${skippedText()}
      </section>

      <section class="mb-7 space-y-4">
        <h3 class="font-semibold">ตกแต่งหน้าเว็บ</h3>
        <fieldset><legend class="field-label">สีหลัก</legend>
          <div class="flex flex-wrap items-center gap-2">${PRESETS.map(([hex, name]) => `<button type="button" data-accent="${hex}" title="${name}" aria-label="${name}" aria-pressed="${s.accent === hex}" class="h-10 w-10 rounded-full border-4 ${s.accent === hex ? 'border-amber-400' : 'border-white'} shadow" style="background:${hex}"></button>`).join('')}
            <label class="flex items-center gap-2 text-sm"><input id="accent" type="color" value="${s.accent}" class="h-10 w-12 cursor-pointer rounded border border-stone-300 bg-white p-1">เลือกเอง</label></div>
          <p id="accentMsg" role="status" class="mt-1 text-sm text-red-700"></p></fieldset>
        <label class="block"><span class="field-label">สัดส่วนรูปปก</span><select id="cardRatio" class="field"><option value="4/3">4:3</option><option value="16/9">16:9</option></select></label>
        <label class="block"><span class="field-label">จำนวนการ์ดต่อหน้า</span><select id="pageSize" class="field">${[...new Set([8, 12, 16, 24, 36, s.pageSize])].sort((a, b) => a - b).map(n => `<option>${n}</option>`).join('')}</select></label>
        <label class="flex items-center gap-3"><input id="showStats" type="checkbox" class="h-5 w-5 accent-brand" ${s.showStats ? 'checked' : ''}>แสดงยอดวิวและถูกใจบนการ์ด</label>
      </section>

      <section class="mb-7">
        <h3 class="mb-1 font-semibold">แคชและข้อมูล</h3>
        <p class="mb-3 text-sm text-stone-600">ล้างแคชในเบราว์เซอร์นี้และใน Apps Script แล้วโหลดใหม่</p>
        <button type="button" class="btn w-full" data-do="refresh">รีเฟรชข้อมูล (clearCache)</button>
        <p id="cacheMsg" role="status" class="mt-2 text-sm"></p>
        <label class="mt-3 block"><span class="field-label">รหัสล้างแคช ถ้าตั้งไว้ใน Apps Script</span><input id="token" type="password" autocomplete="off" class="field"></label>
      </section>

      <a href="#/admin" class="font-medium text-brand underline">คู่มือตรวจสิทธิ์ Google Drive</a>`;

    $('#apiUrl').value = s.apiUrl || window.SKP_CONFIG.API_URL || '';
    $('#driveLink').value = api.store.get(DRIVE_KEY, '');
    const showDrive = () => {
      const u = $('#driveLink').value.trim();
      const ok = /^https:\/\/drive\.google\.com\/drive\/[\w/?=&.-]+$/.test(u);
      if (ok || !u) api.store.set(DRIVE_KEY, u);
      $('#driveOpen').hidden = !ok;
      if (ok) $('#driveOpen').href = u;
    };
    showDrive();
    $('#driveLink').addEventListener('input', showDrive);
    $('#cardRatio').value = s.cardRatio;
    $('#pageSize').value = String(s.pageSize);
    $('#token').value = api.store.get('skp:token', '');
    $('#token').addEventListener('change', e => api.store.set('skp:token', e.target.value.trim()));
    $('#accent').addEventListener('change', e => setAccent(e.target.value));
    $('#cardRatio').addEventListener('change', e => change({ cardRatio: e.target.value }));
    $('#pageSize').addEventListener('change', e => change({ pageSize: Number(e.target.value) }));
    $('#showStats').addEventListener('change', e => change({ showStats: e.target.checked }));
    $('#importFile').addEventListener('change', importFile);
  }

  function render() {
    const top = body.scrollTop;
    isIn() ? adminView() : loginView();
    body.scrollTop = top;
  }
  /** วาดแผงใหม่โดยคงโฟกัสไว้ที่ช่องเดิม */
  function change(patch) {
    const id = document.activeElement && document.activeElement.id;
    settings.update(patch);
    app.refresh();
    render();
    if (id && $('#' + id)) $('#' + id).focus();
  }
  function setAccent(hex) {
    if (settings.readable(hex)) return change({ accent: hex });
    $('#accentMsg').textContent = 'สีนี้อ่อนเกินไป ตัวหนังสือสีขาวบนปุ่มจะอ่านยาก กรุณาเลือกสีที่เข้มขึ้น';
    $('#accent').value = settings.current(true).accent;
  }
  async function importFile(e) {
    const file = e.target.files[0];
    if (!file) return;
    try {
      if (file.size > 1e6) throw new Error('too big');
      settings.fromFile(await file.text());
      app.refresh();
      render();
      $('#fileMsg').textContent = 'นำเข้าแล้ว';
    } catch (err) {
      $('#fileMsg').textContent = 'ไฟล์นี้ไม่ใช่ settings.json ที่ Export จากเว็บนี้';
    }
    if ($('#importFile')) $('#importFile').value = '';
  }
  function exportFile() {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([settings.toFile()], { type: 'application/json' }));
    a.download = 'settings.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    $('#fileMsg').textContent = 'บันทึก settings.json แล้ว นำไปอัปโหลดทับไฟล์เดิมใน repo';
  }

  let testing = null;
  async function testApi() {
    if (testing) testing.abort();                // กดซ้ำ = ยกเลิกคำขอเดิม
    const ctrl = testing = new AbortController();
    const msg = $('#apiMsg');
    msg.className = 'mt-2 text-sm';
    msg.textContent = 'กำลังทดสอบ...';
    try {
      const r = await api.test($('#apiUrl').value.trim(), ctrl.signal);
      if (ctrl.signal.aborted) return;
      msg.classList.add('text-green-800');
      msg.textContent = `เชื่อมต่อได้ใน ${(r.ms / 1000).toFixed(1)} วินาที พบ ${r.albums} อัลบั้ม ${r.photos.toLocaleString('th-TH')} รูป` +
        (r.pending ? ` ยังนับไม่เสร็จ ${r.pending} อัลบั้ม` : '') + (r.skipped ? ` ไม่มีรูป ${r.skipped} อัลบั้ม` : '') +
        (r.version >= api.CODE_VERSION ? ` (Code.gs รุ่น ${r.version})` : ' ลิงก์นี้ยังรัน Code.gs รุ่นเก่า อัลบั้มที่มีโฟลเดอร์ย่อยอาจหาย ให้วางโค้ดใหม่ กดบันทึก แล้ว Deploy > Manage deployments > รูปดินสอ > New version จากนั้นรัน setup');
    } catch (e) {
      if (ctrl.signal.aborted) return;
      msg.classList.add('text-red-700');
      msg.textContent = e.message;
    }
  }

  const ACTIONS = {
    test: testApi,
    useApi() {
      const u = $('#apiUrl').value.trim();
      if (u && !api.validUrl(u)) return testApi();
      change({ apiUrl: u });
      $('#apiMsg').textContent = u ? 'ใช้ลิงก์นี้ในเบราว์เซอร์นี้แล้ว กด Export แล้วอัปโหลด settings.json เพื่อให้ทุกคนเห็นอัลบั้มจริง' : 'กลับไปใช้ค่าใน js/config.js';
    },
    async saveKey(button) {
      const key = $('#adminKey').value.trim();
      if (!key) { $('#keyMsg').textContent = 'กรุณาวางรหัส'; return; }
      button.disabled = true;
      $('#keyMsg').textContent = 'กำลังตรวจรหัส...';
      try {
        const r = await app.publishHidden(key);
        if (!drawer.open || !isIn()) return;
        render();
        $('#keyMsg').textContent = r.albums || r.photos ? `ซ่อน ${r.albums} อัลบั้ม และ ${r.photos} รูปที่กดไว้ก่อนหน้านี้จากทุกคนแล้ว` : 'ใช้รหัสนี้แล้ว';
      } catch (e) {
        if (!drawer.open || !isIn()) return;
        render();
        $('#keyMsg').textContent = e.message;
      }
    },
    forgetKey() { api.forgetKey(); render(); },
    logout() { setIn(false); app.refresh(); drawer.close(); if (location.hash === '#/admin') location.hash = '#/'; },
    export: exportFile,
    discard() { settings.discard(); app.refresh(); render(); },
    async refresh(button) {
      button.disabled = true;
      button.textContent = 'กำลังรีเฟรช...';
      api.store.set('skp:token', $('#token').value.trim());
      const text = await app.reload();
      if (!drawer.open || !isIn()) return;
      render();
      $('#cacheMsg').textContent = text;
    }
  };

  drawer.addEventListener('click', e => {
    if (e.target === drawer) return drawer.close();                    // คลิกนอกแผง
    const t = e.target.closest('[data-do],[data-accent],[data-show],a[href^="#/"]');
    if (!t) return;
    if (t.dataset.do) ACTIONS[t.dataset.do](t);
    else if (t.dataset.accent) setAccent(t.dataset.accent);
    else { if (t.dataset.show) app.filter(t.dataset.show); drawer.close(); }
  });
  document.querySelector('#drawerClose').addEventListener('click', () => drawer.close());

  window.SkpAdmin = {
    isIn,
    init(hooks) { app = hooks; },
    /** ข้อมูลอัลบั้มเปลี่ยนขณะเปิดแผงอยู่ อัปเดตตัวเลขโดยไม่รบกวนช่องที่กำลังพิมพ์ */
    sync() {
      const at = document.activeElement;
      if (!drawer.open || !isIn() || (at && drawer.contains(at) && /INPUT|SELECT/.test(at.tagName))) return;
      const keep = ['apiMsg', 'cacheMsg', 'fileMsg', 'keyMsg'].map(id => [id, $('#' + id) && $('#' + id).textContent]);
      render();
      keep.forEach(([id, t]) => { if (t) $('#' + id).textContent = t; });
    },
    open() { render(); if (!drawer.open) drawer.showModal(); }
  };
})();
