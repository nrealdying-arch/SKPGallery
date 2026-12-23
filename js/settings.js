/* การตั้งค่าหน้าเว็บ มี 2 ชุด
   - ฉบับเผยแพร่: ไฟล์ settings.json ใน repo ทุกคนที่เข้าเว็บเห็นเหมือนกัน
   - ฉบับร่าง: localStorage ของแอดมิน เห็นเฉพาะตอนล็อกอินในเบราว์เซอร์นั้น
   GitHub Pages ไม่มีที่เก็บข้อมูลฝั่งเซิร์ฟเวอร์ ฉบับร่างจึงมีผลกับทุกคนเมื่อ Export แล้วนำขึ้น repo */
(function () {
  const store = window.SkpApi.store;
  const KEYS = { hidden: 'skp_hidden_albums', pinned: 'skp_pinned_albums', theme: 'skp_theme' };
  const PUBLISHED = 'skp:published';
  const DEFAULTS = { accent: '#4A2346', cardRatio: '4/3', pageSize: window.SKP_CONFIG.PAGE_SIZE || 12, showStats: true, hidden: [], pinned: [] };

  const rgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
  /** ตัวหนังสือบนปุ่มเป็นสีขาว สีหลักจึงต้องเข้มพอ (WCAG 4.5:1) */
  function readable(hex) {
    const [r, g, b] = rgb(hex).map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
    return 1.05 / (0.2126 * r + 0.7152 * g + 0.0722 * b + 0.05) >= 4.5;
  }

  /** ไฟล์ที่นำเข้าอาจมาจากไหนก็ได้ จึงรับเฉพาะค่าที่รู้จักและรูปแบบถูกต้อง */
  function clean(raw) {
    const s = raw && typeof raw === 'object' ? raw : {};
    const ids = v => (Array.isArray(v) ? [...new Set(v.filter(x => typeof x === 'string' && /^[\w-]{1,40}$/.test(x)))].slice(0, 5000) : []);
    const size = Math.round(Number(s.pageSize));
    return {
      accent: /^#[0-9a-f]{6}$/i.test(s.accent) && readable(s.accent) ? s.accent.toUpperCase() : DEFAULTS.accent,
      cardRatio: s.cardRatio === '16/9' ? '16/9' : '4/3',
      pageSize: size >= 4 && size <= 60 ? size : DEFAULTS.pageSize,
      showStats: s.showStats !== false,
      hidden: ids(s.hidden),
      pinned: ids(s.pinned)
    };
  }
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

  let published = clean(store.get(PUBLISHED, null) || DEFAULTS);

  function draft() {
    const theme = store.get(KEYS.theme, null);
    const hidden = store.get(KEYS.hidden, null);
    const pinned = store.get(KEYS.pinned, null);
    return clean({ ...published, ...(theme || {}), ...(hidden ? { hidden } : {}), ...(pinned ? { pinned } : {}) });
  }
  function saveDraft(next) {
    const s = clean(next);
    const { hidden, pinned, ...theme } = s;
    store.set(KEYS.hidden, hidden);
    store.set(KEYS.pinned, pinned);
    store.set(KEYS.theme, theme);
    return s;
  }

  window.SkpSettings = {
    readable,
    async load() {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 5000);
      try {
        const res = await fetch('./settings.json', { cache: 'no-cache', signal: ctrl.signal });
        if (res.ok) { published = clean(await res.json()); store.set(PUBLISHED, published); }
      } catch (e) { /* ใช้ฉบับที่จำไว้ครั้งก่อน หรือค่าเริ่มต้น */ } finally { clearTimeout(timer); }
    },
    current: isAdmin => (isAdmin ? draft() : published),
    update(patch) { return saveDraft({ ...draft(), ...patch }); },
    toggle(list, id) {
      const now = draft()[list];
      return saveDraft({ ...draft(), [list]: now.includes(id) ? now.filter(x => x !== id) : [...now, id] });
    },
    discard() { Object.values(KEYS).forEach(k => store.remove(k)); },
    isDirty: () => !same(draft(), published),
    toFile: () => JSON.stringify({ version: 1, ...draft() }, null, 2) + '\n',
    fromFile(text) {
      const raw = JSON.parse(text);
      if (!raw || raw.version !== 1) throw new Error('not a settings file');
      return saveDraft(raw);
    },
    /** ใส่สีหลักลงตัวแปร CSS ที่คลาส plum ใช้ */
    applyTheme(s) {
      const c = rgb(s.accent);
      const root = document.documentElement.style;
      root.setProperty('--plum', c.join(' '));
      root.setProperty('--plum-dark', c.map(v => Math.round(v * 0.72)).join(' '));
      document.querySelector('meta[name="theme-color"]').content = s.accent;
    }
  };
})();
