/* =====================================================================
 * Daman Group — Vehicle Position Tracker
 *
 *  • Reads the "Calling Sheet" tab of the Google Sheet (CSV export): where
 *    every vehicle is and what it is doing, caller wise.
 *  • Programs (next load) given by the Director and "driver informed" ticks are
 *    saved through Code.gs (Apps Script) in a "Programs" tab — or only in this
 *    browser while APPS_SCRIPT_URL is empty.
 *  • Prints: Caller wise (one page per caller), U&N, L&R, R&H — one page each.
 * ===================================================================== */
(function () {
  'use strict';

  const CFG = window.VPT_CONFIG || {};
  const API_URL = String(CFG.APPS_SCRIPT_URL || '').trim();
  const LOCAL = !API_URL;
  const PROGRAM_DAYS = Math.max(1, Number(CFG.PROGRAM_DAYS) || 3);
  const REFRESH_MS = Math.max(10, Number(CFG.REFRESH_SECONDS) || (Number(CFG.REFRESH_MINUTES) || 0) * 60 || 20) * 1000;
  const CHANGE_MARK_MS = 3 * 60000; // "Updated" tag stays this long on a vehicle that changed in the sheet
  const COMPANY = CFG.COMPANY || 'Daman Group';
  // Director → Manager → caller: who passes programs / remarks to whom (same as CONFIG.FLOW in Code.gs)
  const FLOW = Object.assign({ TOP: 'Director', MID: 'Manager' }, CFG.FLOW || {});
  const sameName = (a, b) => String(a || '').trim().toLowerCase() === String(b || '').trim().toLowerCase();
  const isTop = u => sameName(u, FLOW.TOP), isMid = u => sameName(u, FLOW.MID);
  const isBoss = u => isTop(u) || isMid(u);

  const $ = (s, el) => (el || document).querySelector(s);
  const $$ = (s, el) => Array.from((el || document).querySelectorAll(s));
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const norm = s => String(s == null ? '' : s).toLowerCase().replace(/\s+/g, ' ').trim();
  const up = s => String(s == null ? '' : s).replace(/\s+/g, ' ').trim().toUpperCase();
  const pad = n => String(n).padStart(2, '0');

  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* storage full / blocked */ } }
  };
  const APP_VER = 'v129';   // same number as sw.js CACHE — shown on the print, to see which version a computer runs
  const K = {
    user: 'vpt_user', caller: 'vpt_caller', group: 'vpt_group', closed: 'vpt_closed',
    progs: 'vpt_programs_local', cache: 'vpt_cache_v1', progCache: 'vpt_prog_cache_v1', outbox: 'vpt_outbox_v1', print: 'vpt_print', banner: 'vpt_banner_hidden',
    flow: 'vpt_flow', msgCache: 'vpt_msg_cache_v1', seen: 'vpt_seen_local', accounts: 'vpt_accounts_v1'
  };

  /* ---------------- status categories (same groups as the sheet's prints) ---------------- */
  const CATS = [
    { key: 'loading', label: 'Loading', color: '#2563eb' },
    { key: 'unloading', label: 'Unloading', color: '#7c3aed' },
    { key: 'running', label: 'Running', color: '#16a34a' },
    { key: 'empty', label: 'Empty Running', color: '#0e9fb8' },
    { key: 'noprog', label: 'No Program', color: '#ea580c' },
    { key: 'repair', label: 'Repair', color: '#dc2626' },
    { key: 'halted', label: 'Halted / No Driver', color: '#64748b' },
    { key: 'loadnd', label: 'Load / No Driver', color: '#a16207' },
    { key: 'emergency', label: 'Emergency', color: '#9f1239' },
    { key: 'other', label: 'Others', color: '#78716c' }
  ];
  const CAT = { sold: { key: 'sold', label: 'Sold', color: '#a8a29e', i: 99 } };
  CATS.forEach((c, i) => { c.i = i; CAT[c.key] = c; });
  const NEEDS_PROGRAM = { noprog: 1, unloading: 1 };

  const ICO = {
    phone: '<svg class="ico" viewBox="0 0 24 24"><path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2"/></svg>',
    wa: '<svg class="ico" viewBox="0 0 24 24"><path d="M3 21l1.6-4.6A8.5 8.5 0 1 1 8 19.6z"/><path d="M9 9.5c0 3 2.5 5.5 5.5 5.5l1.2-1.4-2-1-1 .8a4 4 0 0 1-2.1-2.1l.8-1-1-2z"/></svg>',
    x: '<svg class="ico" viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg>',
    chev: '<svg class="ico chev" viewBox="0 0 24 24"><path d="m6 9 6 6 6-6"/></svg>',
    check: '<svg class="ico" viewBox="0 0 24 24"><path d="m5 12 5 5 9-10"/></svg>',
    clock: '<svg class="ico" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
    pin: '<svg class="ico pin" viewBox="0 0 24 24"><path d="M12 21s-7-6.2-7-11.5a7 7 0 0 1 14 0C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/></svg>',
    road: '<svg class="ico" viewBox="0 0 24 24"><path d="M9 3 5 21M15 3l4 18M12 4v3M12 10.5v3M12 17v3"/></svg>',
    // side view of a lorry; body and cab take the status colour (--c)
    truck: '<svg class="truck" viewBox="0 0 34 20" aria-hidden="true"><rect class="t-box" x="1" y="2" width="20.5" height="11.5" rx="1.8"/>' +
      '<path class="t-rib" d="M6 3.2v9.2M11.2 3.2v9.2M16.4 3.2v9.2"/>' +
      '<rect class="t-shine" x="2.5" y="3.4" width="17.5" height="2.2" rx="1.1"/><path class="t-cab" d="M22.4 5.2h6.1l4.4 5V14h-10.5z"/>' +
      '<path class="t-win" d="M24 6.7h4l2.6 3.1H24z"/><circle class="t-light" cx="32.3" cy="12" r="1"/><rect class="t-base" x="1" y="12.8" width="31.9" height="2.1" rx="1"/>' +
      '<circle class="t-wheel" cx="7" cy="16" r="2.8"/><circle class="t-wheel" cx="26.6" cy="16" r="2.8"/></svg>',
    // the same lorry from above, nose up: on the maps it is turned the way it goes
    top: '<svg class="truck-top" viewBox="0 0 20 46" aria-hidden="true"><path class="p-edge" d="M5.2 1h9.6a4 4 0 0 1 3.9 4v38a2.2 2.2 0 0 1-2.2 2.2h-13A2.2 2.2 0 0 1 1.3 43V5a4 4 0 0 1 3.9-4z"/>' +
      '<path class="p-dark" d="M.2 7h1.6v3.4H.2zM18.2 7h1.6v3.4h-1.6zM8 13h4v4H8z"/><rect class="p-cab" x="3" y="2.8" width="14" height="11.4" rx="3"/><path class="p-win" d="M4.6 7.4q5.4-2.7 10.8 0l-.9 2.9q-4.5-1.4-9 0z"/>' +
      '<path class="p-light" d="M4.2 3.6h2.6v1.2H4.2zM13.2 3.6h2.6v1.2h-2.6z"/><rect class="p-load" x="3" y="16" width="14" height="27.2" rx="1.4"/><path class="p-rib" d="M3 22.6h14M3 29.6h14M3 36.6h14"/><rect class="p-shine" x="4.6" y="17.4" width="2.4" height="24.4" rx="1.2"/></svg>',
    load: '<svg class="ico" viewBox="0 0 24 24"><path d="M3 21V9l9-5 9 5v12M7 21v-7h10v7M7 17h10"/></svg>',  // warehouse
    flag: '<svg class="ico" viewBox="0 0 24 24"><path d="M5 21V4M5 4h11l-2 4 2 4H5"/></svg>'
  };

  /* ---------------- state ---------------- */
  const S = {
    vehicles: [], byVno: {}, callers: [], places: [], items: [],
    programs: [], active: {},
    loadedAt: 0, dataDate: '', loading: false, sheetError: '', progError: '',
    user: store.get(K.user, ''),
    view: 'board',
    f: { caller: store.get(K.caller, ''), q: '', cats: new Set(), loc: '', item: '', prog: '', flags: new Set() },
    group: store.get(K.group, 'status'),
    closed: new Set(store.get(K.closed, [])),
    sort: { key: 'cat', dir: 1 },
    pseg: 'noprog', pq: '', ploc: '', sel: new Set(),
    rq: '', rcat: '', rtab: 'all', // route view: search, one status only, its tab: every vehicle / 'dhan' only Item "DHAN MARKFED"
    hmode: 'load', hub: '', hubAll: {}, // hub analyzer: loading / unloading point, which hub, sides showing every place
    rmode: store.get('vpt_rmode', 'road'), hview: store.get('vpt_hview', 'flow'), // route: road / map · hub: flow / map
    btab: 'all', gfil: '',   // Board: every vehicle / 'dhan' only Item "DHAN MARKFED" / 'gps' only those with live GPS, and there: moving · standing · old · far ('' = all)
    hstat: '', hstatShut: !!store.get('vpt_hstat_shut', /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent)), hscope: store.get('vpt_hscope', 'all'),   // hub map's status box: status picked · folded (a phone starts with it folded, as the Route map) · all trucks / this hub
    rpick: '', rplace: '', // on the map: the route chosen, or the loading / unloading point whose routes light up ('' = all)
    drafts: {}, editing: {}, two: {},   // two: a vehicle whose program box shows a 2nd program row
    print: Object.assign({ rep: 'caller', caller: '', orient: 'auto', cols: 'auto' }, store.get(K.print, {})),
    detail: null, pending: false,
    changedAt: {}, gridSig: '', progSig: '', fromCache: false, fails: 0, sheetChangedAt: 0,
    saving: {}, lastSaveAt: 0, outbox: store.get(K.outbox, []), flushing: false, outboxError: '', retryTimer: null,
    batchOk: !!store.get('vpt_batch_ok', false),   // the Apps Script saves many vehicles in one call (Code.gs "batch-1")
    repairInfo: {}, repairAt: 0, repairLoading: false,
    // Director → Manager → caller messages (Messages tab); flow is on once the deployed Code.gs has it
    flow: !LOCAL && !!store.get(K.flow, false), msgs: store.get(K.msgCache, []), msgSig: '', msgKnown: new Set(), msgSeeded: false,
    seenLocal: store.get(K.seen, {}), savedAt: {}, msgAddedAt: {}, inboxTab: 'in'
  };

  /* =====================================================================
   *  Dates & times
   * ===================================================================== */
  function todayKey(d) { d = d || new Date(); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function nowStr() { const d = new Date(); return todayKey(d) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes()) + ':' + pad(d.getSeconds()); }
  function addDays(key, n) { const d = new Date(key + 'T12:00:00'); d.setDate(d.getDate() + n); return todayKey(d); }
  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  function prettyDate(key) { const m = String(key).match(/^(\d{4})-(\d\d)-(\d\d)/); return m ? (+m[3]) + ' ' + MON[+m[2] - 1] : key; }
  function clock(d) { let h = d.getHours(); const ap = h < 12 ? 'AM' : 'PM'; h = h % 12 || 12; return h + ':' + pad(d.getMinutes()) + ' ' + ap; }
  /** "2026-10-22 15:10:04" → "3:10 PM" (today) or "21 Oct, 3:10 PM" */
  function fmtStamp(s) {
    const m = String(s || '').match(/^(\d{4}-\d\d-\d\d)[ T](\d\d):(\d\d)/);
    if (!m) return s || '';
    const d = new Date(m[1] + 'T' + m[2] + ':' + m[3] + ':00');
    return (m[1] === todayKey() ? '' : prettyDate(m[1]) + ', ') + clock(d);
  }
  /** Sheet dates: "10/22/2026" (M/D/Y), "22/10/2026" (D/M/Y) or "2026-10-22" → "2026-10-22" */
  function sheetDateKey(s, dmy) {
    const m = String(s || '').match(/^(\d{1,4})[\/\-.](\d{1,2})[\/\-.](\d{2,4})/);
    if (!m) return '';
    if (m[1].length === 4) return m[1] + '-' + pad(+m[2]) + '-' + pad(+m[3]);
    const y = +m[3] < 100 ? 2000 + +m[3] : +m[3];
    const a = +m[1], b = +m[2];
    if (dmy ? +b > 12 && +a <= 12 : +a > 12 && +b <= 12) dmy = !dmy;   // one date written the other way round: there is no month 28
    return dmy ? y + '-' + pad(b) + '-' + pad(a) : y + '-' + pad(a) + '-' + pad(b);
  }
  /** "4:27:49 PM" → minutes after midnight */
  function timeMin(s) {
    const m = String(s || '').match(/(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM)?/i);
    if (!m) return null;
    let h = +m[1];
    if (m[3]) { const pm = m[3].toUpperCase() === 'PM'; if (h === 12) h = pm ? 12 : 0; else if (pm) h += 12; }
    return h * 60 + +m[2];
  }
  /** "16:19:51" or "4:19:51 PM" → "4:19 PM" */
  function shortTime(s) {
    const m = timeMin(s);
    if (m == null) return s;
    const h = Math.floor(m / 60) % 24;
    return (h % 12 || 12) + ':' + pad(m % 60) + ' ' + (h < 12 ? 'AM' : 'PM');
  }
  function partOfDay(d) { const h = d.getHours(); return h < 12 ? 'MORNING' : h < 17 ? 'AFTERNOON' : h < 21 ? 'EVENING' : 'NIGHT'; }

  /* =====================================================================
   *  Google Sheet → vehicles
   * ===================================================================== */
  function parseCsv(text) {
    const rows = []; let row = [], f = '', q = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) {
        if (c === '"') { if (text[i + 1] === '"') { f += '"'; i++; } else q = false; } else f += c;
      } else if (c === '"') q = true;
      else if (c === ',') { row.push(f); f = ''; }
      else if (c === '\n') { row.push(f); rows.push(row); row = []; f = ''; }
      else if (c !== '\r') f += c;
    }
    if (f !== '' || row.length) { row.push(f); rows.push(row); }
    return rows;
  }

  const normHead = s => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const FIELD_BY_HEAD = {
    'sr no': 'sr', 'date': 'date', 'vehicle number': 'vno', 'vehicle no': 'vno', 'caller assigned': 'caller', 'caller': 'caller',
    'call time': 'callTime', 'driver name': 'driver', 'driver id': 'driverId', 'driver phone': 'phone', 'status': 'status',
    'on time late': 'onTime', 'from location': 'from', 'to location': 'to', 'current location': 'cur', 'item': 'item',
    'follow up time': 'followUp', 'route check': 'routeCheck', 'diesel': 'diesel', 'remarks': 'remarks',
    'next program': 'nextProgram', 'trip mgmt informed': 'tripInformed'
  };
  function cleanCell(s) {
    s = String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
    return /^#(REF|N\/A|VALUE|ERROR|NAME\?|DIV\/0)!?/i.test(s) ? '' : s;
  }

  function categorize(status, onTime) {
    const s = norm(status), o = norm(onTime);
    if (s === 'sold') return 'sold';
    if (o.includes('emergency') || s.includes('emergency')) return 'emergency';
    if (o.includes('repair') || s.includes('repair')) return 'repair';
    if (o.includes('no program') || s.includes('no program')) return 'noprog';
    if (o.includes('no driver')) return (s === 'load' || s === 'loaded') ? 'loadnd' : 'halted';
    if (s.startsWith('unload')) return 'unloading';
    if (s.startsWith('loading')) return 'loading';
    if (s.startsWith('running')) return 'running';
    if (s.startsWith('empty')) return 'empty';
    return 'other';
  }

  /** dateOrder: 'DMY' / 'MDY' when the sheet's date style is known; otherwise guessed from the dates */
  function parseCalling(grid, dateOrder) {
    let h = -1;
    for (let i = 0; i < Math.min(grid.length, 15); i++) {
      if ((grid[i] || []).some(c => normHead(c) === 'vehicle number' || normHead(c) === 'vehicle no')) { h = i; break; }
    }
    if (h < 0) throw new Error('"Vehicle Number" heading not found in the Calling Sheet');
    const map = {};
    grid[h].forEach((c, i) => { const k = FIELD_BY_HEAD[normHead(c)]; if (k && map[k] == null) map[k] = i; });

    const rows = [];
    for (let r = h + 1; r < grid.length; r++) {
      const row = grid[r] || [];
      const get = k => (map[k] == null ? '' : cleanCell(row[map[k]]));
      const vno = get('vno').toUpperCase().replace(/[^A-Z0-9]/g, '');
      if (!vno) continue;
      const v = { vno };
      Object.keys(map).forEach(k => { if (k !== 'vno') v[k] = get(k); });
      rows.push(v);
    }
    // date order: a first part > 12 means D/M/Y, a second one M/D/Y — what most rows say (one date typed as text the
    // other way round in the sheet's copy made every date wrong: "12 undefined", 28 Dec 2026)
    let nD = 0, nM = 0;
    if (!dateOrder) rows.forEach(v => { const m = String(v.date || '').match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.]/); if (m && +m[1] > 12) nD++; else if (m && +m[2] > 12) nM++; });
    const dmy = dateOrder ? dateOrder === 'DMY' : nD > nM;
    const seen = {}, out = [], dateCount = {};
    rows.forEach(v => {
      enrich(v, dmy);
      if (v.dateKey) dateCount[v.dateKey] = (dateCount[v.dateKey] || 0) + 1;
      if (seen[v.vno] != null) out[seen[v.vno]] = v; else { seen[v.vno] = out.length; out.push(v); }
    });
    let dataDate = '', best = 0, stamp = '';
    Object.keys(dateCount).forEach(k => { if (dateCount[k] > best || (dateCount[k] === best && k > dataDate)) { best = dateCount[k]; dataDate = k; } });
    // the newest call in it ("2026-12-03 0653"): how up to date this copy of the sheet is
    out.forEach(v => { const m = timeMin(v.callTime), k = v.dateKey && m != null ? v.dateKey + ' ' + String(m).padStart(4, '0') : ''; if (k > stamp) stamp = k; });
    return { vehicles: out, dataDate: dataDate, stamp: stamp };
  }

  function enrich(v, dmy) {
    ['caller', 'driver', 'status', 'onTime', 'from', 'to', 'cur', 'item', 'remarks', 'nextProgram', 'phone', 'driverId', 'callTime', 'followUp', 'date', 'diesel', 'routeCheck']
      .forEach(k => { if (v[k] == null) v[k] = ''; });
    // the new Calling Sheet's "LOADING STARTED" is Loading — shown and counted as the website always had it
    if (/^loading\s*started$/i.test(String(v.status).trim())) v.status = 'Loading';
    v.cat = categorize(v.status, v.onTime);
    v.late = /late/i.test(v.onTime);
    v.callerName = v.caller || 'Unassigned';
    v.from = up(v.from); v.to = up(v.to); v.cur = up(v.cur); v.item = up(v.item);
    v.where = v.cur || (v.cat === 'loading' ? v.from : v.cat === 'unloading' ? v.to : '') || '';
    v.dateKey = sheetDateKey(v.date, dmy);
    v.phoneDigits = String(v.phone).replace(/\D/g, '').slice(-10);
    v.callTime = shortTime(v.callTime); v.followUp = shortTime(v.followUp); // one time style, whichever sheet it came from
    v.followMin = timeMin(v.followUp);
    v.search = norm([v.vno, v.vno.slice(-4), v.driver, v.driverId, v.phone, v.from, v.to, v.cur, v.item, v.remarks,
      v.callerName, v.status, v.onTime, v.nextProgram, CAT[v.cat].label].join(' '));
  }

  /** what the vehicle is doing, for one line of text */
  function doing(v) {
    const it = v.item ? ' · ' + v.item : '';
    switch (v.cat) {
      case 'loading': return { pre: 'Loading at', loc: v.from || v.cur, post: (v.to ? ' · for ' + v.to : '') + it + (v.cur && v.from && v.cur !== v.from ? ' · now at ' + v.cur : '') };
      case 'unloading': return { pre: 'Unloading at', loc: v.to || v.cur, post: it + (v.cur && v.to && v.cur !== v.to ? ' · now at ' + v.cur : '') };
      case 'running': return { pre: 'Running · now at', loc: v.cur || '—', post: (v.from && v.to ? ' · ' + v.from + ' → ' + v.to : v.from ? ' · from ' + v.from : v.to ? ' · to ' + v.to : '') + it };
      case 'empty': return { pre: 'Empty · now at', loc: v.cur || '—', post: v.from ? ' · from ' + v.from : '' };
      case 'noprog': return { pre: 'No program · at', loc: v.cur || '—', post: '' };
      case 'repair': return { pre: 'Repair at', loc: v.cur || '—', post: '' };
      case 'halted': return { pre: 'No driver · at', loc: v.cur || '—', post: '' };
      case 'loadnd': return { pre: 'Loaded, no driver · at', loc: v.cur || '—', post: it };
      case 'emergency': return { pre: 'Emergency at', loc: v.cur || '—', post: '' };
      case 'sold': return { pre: 'Sold', loc: '', post: '' };
      default: return { pre: (v.status || 'Status unknown') + ' · at', loc: v.cur || '—', post: '' };
    }
  }
  function doingHtml(v) {
    const d = doing(v);
    return '<span class="sm">' + esc(d.pre) + '</span> <span class="loc">' + esc(d.loc) + '</span>' + (d.post ? '<span class="sm">' + esc(d.post) + '</span>' : '');
  }

  function flagsOf(v) {
    const t = todayKey(), nowMin = new Date().getHours() * 60 + new Date().getMinutes();
    return {
      late: v.late,
      stale: !!(S.dataDate && v.dateKey && v.dateKey < S.dataDate),
      due: v.dateKey === t && v.followMin != null && v.followMin <= nowMin && !/sold/i.test(v.status),
      nodrv: !v.driver && !v.phoneDigits,
      upd: recentlyChanged(v)
    };
  }

  /* =====================================================================
   *  Loading data
   * ===================================================================== */
  async function fetchWithTimeout(url, opts, ms) {
    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const t = ctrl ? setTimeout(() => ctrl.abort(), ms) : null;
    try { return await fetch(url, Object.assign({}, opts, ctrl ? { signal: ctrl.signal } : {})); }
    catch (e) { throw new Error(e && e.name === 'AbortError' ? 'Google Sheet is taking too long' : 'No internet connection'); }
    finally { if (t) clearTimeout(t); }
  }

  /** → { sig, grid() } — the CSV is parsed only when it differs from last time (saves work on slow phones).
   *  The Calling Sheet can be read three ways — the Fleet sheet's "Publish to web" CSV (1–11 s: slow when Google has
   *  it cold), the Fleet sheet itself (only if it is shared) and this sheet's copy of it (IMPORTRANGE, ≈1.5 s) — so
   *  all of them are asked at once and the first good answer wins; then that one alone while it answers within 6 s,
   *  all of them again after 5 minutes (a phone's data stays low). refresh() never puts an older copy over a newer one. */
  async function loadCallingGrid() {
    const getCsv = async (url, ms) => {
      const r = await fetchWithTimeout(url, { cache: 'no-store' }, ms);
      if (!r.ok) throw new Error('Google Sheet replied ' + r.status);
      const text = await r.text();
      if (/^\s*</.test(text)) throw new Error('Google Sheet is not shared — set "Anyone with the link: Viewer"');
      return text;
    };
    const src = CFG.CALLING_SOURCE || {}, ways = {};
    const gviz = (id, gid) => 'https://docs.google.com/spreadsheets/d/' + encodeURIComponent(id) + '/gviz/tq?tqx=out:csv&gid=' + encodeURIComponent(gid);
    if (src.PUB_CSV) ways.pub = [src.PUB_CSV, src.DATE_ORDER || ''];
    if (src.SHEET_ID && !S.sheetPrivate) ways.sheet = [gviz(src.SHEET_ID, src.GID), src.DATE_ORDER || ''];   // asked once a visit while it is private
    ways.copy = [gviz(CFG.SHEET_ID, CFG.CALLING_GID), ''];
    const get = (name, ms) => getCsv(ways[name][0], ms).then(text => {
      if (!/vehicle/i.test(text.slice(0, 600))) throw new Error('not the Calling Sheet');
      return { sig: text, grid: () => parseCsv(text), order: ways[name][1], via: name };
    }, e => { if (name === 'sheet') S.sheetPrivate = true; throw e; });
    // 0) LIVE: the Apps Script reads the Fleet sheet itself this second (fleet-9) — the published CSV and the copy can
    // be minutes behind it. Once it answers it is asked alone; when it is slow / fails the quick copies below are used
    // (and it is tried again after 2 minutes). On the first load the quick copies are shown at once and the live one
    // replaces them as soon as it comes.
    if (S.liveNext) { const r = S.liveNext; S.liveNext = null; return r; }
    const live = ms => api('callingLive', {}, ms).then(res => {
      const text = String(res.csv || '');
      if (!/vehicle/i.test(text.slice(0, 600))) throw new Error('not the Calling Sheet');
      S.liveAt = Date.now();
      return { sig: text, grid: () => parseCsv(text), order: src.DATE_ORDER || '', via: 'live' };
    }, e => { S.liveFail = Date.now(); if (/unknown action/i.test((e && e.message) || '')) S.liveOff = true; throw e; });
    const canLive = !LOCAL && !S.liveOff && !(S.liveFail > (S.liveAt || 0) && Date.now() - S.liveFail < 120000);
    if (canLive && S.liveAt) {
      try { return await live(10000); } catch (e) { /* slow or failed: the quick copies */ }
    }
    const liveP = canLive && !S.liveAt ? live(20000) : null;
    // a quick copy was shown first: the live one goes on screen as soon as it comes (the next refresh takes it)
    const later = () => { if (liveP) liveP.then(r => { S.liveNext = r; const kick = () => (S.loading ? setTimeout(kick, 300) : refresh()); kick(); }, () => {}); };
    const last = S.calVia;
    if (last && ways[last.name] && Date.now() - last.at < 300000) {
      try { const r = await get(last.name, 6000); later(); return r; } catch (e) { /* slow or failed: all of them again */ }
    }
    try {
      const r = await Promise.any(Object.keys(ways).map(n => get(n, 15000)).concat(liveP ? [liveP] : []));
      if (r.via !== 'live') { S.calVia = { name: r.via, at: Date.now() }; later(); }
      return r;
    } catch (e) { /* none answered: the copy as a file, then the Apps Script */ }
    // 2) the copy in the vehicle position sheet
    const url = 'https://docs.google.com/spreadsheets/d/' + encodeURIComponent(CFG.SHEET_ID) +
      '/export?format=csv&gid=' + encodeURIComponent(CFG.CALLING_GID);
    try {
      const text = await getCsv(url, 30000);
      return { sig: text, grid: () => parseCsv(text), order: '', via: 'file' };
    } catch (e) {
      if (!LOCAL) { // fall back to the Apps Script (works even if the sheet is private)
        const res = await api('calling');
        return { sig: JSON.stringify(res.grid), grid: () => res.grid, order: '', via: 'script' };
      }
      throw e;
    }
  }

  async function api(action, payload, waitMs) {   // waitMs: how long to wait for the answer (40 s; longer for a big "program for many")
    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const t = ctrl ? setTimeout(() => ctrl.abort(), waitMs || 40000) : null;
    let text;
    try {
      const r = await fetch(API_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' }, // simple request → no CORS preflight
        body: JSON.stringify(Object.assign({ action: action }, payload || {})),
        signal: ctrl ? ctrl.signal : undefined
      });
      text = await r.text();
    } catch (e) {
      throw new Error(e && e.name === 'AbortError' ? 'Server is taking too long — try again' : 'No internet connection — try again');
    } finally { if (t) clearTimeout(t); }
    S.apiAt = Date.now();
    let res;
    try { res = JSON.parse(text); } catch (e) { throw new Error('Invalid reply from Apps Script — check the deployment (Who has access: Anyone)'); }
    if (!res || !res.ok) { const er = new Error((res && res.error) || 'Something went wrong'); er.code = (res && res.code) || ''; throw er; }
    return res;
  }

  /* -------- programs kept in this browser (until Code.gs is connected) -------- */
  const Local = {
    all() { return store.get(K.progs, []); },
    list() { const cut = addDays(todayKey(), -(PROGRAM_DAYS - 1)); return this.all().filter(p => (p.date || '') >= cut); },
    save(b) {
      const all = this.all();
      let rec = b.id ? all.find(p => p.id === b.id) : null;
      if (!rec) {
        rec = { id: 'L' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), date: todayKey(), vno: b.vno,
          caller: '', cat: '', loc: '', program: '', broker: '', givenBy: '', givenAt: '', informed: '', informedBy: '',
          informedAt: '', goingTo: '', note: '', updatedBy: '', updatedAt: '' };
        all.push(rec);
      }
      applyPatch(rec, b, nowStr());
      store.set(K.progs, all.slice(-800));
      return Object.assign({}, rec);
    }
  };
  /** Same rules as saveProgram_ in Code.gs */
  function applyPatch(rec, b, now) {
    const user = String(b.user || '').trim() || 'Unknown';
    ['caller', 'cat', 'loc'].forEach(k => { if (b[k] != null && b[k] !== '') rec[k] = String(b[k]).trim(); });
    if (b.program != null) {
      const p = String(b.program).trim();
      if (p !== rec.program) {
        rec.program = p; rec.givenBy = p ? user : ''; rec.givenAt = p ? now : '';
        if (b.informed == null) { rec.informed = p ? 'No' : ''; rec.informedBy = ''; rec.informedAt = ''; }
      }
    }
    if (b.broker != null) rec.broker = String(b.broker).trim();
    if (b.goingTo != null) rec.goingTo = String(b.goingTo).trim();
    if (b.dnote != null) rec.dnote = String(b.dnote).trim();
    if (b.note != null) { const n = String(b.note).trim(); if (n !== (rec.note || '')) { rec.note = n; rec.noteBy = n ? user : ''; } }
    if (b.informed != null) {
      const v = (b.informed === true || b.informed === 'Yes') ? 'Yes' : 'No';
      if (v !== rec.informed) { rec.informed = v; rec.informedBy = v === 'Yes' ? user : ''; rec.informedAt = v === 'Yes' ? now : ''; }
    }
    rec.updatedBy = user; rec.updatedAt = now;
  }
  /** Same rules as route_ in Code.gs: sets the stage and returns who is told (shown at once, the server writes the real ones) */
  function routeMsgs(rec, before, b, now) {
    const user = String(b.user || ''), out = [];
    const progNew = !!rec.program && rec.program !== before.program;
    const msg = (to, kind, note, dnote) => out.push({ id: 'tmp-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), date: todayKey(), at: now,
      vno: rec.vno, from: user, to: to, kind: kind, program: rec.program, broker: rec.broker, note: note || '', loc: rec.loc, cat: rec.cat,
      caller: rec.caller, seenBy: '', seenAt: '', dnote: dnote || '' });
    if (!rec.program) { rec.stage = ''; rec.dnoteSent = ''; }
    if (isTop(user) && b.send) { // "Direct": the Director sends straight to the caller
      rec.stage = ''; rec.dnoteSent = rec.dnote || '';
      if (rec.program) { rec.sentBy = user; rec.sentAt = now; if (rec.caller) msg(rec.caller, 'program', rec.note, rec.dnoteSent); }
      else if (rec.dnote && rec.caller) msg(rec.caller, 'remark', '', rec.dnote);
    } else if (isTop(user)) {
      if (progNew) { rec.stage = 'manager'; msg(FLOW.MID, 'program', rec.dnote); }
      else if (rec.dnote && rec.dnote !== before.dnote) msg(FLOW.MID, 'remark', rec.dnote);
    } else if (isMid(user)) {
      if (rec.program && (b.send || progNew)) {
        // the Director's remark goes on to the caller together with the program
        rec.stage = ''; rec.sentBy = user; rec.sentAt = now; rec.dnoteSent = rec.dnote || '';
        if (rec.caller) msg(rec.caller, 'program', rec.note, rec.dnoteSent);
      } else if (rec.note && rec.note !== before.note && rec.stage !== 'manager' && rec.caller) msg(rec.caller, 'remark', rec.note);
    } else if (progNew) rec.stage = '';
    return out;
  }

  /* -------- Programs + Messages: read straight from the sheet (≈1 s, public CSV); Code.gs only writes.
   *  If that fails (or the tabs are not there yet) the Apps Script is asked instead. -------- */
  const PROG_HEAD = {
    'id': 'id', 'date': 'date', 'vehicle no': 'vno', 'caller': 'caller', 'status': 'cat', 'location': 'loc', 'program next load': 'program',
    'broker party': 'broker', 'given by': 'givenBy', 'given at': 'givenAt', 'driver informed': 'informed', 'informed by': 'informedBy',
    'informed at': 'informedAt', 'going to': 'goingTo', 'note': 'note', 'updated by': 'updatedBy', 'updated at': 'updatedAt',
    'stage': 'stage', 'director remark': 'dnote', 'remark by': 'noteBy', 'sent by': 'sentBy', 'sent at': 'sentAt',
    'director remark sent': 'dnoteSent'
  };
  const MSG_HEAD = {
    'id': 'id', 'date': 'date', 'at': 'at', 'vehicle no': 'vno', 'from': 'from', 'to': 'to', 'kind': 'kind', 'program': 'program',
    'broker party': 'broker', 'remark': 'note', 'location': 'loc', 'status': 'cat', 'caller': 'caller', 'seen by': 'seenBy', 'seen at': 'seenAt',
    'director remark': 'dnote'
  };
  async function readTab(tab, head, must) {
    const from = addDays(todayKey(), -(PROGRAM_DAYS - 1));
    const url = 'https://docs.google.com/spreadsheets/d/' + encodeURIComponent(CFG.SHEET_ID) + '/gviz/tq?tqx=out:csv&headers=1&sheet=' +
      encodeURIComponent(tab) + '&tq=' + encodeURIComponent("select * where B >= '" + from + "'");
    const r = await fetchWithTimeout(url, { cache: 'no-store' }, 15000);
    const text = await r.text();
    if (!r.ok || /^\s*</.test(text)) throw new Error('tab not readable');
    const grid = parseCsv(text);
    const keys = (grid[0] || []).map(h => head[normHead(h)] || '');
    // a missing tab gives the first sheet of the file instead — check the headings
    if (!must.every(k => keys.includes(k))) throw new Error('tab "' + tab + '" not found');
    return grid.slice(1).map(row => { const o = {}; keys.forEach((k, i) => { if (k) o[k] = String(row[i] == null ? '' : row[i]); }); return o; })
      .filter(o => o.id && o.vno);
  }
  /** → { programs, messages } (messages null while the flow is off).
   *  The sheet usually answers in under a second, but when nobody opened it for a while Google can take
   *  15 s to wake it — so if it is not back in 3 s the Apps Script is asked too, and the first answer wins. */
  function loadPrograms() {
    if (LOCAL) return Promise.resolve({ programs: Local.list(), messages: null });
    const viaScript = () => api('programs', { days: PROGRAM_DAYS })
      .then(res => ({ programs: res.programs || [], messages: S.flow ? res.messages || [] : null }));
    if (!CFG.SHEET_ID) return viaScript();
    const viaSheet = () => Promise.all([
      readTab(CFG.PROGRAM_TAB || 'Programs', PROG_HEAD, ['id', 'date', 'vno', 'program', 'updatedAt']),
      S.flow ? readTab(CFG.MESSAGE_TAB || 'Messages', MSG_HEAD, ['id', 'vno', 'from', 'to']) : Promise.resolve(null)
    ]).then(r => ({ programs: r[0], messages: r[1] }));
    return new Promise((resolve, reject) => {
      let done = false, asked = false, fails = 0, timer = null;
      const win = v => { if (!done) { done = true; clearTimeout(timer); resolve(v); } };
      const lose = e => { if (++fails === 2 && !done) { done = true; reject(e); } }; // both failed
      const askScript = () => { clearTimeout(timer); if (asked) return; asked = true; viaScript().then(win, lose); };
      viaSheet().then(win, e => { askScript(); lose(e); }); // not readable (e.g. Messages tab not made yet) → Apps Script
      timer = setTimeout(askScript, 3000);
    });
  }

  function computeActive() {
    const today = todayKey(), cut = addDays(today, -(PROGRAM_DAYS - 1));
    const latest = {};
    S.programs.forEach(p => {
      if (!p || !p.vno || (p.date || '') < cut) return;
      const c = latest[p.vno];
      if (!c || String(p.updatedAt || p.givenAt || '') >= String(c.updatedAt || c.givenAt || '')) latest[p.vno] = p;
    });
    const act = {}, hideFromMe = S.flow && !isBoss(S.user);
    Object.keys(latest).forEach(vno => {
      const p = latest[vno], v = S.byVno[vno];
      // a Director's program still with the Manager is not the caller's to act on yet
      if (hideFromMe && p.stage === 'manager') return;
      // today's programs always show; older ones only while the vehicle is still waiting for a program
      if (p.date === today || (v && NEEDS_PROGRAM[v.cat])) act[vno] = p;
    });
    S.active = act;
    S.ver = (S.ver || 0) + 1; // lists are redrawn only when this (or a filter) changes
  }

  function progState(v) {
    const p = S.active[v.vno];
    if (p && p.program && S.flow && p.stage === 'manager') return 'manager'; // with the Manager, not sent to the caller yet
    if (p && p.program) return p.informed === 'Yes' ? 'informed' : 'given';
    return NEEDS_PROGRAM[v.cat] ? 'need' : '';
  }

  function setData(parsed) {
    S.ver = (S.ver || 0) + 1;
    S.vehicles = parsed.vehicles;
    S.dataDate = parsed.dataDate;
    S.byVno = {};
    S.vehicles.forEach(v => { S.byVno[v.vno] = v; });
    const callers = [], seenC = {};
    S.vehicles.forEach(v => { if (v.caller && !seenC[v.caller]) { seenC[v.caller] = 1; callers.push(v.caller); } });
    S.callers = callers;
    const places = {}, items = {};
    S.vehicles.forEach(v => { [v.from, v.to, v.cur].forEach(p => { if (p) places[p] = 1; }); if (v.item) items[v.item] = 1; });
    Object.keys(window.VPT_PLACES || {}).forEach(p => { places[p] = 1; });   // the known towns too, for the From / To suggestions
    S.places = Object.keys(places).sort();
    S.items = Object.keys(items).sort();
    $('#locList').innerHTML = S.places.map(p => '<option value="' + esc(p) + '">').join('');
  }

  /** Checks the Google Sheet (and the programs). Redraws only when something really changed,
   *  and marks the vehicles whose row changed in the sheet. */
  async function refresh(manual) {
    if (S.loading) return;
    S.loading = true; S.manual = !!manual; setSync();
    const started = Date.now();
    const [cal, prog] = await Promise.allSettled([loadCallingGrid(), loadPrograms()]);
    let changed = !S.vehicles.length;
    if (cal.status === 'fulfilled') {
      const sig = cal.value.sig;
      if (sig !== S.gridSig) {
        try {
          const old = S.byVno, compare = !!S.gridSig && !S.fromCache;
          const grid = cal.value.grid(), data = parseCalling(grid, cal.value.order);
          // another copy of the sheet a few minutes behind the one shown: keep what is shown, and ask the copy that is
          // ahead next time (the one shown is always taken, so a row taken out of the sheet still goes)
          const via = cal.value.via || '';
          // (the live sheet is shown and a copy with the same newest call comes while live is briefly away: the copy
          // may still miss an edit — kept out for 3 minutes)
          if (S.dataStamp && data.stamp && via !== S.dataVia && (data.stamp < S.dataStamp ||
              (S.dataVia === 'live' && data.stamp === S.dataStamp && Date.now() - (S.liveAt || 0) < 180000))) {
            if (S.dataVia) S.calVia = { name: S.dataVia, at: Date.now() };
          } else {
            setData(data);
            S.dataStamp = data.stamp; S.dataVia = via;
            S.gridSig = sig; S.fromCache = false; S.sheetError = ''; S.sheetChangedAt = Date.now(); changed = true;
            if (compare) markChanged(old);
            store.set(K.cache, { at: Date.now(), grid: grid, order: cal.value.order });
          }
        } catch (e) { S.sheetError = e.message || String(e); changed = true; }
      }
      if (S.sheetError && sig === S.gridSig) { S.sheetError = ''; changed = true; }
      S.fromCache = false;
      S.loadedAt = Date.now();
    } else {
      const err = (cal.reason && cal.reason.message) || 'Could not load the Google Sheet';
      if (err !== S.sheetError) changed = true;
      S.sheetError = err;
    }
    // a programs list asked for before the last save (or during one) is out of date — keep ours
    const progFresh = started > S.lastSaveAt && !S.outbox.length && !S.flushing;
    if (prog.status === 'fulfilled') {
      if (applyMessages(prog.value.messages)) changed = true;
      if (progFresh) {
        if (applyPrograms(prog.value.programs) || S.progError) changed = true;
        S.progError = '';
      }
    } else if (prog.status === 'rejected') {
      const err = (prog.reason && prog.reason.message) || 'Could not load programs';
      if (err !== S.progError) changed = true;
      S.progError = err;
    }
    S.fails = S.sheetError ? (S.fails || 0) + 1 : 0;
    S.loading = false; S.manual = false;
    setSync();
    if (manual && !S.sheetError && !S.progError) toast(changed ? 'Updated from Google Sheet' : 'Already up to date');
    else if (manual) toast(S.sheetError || S.progError, true);
    if (changed) { computeActive(); showBanner(); renderAll(); }
    if (!S.auth.on && !S.user && S.callers.length && !S.askedWho) { S.askedWho = true; openWho(); }
  }

  /** Takes a programs list from the server. Programs given / told by another user are highlighted
   *  and announced, so everybody working at the same time sees them. Returns true if anything changed. */
  function applyPrograms(list) {
    list = keepMySaves(list);
    const sig = JSON.stringify(list);
    if (sig === S.progSig) return false;
    const before = S.active;
    S.programs = list; S.progSig = sig;
    if (!LOCAL) store.set(K.progCache, list);
    computeActive();
    if (S.progSeeded) {
      const now = Date.now(), news = [];
      Object.keys(S.active).forEach(vno => {
        const p = S.active[vno], o = before[vno] || {};
        if (p.updatedBy === S.user) return;
        if (S.flow && p.program && p.program === o.program && p.stage !== 'manager' && o.stage === 'manager') news.push('📨 ' + vno + ': sent to the caller (' + (p.sentBy || p.updatedBy) + ')');
        else if (p.program && p.program !== o.program) news.push('📋 ' + vno + ': ' + p.program + ' (' + (p.givenBy || p.updatedBy) + ')');
        else if (p.program && p.informed === 'Yes' && o.informed !== 'Yes') news.push('✓ ' + vno + ': driver informed (' + (p.informedBy || p.updatedBy) + ')');
        else return;
        S.changedAt[vno] = now;
      });
      if (news.length) toast(news.length === 1 ? news[0] : news.length + ' programs updated by others');
    }
    S.progSeeded = true;
    return true;
  }
  /** The sheet can answer with what it had a few seconds before our save: a row this browser saved in the
   *  last 3 minutes is kept when the sheet's copy is older or not there yet. */
  function keepMySaves(list) {
    const mine = {}, now = Date.now();
    S.programs.forEach(p => { if (now - (S.savedAt[p.id] || 0) < 180000) mine[p.id] = p; });
    if (!Object.keys(mine).length) return list;
    const out = list.map(p => {
      const l = mine[p.id];
      if (!l) return p;
      delete mine[p.id];
      return String(l.updatedAt || '') > String(p.updatedAt || '') ? l : p;
    });
    return out.concat(Object.keys(mine).map(id => mine[id]));
  }
  /** programs (+ messages) only — checked more often than the sheet so other users' work shows up quickly.
   *  While the tab is hidden it still looks once a minute, so a new message can be announced. */
  async function refreshPrograms() {
    if (LOCAL || S.loading || S.progLoading || S.outbox.length || S.flushing) return;
    if (document.hidden && (!S.flow || Date.now() - (S.hiddenPollAt || 0) < 60000)) return;
    if (document.hidden) S.hiddenPollAt = Date.now();
    S.progLoading = true;
    const started = Date.now();
    try {
      const res = await loadPrograms();
      let changed = applyMessages(res.messages);
      if (started > S.lastSaveAt && !S.outbox.length && !S.flushing && applyPrograms(res.programs)) changed = true;
      if (changed) renderAll();
    } catch (e) { /* the full refresh shows errors */ }
    finally { S.progLoading = false; }
  }

  const ROW_SIG = ['cat', 'status', 'onTime', 'from', 'to', 'cur', 'item', 'remarks', 'driver', 'phone', 'caller', 'callTime', 'nextProgram'];
  function markChanged(old) {
    const now = Date.now();
    let n = 0;
    S.vehicles.forEach(v => {
      const o = old[v.vno];
      if (!o || ROW_SIG.some(k => o[k] !== v[k])) { S.changedAt[v.vno] = now; n++; }
    });
    S.lastChangeCount = n;
  }
  function recentlyChanged(v) { return Date.now() - (S.changedAt[v.vno] || 0) < CHANGE_MARK_MS; }
  function flashCls(v) { return Date.now() - (S.changedAt[v.vno] || 0) < 8000 ? ' flash' : ''; }

  function setSync() {
    const b = $('#syncBtn'), t = $('#syncText');
    b.classList.remove('ok', 'err', 'loading');
    if (S.loading) {
      b.classList.add(S.vehicles.length && !S.sheetError ? 'ok' : 'loading', 'checking');
      if (S.manual || !S.vehicles.length || S.fromCache) { b.classList.add('loading'); t.textContent = 'Updating…'; }
      return;
    }
    b.classList.remove('checking');
    if (S.sheetError) { b.classList.add('err'); t.textContent = S.loadedAt ? 'Offline · ' + clock(new Date(S.loadedAt)) : 'Not loaded'; return; }
    b.classList.add('ok');
    t.innerHTML = '<span class="lv">Live · </span>' + clock(new Date(S.loadedAt));
    b.title = 'Connected to the Google Sheet — checked every ' + Math.round(REFRESH_MS / 1000) + ' seconds.\n' +
      'Calling Sheet ' + (S.dataDate ? prettyDate(S.dataDate) : '') +
      (S.sheetChangedAt ? ' · last change seen ' + clock(new Date(S.sheetChangedAt)) : '') + '\nClick to check now.';
  }

  /* keep checking the sheet; slow down while it keeps failing, pause while the tab is hidden */
  let pollTimer = null;
  function schedulePoll() {
    clearTimeout(pollTimer);
    const wait = Math.min(300000, REFRESH_MS * Math.pow(2, Math.min(S.fails || 0, 4)));
    pollTimer = setTimeout(async () => {
      if (!document.hidden && navigator.onLine !== false) await refresh();
      schedulePoll();
    }, wait);
  }
  function refreshIfStale() {
    if (!document.hidden && Date.now() - S.loadedAt > 10000) refresh().then(schedulePoll);
  }

  function showBanner() {
    const el = $('#banner');
    let html = '', cls = '';
    if (S.sheetError) {
      cls = 'err';
      html = '<span><b>Could not load the Google Sheet:</b> ' + esc(S.sheetError) +
        (S.vehicles.length ? '. Showing the last loaded data' + (S.loadedAt ? ' (' + fmtStamp(todayKey(new Date(S.loadedAt)) + ' ' + pad(new Date(S.loadedAt).getHours()) + ':' + pad(new Date(S.loadedAt).getMinutes())) + ')' : '') + '.' : '.') + '</span>';
    } else if (S.progError) {
      cls = 'err';
      html = '<span><b>Programs could not be loaded:</b> ' + esc(S.progError) + '</span>';
    } else if (LOCAL && !sessionStorage.getItem(K.banner)) {
      html = '<span><b>Setup pending:</b> programs are saved only in this browser. Deploy <b>Code.gs</b> (see README) and paste its URL in <b>config.js</b> so the Director and all callers see the same programs.</span><button class="x" data-hide-banner aria-label="Hide">×</button>';
    }
    el.className = 'banner ' + cls;
    el.innerHTML = html;
    el.hidden = !html;
  }

  /* =====================================================================
   *  Filters
   * ===================================================================== */
  function matches(v, skipCats) {
    const f = S.f;
    if (v.cat === 'sold') return false;
    if (f.caller && v.callerName !== f.caller) return false;
    if (!skipCats && f.cats.size && !f.cats.has(v.cat)) return false;
    if (f.loc && v.where !== f.loc) return false;
    if (f.item && v.item !== f.item) return false;
    if (f.prog) {
      if (progState(v) !== f.prog) return false;
    }
    if (f.flags.size) {
      const fl = flagsOf(v);
      for (const k of f.flags) if (!fl[k]) return false;
    }
    if (f.q) {
      const p = S.active[v.vno];
      const hay = v.search + (p ? ' ' + norm(p.program + ' ' + p.broker + ' ' + p.goingTo + ' ' + (p.note || '')) : '');
      const words = norm(f.q).split(' ');
      for (const w of words) if (w && !hay.includes(w.replace(/\s/g, ''))) return false;
    }
    return true;
  }
  const placeSort = (a, b) => (a.where || '~').localeCompare(b.where || '~') || a.vno.localeCompare(b.vno);

  function filterCount() {
    const f = S.f;
    return f.cats.size + (f.loc ? 1 : 0) + (f.item ? 1 : 0) + (f.prog ? 1 : 0) + f.flags.size;
  }

  /* =====================================================================
   *  Render — shared
   * ===================================================================== */
  function plate(vno, big) { return '<span class="plate' + (big ? ' big' : '') + '"><i></i><span>' + esc(vno) + '</span></span>'; }
  function catBadge(v) { const c = CAT[v.cat]; return '<span class="badge" style="--c:' + c.color + '">' + esc(c.label) + '</span>'; }
  function flagBadges(v) {
    const fl = flagsOf(v); let h = '';
    if (fl.upd) h += '<span class="badge upd" title="Changed in the Google Sheet">Updated ' + esc(clock(new Date(S.changedAt[v.vno]))) + '</span>';
    if (fl.late) h += '<span class="badge late">Late</span>';
    if (fl.stale) h += '<span class="badge stale">Last call ' + esc(prettyDate(v.dateKey)) + '</span>';
    return h;
  }
  function driverHtml(v) {
    if (!v.driver && !v.phoneDigits) return '<span class="nodrv">No driver details</span>';
    return '<span class="drv"><b>' + esc(v.driver || 'Driver') + '</b>' + (v.driverId ? '<span class="muted">' + esc(v.driverId) + '</span>' : '') + '</span>' +
      (v.phoneDigits ? '<a class="call" href="tel:+91' + v.phoneDigits + '" title="Call ' + esc(v.driver) + '">' + esc(v.phoneDigits) + '</a>' +
        '<a class="wa" href="' + esc(waLink(v)) + '" target="_blank" rel="noopener" title="WhatsApp ' + esc(v.driver || 'driver') + '" aria-label="WhatsApp"></a>' : '');
  }
  /** WhatsApp chat with the driver, message already typed (program included when there is one).
   *  Phones open the WhatsApp app; computers open WhatsApp Web straight in that chat. */
  const IS_PHONE = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
  /** a small phone (4 GB or less / 4 cores or less — Android says so — or one whose Play Back was seen to be slow): the map is
   *  drawn with fewer pixels, and moving decoration stands still. Nothing is left out. */
  let LITE = IS_PHONE && ((navigator.deviceMemory && (navigator.deviceMemory <= 4 || navigator.hardwareConcurrency <= 4)) || !!store.get('vpt_lite', false));
  document.documentElement.classList.toggle('lite', LITE);
  function waLink(v, prog) {
    const p = prog || S.active[v.vno], ps = twoParts(p && p.program);   // two programs: each on its own line
    const text = '*' + COMPANY.toUpperCase() + '*' + (v.driver ? '\nDriver: ' + v.driver : '') + '\nVehicle: *' + v.vno + '*' +
      (p && p.program ? '\n' + (v.cat === 'unloading' ? 'Next Loading' : 'Program') + ':' + (ps.length > 1 ? ps.map((x, i) => '\n' + (i + 1) + ') *' + x + '*').join('') : ' *' + p.program + '*') : '') +
      (p && p.program && p.note ? '\nRemark: ' + p.note : '');
    return IS_PHONE
      ? 'https://wa.me/91' + v.phoneDigits + '?text=' + encodeURIComponent(text)
      : 'https://web.whatsapp.com/send?phone=91' + v.phoneDigits + '&text=' + encodeURIComponent(text);
  }
  function progPill(v) {
    const st = progState(v), p = S.active[v.vno];
    if (st === 'informed') return '<div class="vr-prog informed">✓ Program: <b>' + esc(p.program) + '</b>' + (p.broker ? ' (' + esc(p.broker) + ')' : '') + ' · driver informed' + (p.informedBy ? ' by ' + esc(p.informedBy) : '') + '</div>';
    if (st === 'given') return '<div class="vr-prog given">📋 Program: <b>' + esc(p.program) + '</b>' + (p.broker ? ' (' + esc(p.broker) + ')' : '') + ' · <b>driver not told yet</b></div>';
    if (st === 'manager') return '<div class="vr-prog at-mgr">📨 Program: <b>' + esc(p.program) + '</b> · with ' + esc(FLOW.MID) + ', not sent to the caller yet</div>';
    if (st === 'need') return '<div class="vr-prog need">' + (v.cat === 'unloading' ? 'Next load not given yet' : 'No program yet — waiting for Director') + '</div>';
    return '';
  }
  function vrowHtml(v, showCat) {
    const c = CAT[v.cat];
    const fl = flagsOf(v);
    const meta = '<span class="tag-caller">' + esc(v.callerName) + '</span>' +
      (v.callTime ? '<span title="Call time">' + esc(shortTime(v.callTime)) + '</span>' : '') +
      (fl.due ? '<span class="badge due" title="Follow-up time passed">Follow-up ' + esc(shortTime(v.followUp)) + '</span>' : '');
    return '<article class="vrow' + flashCls(v) + '" tabindex="0" data-v="' + esc(v.vno) + '" style="--c:' + c.color + '">' +
      '<div class="vr-a vr-plate">' + plate(v.vno) + (showCat ? catBadge(v) : '') + flagBadges(v) + '</div>' +
      '<div class="vr-what vr-what-wrap">' + doingHtml(v) + '</div>' +
      '<div class="vr-b">' + driverHtml(v) + '</div>' +
      '<div class="vr-remark">' + esc(v.remarks) + '</div>' +
      '<div class="vr-c">' + meta + '</div>' +
      progPill(v) +
      '</article>';
  }

  function callerChipsHtml(only) {   // only: count just these vehicles (the Dhan Trips tab of Board and Route)
    const all = only || S.vehicles.filter(v => v.cat !== 'sold');
    const count = {};
    all.forEach(v => { count[v.callerName] = (count[v.callerName] || 0) + 1; });
    const names = S.callers.slice();
    if (count.Unassigned) names.push('Unassigned');
    let h = '<button type="button" class="caller-chip' + (!S.f.caller ? ' on' : '') + '" data-caller="">All callers <span class="n">' + all.length + '</span></button>';
    names.forEach(n => {
      h += '<button type="button" class="caller-chip' + (S.f.caller === n ? ' on' : '') + (S.user === n ? ' me' : '') + '" data-caller="' + esc(n) + '">' +
        esc(n) + ' <span class="n">' + (count[n] || 0) + '</span></button>';
    });
    return h;
  }

  function renderAll() {
    if (editingNow()) { S.pending = true; return; }
    S.pending = false;
    const chips = callerChipsHtml();
    $('#callerChips').innerHTML = S.btab === 'dhan' ? callerChipsHtml(dhanVehicles()) : chips;
    $('#callerChips2').innerHTML = chips;
    $('#callerChips3').innerHTML = S.rtab === 'dhan' ? callerChipsHtml(dhanVehicles()) : chips;
    renderBadges();
    renderUser();
    renderInboxBtn();
    if (S.view === 'board') renderBoard();
    else if (S.view === 'programs') renderPrograms();
    else if (S.view === 'print') renderPrint();
    else if (S.view === 'route') renderRoutes();
    else if (S.view === 'hub') renderHub();
    else if (S.view === 'draw') renderDraw();
    if (S.detail) renderDetail();
  }

  function renderBadges() {
    const n = S.vehicles.filter(v => v.cat !== 'sold' && (!S.f.caller || v.callerName === S.f.caller))
      .filter(v => { const st = progState(v); return st === 'need' || st === 'given' || (st === 'manager' && isMid(S.user)); }).length;
    $$('[data-badge]').forEach(b => { b.textContent = n; b.hidden = !n; });
    // Route Finder: roads waiting for the Director
    const w = canCheck() ? S.drawn.filter(d => d.status === 'Waiting').length : 0;
    $$('[data-dbadge]').forEach(b => { b.textContent = w; b.hidden = !w; });
  }
  function renderUser() {
    drawAccess();
    $('#uploadBtn').hidden = !isTop(S.user);   // "Upload Data" (Print tab): the Director only (Code.gs checks it too, and the PIN)
    $('#userName').textContent = S.user || 'Who?';
    $('#userInitial').textContent = (S.user || '?').trim().charAt(0).toUpperCase();
    $('#userBtn').title = (S.user ? S.user + ' — ' : '') + 'change user';
  }

  /* =====================================================================
   *  Board
   * ===================================================================== */
  function renderFilters() {
    const f = S.f;
    $('#catChips').innerHTML = CATS.map(c => '<button type="button" class="chip' + (f.cats.has(c.key) ? ' on' : '') + '" data-cat="' + c.key + '" style="--c:' + c.color + '"><span class="sw"></span>' + esc(c.label) + '</button>').join('');
    const scope = S.vehicles.filter(v => v.cat !== 'sold' && (!f.caller || v.callerName === f.caller) && (S.btab !== 'dhan' || isDhan(v)));
    const locCount = {}, itemCount = {};
    scope.forEach(v => { if (v.where) locCount[v.where] = (locCount[v.where] || 0) + 1; if (v.item) itemCount[v.item] = (itemCount[v.item] || 0) + 1; });
    const opt = (obj, sel, all) => '<option value="">' + all + '</option>' + Object.keys(obj).sort().map(k => '<option value="' + esc(k) + '"' + (k === sel ? ' selected' : '') + '>' + esc(k) + ' (' + obj[k] + ')</option>').join('') +
      (sel && !obj[sel] ? '<option value="' + esc(sel) + '" selected>' + esc(sel) + ' (0)</option>' : '');
    $('#fLoc').innerHTML = opt(locCount, f.loc, 'All locations');
    $('#fItem').innerHTML = opt(itemCount, f.item, 'All items');
    $('#fProg').value = f.prog;
    $$('[data-flag]').forEach(b => b.classList.toggle('on', f.flags.has(b.dataset.flag)));
    const n = filterCount();
    $('#filterCount').textContent = n; $('#filterCount').hidden = !n;
  }

  /** Live GPS: the page is as high as the screen, the map takes all the room that is left; nothing under it */
  const gpsFit = () => document.body.classList.toggle('gps-fit', S.view === 'board' && $('#view-board').classList.contains('is-gps'));
  /** Board → "Dhan Trips" (v128): the vehicles whose Item in the Calling Sheet is DHAN MARKFED — what the sheet's own DHAN TRIPS tab lists */
  const isDhan = v => /dhan\s*mark\s*fed/i.test(v.item || '');
  const dhanVehicles = () => S.vehicles.filter(v => v.cat !== 'sold' && isDhan(v));
  function renderBoard() {
    const gps = boardTabs(), dhan = S.btab === 'dhan';
    $('#view-board').classList.toggle('is-gps', gps);
    gpsFit();
    $('#gpsMapWrap').hidden = !gps || !S.gps.at;
    if (gps) { renderGpsBoard(); return; }
    // nothing changed since the last drawing → keep it (switching tabs stays instant on slow phones)
    const f = S.f;
    const key = [S.ver, dhan ? 'dhan' : '', f.caller, f.q, [...f.cats].join(), f.loc, f.item, f.prog, [...f.flags].join(), S.group,
      S.sort.key, S.sort.dir, S.vehicles.length || S.loading, S.sheetError, S.user].join('|');
    if (key === S.boardKey) return;
    S.boardKey = key;
    renderFilters();
    $('#groupBy').value = S.group;
    const list = $('#boardList');
    if (!S.vehicles.length) {
      $('#kpis').innerHTML = '';
      $('#resultLine').innerHTML = '';
      list.innerHTML = S.loading || !S.loadedAt && !S.sheetError
        ? '<div class="skeleton"></div><div class="skeleton"></div><div class="skeleton"></div><div class="skeleton"></div>'
        : '<div class="empty"><b>No vehicles loaded</b>' + esc(S.sheetError || 'The Calling Sheet is empty.') + '</div>';
      return;
    }
    const base = S.vehicles.filter(v => (!dhan || isDhan(v)) && matches(v, true));
    const counts = {};
    base.forEach(v => { counts[v.cat] = (counts[v.cat] || 0) + 1; });
    $('#kpis').innerHTML = '<button type="button" class="kpi total' + (!S.f.cats.size ? ' on' : '') + '" data-kpi="" style="--c:var(--orange)"><span class="k-lbl">' + (dhan ? 'Dhan Trips' : 'Total vehicles') + '</span><span class="k-n">' + base.length + '</span></button>' +
      CATS.map(c => '<button type="button" class="kpi' + (S.f.cats.has(c.key) ? ' on' : '') + (counts[c.key] ? '' : ' zero') + '" data-kpi="' + c.key + '" style="--c:' + c.color + '"><span class="k-lbl">' + esc(c.label) + '</span><span class="k-n">' + (counts[c.key] || 0) + '</span></button>').join('');

    const vs = base.filter(v => !S.f.cats.size || S.f.cats.has(v.cat));
    const bits = dhan ? ['item <b>Dhan Markfed</b>'] : [];
    if (S.f.caller) bits.push('caller <b>' + esc(S.f.caller) + '</b>');
    if (S.f.cats.size) bits.push([...S.f.cats].map(k => CAT[k].label).join(', '));
    if (S.f.loc) bits.push('at ' + esc(S.f.loc));
    if (S.f.item) bits.push(esc(S.f.item));
    if (S.f.q) bits.push('“' + esc(S.f.q) + '”');
    const anyFilter = S.f.caller || filterCount() || S.f.q;
    $('#resultLine').innerHTML = 'Showing <b>' + vs.length + '</b> vehicle' + (vs.length === 1 ? '' : 's') + (bits.length ? ' · ' + bits.join(' · ') : '') +
      (S.dataDate ? ' · Calling Sheet <b>' + prettyDate(S.dataDate) + '</b>' : '') +
      (anyFilter ? ' <button type="button" class="btn link sm" data-clear-all>Clear filters</button>' : '');

    if (!vs.length && dhan) {   // nothing here: is it because of the tab? (a vehicle searched for that carries something else)
      const more = S.vehicles.filter(v => matches(v)).length;
      list.innerHTML = !dhanVehicles().length ? '<div class="empty"><b>No Dhan Markfed vehicle now</b>No vehicle has DHAN MARKFED in the Item column of the Calling Sheet.</div>'
        : '<div class="empty"><b>Not in Dhan Trips</b>' + (more ? 'Found ' + more + ' in All vehicles.<br><button type="button" class="btn navy" data-goall>Show in All vehicles</button>' : 'Change the caller, search or filters.') + '</div>';
      return;
    }
    if (!vs.length) { list.innerHTML = '<div class="empty"><b>No vehicle matches</b>Change the caller, search or filters.</div>'; return; }

    if (S.group === 'table') { list.innerHTML = tableHtml(vs); return; }

    let groups = [];
    if (S.group === 'status') {
      CATS.forEach(c => { const g = vs.filter(v => v.cat === c.key).sort(placeSort); if (g.length) groups.push({ key: c.key, title: c.label, color: c.color, items: g, showCat: false }); });
    } else if (S.group === 'location') {
      const by = {};
      vs.forEach(v => { const k = v.where || 'Location not written'; (by[k] = by[k] || []).push(v); });
      groups = Object.keys(by).sort((a, b) => by[b].length - by[a].length || a.localeCompare(b))
        .map(k => ({ key: k, title: k, color: 'var(--navy-3)', items: by[k].sort((a, b) => CAT[a.cat].i - CAT[b.cat].i || a.vno.localeCompare(b.vno)), showCat: true,
          sub: summaryLine(by[k]) }));
    } else {
      const order = S.callers.concat(['Unassigned']);
      order.forEach(n => { const g = vs.filter(v => v.callerName === n).sort((a, b) => CAT[a.cat].i - CAT[b.cat].i || placeSort(a, b)); if (g.length) groups.push({ key: n, title: n, color: 'var(--orange)', items: g, showCat: true, sub: summaryLine(g) }); });
    }
    list.innerHTML = groups.map(g => {
      const id = S.group + ':' + g.key;
      return '<section class="group' + (S.closed.has(id) ? ' closed' : '') + '">' +
        '<button type="button" class="g-head" data-group="' + esc(id) + '" style="--c:' + g.color + '"><span class="sw"></span><h3>' + esc(g.title) + '</h3><span class="n">' + g.items.length + '</span>' +
        (g.sub ? '<span class="g-sub">' + g.sub + '</span>' : '') + ICO.chev + '</button>' +
        '<div class="g-body">' + g.items.map(v => vrowHtml(v, g.showCat)).join('') + '</div></section>';
    }).join('');
  }

  function summaryLine(vs) {
    const c = {};
    vs.forEach(v => { c[v.cat] = (c[v.cat] || 0) + 1; });
    return CATS.filter(x => c[x.key]).map(x => esc(x.label) + ' ' + c[x.key]).join(' · ');
  }

  const TCOLS = [
    { k: 'vno', t: 'Vehicle', v: v => v.vno, h: v => '<b>' + esc(v.vno) + '</b>', cls: 'nowrap' },
    { k: 'cat', t: 'Status', v: v => CAT[v.cat].i, h: v => catBadge(v) + (v.late ? ' <span class="badge late">Late</span>' : ''), cls: 'nowrap' },
    { k: 'where', t: 'Now at', v: v => v.where, h: v => '<b>' + esc(v.where) + '</b>' },
    { k: 'from', t: 'From', v: v => v.from },
    { k: 'to', t: 'To', v: v => v.to },
    { k: 'item', t: 'Item', v: v => v.item },
    { k: 'driver', t: 'Driver', v: v => v.driver },
    { k: 'phone', t: 'Phone', v: v => v.phoneDigits, h: v => v.phoneDigits ? '<a class="call" href="tel:+91' + v.phoneDigits + '">' + v.phoneDigits + '</a> <a class="wa" href="' + esc(waLink(v)) + '" target="_blank" rel="noopener" aria-label="WhatsApp"></a>' : '', cls: 'nowrap' },
    { k: 'callerName', t: 'Caller', v: v => v.callerName },
    { k: 'callTime', t: 'Call', v: v => timeMin(v.callTime) || 0, h: v => esc(shortTime(v.callTime)), cls: 'nowrap' },
    { k: 'remarks', t: 'Remarks', v: v => v.remarks, cls: 'rem' },
    { k: 'prog', t: 'Program', v: v => { const p = S.active[v.vno]; return p ? p.program : ''; },
      h: v => { const p = S.active[v.vno]; if (!p || !p.program) return NEEDS_PROGRAM[v.cat] ? '<span class="badge warn">Needed</span>' : ''; return esc(p.program) + (p.informed === 'Yes' ? ' <span class="badge" style="--c:#15803d">Told</span>' : ' <span class="badge warn">Not told</span>'); } }
  ];
  function tableHtml(vs) {
    const col = TCOLS.find(c => c.k === S.sort.key) || TCOLS[1];
    const dir = S.sort.dir;
    const sorted = vs.slice().sort((a, b) => {
      const x = col.v(a), y = col.v(b);
      const r = typeof x === 'number' && typeof y === 'number' ? x - y : String(x || '~').localeCompare(String(y || '~'));
      return r * dir || placeSort(a, b);
    });
    return '<div class="table-wrap"><table class="vt"><thead><tr>' +
      TCOLS.map(c => '<th data-sort="' + c.k + '" class="' + (c.k === col.k ? 'sorted' : '') + '">' + c.t + '<span class="ar">' + (c.k === col.k ? (dir > 0 ? '▲' : '▼') : '↕') + '</span></th>').join('') +
      '</tr></thead><tbody>' +
      sorted.map(v => '<tr class="' + flashCls(v) + '" data-v="' + esc(v.vno) + '">' + TCOLS.map(c => '<td class="' + (c.cls || '') + '">' + (c.h ? c.h(v) : esc(c.v(v))) + '</td>').join('') + '</tr>').join('') +
      '</tbody></table></div>';
  }

  /* =====================================================================
   *  Programs view
   * ===================================================================== */
  const PSEGS = [
    { k: 'noprog', t: 'No Program', hint: 'No Program vehicles without a program. Director: write where the vehicle should go / load from and tap “Give program”.' },
    { k: 'unloading', t: 'Unloading', hint: 'Unloading vehicles without a next load. Director: write the next load and tap “Give program”.' },
    { k: 'mgr', t: 'With ' + FLOW.MID, boss: true, hint: 'Programs the ' + FLOW.TOP + ' gave. The ' + FLOW.MID + ' checks each one and taps “Send to …” — only then the caller gets it.' },
    { k: 'call', t: 'Call driver', hint: 'Program given — caller: call the driver, tell the program, then tap “Yes, told”.' },
    { k: 'done', t: 'Driver informed', hint: 'The driver has been told the program.' },
    { k: 'all', t: 'All', hint: 'Every No Program / Unloading vehicle and every vehicle with a program.' }
  ];
  function progBuckets() {
    const vs = S.vehicles.filter(v => v.cat !== 'sold' && (!S.f.caller || v.callerName === S.f.caller) && (NEEDS_PROGRAM[v.cat] || S.active[v.vno]));
    const b = { noprog: [], unloading: [], mgr: [], call: [], done: [], all: vs };
    vs.forEach(v => {
      const st = progState(v);
      if (st === 'need') b[v.cat].push(v);
      else if (st === 'manager') b.mgr.push(v);
      else if (st === 'given') b.call.push(v);
      else if (st === 'informed') b.done.push(v);
    });
    const ord = v => (v.cat === 'noprog' ? 0 : v.cat === 'unloading' ? 1 : 2);
    Object.keys(b).forEach(k => b[k].sort((x, y) => ord(x) - ord(y) || placeSort(x, y)));
    return b;
  }
  /** where the program is for: unloading → where it is unloading; others → where it is now */
  const progPlace = v => (v.cat === 'unloading' ? (v.to || v.cur) : (v.cur || v.where)) || 'Location not written';

  function renderPrograms() {
    const key = [S.ver, S.pseg, S.pq, S.ploc, S.f.caller, JSON.stringify(S.editing), [...S.sel].join(), S.vehicles.length, S.user, S.flow, S.msgVer].join('|');
    if (key === S.progKey) { renderBulkBar(); return; }
    S.progKey = key;
    const b = progBuckets();
    const segs = PSEGS.filter(s => !s.boss || (S.flow && isBoss(S.user)));
    $('#progSeg').innerHTML = segs.map(s => '<button type="button" role="tab" data-pseg="' + s.k + '" class="' + (S.pseg === s.k ? 'on' : '') + (s.k === 'mgr' && b.mgr.length && isMid(S.user) ? ' hot' : '') + '">' +
      esc(s.t) + ' <span class="n">' + b[s.k].length + '</span></button>').join('');
    const seg = segs.find(s => s.k === S.pseg) || segs[0];
    const picking = seg.k === 'noprog' || seg.k === 'unloading';
    $('#progHint').textContent = seg.hint + (picking ? ' Tick several vehicles (or “Select all” of a location) to give them one program together.' : '');
    const list = $('#progList');
    if (!S.vehicles.length) { list.innerHTML = '<div class="skeleton"></div><div class="skeleton"></div>'; return; }
    let vs = b[seg.k];
    // location dropdown: locations of this tab, with how many vehicles each
    const locCount = {};
    vs.forEach(v => { const l = progPlace(v); locCount[l] = (locCount[l] || 0) + 1; });
    if (S.ploc && !locCount[S.ploc]) S.ploc = '';
    $('#ploc').innerHTML = '<option value="">All locations (' + vs.length + ')</option>' + Object.keys(locCount).sort()
      .map(l => '<option value="' + esc(l) + '"' + (l === S.ploc ? ' selected' : '') + '>' + esc(l) + ' (' + locCount[l] + ')</option>').join('');
    if (S.ploc) vs = vs.filter(v => progPlace(v) === S.ploc);
    if (S.pq) { const q = norm(S.pq); vs = vs.filter(v => (v.search + ' ' + norm((S.active[v.vno] || {}).program)).includes(q)); }
    // ticked vehicles that are no longer in this list are dropped
    if (!picking) S.sel.clear();
    else [...S.sel].forEach(vno => { if (!vs.some(v => v.vno === vno)) S.sel.delete(vno); });
    renderBulkBar();
    if (!vs.length) {
      const msg = { noprog: 'Every No Program vehicle has a program 👍', unloading: 'Every Unloading vehicle has a next load 👍', mgr: 'Nothing waiting for the ' + esc(FLOW.MID) + ' 👍', call: 'No driver is waiting to be called.', done: 'No driver informed yet.', all: 'No vehicle here.' }[seg.k];
      list.innerHTML = '<div class="empty"><b>' + msg + '</b>' + (S.f.caller ? 'Caller: ' + esc(S.f.caller) : 'All callers') + '</div>';
      return;
    }
    if (picking) { // grouped by location, each with "Select all"
      const by = {};
      vs.forEach(v => { (by[progPlace(v)] = by[progPlace(v)] || []).push(v); });
      list.innerHTML = Object.keys(by).sort((a, z) => by[z].length - by[a].length || a.localeCompare(z)).map(l => {
        const all = by[l].every(v => S.sel.has(v.vno));
        return '<h3 class="prog-sec" style="--c:' + CAT[seg.k].color + '"><span class="sw"></span>' + esc(l) + ' <span class="n">' + by[l].length + '</span>' +
          (by[l].length > 1 ? '<button type="button" class="btn link sm pick-all" data-pickall="' + esc(l) + '">' + (all ? 'Unselect all' : 'Select all ' + by[l].length) + '</button>' : '') + '</h3>' +
          by[l].map(v => pcardHtml(v, true)).join('');
      }).join('');
      return;
    }
    // mixed lists: No Program and Unloading shown in their own sections
    const groups = [['noprog', 'No Program'], ['unloading', 'Unloading'], ['', 'Other status']];
    S.mgrShown = seg.k === 'mgr' ? vs.map(v => v.vno) : [];
    const sendAll = seg.k === 'mgr' && isMid(S.user) && vs.length > 1
      ? '<div class="inbox-tools"><button type="button" class="btn primary" data-sendall="1">📨 Send all ' + vs.length + ' to the callers</button></div>' : '';
    list.innerHTML = sendAll + groups.map(g => {
      const part = vs.filter(v => (g[0] ? v.cat === g[0] : !NEEDS_PROGRAM[v.cat]));
      if (!part.length) return '';
      return '<h3 class="prog-sec" style="--c:' + (g[0] ? CAT[g[0]].color : 'var(--navy-3)') + '"><span class="sw"></span>' + g[1] + ' <span class="n">' + part.length + '</span></h3>' +
        part.map(pcardHtml).join('');
    }).join('');
  }
  function pcardHtml(v, pickable) {
    const c = CAT[v.cat], on = pickable && S.sel.has(v.vno);
    return '<article class="pcard' + flashCls(v) + (on ? ' picked' : '') + '" data-card="' + esc(v.vno) + '" style="--c:' + c.color + '">' +
      '<div class="pc-top">' +
      (pickable ? '<label class="pick" title="Select for one program together"><input type="checkbox" data-pick="' + esc(v.vno) + '"' + (on ? ' checked' : '') + '></label>' : '') +
      plate(v.vno) + catBadge(v) + flagBadges(v) + '<span class="tag-caller">' + esc(v.callerName) + '</span></div>' +
      '<div class="pc-where">' + doingHtml(v) + '</div>' +
      '<div class="pc-line">' + driverHtml(v) + '</div>' +
      (v.remarks ? '<div class="pc-remark">“' + esc(v.remarks) + '”</div>' : '') +
      progEditor(v) +
      '</article>';
  }

  /** two programs for one vehicle live in one cell as "1) KONSARI 2) EMAMI" (the sheet keeps a cell on one line) */
  const twoParts = s => { const m = String(s || '').match(/^\s*1\)\s*(.*?)\s+2\)\s*(.*)$/); return m ? [m[1].trim(), m[2].trim()] : [String(s || '').trim()]; };
  const twoJoin = (a, b) => (b ? '1) ' + (a || '—') + ' 2) ' + b : a);
  /** each program on its own line: "1) KONSARI<br>2) EMAMI" (escaped) */
  const twoLines = s => { const ps = twoParts(s); return ps.length > 1 ? ps.map((x, i) => (i + 1) + ') ' + esc(x)).join('<br>') : esc(ps[0]); };
  /** one program as a trip "KONSARI → VIZAG ₹1200" ⇄ { from, to, rate } (plain text "KONSARI" = from only) */
  const progTrip = s => {
    let t = String(s || '').trim(), rate = '';
    const m = t.match(/\s*₹\s*([^\s₹]+)\s*$/);
    if (m) { rate = m[1]; t = t.slice(0, m.index).trim(); }
    const i = t.indexOf('→');
    return i < 0 ? { from: t, to: '', rate: rate } : { from: t.slice(0, i).trim(), to: t.slice(i + 1).trim(), rate: rate };
  };
  const tripText = (f, t, r) => {
    f = String(f || '').trim(); t = String(t || '').trim(); r = String(r || '').replace(/₹/g, '').replace(/\s+/g, '');
    return ((f + (t ? ' → ' + t : '')).trim() + (r ? ' ₹' + r : '')).trim();
  };
  /** a program for the eye: From → To and the rate in a small box; two programs on two lines 1) … 2) … */
  const tripHtml = s => { const t = progTrip(s); return esc(t.from) + (t.to ? ' → ' + esc(t.to) : '') + (t.rate ? ' <span class="pp-rate">₹' + esc(t.rate) + '</span>' : ''); };
  const progLines = s => { const ps = twoParts(s); return ps.length > 1 ? ps.map((x, i) => (i + 1) + ') ' + tripHtml(x)).join('<br>') : tripHtml(ps[0]); };
  /** Program box — used on program cards and in the vehicle detail (full: the detail — both programs open at once) */
  function progEditor(v, full) {
    const p = S.active[v.vno];
    const d = S.drafts[v.vno] || {};
    const has = !!(p && p.program);
    const editing = !has || S.editing[v.vno];
    const r = flowRole(v);
    const pp = twoParts(p && p.program), two = S.two[v.vno] != null ? S.two[v.vno] : full || pp.length > 1;   // the 1st + 2nd program boxes
    let h = '<div class="pg' + (editing ? ' editing' : '') + (editing && two ? ' two' : '') + (S.saving[v.vno] ? ' busy' : '') + '" data-v="' + esc(v.vno) + '">';
    if (!editing) {
      const ok = p.informed === 'Yes', atMgr = r.on && p.stage === 'manager';
      h += '<div class="pg-given' + (ok ? ' ok' : '') + (atMgr ? ' at-mgr' : '') + '">' +
        '<span class="pg-lbl">' + (v.cat === 'unloading' ? 'Next load program' : 'Program') + '</span>' +
        '<div class="pg-text">' + progLines(p.program) + '</div>' +
        (p.broker ? '<div class="pg-meta">Broker / Party: <b>' + twoLines(p.broker) + '</b></div>' : '') +
        // Director's remark: the Director and Manager see the latest; the caller sees what the Manager sent on
        ((dn => (dn ? '<div class="pg-meta">' + esc(FLOW.TOP) + '’s remark: <b>' + esc(dn) + '</b></div>' : ''))(r.on ? (isBoss(S.user) ? p.dnote : p.dnoteSent) : '')) +
        (p.note ? '<div class="pg-meta">Remark' + (r.on && p.noteBy ? ' (' + esc(p.noteBy) + ')' : '') + ': <b>' + esc(p.note) + '</b></div>' : '') +
        '<div class="pg-meta">Given by <b>' + esc(p.givenBy || '—') + '</b>' + (p.givenAt ? ' · ' + esc(fmtStamp(p.givenAt)) : '') +
        ' <button type="button" class="btn link sm" data-act="edit">Change</button></div>' + deliveryHtml(v.vno) + '</div>';
      if (atMgr) {
        // the Director's program waits for the Manager's OK before the caller sees it
        h += isMid(S.user)
          ? '<button type="button" class="btn primary send-caller" data-act="send">📨 Send to ' + esc(r.caller) + '</button>'
          : '<div class="mgr-wait">📨 With ' + esc(FLOW.MID) + ' — not sent to the caller yet</div>' +
            (isTop(S.user) ? '<button type="button" class="btn send-caller direct-btn" data-act="send">➜ Send direct to ' + esc(r.caller) + '</button>' : '');
      } else {
        h += (v.phoneDigits ? '<a class="btn wa-send" href="' + esc(waLink(v)) + '" target="_blank" rel="noopener">' + ICO.wa + 'Send program on WhatsApp</a>' : '') +
          '<div class="inform"><div class="q">Driver ko bataya? <span class="muted">(Driver informed?)</span></div>' +
          '<div class="yn"><button type="button" class="yes' + (ok ? ' on' : '') + '" data-act="inform" data-val="Yes">' + ICO.check + 'Yes, told</button>' +
          '<button type="button" class="no' + (p.informed === 'No' ? ' on' : '') + '" data-act="inform" data-val="No">Not yet</button></div>' +
          (ok ? '<div class="pg-meta">Told by <b>' + esc(p.informedBy || '—') + '</b>' + (p.informedAt ? ' · ' + esc(fmtStamp(p.informedAt)) : '') + '</div>' : '') +
          '</div>';
      }
    } else {
      const bb = twoParts(p && p.broker), dash = x => (x === '—' ? '' : x), val = (k, dflt) => (d[k] != null ? d[k] : dflt);
      const progVal = val('program', pp[0]);
      const brokerVal = val('broker', dash(bb[0]));
      const noteVal = d[r.nk] != null ? d[r.nk] : (p && p[r.nk]) || '';
      // two programs: each one From → To with its rate (place names suggested while typing) and its broker
      // ✕ on a program that has something in it: a given one is deleted from the sheet, one only typed is cleared
      const filled = (n, t, b) => [val('from' + n, t.from), val('to' + n, t.to), val('rate' + n, t.rate), b].some(x => String(x || '').trim());
      const trip = (n, t, b) => '<div class="pg-ph' + (n > 1 ? ' pg-ph2' : '') + '"><i>' + n + '</i>' + (n > 1 ? '2nd' : '1st') + ' program' +
        (filled(n, t, b) ? '<button type="button" class="pg-del" data-act="del" data-n="' + n + '" title="Delete the ' + (n > 1 ? '2nd' : '1st') + ' program" aria-label="Delete the ' + (n > 1 ? '2nd' : '1st') + ' program">✕</button>' : '') + '</div>' +
        '<label class="field' + (n > 1 ? ' pg-2' : '') + '"><span class="pg-lbl">From</span><input data-f="from' + n + '" list="locList" value="' + esc(val('from' + n, t.from)) + '" autocomplete="off"></label>' +
        '<label class="field' + (n > 1 ? ' pg-2' : '') + '"><span class="pg-lbl">To</span><input data-f="to' + n + '" list="locList" value="' + esc(val('to' + n, t.to)) + '" autocomplete="off"></label>' +
        '<label class="field' + (n > 1 ? ' pg-2' : '') + '"><span class="pg-lbl">Rate ₹</span><input data-f="rate' + n + '" inputmode="decimal" value="' + esc(val('rate' + n, t.rate)) + '" autocomplete="off"></label>' +
        '<label class="field' + (n > 1 ? ' pg-2' : '') + '"><span class="pg-lbl">Broker / Party <span class="hi">(optional)</span></span><input data-f="' + (n > 1 ? 'broker2' : 'broker') + '" value="' + esc(b) + '" autocomplete="off"></label>';
      h += (two
        ? trip(1, progTrip(d.program != null ? d.program : pp[0]), brokerVal) + trip(2, progTrip(pp[1] || ''), val('broker2', dash(bb[1] || '')))
        : '<label class="field"><span class="pg-lbl">' + (v.cat === 'unloading' ? 'Next load program' : 'Program') + ' <span class="hi">— where to go / load from</span></span>' +
          '<input data-f="program" list="locList" value="' + esc(progVal) + '" autocomplete="off"></label>' +
          '<label class="field"><span class="pg-lbl">Broker / Party <span class="hi">(optional)</span></span>' +
          '<input data-f="broker" value="' + esc(brokerVal) + '" autocomplete="off"></label>') +
        '<label class="field pg-rm" title="' + (r.on ? 'Only a remark? Leave Program empty and tap the button.' : '') + '"><span class="pg-lbl">' + esc(r.noteLbl) + ' <span class="hi">(optional)</span></span>' +
        '<input data-f="' + r.nk + '" value="' + esc(noteVal) + '" autocomplete="off"></label>' +
        '<div class="pg-actions"><button type="button" class="btn primary" data-act="give">' + ICO.check + esc(r.giveLbl) + '</button>' +
        (r.on && isTop(S.user) ? '<button type="button" class="btn direct-btn" data-act="give-direct" title="Skip the ' + esc(FLOW.MID) + ': straight to the caller">Direct → ' + esc(r.caller) + '</button>' : '') +
        (v.phoneDigits && !(r.on && isTop(S.user)) ? '<button type="button" class="btn wa-give" data-act="give-wa" title="Give the program and send it to the driver on WhatsApp">' + ICO.wa + '<span>Give + WhatsApp</span></button>' : '') +
        '<button type="button" class="btn link sm pg-add2" data-act="p2">' + (two ? '✕ Only 1 program' : '＋ 2nd program') + '</button>' +
        (has ? '<button type="button" class="btn" data-act="cancel">Cancel</button><button type="button" class="btn link sm" data-act="remove">Remove program</button>' : '') +
        '</div>' + deliveryHtml(v.vno);
    }
    return h + '</div>';
  }
  /** what this person's program box says and writes, in the Director → Manager → caller flow */
  function flowRole(v) {
    const on = S.flow && !!S.user, caller = (v && v.caller) || 'caller';
    if (on && isTop(S.user)) return { on: on, caller: caller, nk: 'dnote', to: FLOW.MID, noteLbl: 'Remark for ' + FLOW.MID, giveLbl: 'Give → ' + FLOW.MID };
    if (on && isMid(S.user)) return { on: on, caller: caller, nk: 'note', to: caller, noteLbl: 'Remark for ' + caller, giveLbl: 'Give → ' + caller };
    return { on: on, caller: caller, nk: 'note', to: '', noteLbl: 'Remark', giveLbl: 'Give program' };
  }

  function editingNow() {
    const a = document.activeElement;
    return !!(a && a.matches && a.matches('.pg [data-f]'));
  }

  /** Saves at once on screen (and in prints); the Google Sheet is written in the background
   *  (outbox kept in this browser, retried until it goes through). */
  async function saveProgram(vno, patch, okMsg) {
    if (!(await ensureUser())) return false;
    const v = S.byVno[vno];
    const body = Object.assign({
      vno: vno, caller: v ? v.caller : '', cat: v ? CAT[v.cat].label : '', loc: v ? v.where : '', user: S.user
    }, patch);
    if (LOCAL) {
      const rec = Local.save(Object.assign({ id: S.active[vno] ? S.active[vno].id : '' }, body));
      upsertProgram(rec);
    } else {
      const cur = S.active[vno];
      const rec = cur ? Object.assign({}, cur) : {
        id: 'tmp-' + Date.now().toString(36), date: todayKey(), vno: vno, caller: '', cat: '', loc: '', program: '', broker: '',
        givenBy: '', givenAt: '', informed: '', informedBy: '', informedAt: '', goingTo: '', note: '', updatedBy: '', updatedAt: ''
      };
      const before = { program: rec.program || '', note: rec.note || '', dnote: rec.dnote || '', stage: rec.stage || '' };
      const now = nowStr();
      applyPatch(rec, body, now);
      const tmpMsgs = S.flow ? routeMsgs(rec, before, body, now) : [];
      upsertProgram(rec);
      S.savedAt[rec.id] = Date.now();
      if (tmpMsgs.length) { S.msgs = S.msgs.concat(tmpMsgs); renderInboxBtn(); }
      S.outbox.push({ vno: vno, body: body, tmpMsgs: tmpMsgs.map(m => m.id) });
      store.set(K.outbox, S.outbox);
      clearTimeout(S.flushSoon); S.flushSoon = setTimeout(flushOutbox, 0);   // after a whole "give to many" is queued: it goes in one call
    }
    computeActive();
    if (okMsg !== false) toast(okMsg || 'Saved'); // false = quiet (one note for many vehicles)
    return true;
  }
  /** bottom bar while vehicles are ticked in Programs (or in Print → U&N) */
  function renderBulkBar() {
    const n = S.sel.size, bar = $('#bulkBar');
    bar.hidden = !n || !(S.view === 'programs' || pselOn());
    document.body.classList.toggle('has-bulk', !bar.hidden);
    if (bar.hidden) { $('main').style.paddingBottom = ''; return; }
    $('main').style.paddingBottom = (bar.offsetHeight + 24) + 'px';   // the page scrolls clear of the bar (1st + 2nd program: tall)
    $('#bulkCount').textContent = n + ' vehicle' + (n > 1 ? 's' : '') + ' selected';
    const places = [...new Set([...S.sel].map(vno => (S.byVno[vno] ? progPlace(S.byVno[vno]) : '')))].filter(Boolean);
    $('#bulkWhere').textContent = places.length === 1 ? '· ' + places[0] : '· ' + places.length + ' locations';
    $('#bulkGive').textContent = 'Give to ' + n + (S.flow && isTop(S.user) ? ' → ' + FLOW.MID : '');
    $('#bulkDirect').hidden = !(S.flow && isTop(S.user));
    bar.classList.toggle('two-btn', !$('#bulkDirect').hidden);
    $('#bulkNote').closest('label').querySelector('.pg-lbl').textContent = S.flow && isTop(S.user) ? 'Remark for ' + FLOW.MID : 'Remark';
    const k = withProgram([...S.sel]).length;   // ticked vehicles that already have a program: they can lose it together
    $('#bulkRemove').hidden = !k;
    $('#bulkRemove span').textContent = (IS_PHONE ? 'Remove (' : 'Remove program (') + k + ')';
  }
  const withProgram = vnos => vnos.filter(vno => S.active[vno] && (S.active[vno].program || S.active[vno].broker));
  /** the program off every ticked vehicle that has one — they go back to "Need program" */
  async function bulkRemove() {
    const vnos = withProgram([...S.sel]);
    if (!vnos.length) return;
    if (!confirm('Remove the program of ' + vnos.length + ' vehicle' + (vnos.length > 1 ? 's' : '') + '?\nThey go back to “Need program”.')) return;
    if (!(await ensureUser())) return;
    for (const vno of vnos) await saveProgram(vno, { program: '', broker: '', note: '', dnote: '' }, false);
    S.sel.clear();
    toast('Program removed from ' + vnos.length + ' vehicle' + (vnos.length > 1 ? 's' : ''));
    renderAll();
  }
  /** the same program(s) for every ticked vehicle — saved at once, sent to the sheet in the background.
   *  Two programs, each From → To ₹rate, go in the one cell as "1) … 2) …", as from a vehicle's own box */
  async function bulkGive(direct) {
    direct = direct === true; // the Director's "Direct": straight to each vehicle's caller
    const val = id => $('#' + id).value.trim(), note = val('bulkNote');
    let p1 = tripText(val('bulkFrom1'), val('bulkTo1'), val('bulkRate1')), p2 = tripText(val('bulkFrom2'), val('bulkTo2'), val('bulkRate2'));
    let b1 = val('bulkBroker1'), b2 = val('bulkBroker2');
    if (!p1 && p2) { p1 = p2; p2 = ''; b1 = b1 || b2; b2 = ''; }
    const program = twoJoin(p1, p2), broker = p2 && b2 ? twoJoin(b1, b2) : b1;
    if (!S.sel.size) return;
    if (!program) { toast('Write the program first (where to go / load from)', true); $('#bulkFrom1').focus(); return; }
    if (!(await ensureUser())) return;
    const vnos = [...S.sel], r = flowRole(null);
    for (const vno of vnos) {
      const body = { program: program, broker: broker, [r.nk]: note };
      if (r.on && (isMid(S.user) || direct)) body.send = true;
      await saveProgram(vno, body, false);
    }
    S.sel.clear();
    $$('#bulkBar input').forEach(i => { i.value = ''; });
    toast('Program given to ' + vnos.length + ' vehicle' + (vnos.length > 1 ? 's' : '') +
      (direct ? ' — sent straight to the callers ✓' : r.on && isTop(S.user) ? ' — sent to ' + FLOW.MID : r.on && isMid(S.user) ? ' — sent to the callers' : ' — now call the drivers'));
    renderAll();
  }
  /* ---- Print → U&N: tick several Unloading / No Program vehicles (all callers or one) and give them one program
   *  together with the same bottom bar as Programs ---- */
  const pselOn = () => S.view === 'print' && S.print.rep === 'un' && S.pselOpen;
  function renderPsel() {
    const box = $('#pselBox'), P = S.print;
    box.hidden = P.rep !== 'un';
    if (box.hidden) { renderBulkBar(); return; }
    const every = S.vehicles.filter(v => NEEDS_PROGRAM[v.cat] && (!P.caller || v.callerName === P.caller));
    // the location dropdown: every location of this U&N with how many vehicles stand there (busiest first)
    const locs = {};
    every.forEach(v => { const l = progPlace(v); locs[l] = (locs[l] || 0) + 1; });
    if (S.pselLoc && !locs[S.pselLoc]) S.pselLoc = '';
    const vs = S.pselLoc ? every.filter(v => progPlace(v) === S.pselLoc) : every, have = new Set(vs.map(v => v.vno));
    [...S.sel].forEach(vno => { if (!have.has(vno)) S.sel.delete(vno); });   // only vehicles of this U&N (and location) stay ticked
    const sub = !S.pselOpen ? 'pick a location, or tick 2 or more Unloading / No Program vehicles'
      : S.pselLoc ? S.sel.size + ' of ' + vs.length + ' at ' + S.pselLoc + ' ticked — write the program in the bar below (untick any that should not get it)'
        : 'tick the vehicles, then write the program in the bar below';
    const head = '<div class="ps-head' + (S.pselOpen ? ' on' : '') + '">' +
      '<button type="button" class="ps-tog" data-ps="~" aria-expanded="' + !!S.pselOpen + '"><span class="ps-ico">☑</span><b>Give one program to many</b><span class="ps-sub">' + esc(sub) + '</span></button>' +
      '<label class="ps-loc"><span>Location</span><select id="pselLoc"><option value="">All locations (' + every.length + ')</option>' +
      Object.keys(locs).sort((a, b) => locs[b] - locs[a] || a.localeCompare(b)).map(l => '<option value="' + esc(l) + '"' + (l === S.pselLoc ? ' selected' : '') + '>' + esc(l) + ' (' + locs[l] + ')</option>').join('') +
      '</select></label><button type="button" class="ps-arrow" data-ps="~" aria-label="' + (S.pselOpen ? 'Close' : 'Open') + '">' + (S.pselOpen ? '▴' : '▾') + '</button></div>';
    const grp = k => {
      const list = vs.filter(v => v.cat === k).sort((a, b) => progPlace(a).localeCompare(progPlace(b)) || a.vno.localeCompare(b.vno));
      if (!list.length) return '';
      const all = list.every(v => S.sel.has(v.vno));
      return '<div class="ps-grp" data-k="' + k + '" style="--c:' + CAT[k].color + '"><div class="ps-gh"><span>' + esc(CAT[k].label) + '</span><b>' + list.length + '</b>' +
        '<button type="button" class="btn link sm" data-psall="' + k + '">' + (all ? 'Unselect all' : 'Select all ' + list.length) + '</button></div><div class="ps-chips">' +
        list.map(v => {
          const p = S.active[v.vno], on = S.sel.has(v.vno);
          return '<button type="button" class="ps-v' + (on ? ' on' : '') + '" data-psv="' + esc(v.vno) + '" aria-pressed="' + on + '"><i>' + (on ? '✓' : '') + '</i>' +
            '<b>' + esc(v.vno) + '</b><small>' + esc(progPlace(v)) + (p && p.program ? ' · 📋 ' + esc(p.program) : '') + (P.caller ? '' : ' · ' + esc(v.callerName || '')) + '</small></button>';
        }).join('') + '</div></div>';
    };
    const body = S.pselOpen ? (grp('unloading') + grp('noprog') || '<p class="ps-none">No Unloading / No Program vehicle' + (P.caller ? ' for ' + esc(P.caller) : '') + (S.pselLoc ? ' at ' + esc(S.pselLoc) : '') + '.</p>') : '';
    box.innerHTML = head + body;
    renderBulkBar();
  }
  function upsertProgram(rec) {
    const i = S.programs.findIndex(p => p.id === rec.id);
    if (i >= 0) S.programs[i] = rec; else S.programs.push(rec);
  }

  /** Sends the waiting saves. The first waiting save of every vehicle goes together — in ONE call when the Apps Script
   *  takes many (Code.gs "batch-1"), else 4 calls at a time — so "one program for many" (11 vehicles at Shree Cement)
   *  reaches the sheet in a few seconds instead of 3–5 s per vehicle. A vehicle's later change waits for its earlier one. */
  async function flushOutbox() {
    if (S.flushing || !S.outbox.length) return;
    S.flushing = true; setSaveState();
    const token = () => S.auth.token || '';
    // the row to write: the one the server gave this vehicle, else the server reuses today's row of the vehicle
    const withId = job => {
      const a = S.programs.filter(p => p.vno === job.vno).sort((x, y) => String(y.updatedAt).localeCompare(String(x.updatedAt)))[0];
      return Object.assign({}, job.body, { id: a && !/^tmp-/.test(a.id) ? a.id : '' });
    };
    const done = (job, res) => {
      S.outbox = S.outbox.filter(j => j !== job);
      store.set(K.outbox, S.outbox);
      S.outboxError = '';
      if (job.action === 'seen') return;
      const srv = res.program;
      S.savedAt[srv.id] = Date.now();
      // the server's messages replace the ones shown while saving
      const gone = new Set(job.tmpMsgs || []);
      if (gone.size || (res.messages || []).length) {
        S.msgs = S.msgs.filter(m => !gone.has(m.id)).concat(res.messages || []);
        (res.messages || []).forEach(m => { S.msgAddedAt[m.id] = Date.now(); S.msgKnown.add(m.id); });
        store.set(K.msgCache, S.msgs);
        renderInboxBtn();
      }
      const local = S.programs.find(p => p.vno === job.vno && (p.id === srv.id || /^tmp-/.test(p.id)));
      if (S.outbox.some(j => j.vno === job.vno)) { if (local) local.id = srv.id; } // newer local change still to send
      else {
        S.programs = S.programs.filter(p => !(p.vno === job.vno && (p.id === srv.id || /^tmp-/.test(p.id))));
        S.programs.push(srv);
        computeActive();
      }
    };
    try {
      while (S.outbox.length) {
        const first = S.outbox[0], jobs = [];
        if (first.action === 'seen') jobs.push(first);
        else {
          const vnos = new Set();
          for (const j of S.outbox) {
            if (j.action === 'seen') break;
            if (vnos.has(j.vno)) continue;
            vnos.add(j.vno); jobs.push(j);
            if (jobs.length >= 40) break;
          }
        }
        let results = [], err = null;
        try {
          if (first.action === 'seen') results = [await api('seen', { ids: first.ids, token: token() })];
          else if (S.batchOk && jobs.length > 1) results = (await api('savePrograms', { items: jobs.map(withId), token: token() }, 90000)).results || [];
          else {
            for (let i = 0; i < jobs.length; i += 4) {
              results.push(...await Promise.all(jobs.slice(i, i + 4).map(j => api('saveProgram', Object.assign(withId(j), { token: token() }))
                .catch(e => ({ ok: false, error: e.message, code: e.code })))));
            }
          }
        } catch (e) { err = e; }
        jobs.forEach((job, i) => {
          const r = results[i];
          if (r && r.ok !== false) done(job, r);
          else if (!err) { err = new Error((r && r.error) || 'Could not save'); err.code = (r && r.code) || ''; }
        });
        if (err) {
          if (err.code === 'auth') { // login ended → ask for the PIN, then the waiting saves go on
            S.outboxError = 'Log in to save';
            setSaveState();
            logoutLocal();
            openLogin();
            return;
          }
          S.outboxError = err.message || 'Could not save';
          setSaveState();
          clearTimeout(S.retryTimer);
          S.retryTimer = setTimeout(flushOutbox, 8000);
          return;
        }
        setSaveState();
      }
    } finally {
      S.flushing = false;
      S.lastSaveAt = Date.now();
      setSaveState();
    }
  }
  /** "Saving…" / "Not saved yet" note in the header while the outbox is not empty */
  function setSaveState() {
    const n = S.outbox.length;
    const el = $('#saveState');
    el.hidden = !n;
    el.className = 'save-state' + (S.outboxError ? ' err' : '');
    el.textContent = !n ? '' : S.outboxError ? n + ' not saved yet — retrying…' : 'Saving to sheet…';
    el.title = S.outboxError || 'Programs are being written to the Google Sheet';
  }

  async function onProgAction(btn) {
    const box = btn.closest('.pg'); const vno = box.dataset.v;
    const act = btn.dataset.act;
    const d = S.drafts[vno] = S.drafts[vno] || {};
    $$('[data-f]', box).forEach(i => { d[i.dataset.f] = i.value; });
    let ok = true;
    if (act === 'edit') { S.editing[vno] = true; }
    const r = flowRole(S.byVno[vno]), p = S.active[vno];
    const TRIP = ['from1', 'to1', 'rate1', 'from2', 'to2', 'rate2'];
    const clearDraft = () => { S.editing[vno] = false; delete d.program; delete d.broker; delete d.note; delete d.dnote; delete d.broker2; TRIP.forEach(k => { delete d[k]; }); delete S.two[vno]; };
    const two = box.classList.contains('two');   // what the box shows now: two programs (From / To / Rate) or one
    if (act === 'cancel') clearDraft();
    else if (act === 'send') { await sendToCaller([vno]); return; }
    else if (act === 'p2') {   // two programs (From / To / Rate each) on / off
      S.two[vno] = !two;
      if (two) {   // back to one: the 1st trip stays as the program, the 2nd goes
        if (d.from1 != null) d.program = tripText(d.from1, d.to1, d.rate1);
        TRIP.forEach(k => { delete d[k]; }); d.broker2 = '';
      }
      if (document.activeElement && document.activeElement.blur) document.activeElement.blur();   // a box still being typed in would hold the redraw back
      renderAll();
      setTimeout(() => {
        const box2 = $('.pg[data-v="' + vno + '"]'), f1 = box2 && $('[data-f="from1"]', box2);
        const i = box2 && $('[data-f="' + (two ? 'program' : f1 && f1.value ? 'from2' : 'from1') + '"]', box2);
        if (i) i.focus();
      }, 30);
      return;
    }
    else if (act === 'give' || act === 'give-wa' || act === 'give-direct') {
      // two programs: one cell "1) KONSARI → VIZAG ₹1200 2) VIZAG → RAIPUR ₹900" (and the brokers the same way)
      let p1 = two ? tripText(d.from1, d.to1, d.rate1) : String(d.program || '').trim(), p2 = two ? tripText(d.from2, d.to2, d.rate2) : '';
      let b1 = String(d.broker || '').trim(), b2 = two ? String(d.broker2 || '').trim() : '';
      if (!p1 && p2) { p1 = p2; p2 = ''; b1 = b1 || b2; b2 = ''; }
      const program = twoJoin(p1, p2), broker = p2 && b2 ? twoJoin(b1, b2) : b1, note = String(d[r.nk] || '').trim();
      const direct = act === 'give-direct'; // the Director, straight to the caller
      if (!program && note && r.on && act !== 'give-wa') { // a remark on its own
        const body = { [r.nk]: note };
        if (direct) body.send = true;
        ok = await saveProgram(vno, body, direct ? 'Remark sent to ' + r.caller : r.to ? 'Remark sent to ' + r.to : 'Remark saved');
        if (ok) { delete d[r.nk]; if (!(p && p.program)) S.editing[vno] = false; }
      } else if (!program) { toast('Write the program first (where to go / load from)', true); const i = $('[data-f="from1"], [data-f="program"]', box); if (i) i.focus(); return; }
      else {
        // WhatsApp has to open right inside the tap (before any waiting), or the browser blocks the new tab
        const sendNow = act === 'give-wa' && S.user && S.byVno[vno];
        if (sendNow) window.open(waLink(S.byVno[vno], { program: program, broker: broker, note: r.nk === 'note' ? note : '' }), '_blank', 'noopener');
        const body = { program: program, broker: broker, [r.nk]: note };
        if (r.on && (isMid(S.user) || direct)) body.send = true; // the Manager's (or a Direct) program goes straight to the caller
        ok = await saveProgram(vno, body,
          direct ? 'Program sent straight to ' + r.caller + ' ✓'
          : r.on && r.to ? 'Program sent to ' + r.to + (isTop(S.user) ? ' — the caller gets it once the ' + FLOW.MID + ' sends it' : '')
            : sendNow ? 'Program saved — WhatsApp opened, press Send there' : act === 'give-wa' ? 'Program saved — now tap “Send program on WhatsApp”' : 'Program saved — now call the driver');
        if (ok) clearDraft();
      }
    } else if (act === 'remove') {
      if (!confirm('Remove the program of ' + vno + '?')) return;
      ok = await saveProgram(vno, { program: '', broker: '', note: '', dnote: '' }, 'Program removed');
      if (ok) clearDraft();
    } else if (act === 'del') {   // ✕ on the 1st / 2nd program
      const i = +btn.dataset.n - 1, label = (i ? '2nd' : '1st') + ' program';
      const saved = twoParts(p && p.program), sb = twoParts(p && p.broker), dash = x => (x === '—' ? '' : x);
      if (p && p.program && saved[i] && saved[i] !== '—') {   // a given program: deleted from the sheet, the other one stays
        if (!confirm('Delete the ' + label + ' of ' + vno + '?\n' + saved[i])) return;
        const program = saved.length > 1 ? dash(saved[1 - i]) : '';   // the one left becomes the only program
        // brokers: "1) a 2) b" when both had one, else just the 1st program's
        const broker = !program ? '' : sb.length > 1 ? dash(sb[1 - i]) : i ? dash(sb[0]) : '';
        ok = await saveProgram(vno, program ? { program: program, broker: broker } : { program: '', broker: '', note: '', dnote: '' },
          program ? (i ? '2nd' : '1st') + ' program deleted' : 'Program removed');
        if (ok) clearDraft();
      } else {   // only typed here, not given yet: its boxes are emptied
        ['from', 'to', 'rate'].forEach(k => { d[k + (i + 1)] = ''; });
        d[i ? 'broker2' : 'broker'] = '';
      }
    } else if (act === 'inform') {
      ok = await saveProgram(vno, { informed: btn.dataset.val }, btn.dataset.val === 'Yes' ? 'Marked: driver informed ✓' : 'Marked: driver not told yet');
    }
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
    renderAll();
  }

  /* =====================================================================
   *  Vehicle detail
   * ===================================================================== */
  function openDetail(vno) {
    if (!S.byVno[vno]) return;
    const wasOpen = !!S.detail;
    S.detail = vno;
    renderDetail();
    const ov = $('#sheetOverlay');
    ov.hidden = false;
    requestAnimationFrame(() => requestAnimationFrame(() => ov.classList.add('show')));
    setTimeout(() => ov.classList.add('show'), 60);
    if (!wasOpen) try { history.pushState({ vpt: 'sheet' }, ''); } catch (e) { /* ignore */ }
  }
  function closeDetail(fromPop) {
    if (!S.detail) return;
    if (S.editing[S.detail]) { delete S.editing[S.detail]; delete S.drafts[S.detail]; } // closed without saving
    S.detail = null;
    const ov = $('#sheetOverlay');
    ov.classList.remove('show');
    setTimeout(() => { if (!S.detail) ov.hidden = true; }, 200);
    if (!fromPop && history.state && history.state.vpt === 'sheet') history.back();
  }
  function renderDetail() {
    const v = S.byVno[S.detail];
    if (!v) { closeDetail(); return; }
    const c = CAT[v.cat], p = S.active[v.vno], d = doing(v);
    if (v.cat === 'loading') loadSince(v.vno);
    loadGps();   // where it really is, now
    const kv = [
      ['Caller', v.callerName], ['Call time', shortTime(v.callTime)], ['Follow-up', shortTime(v.followUp)],
      ['Status', v.status + (v.onTime ? ' · ' + v.onTime : '')], ['Loading date', v.cat === 'loading' ? LS_MARK : ''], ['From', v.from], ['To', v.to],
      ['Current location', v.cur], ['Item', v.item], ['Driver', v.driver], ['Driver ID', v.driverId], ['Phone', v.phone],
      ['Diesel', v.diesel], ['Route check', v.routeCheck], ['Remarks', v.remarks], ['Next program (sheet)', v.nextProgram],
      ['Sheet date', v.dateKey ? prettyDate(v.dateKey) : v.date]
    ].filter(x => String(x[1] || '').trim());
    const hist = S.programs.filter(x => x.vno === v.vno).sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)));
    $('#sheet').innerHTML =
      '<div class="sh-head">' + plate(v.vno, true) + '<span class="badge" style="--c:' + c.color + ';background:#fff">' + esc(c.label) + '</span>' + flagBadges(v) +
      '<button type="button" class="x" data-close aria-label="Close">' + ICO.x + '</button></div>' +
      '<div class="sh-body">' +
      '<div class="where-big" style="border-left:5px solid ' + c.color + '"><div class="lbl">Vehicle kaha hai · where is it now</div><div class="loc">' + esc(v.where || d.loc || '—') + '</div><div class="doing">' +
        esc(c.label + (v.from && v.to ? ' · ' + v.from + ' → ' + v.to : v.from ? ' · from ' + v.from : v.to ? ' · to ' + v.to : '') + (v.item ? ' · ' + v.item : '')) + '</div></div>' +
      '<div data-gps="' + esc(v.vno) + '">' + gpsHtml(v.vno) + '</div>' +
      (v.phoneDigits ? '<div class="quick"><a href="tel:+91' + v.phoneDigits + '" class="btn call-btn">' + ICO.phone + 'Call ' + esc((v.driver || 'driver').split(' ')[0]) + '</a>' +
        '<a href="' + esc(waLink(v)) + '" target="_blank" rel="noopener" class="btn wa-btn">' + ICO.wa + 'WhatsApp' + (p && p.program ? ' program' : '') + '</a></div>' : '') +
      '<div class="card"><h4>Program</h4>' + progEditor(v, true) + '</div>' + detailMsgsHtml(v) +
      '<div class="card"><h4>Calling Sheet</h4><dl class="kv">' + kv.map(x => '<dt>' + esc(x[0]) + '</dt>' +
        (x[1] === LS_MARK ? '<dd data-lsince="' + esc(v.vno) + '">' + loadSinceHtml(v.vno) + '</dd>' : '<dd>' + esc(x[1]) + '</dd>')).join('') + '</dl></div>' +
      (hist.length ? '<div class="card"><h4>Program history</h4><div class="hist">' + hist.map(x =>
        '<div class="hist-item">' + (x.program ? '<b>' + esc(x.program) + '</b>' : '<i>No program</i>') + (x.broker ? ' (' + esc(x.broker) + ')' : '') +
        (x.note ? ' · Remark: ' + esc(x.note) : '') +
        '<br>Given by ' + esc(x.givenBy || '—') + (x.givenAt ? ' · ' + esc(fmtStamp(x.givenAt)) : '') +
        (x.informed === 'Yes' ? ' · <b style="color:var(--green)">told by ' + esc(x.informedBy) + ' ' + esc(fmtStamp(x.informedAt)) + '</b>' : x.program ? ' · <b style="color:var(--amber)">driver not told</b>' : '') +
        '</div>').join('') + '</div></div>' : '') +
      '</div>';
  }

  /* ---- since when a Loading vehicle is loading: from the "store" tab of the calling history sheet (every call ever
   * recorded: Date, Call Time, Status …). Read for one vehicle when its details open (gviz, its last 90 days, ~5 KB,
   * again after 10 minutes): its calls by date and call time; the loading date = the first call of the run of
   * "Loading" calls it is in now (16 Nov Loading at NARASAPETMA, then ADDANKI, 17 Nov Loading → since 16 Nov) ---- */
  const LS_MARK = '\u0000loading-since';
  S.lsince = {};   // vno → { at, busy, date: 'YYYY-MM-DD' | '', err }
  async function loadSince(vno) {
    const st = CFG.STORE, c = S.lsince[vno] = S.lsince[vno] || { at: 0 };
    if (!st || !st.SHEET_ID || c.busy || Date.now() - c.at < 600000) return;
    c.busy = true;
    try {
      // the date and time as numbers (year, month 0-11, day, hour, minute): the same whatever they show in the sheet —
      // older rows show 12/19/2026 and 2:46:26 PM, rows from the website's Upload (Code.gs fleet-15) 19/12/2026 and 14:46:26
      const q = "select year(B), month(B), day(B), hour(E), minute(E), I where upper(C) = '" + vno.replace(/[^A-Z0-9]/gi, '').toUpperCase() + "' and B >= date '" + addDays(todayKey(), -90) + "'";
      const url = 'https://docs.google.com/spreadsheets/d/' + encodeURIComponent(st.SHEET_ID) + '/gviz/tq?tqx=out:csv&gid=' + encodeURIComponent(st.GID || '0') + '&tq=' + encodeURIComponent(q);
      // the browser asks Google itself; a computer whose network stops that (some office laptops) asks the Apps Script,
      // which asks Google the same question (Code.gs "store-4")
      let text;
      try {
        const r = await fetchWithTimeout(url, { cache: 'no-store' }, 15000);
        text = await r.text();
        if (!r.ok || /^\s*</.test(text)) throw new Error('not the store tab');
      } catch (e) {
        if (LOCAL) throw e;
        text = (await api('storeCalls', { vno: vno })).csv || '';
        if (!text) throw e;
      }
      const day = s => { const m = String(s).match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/) || String(s).match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
        return !m ? '' : m[1].length === 4 ? m[1] + '-' + pad(+m[2]) + '-' + pad(+m[3]) : m[3] + '-' + pad(+m[1]) + '-' + pad(+m[2]); };
      const mins = s => { const m = String(s).match(/(\d{1,2}):(\d{2})(?::\d{2})?\s*([AP]M)?/i); return !m ? 0 : (m[3] ? +m[1] % 12 + (/p/i.test(m[3]) ? 12 : 0) : +m[1]) * 60 + +m[2]; };   // 2:46 PM or 14:46
      const calls = parseCsv(text).slice(1).map(x => x.length >= 6
          ? { d: +x[0] > 1900 ? x[0] + '-' + pad(+x[1] + 1) + '-' + pad(+x[2]) : '', t: (+x[3] || 0) * 60 + (+x[4] || 0), s: up(x[5]) }   // gviz numbers
          : { d: day(x[0]), t: mins(x[1]), s: up(x[2]) })                                                                                 // the Apps Script's CSV
        .filter(x => x.d)
        .sort((a, b) => a.d.localeCompare(b.d) || a.t - b.t);
      let i = calls.length;
      while (i > 0 && /^LOADING( STARTED)?$/.test(calls[i - 1].s)) i--;   // "LOADING STARTED" is Loading too
      c.date = i < calls.length ? calls[i].d : '';   // the latest call not Loading (the store a call behind): no date
      c.err = '';
    } catch (e) { c.err = String((e && e.message) || e); }
    c.busy = false; c.at = Date.now();
    const el = $('#sheet [data-lsince="' + vno + '"]');
    if (el) el.innerHTML = loadSinceHtml(vno);   // just this line: a program being typed in the details stays as it is
  }
  function loadSinceHtml(vno) {
    const c = S.lsince[vno];
    if (!c || (c.busy && !c.date)) return '<span class="muted">checking the store…</span>';
    if (!c.date) return '<span class="muted">' + (c.err ? 'store tab could not be read' : 'not in the store yet') + '</span>';
    const n = Math.round((new Date(todayKey() + 'T12:00:00') - new Date(c.date + 'T12:00:00')) / 864e5);
    return '<b>' + esc(prettyDate(c.date) + ' ' + c.date.slice(0, 4)) + '</b> <span class="muted">· ' + (n <= 0 ? 'today' : n === 1 ? '1 day ago' : n + ' days ago') + '</span>';
  }
  /** who was told what about this vehicle (Director → Manager → caller), newest first */
  function detailMsgsHtml(v) {
    const vm = S.flow ? S.msgs.filter(m => m.vno === v.vno && (isBoss(S.user) || forMe(m) || fromMe(m))).sort(byNewest) : [];
    if (!vm.length) return '';
    return '<div class="card"><h4>Messages</h4><div class="hist">' + vm.map(m =>
      '<div class="hist-item"><b>' + esc(m.from) + ' → ' + esc(m.to) + '</b> · ' + esc(fmtStamp(m.at)) + '<br>' + esc(msgWhat(m)) +
      (m.kind === 'program' && m.dnote ? ' · 💬 ' + esc(FLOW.TOP) + ': ' + esc(m.dnote) : '') +
      (m.kind === 'program' && m.note ? ' · 💬 ' + (m.dnote ? esc(m.from) + ': ' : '') + esc(m.note) : '') + '<br>' +
      (isSeen(m) ? '<span class="m-ok">✓ Seen ' + esc(fmtStamp(seenAt(m))) + '</span>' : /^tmp-/.test(m.id) ? '<span class="m-wait">Sending…</span>' : '<span class="m-wait">Not seen yet</span>') +
      (forMe(m) && !isSeen(m) ? ' <button type="button" class="btn sm seen-btn" data-seen-id="' + esc(m.id) + '">' + ICO.check + 'Dekh liya</button>' : '') +
      '</div>').join('') + '</div></div>';
  }

  /* =====================================================================
   *  Who are you?
   * ===================================================================== */
  /* =====================================================================
   *  Pending calls — caller-wise, from the Dashboard tab of the Fleet sheet
   * ===================================================================== */
  const CALLS_MS = Math.max(20, Number(CFG.CALLS_REFRESH_SECONDS) || 60) * 1000;
  /** The big Fleet sheet is sometimes slow or briefly refuses: the last result is kept (shown at once on
   *  the next open) and a failed check is tried again after 5 s and 15 s instead of waiting a minute. */
  const K_CALLS = 'vpt_calls_cache_v1', K_CALLS_COLS = 'vpt_calls_cols_v1', K_CALLS_VIA = 'vpt_calls_via';
  function getCallsCsv(url, ms) {
    return fetchWithTimeout(url, { cache: 'no-store' }, ms)
      .then(r => r.text().then(text => ({ r: r, text: text })),
        e => { throw new Error(/too long/.test(e.message) ? 'too slow' : 'blocked'); })
      .then(({ r, text }) => {
        if (!r.ok) throw new Error('Google busy ' + r.status);
        if (/^\s*</.test(text)) throw new Error('not shared (Anyone with the link: Viewer)');
        return text;
      });
  }
  /** Three ways to read the Dashboard: the CSV export (exact column headings), gviz (the server the vehicles
   *  come from) and the Apps Script (Google reads it on its side). Some office networks / antivirus stop the
   *  browser from reading the Fleet sheet at all — then only the Apps Script gets through. The way that
   *  worked is tried first next time (the usual order is tried again an hour after a switch). */
  async function loadCalls(attempt) {
    if (!CFG.CALLS_SHEET_ID || S.callsLoading) return;
    S.callsLoading = true;
    if (!$('#callsOverlay').hidden) renderCalls();
    let failed = false;
    try {
      const base = 'https://docs.google.com/spreadsheets/d/' + encodeURIComponent(CFG.CALLS_SHEET_ID), gid = encodeURIComponent(CFG.CALLS_GID);
      const ways = {
        pub: () => getCallsCsv(CFG.CALLS_PUB_CSV, 12000).then(t => parseCalls(parseCsv(t))),   // the sheet's "Publish to web" CSV
        export: () => getCallsCsv(base + '/export?format=csv&gid=' + gid, 10000).then(t => parseCalls(parseCsv(t))),
        gviz: () => getCallsCsv(base + '/gviz/tq?tqx=out:csv&headers=0&gid=' + gid, 12000).then(t => parseCalls(parseCsv(t), true)),
        script: () => api('dashboard').then(res => parseCalls(res.grid || []))
      };
      const label = { pub: 'published', export: 'file', gviz: 'sheet', script: 'script' };
      const pref = store.get(K_CALLS_VIA, null);
      let order = (CFG.CALLS_PUB_CSV ? ['pub'] : []).concat(['export', 'gviz'], LOCAL ? [] : ['script']);
      const fresh = !!pref && order.includes(pref.way) && Date.now() - (pref.at || 0) < 3600000;
      if (fresh) order = [pref.way].concat(order.filter(w => w !== pref.way));
      let calls = null;
      const tried = [];
      for (const w of order) {
        try {
          calls = await ways[w]();
          if (!fresh || pref.way !== w) store.set(K_CALLS_VIA, { way: w, at: Date.now() });
          break;
        } catch (e) { tried.push(label[w] + ' ' + (e.message || 'failed')); }
      }
      if (!calls) throw new Error('The Dashboard sheet did not answer — trying again (' + tried.join(' · ') + ')');
      S.calls = calls; S.callsAt = Date.now(); S.callsError = '';
      store.set(K_CALLS, { at: S.callsAt, calls: S.calls });
    } catch (e) {
      S.callsError = e.message || 'Could not load the Dashboard';
      failed = true;
    } finally {
      S.callsLoading = false;
      renderCallsBtn();
      if (!$('#callsOverlay').hidden) renderCalls();
    }
    const n = attempt || 0;
    if (failed && n < 2) setTimeout(() => loadCalls(n + 1), n ? 15000 : 5000);
  }
  /** Morning calls until 3 PM, evening calls from 3 PM (same split as the sheet's printf tab) */
  const callSession = () => (new Date().getHours() < 15 ? 'morning' : 'evening');
  const sessionLeft = c => Math.max(0, (c.total || 0) - (callSession() === 'morning' ? c.morning : c.evening));
  /** caller → done / pending (table "CALLER-WISE") + vehicles / morning / evening (table "CALLING SHEET REPORT SUMMARY").
   *  gviz leaves the heading text of number columns empty, so then each table is found by its title and read from
   *  the columns the export last showed (kept in localStorage; the Dashboard's present layout as default). */
  const CALLS_COLS = { a: { 'calls done': 1, 'calls pending': 2 }, b: { 'total vehicle': 1, 'morning calls': 2, 'evening calls': 3 } };
  function parseCalls(grid, gviz) {
    const byName = {}, order = [];
    const num = s => { const n = parseFloat(String(s == null ? '' : s).replace(/[^0-9.\-]/g, '')); return isNaN(n) ? 0 : n; };
    const row = name => { if (!byName[name]) { byName[name] = { name: name, total: 0, done: 0, pending: 0, morning: 0, evening: 0 }; order.push(name); } return byName[name]; };
    const learnt = gviz ? store.get(K_CALLS_COLS, null) || CALLS_COLS : {};
    const table = (key, title, has) => {
      let h = grid.findIndex(r => normHead(r[0]) === 'caller' && has.every(x => r.map(normHead).includes(x))), col;
      if (h >= 0) {
        const head = grid[h].map(normHead);
        col = k => head.indexOf(k);
        learnt[key] = {}; has.concat(Object.keys(CALLS_COLS[key])).forEach(k => { learnt[key][k] = head.indexOf(k); });
      } else if (gviz) {
        const t = grid.findIndex((r, i) => normHead(r[0]) === title && grid[i + 1] && normHead(grid[i + 1][0]) === 'caller');
        if (t < 0) return null;
        h = t + 1;
        const at = learnt[key] || CALLS_COLS[key];
        col = k => (k in at ? at[k] : -1);
      } else return null;
      const rows = [];
      for (let i = h + 1; i < grid.length; i++) {
        const name = cleanCell(grid[i][0]);
        if (!name) break;
        rows.push(grid[i]);
        if (/^total$/i.test(name)) break;
      }
      return { col: col, rows: rows };
    };
    const a = table('a', 'caller wise', ['calls done', 'calls pending']);
    if (a) a.rows.forEach(r => { const c = row(cleanCell(r[0])); c.done = num(r[a.col('calls done')]); c.pending = num(r[a.col('calls pending')]); });
    const b = table('b', 'calling sheet report summary', ['morning calls', 'evening calls']);
    if (b) b.rows.forEach(r => { const c = row(cleanCell(r[0])); c.total = num(r[b.col('total vehicle')]); c.morning = num(r[b.col('morning calls')]); c.evening = num(r[b.col('evening calls')]); });
    if (!a && !b) throw new Error('Caller-wise calls not found in the Dashboard tab');
    if (!gviz && a && b) store.set(K_CALLS_COLS, learnt);
    const all = order.map(n => byName[n]);
    const total = all.find(c => /^total$/i.test(c.name)) || null;
    const callers = all.filter(c => !/^total$/i.test(c.name) && (c.total || c.done || c.pending || c.morning || c.evening)); // leave out inactive callers
    return { callers: callers, total: total };
  }
  /** calls still to make: the Dashboard's "Calls Pending", or this session's morning / evening calls not yet made */
  function pendingTotal() {
    if (!S.calls) return null;
    const dash = S.calls.total ? S.calls.total.pending : S.calls.callers.reduce((n, c) => n + c.pending, 0);
    const left = S.calls.callers.reduce((n, c) => n + sessionLeft(c), 0);
    return Math.max(dash, left);
  }
  function renderCallsBtn() {
    const b = $('#callsBtn');
    b.hidden = !CFG.CALLS_SHEET_ID;
    const n = pendingTotal();
    $('#callsCount').textContent = n == null ? '–' : n;
    b.classList.toggle('blink', !!n);   // blinks only while some call is pending
    b.classList.toggle('zero', n === 0);
    b.classList.toggle('nodata', n == null);
    b.title = n == null ? (S.callsError || 'Loading calls…') : n + ' call' + (n === 1 ? '' : 's') + ' pending — tap for caller-wise';
  }
  function renderCalls() {
    const body = $('#callsBody'), ses = callSession();
    $('#callsSub').textContent = (S.callsLoading ? 'Updating… · ' : '') +
      (S.callsAt ? 'From the Dashboard sheet · updated ' + clock(new Date(S.callsAt)) : 'Loading…') +
      ' · now: ' + (ses === 'morning' ? 'morning calls (till 3 PM)' : 'evening calls (from 3 PM)');
    if (!S.calls) { body.innerHTML = '<div class="empty">' + esc(S.callsError || 'Loading…') + '</div>'; return; }
    const cell = (v, cls) => '<td class="' + (cls || '') + '">' + v + '</td>';
    // this session's column: red + blinking while calls are left, e.g. "30 / 46"
    const sessCell = (c, which) => {
      const done = c[which], left = ses === which ? Math.max(0, (c.total || 0) - done) : 0;
      return cell(left ? '<span class="pend blink" title="' + left + ' call' + (left > 1 ? 's' : '') + ' pending">' + done + ' / ' + c.total + '</span>'
        : (ses === which && c.total ? '<span class="ok">' + done + ' ✓</span>' : String(done)));
    };
    const line = (c, isTotal) => {
      const pend = Math.max(c.pending, sessionLeft(c));
      return '<tr class="' + (isTotal ? 'tot' : '') + (c.name === S.user ? ' me' : '') + (pend ? ' has-pend' : '') + '">' +
        '<td class="nm">' + esc(c.name) + '</td>' + cell(c.total) + cell(c.done) +
        cell(c.pending ? '<span class="pend blink">' + c.pending + '</span>' : '<span class="ok">0 ✓</span>') +
        sessCell(c, 'morning') + sessCell(c, 'evening') + '</tr>';
    };
    body.innerHTML = '<div class="calls-wrap"><table class="calls-table"><thead><tr><th>Caller</th><th>Vehicles</th><th>Calls done</th><th>Pending</th>' +
      '<th class="' + (ses === 'morning' ? 'now' : '') + '">Morning</th><th class="' + (ses === 'evening' ? 'now' : '') + '">Evening</th></tr></thead><tbody>' +
      S.calls.callers.map(c => line(c)).join('') + '</tbody>' + (S.calls.total ? '<tfoot>' + line(S.calls.total, true) + '</tfoot>' : '') + '</table></div>' +
      (S.callsError ? '<p class="muted calls-err">' + esc(S.callsError) + (S.callsAt ? ' · showing the ' + clock(new Date(S.callsAt)) + ' figures' : '') + '</p>' : '');
  }
  function openCalls() {
    renderCalls();
    const ov = $('#callsOverlay');
    ov.hidden = false;
    requestAnimationFrame(() => requestAnimationFrame(() => ov.classList.add('show')));
    setTimeout(() => ov.classList.add('show'), 60);
    if (Date.now() - (S.callsAt || 0) > 20000) loadCalls();
  }
  function closeCalls() {
    const ov = $('#callsOverlay');
    ov.classList.remove('show');
    setTimeout(() => { ov.hidden = true; }, 180);
  }

  /* =====================================================================
   *  Inbox — Director → Manager → caller (rows of the Messages tab)
   * ===================================================================== */
  const BASE_TITLE = document.title;
  const forMe = m => !!S.user && sameName(m.to, S.user);
  const fromMe = m => !!S.user && sameName(m.from, S.user);
  const isSeen = m => !!(m.seenAt || S.seenLocal[m.id]);
  const seenAt = m => m.seenAt || (S.seenLocal[m.id] || {}).at || '';
  const byNewest = (a, b) => String(b.at || '').localeCompare(String(a.at || ''));
  const msgWhat = m => (m.kind === 'program' ? (m.cat === 'Unloading' ? 'Next load: ' : 'Program: ') + m.program : 'Remark: ' + (m.note || m.dnote));
  const callerOf = vno => { const v = S.byVno[vno]; return (v && v.caller) || ((S.active[vno] || {}).caller) || 'caller'; };
  const unseenForMe = () => S.msgs.filter(m => forMe(m) && !isSeen(m));
  /** vehicles whose (Director's) program is waiting for the Manager */
  const mgrVnos = () => Object.keys(S.active).filter(vno => S.active[vno].program && S.active[vno].stage === 'manager' && S.byVno[vno]);

  /** Takes the messages from the sheet; keeps ours that the sheet does not show yet. Returns true if anything changed. */
  function applyMessages(list) {
    if (!list || !S.flow) return false;
    const byId = {}, now = Date.now();
    list.forEach(m => { byId[m.id] = m; });
    const keep = S.msgs.filter(m => !byId[m.id] && (/^tmp-/.test(m.id) || now - (S.msgAddedAt[m.id] || 0) < 180000));
    const merged = list.concat(keep);
    let gone = false; // "seen" marks the sheet has confirmed need not be kept here any more
    Object.keys(S.seenLocal).forEach(id => { if ((byId[id] && byId[id].seenAt) || now - S.seenLocal[id].t > 86400000) { delete S.seenLocal[id]; gone = true; } });
    if (gone) store.set(K.seen, S.seenLocal);
    const sig = JSON.stringify(merged);
    if (sig === S.msgSig) return false;
    S.msgSig = sig; S.msgs = merged; S.msgVer = (S.msgVer || 0) + 1;
    store.set(K.msgCache, merged);
    const fresh = merged.filter(m => forMe(m) && !isSeen(m) && !S.msgKnown.has(m.id));
    merged.forEach(m => S.msgKnown.add(m.id));
    if (S.msgSeeded && fresh.length) announce(fresh);
    S.msgSeeded = true;
    renderInboxBtn();
    if (!$('#inboxOverlay').hidden) renderInbox();
    return true;
  }
  /** a new message for me: note on screen, buzz the phone, and a system alert while the app is in the background */
  function announce(list) {
    const m = list.sort(byNewest)[0];
    toast(list.length === 1 ? '📩 ' + m.from + ' · ' + m.vno + ' · ' + msgWhat(m) : '📩 ' + list.length + ' new messages for you — open Inbox');
    try { if (navigator.vibrate) navigator.vibrate([160, 80, 160]); } catch (e) { /* not on this phone */ }
    if (!document.hidden || !('Notification' in window) || Notification.permission !== 'granted') return;
    const title = list.length === 1 ? 'From ' + m.from + ' · ' + m.vno : list.length + ' new messages';
    const opts = { body: list.length === 1 ? msgWhat(m) : list.map(x => x.vno).join(', '), icon: 'icon-192.png', tag: 'vpt-inbox', renotify: true };
    const plain = () => { try { new Notification(title, opts); } catch (e) { /* phones need the service worker */ } };
    if (navigator.serviceWorker && navigator.serviceWorker.getRegistration) {
      navigator.serviceWorker.getRegistration().then(r => (r ? r.showNotification(title, opts) : plain())).catch(plain);
    } else plain();
  }
  function renderInboxBtn() {
    const b = $('#inboxBtn');
    const on = S.flow && !!S.user;
    b.hidden = !on;
    const n = on ? unseenForMe().length : 0;
    document.title = (n ? '(' + n + ') ' : '') + BASE_TITLE;
    if (!on) return;
    $('#inboxCount').textContent = n;
    b.classList.toggle('blink', n > 0);
    b.classList.toggle('none', n === 0);
    b.title = n ? n + ' new — tap to see' : 'Inbox — nothing new';
  }
  /** "sent to X · ✓ seen 10:42" under a program, for the Director and the Manager */
  function deliveryHtml(vno) {
    if (!S.flow || !isBoss(S.user)) return '';
    const m = S.msgs.filter(x => x.vno === vno).sort(byNewest)[0];
    if (!m) return '';
    return '<div class="pg-meta dlv">' + (fromMe(m) ? 'Sent' : esc(m.from) + ' sent') + ' to <b>' + esc(m.to) + '</b> · ' + esc(fmtStamp(m.at)) + ' · ' +
      (isSeen(m) ? '<span class="m-ok">✓ Seen ' + esc(fmtStamp(seenAt(m))) + '</span>' : '<span class="m-wait">not seen yet</span>') + '</div>';
  }
  /** remarks in a message: the Director's (passed on by the Manager) and the sender's own */
  function msgNotes(m) {
    return (m.dnote ? '<div class="m-note">💬 <b>' + esc(FLOW.TOP) + ':</b> ' + esc(m.dnote) + '</div>' : '') +
      (m.note ? '<div class="m-note">💬 ' + (m.dnote ? '<b>' + esc(m.from) + ':</b> ' : '') + esc(m.note) + '</div>' : '');
  }
  function msgCard(m, out, sendHere) {
    const v = S.byVno[m.vno], seen = isSeen(m);
    const what = m.kind === 'program'
      ? '<div class="m-body">📋 ' + (m.cat === 'Unloading' ? 'Next load' : 'Program') + ': <b>' + esc(m.program) + '</b>' + (m.broker ? ' <span class="muted">(' + esc(m.broker) + ')</span>' : '') + '</div>' : '';
    const status = out
      ? (seen ? '<span class="m-ok">✓ Seen ' + esc(fmtStamp(seenAt(m))) + '</span>' : /^tmp-/.test(m.id) ? '<span class="m-wait">Sending…</span>' : '<span class="m-wait">Not seen yet</span>')
      : (seen ? '<span class="m-ok">✓ Seen</span>' : '');
    return '<article class="msg' + (!out && !seen ? ' unseen' : '') + '">' +
      '<div class="m-top">' + plate(m.vno) + '<span class="m-who">' + (out ? 'To <b>' + esc(m.to) + '</b>' : 'From <b>' + esc(m.from) + '</b>') + '</span>' +
      '<span class="m-time">' + esc(fmtStamp(m.at)) + '</span></div>' +
      '<div class="m-where">' + esc([m.cat, m.loc, m.caller ? 'Caller: ' + m.caller : ''].filter(Boolean).join(' · ')) + '</div>' +
      what + msgNotes(m) +
      '<div class="m-act">' + status +
      (sendHere ? '<button type="button" class="btn primary sm" data-msgact="send" data-vno="' + esc(m.vno) + '">📨 Send to ' + esc(callerOf(m.vno)) + '</button>' : '') +
      (v ? '<button type="button" class="btn sm" data-msgact="open" data-vno="' + esc(m.vno) + '">Open</button>' : '') +
      (!out && !seen ? '<button type="button" class="btn sm seen-btn" data-msgact="seen" data-id="' + esc(m.id) + '">' + ICO.check + 'Dekh liya</button>' : '') +
      '</div></article>';
  }
  function renderInbox() {
    const mine = S.msgs.filter(forMe).sort(byNewest), sent = S.msgs.filter(fromMe).sort(byNewest);
    const unseen = mine.filter(m => !isSeen(m)).length;
    $('#inboxSeg').innerHTML =
      '<button type="button" data-itab="in" class="' + (S.inboxTab === 'in' ? 'on' : '') + '">For me <span class="n' + (unseen ? ' hot' : '') + '">' + unseen + '</span></button>' +
      '<button type="button" data-itab="out" class="' + (S.inboxTab === 'out' ? 'on' : '') + '">Sent by me <span class="n">' + sent.length + '</span></button>';
    const waiting = isMid(S.user) ? mgrVnos() : [];
    let tools = '';
    if (S.inboxTab === 'in' && waiting.length > 1) tools += '<button type="button" class="btn primary sm" data-msgact="sendall">📨 Send all ' + waiting.length + ' to the callers</button>';
    if (S.inboxTab === 'in' && unseen > 1) tools += '<button type="button" class="btn sm seen-btn" data-msgact="allseen">' + ICO.check + 'Dekh liya — all ' + unseen + '</button>';
    if ('Notification' in window && Notification.permission === 'default') tools += '<button type="button" class="btn link sm" data-msgact="alerts">🔔 Turn on alerts</button>';
    const list = S.inboxTab === 'in' ? mine : sent;
    const sendShown = new Set();
    $('#inboxBody').innerHTML = (tools ? '<div class="inbox-tools">' + tools + '</div>' : '') + (list.length
      ? list.map(m => {
        const here = S.inboxTab === 'in' && waiting.includes(m.vno) && !sendShown.has(m.vno);
        if (here) sendShown.add(m.vno);
        return msgCard(m, S.inboxTab === 'out', here);
      }).join('')
      : '<div class="empty"><b>' + (S.inboxTab === 'in' ? 'Nothing for you yet' : 'You have not sent anything yet') + '</b>' +
        (S.inboxTab === 'in' ? (isMid(S.user) ? 'Programs and remarks from the ' + esc(FLOW.TOP) + ' come here.' : isTop(S.user) ? 'Replies come here.' : 'Programs and remarks from the ' + esc(FLOW.MID) + ' come here.') : '') + '</div>');
  }
  function openInbox() {
    S.inboxTab = unseenForMe().length || S.inboxTab !== 'out' ? 'in' : 'out';
    renderInbox();
    const ov = $('#inboxOverlay');
    ov.hidden = false;
    requestAnimationFrame(() => requestAnimationFrame(() => ov.classList.add('show')));
    setTimeout(() => ov.classList.add('show'), 60);
    refreshPrograms();
  }
  function closeInbox() {
    const ov = $('#inboxOverlay');
    ov.classList.remove('show');
    setTimeout(() => { ov.hidden = true; }, 180);
  }
  /** "Dekh liya ✓" — shown as seen at once, written to the sheet in the background */
  function markSeen(ids) {
    ids = ids.filter(id => id && !/^tmp-/.test(id) && !S.seenLocal[id]);
    if (!ids.length) return;
    const at = nowStr();
    ids.forEach(id => { S.seenLocal[id] = { at: at, t: Date.now() }; });
    store.set(K.seen, S.seenLocal);
    S.outbox.push({ action: 'seen', ids: ids });
    store.set(K.outbox, S.outbox);
    flushOutbox();
    S.msgVer = (S.msgVer || 0) + 1;
    renderInboxBtn();
    if (!$('#inboxOverlay').hidden) renderInbox();
  }
  /** the Manager sends the Director's program(s) on to the caller(s) */
  async function sendToCaller(vnos) {
    vnos = vnos.filter(vno => S.active[vno] && S.active[vno].stage === 'manager');
    if (!vnos.length || !(await ensureUser())) return;
    for (const vno of vnos) await saveProgram(vno, { send: true }, false);
    markSeen(S.msgs.filter(m => forMe(m) && vnos.includes(m.vno) && !isSeen(m)).map(m => m.id));
    toast(vnos.length === 1 ? 'Sent to ' + callerOf(vnos[0]) + ' ✓' : vnos.length + ' programs sent to the callers ✓');
    renderAll();
    if (!$('#inboxOverlay').hidden) renderInbox();
  }
  async function onInboxClick(e) {
    if (e.target.id === 'inboxOverlay' || e.target.closest('[data-close-inbox]')) { closeInbox(); return; }
    const t = e.target.closest('[data-itab]');
    if (t) { S.inboxTab = t.dataset.itab; renderInbox(); return; }
    const a = e.target.closest('[data-msgact]');
    if (!a) return;
    const act = a.dataset.msgact, vno = a.dataset.vno;
    if (act === 'seen') markSeen([a.dataset.id]);
    else if (act === 'allseen') markSeen(unseenForMe().map(m => m.id));
    else if (act === 'open') { closeInbox(); openDetail(vno); }
    else if (act === 'send') await sendToCaller([vno]);
    else if (act === 'sendall') await sendToCaller(mgrVnos());
    else if (act === 'alerts') { try { await Notification.requestPermission(); } catch (er) { /* ignore */ } renderInbox(); }
  }

  /* =====================================================================
   *  Login with a PIN (checked by Code.gs; switched on as soon as the
   *  deployed script supports it — until then "Who are you?" is used)
   * ===================================================================== */
  const K_AUTH = { on: 'vpt_auth_on', token: 'vpt_token', admin: 'vpt_admin' };
  S.auth = { on: !LOCAL && !!store.get(K_AUTH.on, false), token: store.get(K_AUTH.token, ''), admin: !!store.get(K_AUTH.admin, false), users: [] };

  /** true when somebody is known to save as (logged in, or picked in "Who are you?") */
  async function ensureUser() {
    if (S.auth.on) { if (S.auth.token) return true; openLogin(); return false; }
    if (S.user) return true;
    return !!(await askWho());
  }
  function logoutLocal() {
    S.auth.token = ''; S.auth.admin = false;
    store.set(K_AUTH.token, ''); store.set(K_AUTH.admin, false);
    Object.assign(S.gps, { by: {}, at: 0, asked: 0, err: '' });   // the live places are for logged-in people only
  }
  function setLoggedIn(res) {
    S.auth.token = res.token; S.auth.admin = !!res.admin; S.gps.asked = 0;
    store.set(K_AUTH.token, res.token); store.set(K_AUTH.admin, !!res.admin);
    S.user = res.user; store.set(K.user, res.user);
    if (S.callers.includes(res.user)) { S.f.caller = res.user; store.set(K.caller, res.user); }
    else if (isBoss(res.user)) { S.f.caller = ''; store.set(K.caller, ''); } // Director / Manager start on all callers
  }
  /** at start: does the deployed script have login? is the saved login still valid? */
  async function checkAuth() {
    if (LOCAL) return;
    try {
      const ping = await api('ping');
      S.auth.on = !!ping.auth;
      store.set(K_AUTH.on, S.auth.on);
      if (!!ping.flow !== S.flow) { // Director → Manager → caller switched on (or off) by a new Code.gs
        S.flow = !!ping.flow; store.set(K.flow, S.flow);
        computeActive(); renderAll(); refreshPrograms();
      }
      if (!!ping.routes !== S.drawOk || !!ping.routePass !== S.drawPass) { // Route Finder can save (Code.gs "routes-5"), with the Director's password ("routes-6")
        S.drawOk = !!ping.routes; store.set('vpt_draw_ok', S.drawOk);
        S.drawPass = !!ping.routePass; store.set('vpt_draw_pass', S.drawPass);
        if (S.view === 'draw') renderDrawList();
      }
      S.gps.on = !!(ping.gps && ping.gps.on); store.set('vpt_gps_on', S.gps.on);   // Code.gs "fleet-21" and the office computer brings the places
      S.gps.n = (ping.gps && ping.gps.withPlace) || 0;
      S.gps.track = Number(ping.gps && ping.gps.track) || 0; store.set('vpt_gps_track', S.gps.track);   // Code.gs "fleet-22" keeps the ways (1), "fleet-23" gives a week of them at once (2)
      if (S.view === 'board') renderBoard();   // its "Live GPS" tab
      if (S.gps.on && gpsWanted()) loadGps();
      S.batchOk = !!ping.batch; store.set('vpt_batch_ok', S.batchOk);   // Code.gs "batch-1": many vehicles' programs in one call
      loadDrawn(true);
    } catch (e) { return; } // offline: keep what we knew
    if (!S.auth.on) { closeAuth(); return; }
    if (!S.auth.token) { openLogin(); return; }
    try {
      const me = await api('me', { token: S.auth.token });
      S.user = me.user; S.auth.admin = !!me.admin; store.set(K.user, me.user); store.set(K_AUTH.admin, S.auth.admin);
      renderUser();
      flushOutbox();
    } catch (e) {
      if (e.code === 'auth') { logoutLocal(); openLogin(); }
    }
  }

  function showAuth(html, locked) {
    const ov = $('#authOverlay');
    $('#authBox').innerHTML = html;
    ov.dataset.locked = locked ? '1' : '';
    if (ov.hidden) {
      ov.hidden = false;
      requestAnimationFrame(() => requestAnimationFrame(() => ov.classList.add('show')));
      setTimeout(() => ov.classList.add('show'), 60);
    }
    setTimeout(() => { const i = $('#authBox input'); if (i) i.focus(); }, 120);
  }
  function closeAuth() {
    const ov = $('#authOverlay');
    if (ov.hidden) return;
    ov.classList.remove('show');
    setTimeout(() => { ov.hidden = true; }, 180);
  }
  const authHead = (title, sub) => '<img src="logo.webp" alt="" class="modal-logo"><h2>' + esc(title) + '</h2>' + (sub ? '<p class="muted">' + esc(sub) + '</p>' : '');
  const authErr = '<p class="auth-err" id="authErr" role="alert"></p>';
  function setAuthErr(msg) { const e = $('#authErr'); if (e) e.textContent = msg || ''; }
  function setAuthBusy(on) { $$('#authBox button, #authBox input').forEach(x => { x.disabled = on; }); }

  /* ---- quick login: a phone that logged in before keeps that login (and a salted hash of the PIN),
   *  so the next login with the same PIN opens at once — Google confirms it in the background ---- */
  const accKey = n => String(n || '').trim().toLowerCase();
  const accounts = () => store.get(K.accounts, {}) || {};
  const hex = buf => Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('');
  async function pinHash(salt, name, pin) {
    if (!window.crypto || !crypto.subtle || !window.TextEncoder) return '';
    return hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(salt + '|' + accKey(name) + '|' + pin)));
  }
  async function remember(name, pin, token, admin) {
    try {
      const salt = hex(crypto.getRandomValues(new Uint8Array(12)));
      const h = await pinHash(salt, name, pin);
      if (!h) return;
      const all = accounts();
      all[accKey(name)] = { name: name, token: token, admin: !!admin, salt: salt, h: h, len: pin.length, at: Date.now() };
      store.set(K.accounts, all);
    } catch (e) { /* this browser cannot remember — normal login every time */ }
  }
  function forget(name) { const all = accounts(); delete all[accKey(name)]; store.set(K.accounts, all); }
  /** Google's script sleeps when nobody used it for a while: wake it while the person picks a name */
  function warmApi() { if (!LOCAL && Date.now() - (S.apiAt || 0) > 60000) api('ping').catch(() => {}); }

  async function openLogin(msg) {
    if (!S.auth.on) return openWho();
    warmApi();
    const names = S.auth.users.length ? S.auth.users : (CFG.EXTRA_USERS || ['Director']).concat(S.callers);
    const acc = accounts();
    const quick = Object.keys(acc).map(k => acc[k]).sort((a, b) => b.at - a.at);
    const role = n => (S.callers.includes(n) ? 'Caller' : 'Management');
    showAuth(authHead('Login', quick.length ? 'Tap your name' : 'Choose your name') +
      (msg ? '<p class="auth-err">' + esc(msg) + '</p>' : '') +
      (quick.length ? '<div class="who-list fast">' + quick.map(a => '<button type="button" data-login="' + esc(a.name) + '">' + esc(a.name) +
        '<small>⚡ Quick login · ' + role(a.name) + '</small></button>').join('') + '</div><p class="muted or-line">Someone else</p>' : '') +
      '<div class="who-list">' + names.filter(n => !acc[accKey(n)]).map(n => '<button type="button" data-login="' + esc(n) + '">' + esc(n) +
        '<small>' + role(n) + '</small></button>').join('') + '</div>', true);
    if (!S.auth.users.length) {
      try { S.auth.users = (await api('users')).users || []; } catch (e) { /* keep the local list */ }
      if (S.auth.users.length && !$('#authOverlay').hidden && $('#authBox [data-login]')) openLogin(msg);
    }
  }
  /** PIN pad (no phone keyboard popping up); a quick-login name logs in by itself at the last digit */
  function openPin(name, msg) {
    const a = accounts()[accKey(name)];
    S.pin = { name: name, digits: '', len: (a && a.len) || 0, busy: false };
    showAuth(authHead(name, a ? 'Enter your PIN' : 'Enter your PIN and tap ➜') +
      '<div class="pin-dots" id="pinDots" aria-live="polite"></div>' + authErr + '<p class="auth-note" id="authNote"></p>' +
      '<div class="pin-pad" id="pinPad">' + [1, 2, 3, 4, 5, 6, 7, 8, 9].map(k => '<button type="button" data-k="' + k + '">' + k + '</button>').join('') +
      '<button type="button" data-k="del" class="fn" aria-label="Delete">⌫</button><button type="button" data-k="0">0</button>' +
      '<button type="button" data-k="ok" class="go" aria-label="Login">➜</button></div>' +
      '<button type="button" class="btn link" data-auth="back">← Other name</button>', true);
    renderPinDots();
    if (msg) setAuthErr(msg);
  }
  function renderPinDots() {
    const box = $('#pinDots');
    if (!box || !S.pin) return;
    const n = Math.max(S.pin.len || 4, S.pin.digits.length);
    box.innerHTML = Array.from({ length: n }, (_, i) => '<i class="' + (i < S.pin.digits.length ? 'on' : '') + '"></i>').join('');
    box.classList.toggle('busy', S.pin.busy);
    $$('#pinPad button').forEach(b => { b.disabled = S.pin.busy; });
  }
  function pinKey(k) {
    if (!S.pin || S.pin.busy || !$('#pinPad')) return;
    if (k === 'ok') { if (S.pin.digits.length >= 4) doLogin(S.pin.name, S.pin.digits); else setAuthErr('The PIN has 4 or more digits'); return; }
    if (k === 'del') S.pin.digits = S.pin.digits.slice(0, -1);
    else if (/^\d$/.test(k) && S.pin.digits.length < 8) S.pin.digits += k;
    setAuthErr('');
    const box = $('#pinDots'); if (box) box.classList.remove('shake');
    renderPinDots();
    if (S.pin.len && S.pin.digits.length === S.pin.len) doLogin(S.pin.name, S.pin.digits);
  }
  function setAuthNote(t) { const e = $('#authNote'); if (e) e.textContent = t || ''; }
  async function doLogin(name, pin) {
    if (!pin) { setAuthErr('Enter your PIN'); return; }
    const a = accounts()[accKey(name)];
    if (a && a.token && (await pinHash(a.salt, name, pin)) === a.h) {
      finishLogin({ token: a.token, user: a.name, admin: a.admin }, false);
      a.at = Date.now(); const all = accounts(); all[accKey(name)] = a; store.set(K.accounts, all);
      api('me', { token: a.token })
        .then(me => { S.auth.admin = !!me.admin; store.set(K_AUTH.admin, S.auth.admin); })
        .catch(e => { if (e.code === 'auth') serverLogin(name, pin, true); }); // login ran out → renewed with the same PIN
      return;
    }
    await serverLogin(name, pin, false);
  }
  async function serverLogin(name, pin, quiet) {
    let slow = null;
    if (!quiet) {
      S.pin.busy = true; renderPinDots(); setAuthErr(''); setAuthNote('Checking PIN…');
      slow = setTimeout(() => setAuthNote('Checking PIN… Google is slow right now, please wait'), 4000);
    }
    try {
      const res = await api('login', { name: name, pin: pin });
      remember(res.user, pin, res.token, res.admin);
      if (quiet) setLoggedIn(res); else finishLogin(res, res.mustChange);
    } catch (e) {
      if (quiet) { // the PIN was changed on another phone → ask for the new one
        forget(name); logoutLocal(); S.user = ''; computeActive(); renderAll();
        openPin(name, 'Your PIN was changed — enter the new PIN');
        return;
      }
      S.pin.busy = false; S.pin.digits = ''; renderPinDots(); setAuthNote('');
      setAuthErr(e.message || 'Could not log in');
      const box = $('#pinDots'); if (box) { box.classList.remove('shake'); void box.offsetWidth; box.classList.add('shake'); }
    } finally { clearTimeout(slow); }
  }
  function finishLogin(res, mustChange) {
    setLoggedIn(res);
    if (mustChange) openSetPin(true);
    else { closeAuth(); toast('Welcome ' + res.user); }
    computeActive(); renderAll(); flushOutbox(); refreshPrograms();
  }
  function openSetPin(first) {
    showAuth(authHead(first ? 'Set your own PIN' : 'Change my PIN', first ? 'First login: choose a new PIN (4–8 digits) that only you know' : 'New PIN, 4–8 digits') +
      '<form class="pin-form" data-setpin="1">' +
      '<input type="password" inputmode="numeric" autocomplete="new-password" maxlength="8" id="newPin1" aria-label="New PIN" placeholder="New PIN">' +
      '<input type="password" inputmode="numeric" autocomplete="new-password" maxlength="8" id="newPin2" aria-label="New PIN again" placeholder="New PIN again">' +
      authErr + '<button type="submit" class="btn primary">Save PIN</button>' +
      (first ? '' : '<button type="button" class="btn link" data-auth="close">Cancel</button>') + '</form>', first);
  }
  async function doSetPin(name, p1, p2, after) {
    if (!/^\d{4,8}$/.test(p1)) { setAuthErr('PIN must be 4 to 8 digits'); return; }
    if (p2 != null && p1 !== p2) { setAuthErr('The two PINs are not the same'); return; }
    setAuthBusy(true); setAuthErr('');
    try {
      await api('setPin', Object.assign({ token: S.auth.token, pin: p1 }, name ? { name: name } : {}));
      if (!name || sameName(name, S.user)) remember(S.user, p1, S.auth.token, S.auth.admin); // quick login knows the new PIN
      else forget(name);
      toast(name ? 'PIN set for ' + name : 'Your new PIN is saved');
      if (after) after(); else closeAuth();
    } catch (e) {
      setAuthBusy(false);
      if (e.code === 'auth') { logoutLocal(); openLogin(); return; }
      setAuthErr(e.message || 'Could not save the PIN');
    }
  }
  function openUserMenu() {
    showAuth(authHead(S.user || 'Not logged in', S.auth.admin ? 'Director — can manage everybody\'s PIN' : 'Logged in on this phone') +
      '<div class="menu-list">' +
      '<button type="button" class="btn primary" data-auth="switch">Switch user <small>— next person logs in; you stay on quick login</small></button>' +
      '<button type="button" class="btn" data-auth="mypin">Change my PIN</button>' +
      (S.auth.admin ? '<button type="button" class="btn" data-auth="manage">Manage PINs</button>' : '') +
      '<button type="button" class="btn danger" data-auth="logout">Log out from this phone</button>' +
      '<button type="button" class="btn link" data-auth="close">Close</button></div>', false);
  }
  async function openManagePins() {
    showAuth(authHead('Manage PINs', 'Set a new PIN for anybody (4–8 digits)') + '<div class="pin-rows"><div class="skeleton"></div></div>' + authErr +
      '<button type="button" class="btn link" data-auth="close">Close</button>', false);
    let users = S.auth.users;
    try { users = S.auth.users = (await api('users')).users || users; } catch (e) { /* use what we have */ }
    const box = $('#authBox .pin-rows');
    if (!box) return;
    box.innerHTML = users.map(n => '<form class="pin-row" data-adminpin="' + esc(n) + '"><b>' + esc(n) + '</b>' +
      '<input type="password" inputmode="numeric" maxlength="8" aria-label="New PIN for ' + esc(n) + '" placeholder="New PIN">' +
      '<button type="submit" class="btn sm navy">Set</button></form>').join('');
  }
  /* ---- "⬆ Upload Data" (Print tab, the Director): the Fleet sheet's Calling Sheet as it is now, added under the rows of
   *  the "store" history sheet — the same as that sheet's own Upload button. The PIN is checked by Code.gs only (it is
   *  not in this file, not kept on the phone). The same data already there: Code.gs says so and asks "again?" ---- */
  const upWhen = at => { const m = /^(\d{4})-(\d\d)-(\d\d) (\d\d):(\d\d)/.exec(at || ''); if (!m) return at || '';
    const h = +m[4]; return m[3] + '/' + m[2] + ' ' + (h % 12 || 12) + ':' + m[5] + ' ' + (h < 12 ? 'AM' : 'PM'); };
  const upTabs = to => (to && to.length ? to : ['store']).map(t => '“' + t + '”').join(' + ');   // the tabs it goes to (Code.gs fleet-16: store + StoreN)
  const upLastText = (last, to) => (last ? 'Last upload from the website: ' + upWhen(last.at) + ' by ' + last.by + ' (' + last.rows + ' rows)' : 'No upload from the website yet.') +
    (to ? ' · Data jayega: ' + upTabs(to) : '');
  const upOld = e => /Unknown action/i.test((e && e.message) || '');   // Code.gs before fleet-14
  async function openUpload() {
    if (!(await ensureUser())) return;
    showAuth(authHead('Upload Data', 'Calling Sheet → the store sheets — the same as the sheet’s Upload button') +
      '<p class="up-last" id="upLast">Checking the last upload…</p>' +
      '<form class="pin-form up-form" data-upload="1"><input type="password" inputmode="numeric" autocomplete="off" maxlength="8" id="upPin" aria-label="Upload PIN" placeholder="PIN">' +
      '<button type="submit" class="btn primary" id="upGo">⬆ Upload</button></form>' +
      '<p class="up-note" id="upNote" hidden></p>' + authErr +
      '<button type="button" class="btn link" data-auth="close">Cancel</button>', false);
    try {
      const r = await api('uploadInfo', { token: S.auth.token });
      const el = $('#upLast'); if (el) el.textContent = upLastText(r.last, r.to);
    } catch (e) {
      const el = $('#upLast');
      if (e.code === 'auth') { logoutLocal(); openLogin(); return; }
      if (el) el.textContent = upOld(e) ? '⚠ Code.gs ka naya version (fleet-14) abhi deploy nahi hua — deploy karne ke baad ye button kaam karega.' : '';
    }
  }
  async function doUpload(again) {
    const pin = (($('#upPin') || {}).value || '').trim(), go = $('#upGo'), ov = $('#authOverlay');
    if (!/^\d{4,8}$/.test(pin)) { setAuthErr('Upload ka PIN daalein'); return; }
    setAuthErr(''); setAuthBusy(true); ov.dataset.locked = '1';   // no closing it by a tap outside while it uploads
    if (go) go.textContent = 'Uploading…';
    try {
      const r = await api('uploadCalls', { token: S.auth.token, pin: pin, again: !!again }, 150000);
      if (r.same) {   // nothing new since the last upload: ask before adding the same rows again
        setAuthBusy(false); ov.dataset.locked = '';
        const f = $('#authBox .up-form'), n = $('#upNote');
        if (f) f.dataset.again = '1';
        if (go) go.textContent = 'Haan, phir bhi upload karein';
        if (n) { n.hidden = false; n.textContent = 'Ye data (' + r.rows + ' rows) pehle hi ' + upTabs(r.to) + ' me hai — last upload ke baad Calling Sheet me kuch nahi badla. Phir bhi upload karna hai?'; }
        return;
      }
      ov.dataset.locked = '';
      closeAuth();
      toast('✓ Data upload ho gaya — ' + r.last.rows + ' rows ' + upTabs(r.last.to) + ' me (' + upWhen(r.last.at) + (r.last.secs ? ', ' + Math.round(r.last.secs) + ' sec' : '') + ')');
    } catch (e) {
      ov.dataset.locked = ''; setAuthBusy(false);
      if (go) go.textContent = again ? 'Haan, phir bhi upload karein' : '⬆ Upload';
      if (e.code === 'auth') { logoutLocal(); openLogin(); return; }
      setAuthErr(upOld(e) ? 'Code.gs ka naya version (fleet-14) abhi deploy nahi hua — deploy karke phir try karein.' : e.message);
      if (e.code === 'pin') { const i = $('#upPin'); if (i) { i.value = ''; i.focus(); } }
    }
  }
  function bindAuth() {
    const ov = $('#authOverlay');
    ov.addEventListener('click', e => {
      if (e.target === ov && !ov.dataset.locked) { closeAuth(); return; }
      const n = e.target.closest('[data-login]');
      if (n) { openPin(n.dataset.login); return; }
      const k = e.target.closest('[data-k]');
      if (k) { pinKey(k.dataset.k); return; }
      const a = e.target.closest('[data-auth]');
      if (!a) return;
      const act = a.dataset.auth;
      if (act === 'back') openLogin();
      else if (act === 'close') closeAuth();
      else if (act === 'mypin') openSetPin(false);
      else if (act === 'manage') openManagePins();
      else if (act === 'switch' || act === 'logout') {
        if (act === 'logout') { // forget this phone's login completely
          const t = S.auth.token;
          if (t) api('logout', { token: t }).catch(() => {});
          forget(S.user);
        }
        logoutLocal(); S.user = ''; store.set(K.user, '');
        computeActive(); renderAll(); openLogin();
      }
    });
    // PIN pad from a computer keyboard too
    document.addEventListener('keydown', e => {
      if ($('#authOverlay').hidden || !$('#pinPad')) return;
      if (/^\d$/.test(e.key)) pinKey(e.key);
      else if (e.key === 'Backspace') pinKey('del');
      else if (e.key === 'Enter') pinKey('ok');
      else return;
      e.preventDefault();
    });
    ov.addEventListener('submit', e => {
      e.preventDefault();
      const f = e.target;
      if (f.dataset.upload) doUpload(f.dataset.again === '1');
      else if (f.dataset.setpin) doSetPin('', $('#newPin1').value.trim(), $('#newPin2').value.trim());
      else if (f.dataset.adminpin) {
        const i = $('input', f);
        doSetPin(f.dataset.adminpin, i.value.trim(), null, () => { i.value = ''; setAuthBusy(false); setAuthErr(''); });
      }
    });
  }

  let whoResolve = null;
  function openWho() {
    const names = (CFG.EXTRA_USERS || ['Director']).concat(S.callers);
    $('#whoList').innerHTML = names.map(n => '<button type="button" data-who="' + esc(n) + '" class="' + (S.user === n ? 'on' : '') + '">' + esc(n) +
      '<small>' + (S.callers.includes(n) ? 'Caller' : 'Management') + '</small></button>').join('');
    $('#whoInput').value = names.includes(S.user) ? '' : S.user;
    const ov = $('#whoOverlay');
    ov.hidden = false;
    requestAnimationFrame(() => requestAnimationFrame(() => ov.classList.add('show')));
    setTimeout(() => ov.classList.add('show'), 60);
  }
  function closeWho(name) {
    const ov = $('#whoOverlay');
    ov.classList.remove('show');
    setTimeout(() => { ov.hidden = true; }, 180);
    if (name) {
      const first = !S.user;
      S.user = name; store.set(K.user, name);
      if (S.callers.includes(name) && (first || !S.f.caller)) { S.f.caller = name; store.set(K.caller, name); }
      toast('Hello ' + name);
      renderAll();
    }
    if (whoResolve) { const r = whoResolve; whoResolve = null; r(name || ''); }
  }
  function askWho() { return new Promise(res => { whoResolve = res; openWho(); }); }

  /* =====================================================================
   *  Print
   * ===================================================================== */
  const REPORTS = {
    // portrait: a caller's long lists fit an A4 at ~12px (landscape ~7–10px); Page → Landscape still gives the sheet's own
    caller: { name: 'Caller wise', cats: CATS.map(c => c.key), orient: 'portrait', cols: 1, perCaller: true, printf: true,
      hint: 'Same as the sheet’s “printf” tab — one page per caller (“All callers” = every caller on its own page).' },
    un: { name: 'U&N — Unloading & No Program', cats: ['unloading', 'noprog'], orient: 'portrait', cols: 1, withCaller: true,
      hint: 'For the Director: all callers together on one page. “Next Load” shows the programs given on this website (✓ = driver informed); blank rows are for writing.' },
    lr: { name: 'L&R — Loading & Running', cats: ['loading', 'running', 'empty'], orient: 'portrait', cols: 2,
      pages: [{ cats: ['loading'], title: 'L&R — Loading' }, { cats: ['running', 'empty'], title: 'L&R — Running & Empty Running' }],
      hint: 'Page 1: Loading · Page 2: Running + Empty Running — all callers (or the caller you choose), each on one page.' },
    rh: { name: 'R&H — Repair & Halted', cats: ['repair', 'halted', 'loadnd', 'emergency', 'other'], orient: 'portrait', cols: 2,
      hint: 'Repair, Halted / No Driver, Load / No Driver, Emergency and Others on one page.' },
    // 2Days: only the sheet's "2D R&H" / "2D U&N" / "2D L&R" tabs (all callers) — the website has no report of its own for it
    d2: { name: '2Days', cats: [], orient: 'portrait', cols: 1, sheetOnly: true,
      hint: 'Same as the sheet’s “2D R&H”, “2D U&N” and “2D L&R” tabs (read live from the sheet), one after the other — all callers.' },
    // Dhan Trips (v126): only the sheet's "DHAN TRIPS" tab — the DHAN MARKFED trips of all callers, one list
    dhan: { name: 'Dhan Trips', cats: [], orient: 'portrait', cols: 1, sheetOnly: true,
      hint: 'Same as the sheet’s “DHAN TRIPS” tab (read live from the sheet): Unloading, Loading, Running and Empty Running of the DHAN MARKFED trips — all callers. A Next Load the sheet leaves blank shows the program given on this website.' },
    // All (v127): every sheet tab above one after the other, always portrait — "All → Print" prints it with one click
    all: { name: 'All', cats: [], orient: 'portrait', cols: 1, sheetOnly: true, portrait: true,
      hint: 'U&N, L&R, R&H, 2Days and Dhan Trips one after the other, all callers, always portrait.' }
  };

  function placeKey(v) {
    switch (v.cat) {
      case 'loading': return v.from || v.cur;
      case 'unloading': return v.to || v.cur;
      case 'running': return (v.from || '?') + ' - ' + (v.to || '?');
      case 'empty': return v.cur || v.from;
      default: return v.cur;
    }
  }
  function progCell(v) {
    const p = S.active[v.vno];
    if (!p) return '';
    let s = '';
    if (p.program) {
      s += progLines(p.program) +   // two programs: 1) From → To ₹rate and 2) … on their own lines
        // (D) / ✓ kept with the last word (never alone on a line of their own)
        (/^director$/i.test(String(p.givenBy || '').trim()) ? '&nbsp;<b class="by-d" title="Given by the Director">(D)</b>' : '') +
        (p.informed === 'Yes' ? '&nbsp;<span class="ok">✓</span>' : '');
    }
    return s;
  }
  function blockHtml(cat, list, rep, caller) {
    const c = CAT[cat];
    const withCaller = rep.withCaller && !caller;
    const rows = list.slice().sort((a, b) => (placeKey(a) || '~').localeCompare(placeKey(b) || '~') || a.vno.localeCompare(b.vno));
    const counter = {};
    const placeN = v => { const k = placeKey(v) || ''; if (!k) return ''; counter[k] = (counter[k] || 0) + 1; return esc(k) + ' (' + counter[k] + ')'; };
    let head, cells;
    switch (cat) {
      case 'loading': head = ['From Location', 'To / Item']; cells = v => [placeN(v), esc(v.to) + (v.item ? (v.to ? ' · ' : '') + esc(v.item) : '')]; break;
      case 'unloading': head = ['To Location', 'Item', 'Next Load']; cells = v => [placeN(v), esc(v.item), progCell(v)]; break;
      case 'running': head = ['Route', 'Current Location']; cells = v => [placeN(v), esc(v.cur)]; break;
      case 'empty': head = ['Current Location', 'From Location']; cells = v => [placeN(v), esc(v.from)]; break;
      case 'noprog': head = ['Current Location', 'Next Load', 'Broker']; cells = v => { const p = S.active[v.vno]; return [placeN(v), progCell(v), twoLines(p ? p.broker : '')]; }; break;
      case 'repair': head = ['Location', 'Reason']; cells = v => [esc(v.cur), esc(v.remarks)]; break;
      case 'halted': head = ['Location']; cells = v => [placeN(v)]; break;
      case 'emergency': head = ['Location', 'Reason']; cells = v => [esc(v.cur), esc(v.remarks)]; break;
      case 'other': head = ['Location', 'Status']; cells = v => [esc(v.cur), esc(v.status)]; break;
      default: head = ['Location']; cells = v => [esc(v.cur)];
    }
    if (withCaller) head = head.concat(['Caller']);
    const data = rows.map(v => { const cs = cells(v); return withCaller ? cs.concat([esc(v.callerName)]) : cs; });
    // drop columns that are empty for every vehicle — except Next Load / Broker, kept blank for writing by hand
    const keep = head.map((t, j) => t === 'Next Load' || t === 'Broker' || data.some(cs => String(cs[j]).trim()));
    const body = rows.map((v, i) => '<tr><td class="sr">' + (i + 1) + '.</td><td class="vn">' + esc(v.vno) + '</td>' +
      data[i].map((x, j) => keep[j] ? '<td' + (head[j] === 'Next Load' ? ' class="prog" data-edit="' + esc(v.vno) + '"' : head[j] === 'Broker' ? ' data-edit="' + esc(v.vno) + '"' : '') + '>' + x + '</td>' : '').join('') + '</tr>').join('');
    return '<div class="pblock" style="--c:' + c.color + '"><div class="pb-title"><span>' + esc(c.label) + '</span><span class="n">' + rows.length + '</span></div><table>' +
      '<thead><tr><th>#</th><th>Vehicle</th>' + head.map((x, j) => keep[j] ? '<th>' + x + '</th>' : '').join('') + '</tr></thead><tbody>' + body + '</tbody></table></div>';
  }

  /** part (optional): { cats, title } — one page of a report that is split over several pages */
  function pageHtml(rep, vs, caller, orient, cols, pageNo, pages, part) {
    const now = new Date();
    const cats = part ? part.cats : rep.cats;
    const by = {};
    vs.forEach(v => { (by[v.cat] = by[v.cat] || []).push(v); });
    const blocks = cats.filter(k => (by[k] || []).length).map(k => blockHtml(k, by[k], rep, caller)).join('');
    const total = cats.reduce((n, k) => n + (by[k] || []).length, 0);
    const sum = cats.map(k => '<span class="' + ((by[k] || []).length ? '' : 'z') + '">' + esc(CAT[k].label) + ' <b>' + (by[k] || []).length + '</b></span>').join('');
    const title = rep.perCaller ? 'Caller: ' + (caller || 'All') : (part ? part.title : rep.name) + (caller ? ' · Caller: ' + caller : '');
    return '<div class="page ' + orient + '" data-maxfs="16" data-name="' + esc(part ? part.title : rep.name) + (caller ? ' ' + esc(caller) : '') + '"><div class="page-inner">' +
      '<div class="ph"><img src="logo.webp" alt=""><div class="t"><b>DAMAN GROUP</b><span>' + esc(title) + '</span></div>' +
      '<div class="r">DATE: ' + pad(now.getDate()) + '/' + pad(now.getMonth() + 1) + '/' + now.getFullYear() + ' | TIME: ' + clock(now) + ' | ' + partOfDay(now) +
      '<br><span class="tot">TOTAL ' + total + '</span>' + (rep.perCaller ? '' : ' &nbsp;' + esc(rep.name.split(' — ')[0])) + '</div></div>' +
      '<div class="psum">' + sum + '</div>' +
      '<div class="pbody" style="column-count:' + cols + '">' + (blocks || '<p>No vehicles.</p>') + '</div>' +
      '<div class="pfoot"><span>' + esc(COMPANY) + ' · Vehicle Position Tracker · Calling Sheet ' + esc(S.dataDate ? prettyDate(S.dataDate) : '') +
      (S.loadedAt ? ', loaded ' + clock(new Date(S.loadedAt)) : '') + '</span><span>' + (pages > 1 ? 'Page ' + pageNo + ' / ' + pages : '') + '</span></div>' +
      '</div></div>';
  }

  /** Roboto (the sheet's printf tab) and Carlito (its Calibri) for the sheet-style prints — loaded the first time Print is opened */
  function loadPrintFont() {
    if (S.printFont) return;
    S.printFont = true;
    const l = document.createElement('link');
    l.rel = 'stylesheet';
    l.crossOrigin = 'anonymous'; // lets JPG / PDF downloads copy the font
    l.href = 'https://fonts.googleapis.com/css2?family=Roboto:wght@400;700&family=Carlito:wght@400;700&display=swap';
    document.head.appendChild(l);
  }

  function renderPrint() {
    loadPrintFont();
    const P = S.print, PO = P.orient === 'fit' ? 'auto' : P.orient;   // "Fit to screen": the paper as Auto, only the preview fitted
    const rep = REPORTS[P.rep] || REPORTS.caller;
    $$('#repSeg button').forEach(b => b.classList.toggle('on', b.dataset.rep === P.rep));
    const names = S.callers.concat(S.vehicles.some(v => !v.caller && v.cat !== 'sold') ? ['Unassigned'] : []);
    if (P.caller && !names.includes(P.caller)) P.caller = '';
    $('#repCaller').innerHTML = '<option value="">' + (rep.perCaller ? 'All callers (one page each)' : 'All callers') + '</option>' +
      names.map(n => '<option value="' + esc(n) + '"' + (P.caller === n ? ' selected' : '') + '>' + esc(n) + '</option>').join('');
    $('#repCaller').disabled = !!rep.sheetOnly;   // 2Days / Dhan Trips: the sheet's tabs are for all callers
    if (rep.sheetOnly) $('#repCaller').value = '';
    $('#repOrient').value = rep.portrait ? 'portrait' : P.orient; $('#repOrient').disabled = !!rep.portrait; $('#repCols').value = P.cols;
    $('#repHint').textContent = rep.hint;
    renderPsel();
    const area = $('#printArea');
    if (rep.sheetOnly) { renderSheetOnly(area, PO); return; }
    if (!S.vehicles.length) { area.innerHTML = '<div class="empty"><b>No data yet</b>Waiting for the Calling Sheet…</div>'; return; }

    const all = S.vehicles.filter(v => v.cat !== 'sold');
    let sets;
    if (rep.perCaller) sets = (P.caller ? [P.caller] : names).map(n => ({ caller: n, vs: all.filter(v => v.callerName === n) })).filter(s => s.vs.length);
    else sets = [{ caller: P.caller, vs: P.caller ? all.filter(v => v.callerName === P.caller) : all }];
    if (!sets.length) { area.innerHTML = '<div class="empty"><b>No vehicles</b>Nothing to print for this caller.</div>'; return; }
    $('#repCols').disabled = !!rep.printf;
    // for all callers U&N / L&R / R&H are the sheet's own "T,U&N" / "T,L&R" / "R&H" tabs as they are
    // (the website's own report while the tab loads / if it cannot be read)
    tunStatus();
    const sp = tabRep();
    if (sp) {
      loadTun(sp);
      const t = tabOf(sp);
      if (t.grid) {
        const o = PO === 'auto' ? 'portrait' : PO;
        $('#repCols').disabled = true;
        $('#repHint').textContent = 'Same as the sheet’s “' + SHEET_PRINTS[sp].tab + '” tab (read live from the sheet).' +
          (sp === 'un' ? ' A Next Load / Broker the sheet leaves blank shows the program given on this website (✓ = driver informed) — tap it to give one.' : '');
        area.innerHTML = '<div class="pages"' + (sp === 'lr' ? ' data-same="1"' : '') + '>' + (sp === 'un' ? tunPageHtml(t.grid, o) : sheetPagesHtml(sp, t.grid, o)) + '</div>';   // L&R: every page in one text size
        const pe = $('.pages', area);
        pe._tun = sp === 'un' ? pe.innerHTML : null;   // U&N: laid out by tunPaginate (11px or more, more pages if need be)
        setPageSize(o);
        fitPages();
        return;
      }
    }
    // "Remove programs": every program shown in this print (U&N / Caller wise)
    const withProg = printedPrograms();
    $('#clearProgBtn').hidden = !withProg.length;
    $('#clearProgBtn span').textContent = 'Remove programs (' + withProg.length + ')';
    if (rep.printf) {
      loadRepairInfo();
      const o = PO === 'auto' ? rep.orient : PO;
      area.innerHTML = '<div class="pages">' + sets.map(s => printfPageHtml(s.vs, s.caller, o)).join('') + '</div>';
      setPageSize(o);
      fitPages();
      return;
    }
    if (rep.pages) { // e.g. L&R: page 1 Loading, page 2 Running + Empty Running
      const o = PO === 'auto' ? rep.orient : PO; // one paper orientation for the whole print
      const parts = rep.pages.map(pg => Object.assign({}, sets[0], { part: pg }));
      const lays = parts.map(s => chooseLayout(rep, [s], o));
      area.innerHTML = '<div class="pages">' + parts.map((s, i) => pageHtml(rep, s.vs, s.caller, o, lays[i].c, i + 1, parts.length, s.part)).join('') + '</div>';
      setPageSize(o);
      fitPages();
      return;
    }
    const lay = chooseLayout(rep, sets);
    area.innerHTML = '<div class="pages">' + sets.map((s, i) => pageHtml(rep, s.vs, s.caller, lay.o, lay.c, i + 1, sets.length)).join('') + '</div>';
    setPageSize(lay.o);
    fitPages();
    if (PO === 'auto' || P.cols === 'auto') {
      $('#repHint').textContent = rep.hint + ' Auto layout: ' + lay.o + ', ' + lay.c + ' column' + (lay.c > 1 ? 's' : '') + '.';
    }
  }

  /** 2Days: the sheet's "2D R&H", "2D U&N" and "2D L&R" tabs one after the other (Dhan Trips: its one tab), each drawn as its kind is on the
   *  website (R&H / U&N / L&R for all callers) — a part (.psec) per tab: its own text size, a new sheet of paper after
   *  it, its own worksheet in Excel. A tab not read yet / unreadable is left out (the line above says which). */
  function renderSheetOnly(area, PO) {
    const reps = tabReps();
    reps.forEach(r => loadTun(r));
    tunStatus();
    $('#repCols').disabled = true;
    $('#clearProgBtn').hidden = true;
    const o = PO === 'auto' || REPORTS[S.print.rep].portrait ? 'portrait' : PO;
    const secs = reps.filter(r => tabOf(r).grid).map(r => {
      const sp = SHEET_PRINTS[r], g = tabOf(r).grid, kind = sp.kind || r;   // (All: U&N / L&R / R&H are their own kind)
      return '<div class="psec" data-sec="' + r + '" data-title="' + esc(sp.tab) + '"' + (kind === 'lr' ? ' data-same="1"' : '') + '>' +
        (kind === 'un' ? tunPageHtml(g, o, sp.page, sp.opt) : sheetPagesHtml(r, g, o)) + '</div>';
    });
    if (!secs.length) {
      const bad = reps.some(r => (tabOf(r).errs || []).length);
      area.innerHTML = '<div class="empty"><b>' + (bad ? 'Could not read the sheet' : 'Reading the sheet…') + '</b>Its ' + reps.map(r => '“' + esc(SHEET_PRINTS[r].tab) + '”').join(', ') + ' tab' + (reps.length > 1 ? 's' : '') + '.</div>';
      return;
    }
    area.innerHTML = '<div class="pages">' + secs.join('') + '</div>';
    $$('.psec', area).forEach(sec => { sec._tun = (SHEET_PRINTS[sec.dataset.sec].kind || sec.dataset.sec) === 'un' ? sec.innerHTML : null; });   // laid out by tunPaginate
    setPageSize(o);
    fitPages();
  }

  /* ---------------- Caller wise = the sheet's "printf" tab ----------------
   * Left: LOADING, UNLOADING, REPAIR, EMERGENCY, OTHERS · Right: RUNNING (+WT.), EMPTY RUNNING, LOAD NO DRIVER,
   * HALTED NO DRIVER, NO PROGRAM — one empty row between blocks, empty blocks left out (as the tab's formulas build it).
   * Block name orange (Loading, Unloading, Others, the No Drivers) / yellow (Repair, Running, Empty Running,
   * No Program) / navy (Emergency) — the tab's conditional colours. */
  const PF_FILL = { orange: '#f39c12', yellow: '#fcc202', navy: '#1f395f' };
  function printfBlocks(vs) {
    const by = {};
    vs.forEach(v => { (by[v.cat] = by[v.cat] || []).push(v); });
    // Unloading sorted by "To (Item)" as the tab sorts it; the rest by their place
    const key = v => v.cat === 'unloading' && v.to ? v.to + (v.item ? ' (' + v.item + ')' : '') : placeKey(v);
    const list = k => (by[k] || []).slice().sort((a, b) => (key(a) || '~').localeCompare(key(b) || '~') || a.vno.localeCompare(b.vno));
    const L = [], R = [];
    const add = (side, label, fill, heads, rows, edit) => { if (rows.length) side.push({ label: label, fill: fill, heads: heads, rows: rows, edit: !!edit }); };
    // the 3rd column of Loading / Unloading: the vehicle's Remarks from the Calling Sheet (its column Y), as the tab does;
    // Unloading's 2nd column = From - To (Item), like the tab's "FROM - TO LOCATION (ITEM)"
    add(L, 'LOADING', 'orange', ['FROM LOCATION', 'Remark'], list('loading').map(v => [v.vno, esc(v.from), esc(v.remarks)]));
    add(L, 'UNLOADING', 'orange', ['FROM - TO LOCATION (ITEM)', 'Remark'], list('unloading').map(v => [v.vno, esc((v.from || '') + ' - ' + (v.to || '') + (v.item ? ' (' + v.item + ')' : '')), esc(v.remarks)]), true);
    add(L, 'REPAIR', 'yellow', ['LOCATION', 'REASON'], list('repair').map(v => {
      const r = S.repairInfo[v.vno] || {};
      const d = String(r.date || '').match(/^(\d{4})-(\d\d)-(\d\d)/);
      return [v.vno, esc(r.loc || v.cur), esc((r.reason || v.remarks) + (d ? ' [' + d[3] + '-' + MON[+d[2] - 1] + ']' : r.date ? ' [' + r.date + ']' : ''))];
    }));
    add(L, 'EMERGENCY', 'navy', ['LOCATION', ''], list('emergency').map(v => [v.vno, esc(v.cur), '']));
    add(L, 'OTHERS', 'orange', ['LOCATION', 'REMARKS / STATUS'], list('other').map(v => [v.vno, esc(v.cur), esc(v.status)]));
    add(R, 'RUNNING', 'yellow', ['ROUTE', 'CURRENT LOCATION'], list('running').map(v => [v.vno, esc((v.from || '') + ' - ' + (v.to || '')), esc(v.cur)]));
    add(R, 'EMPTY RUNNING', 'yellow', ['CURRENT LOCATION', 'FROM LOCATION'], list('empty').map(v => [v.vno, esc(v.cur), esc(v.from)]));
    add(R, 'LOAD NO DRIVER', 'orange', ['LOCATION', ''], list('loadnd').map(v => [v.vno, esc(v.cur), '']));
    add(R, 'HALTED NO DRIVER', 'orange', ['LOCATION', ''], list('halted').map(v => [v.vno, esc(v.cur), '']));
    add(R, 'NO PROGRAM', 'yellow', ['CURRENT LOCATION', ''], list('noprog').map(v => [v.vno, esc(v.cur), '']), true);
    return { L: L, R: R };
  }
  /** one side of the sheet as rows of 3 cells */
  function printfSide(blocks, none) {
    if (!blocks.length) return [{ cells: [esc(none), '', ''], none: true }];
    const rows = [];
    blocks.forEach((b, i) => {
      if (i) rows.push({ cells: ['', '', ''] });
      rows.push({ head: b.fill, cells: [esc(b.label) + '<br>' + b.rows.length, esc(b.heads[0]), esc(b.heads[1])] });
      b.rows.forEach(r => rows.push({ cells: [esc(r[0]), r[1], r[2]], edit: b.edit ? r[0] : '' }));
    });
    return rows;
  }
  function printfPageHtml(vs, caller, orient) {
    const now = new Date(), h = now.getHours();
    const dk = S.dataDate || todayKey();
    const time = pad(h % 12 || 12) + ':' + pad(now.getMinutes()) + ' ' + (h < 12 ? 'AM' : 'PM');
    const b = printfBlocks(vs);
    const left = printfSide(b.L, '-- No Active Loading/Unloading/Alerts --');
    const right = printfSide(b.R, '-- No Active Running / Transit --');
    const cell = (r, j) => {
      if (!r) return '<td></td>';
      if (r.head) return j === 0 ? '<td class="pf-cat" style="background:' + PF_FILL[r.head] + (r.head === 'navy' ? ';color:#fff' : '') + '">' + r.cells[0] + '</td>' : '<td class="pf-hd">' + r.cells[j] + '</td>';
      // a vehicle number stays on one line (fitOne makes the text smaller for that); Unloading / No Program: tap → its program
      if (j === 0 && r.cells[0] && !r.none) return '<td class="nw' + (r.edit ? ' pf-prog" data-edit="' + esc(r.edit) : '') + '"><span>' + r.cells[0] + '</span></td>';
      if (r.none) return j === 0 ? '<td class="pf-none" colspan="3">' + r.cells[0] + '</td>' : '';   // "-- No Active … --" across the side
      return '<td>' + r.cells[j] + '</td>';
    };
    let body = '';
    for (let i = 0; i < Math.max(left.length, right.length); i++) {
      const l = left[i], r = right[i];
      body += '<tr>' + [0, 1, 2].map(j => cell(l, j)).join('') + [0, 1, 2].map(j => cell(r, j)).join('') +
        (i === 0 ? '<td class="pf-hd">WT.</td>' : '<td></td>') + '</tr>';
    }
    return '<div class="page ' + orient + '" data-maxfs="18" data-name="' + esc(caller || 'All') + '"><div class="page-inner"><table class="pf">' +
      // the sheet's widths (10.5 / 17.9 / 19.2 / 10.9 / 20.9 / 13.9 / 6.7 %), vehicle numbers a little wider and the 2nd
      // column wider for Unloading's "From - To (Item)"
      '<colgroup><col style="width:12%"><col style="width:20%"><col style="width:16%"><col style="width:12%"><col style="width:18.6%"><col style="width:15%"><col style="width:6.4%"></colgroup>' +
      '<tr class="pf-top"><td colspan="3">CALLER: ' + esc(String(caller || 'ALL').toUpperCase()) + '</td>' +   // A1 alone is too narrow on portrait
      '<td colspan="4">DATE: ' + dk.slice(8, 10) + '/' + dk.slice(5, 7) + '/' + dk.slice(0, 4) + ' | TIME: ' + time + (h < 13 ? ' | MORNING' : h >= 15 ? ' | EVENING' : '') + '</td></tr>' +
      body + '</table></div></div>';
  }

  /** Repair date + reason come from the sheet's R&H tab (the Calling Sheet has no repair date). */
  async function loadRepairInfo() {
    if (S.repairLoading || Date.now() - S.repairAt < 180000 || !CFG.RH_GID) return;
    S.repairLoading = true;
    try {
      const url = 'https://docs.google.com/spreadsheets/d/' + encodeURIComponent(CFG.SHEET_ID) + '/export?format=csv&gid=' + encodeURIComponent(CFG.RH_GID);
      const r = await fetchWithTimeout(url, { cache: 'no-store' }, 30000);
      const text = await r.text();
      if (!r.ok || /^\s*</.test(text)) throw new Error('R&H not readable');
      const grid = parseCsv(text), info = {};
      const start = grid.findIndex(row => /^repair\s*\(/i.test(String(row[0] || '').trim()));
      for (let i = start + 1; start >= 0 && i < grid.length; i++) {
        const m = String(grid[i][0] || '').match(/^\d+\.\s*([A-Z0-9]+)/i);
        if (!m) break;
        info[m[1].toUpperCase()] = { date: cleanCell(grid[i][1]), loc: up(grid[i][2]), reason: cleanCell(grid[i][3]) };
      }
      const changed = JSON.stringify(info) !== JSON.stringify(S.repairInfo);
      S.repairInfo = info; S.repairAt = Date.now();
      if (changed && S.view === 'print' && REPORTS[S.print.rep] && REPORTS[S.print.rep].printf) renderPrint();
    } catch (e) {
      S.repairAt = Date.now() - 120000; // try again in a minute; meanwhile Calling Sheet remarks are used
    } finally {
      S.repairLoading = false;
    }
  }

  /* ---------------- for all callers U&N / L&R / R&H = the sheet's "T,U&N" / "T,L&R" / "R&H" tabs, as the sheet shows them ----------------
   * Read live (public CSV, again after a minute): the date line, then each block — its name + count in colour, its
   * headings in blue, its rows — in Calibri, bold headings, centred, black grid. On U&N a Next Load / Broker the sheet
   * leaves blank shows the program given on this website (✓ = driver informed); tap it to give / change one. */
  const SHEET_PRINTS = {
    un: { gid: () => CFG.TUN_GID, tab: 'T,U&N', own: 'U&N', test: /^\s*unloading\s*\(\d+\)/i },
    lr: { gid: () => CFG.TLR_GID, tab: 'T,L&R', own: 'L&R', test: /^\s*loading\s*\(\d+\)/i },
    rh: { gid: () => CFG.RH_GID, tab: 'R&H', own: 'R&H', test: /^\s*repair\s*\(\d+\)/i },
    // 2Days (v107): the sheet's 2D tabs, drawn as their own kind (R&H / U&N / L&R); a block may be missing there
    // (no vehicle in it), so only the date line is looked for
    d2rh: { gid: () => CFG.D2_RH_GID, tab: '2D R&H', own: '2D R&H', kind: 'rh', page: '2D R&H', test: /^\s*date\s*:/i },
    d2un: { gid: () => CFG.D2_UN_GID, tab: '2D U&N', own: '2D U&N', kind: 'un', page: '2D U&N', test: /^\s*date\s*:/i },
    d2lr: { gid: () => CFG.D2_LR_GID, tab: '2D L&R', own: '2D L&R', kind: 'lr', page: '2D L&R', test: /^\s*date\s*:/i },
    // Dhan Trips (v126): laid out like U&N in A–G (its Unloading has the 7 columns of U&N), Loading / Running / Empty
    // Running under it in A–D; its date line is blue. The sheet's column widths, a little changed so "DHAN MARKFED" and the places stay on one
    // line in a bigger text (with the sheet's own 49 rows came out at 11px, now 12.5px)
    dhan: { gid: () => CFG.DHAN_GID, tab: 'DHAN TRIPS', own: 'DHAN TRIPS', kind: 'un', page: 'Dhan Trips', test: /^\s*date\s*:/i,
      opt: { cls: 'dhan', four: true, w: [14, 23.6, 12.6, 18.2, 6.9, 17.2, 7.5] } }
  };
  const D2_TABS = ['d2rh', 'd2un', 'd2lr'];   // the 2Days print, in the sheet's order
  const ONLY_TABS = { d2: D2_TABS, dhan: ['dhan'], all: ['un', 'lr', 'rh'].concat(D2_TABS, ['dhan']) };   // the reports that are nothing but sheet tabs (sheetOnly)
  S.tabs = {};   // report → { grid, at, via, errs, busy } of its sheet tab
  // v126: a tab as last read on this device (up to 15 minutes ago) is shown at once while it is read again: while the
  // sheet is being worked on Google can take 10–25 s to give a tab
  const K_TABS = 'vpt_tabs_v1', TAB_KEEP = 15 * 60000;
  const tabKept = rep => { const k = (store.get(K_TABS, {}) || {})[rep]; return k && Array.isArray(k.g) && Date.now() - k.t < TAB_KEEP ? { grid: k.g, readAt: k.t, via: 'last time' } : {}; };
  const tabOf = rep => (S.tabs[rep] = S.tabs[rep] || Object.assign({ grid: null, at: 0, readAt: 0 }, tabKept(rep)));
  /** the report on the Print tab now when it comes from a sheet tab (all callers), else '' */
  const tabRep = () => (S.view === 'print' && !S.print.caller && SHEET_PRINTS[S.print.rep] && SHEET_PRINTS[S.print.rep].gid() ? S.print.rep : '');
  /** every sheet tab the Print tab shows now: one (U&N / L&R / R&H for all callers), the three 2D tabs (2Days), Dhan Trips, all of them (All), or none */
  const tabReps = () => (S.view !== 'print' ? [] : ONLY_TABS[S.print.rep] ? ONLY_TABS[S.print.rep].filter(r => SHEET_PRINTS[r].gid()) : tabRep() ? [tabRep()] : []);
  async function loadTun(rep) {
    const sp = SHEET_PRINTS[rep], t = tabOf(rep), gidv = sp && sp.gid();
    if (!gidv || t.busy || Date.now() - t.at < 60000) return;
    t.busy = true;
    tunStatus();
    // three ways to read the tab: the CSV file, gviz, and the Apps Script (Google reads it on its side) — some office
    // networks / antivirus / browser add-ons stop the browser reading the sheet itself
    const base = 'https://docs.google.com/spreadsheets/d/' + encodeURIComponent(CFG.SHEET_ID), gid = encodeURIComponent(gidv);
    const check = g => {
      while (g.length && g[g.length - 1].every(c => !String(c || '').trim())) g.pop();
      if (!g.some(row => sp.test.test(row[0] || ''))) throw new Error('not the ' + sp.own + ' layout');
      return g;
    };
    const csv = async url => {
      const r = await fetchWithTimeout(url, { cache: 'no-store' }, 35000), text = await r.text();
      if (!r.ok) throw new Error('HTTP ' + r.status);
      if (/^\s*</.test(text)) throw new Error('got a web page, not the tab');
      return check(parseCsv(text));
    };
    const ways = [['file', () => csv(base + '/export?format=csv&gid=' + gid)], ['gviz', () => csv(base + '/gviz/tq?tqx=out:csv&headers=0&gid=' + gid)]];
    if (!LOCAL) ways.push(['Apps Script', () => api('sheetTab', { gid: gidv }).then(r => check(r.grid || []))]);
    const errs = [];
    // the next way starts when one fails — or beside it when it has not answered in 8 s; the first good answer is taken
    const got = await new Promise(res => {
      let i = 0, open = ways.length, won = false;
      const next = () => {
        if (won || i >= ways.length) return;
        const [name, get] = ways[i++], tm = setTimeout(next, 8000);
        get().then(g => { clearTimeout(tm); if (!won) { won = true; res({ grid: g, via: name }); } },
          e => { clearTimeout(tm); errs.push(name + ': ' + String((e && e.message) || e).slice(0, 60)); if (!--open) res(null); else next(); });
      };
      next();
    });
    const grid = got && got.grid, via = got && got.via;
    t.busy = false;
    if (grid) {
      const changed = JSON.stringify(grid) !== JSON.stringify(t.grid);
      t.grid = grid; t.at = t.readAt = Date.now(); t.via = via; t.errs = [];
      store.set(K_TABS, Object.assign({}, store.get(K_TABS, {}), { [rep]: { g: grid, t: t.at } }));
      if (changed && tabReps().includes(rep)) renderPrint(); else tunStatus();
    } else {
      t.errs = errs; t.at = Date.now() - 30000;   // try again in half a minute
      if (tabReps().includes(rep)) renderPrint();
    }
  }
  /** the line over the print: read from the sheet's tab (and how), reading, or why it could not be read */
  function tunStatus() {
    const el = $('#tunStatus');
    if (!el) return;
    const reps = tabReps();
    el.hidden = !reps.length;
    if (!reps.length) return;
    const again = ' <button type="button" class="link" data-tun-again>Read again</button>', ver = ' <small>· site ' + APP_VER + '</small>';
    if (reps.length > 1) {   // 2Days: one line for its three tabs
      const ts = reps.map(tabOf), q = r => '“' + SHEET_PRINTS[r].tab + '”';
      const bad = reps.filter((r, i) => !ts[i].grid && ts[i].errs && ts[i].errs.length), wait = reps.filter((r, i) => !ts[i].grid && !bad.includes(r));
      const read = ts.filter(t => t.grid);
      el.className = 'tun-status' + (bad.length ? ' bad' : wait.length ? '' : ' ok');
      el.innerHTML = (bad.length ? '⚠ The sheet’s ' + esc(bad.map(q).join(', ')) + ' could not be read on this computer (' +
          esc(bad.map(r => tabOf(r).errs.join(' · ')).join(' · ')) + ')' + (read.length ? ' — the others are below.' : '.') + again
        : wait.length ? '⏳ Reading the sheet’s ' + esc(wait.map(q).join(', ')) + ' tab' + (wait.length > 1 ? 's' : '') + '…'
        : '✓ From the sheet’s ' + esc(reps.map(q).join(', ')) + ' tabs · read ' + clock(new Date(Math.min(...read.map(t => t.readAt)))) +
          ' (via ' + esc([...new Set(read.map(t => t.via || 'file'))].join(' / ')) + ')' + (ts.some(t => t.busy) ? ' · ⏳ reading again…' : again)) + ver;
      return;
    }
    const rep = reps[0], t = tabOf(rep), name = '“' + SHEET_PRINTS[rep].tab + '”';
    el.className = 'tun-status' + (t.grid ? ' ok' : t.errs && t.errs.length ? ' bad' : '');
    el.innerHTML = t.busy && !t.grid ? '⏳ Reading the sheet’s ' + esc(name) + ' tab…' + ver
      : t.grid ? '✓ From the sheet’s ' + esc(name) + ' tab · read ' + clock(new Date(t.readAt)) + ' (via ' + esc(t.via || 'file') + ')' + (t.busy ? ' · ⏳ reading again…' : (t.errs && t.errs.length ? ' · ⚠ could not be read again just now' : '') + again) + ver
      : t.errs && t.errs.length ? '⚠ The sheet’s ' + esc(name) + ' tab could not be read on this computer (' + esc(t.errs.join(' · ')) + ')' + (ONLY_TABS[rep] ? '.' : ' — below is the website’s own ' + esc(SHEET_PRINTS[rep].own) + '.') + again + ver
      : '⏳ Reading the sheet’s ' + esc(name) + ' tab…' + ver;
  }
  /** "T,L&R" / "R&H" as the sheet shows them: its pages (side by side in the sheet: T,L&R = Loading in A–F, Running +
   *  Empty Running in H–O), its column widths, a block's name coloured (Repair yellow, Emergency navy, the others orange)
   *  with its headings in blue (the first row: every column set, as in the sheet), and a black grid */
  const SHEET_LAYOUT = {
    lr: [{ from: 0, w: [22.6, 31.4, 18.9, 22.6, 31.4, 18.9], sets: [[0, 2], [3, 5]], name: 'Loading' },
      // H–O: Running · Route · Current Location · Loading Date, twice (sheet 22.6 / 43.9 / 25.1 / 18.9 — the vehicle
      // number a little wider so "52. CG08AU0411" fits on one line at a readable size)
      { from: 7, w: [24, 43, 24.6, 18.9, 24, 43, 24.6, 18.9], sets: [[0, 3], [4, 7]], name: 'Running' }],
    rh: [{ from: 0, w: [29.4, 17.4, 32.2, 38.6, 2.6, 26.5, 23.4], sets: [[0, 3], [5, 6]], name: '' }]
  };
  /** since Dec 2026 the sheet's Loading (A–D) is one set of 4: Loading · From Location · Duration · Remark
   *  (sheet 180 / 250 / 150 / 173 px; Duration is short, Remark long) — seen by "Remark" in D2 */
  function sheetLayout(rep, grid) {
    const L = SHEET_LAYOUT[rep];
    if (rep !== 'lr' || !/^remark/i.test(String((grid[1] || [])[3] || '').trim())) return L;
    return [Object.assign({}, L[0], { w: [24, 30, 15, 31], sets: [[0, 3]] })].concat(L.slice(1));
  }
  /** L&R for all callers: Loading (A–D) and Running + Empty Running (H–O: the sheet's two column sets, the second one
   *  under the first) each as ONE list of 4 wide columns, LR_PER_PAGE vehicles a page at most — Loading 51 on goes on a
   *  page of its own under its name and headings again — so the text is big; every L&R page in one size (fitPages) */
  const LR_PER_PAGE = 50;
  /** 2D L&R: Loading and Running one under the other in A–D (Loading · From Location · Duration · Remark /
   *  Running · Route · Current Location · Loading Date(Days)) */
  const D2_LR_W = [21, 36, 20, 23];
  /** opt (2Days): { layout, w, page } instead of the T,L&R tab's own layout, widths and page names */
  function lrPagesHtml(grid, orient, opt) {
    opt = opt || {};
    const isHead = x => /\(\d+\+?\)\s*$/.test(x) && !/^\d+\./.test(x);
    const headCls = x => (/^repair/i.test(x) ? 'tun-rep' : /^emergency/i.test(x) ? 'tun-emg' : 'tun-cat');
    const isVeh = x => /^\d+\.\s*\S/.test(x), filled = r => r.some(Boolean);
    const name = x => x.replace(/\s*\(\d+\+?\)\s*$/, '').toUpperCase();
    // the flowed list's widths: Loading · From Location · Duration · Remark / Running · Route · Current Location · Loading Date (Days)
    const W = { Loading: [24, 30, 15, 31], Running: [22, 37, 21, 20] };
    const out = [];
    (opt.layout || sheetLayout('lr', grid)).forEach(pg => {
      const k = pg.sets[0][1] - pg.sets[0][0] + 1;
      const cell = (r, i) => String((grid[r] || [])[pg.from + i] == null ? '' : grid[r][pg.from + i]).trim();
      let rows = [];
      pg.sets.forEach(([a], si) => {   // the sets one under the other; the 2nd set's "Running (51+)" (same block) left out
        const set = [];
        for (let r = 1; r < grid.length; r++) set.push(Array.from({ length: k }, (_, i) => cell(r, a + i)));
        while (set.length && !filled(set[set.length - 1])) set.pop();
        if (si) {
          while (set.length && !filled(set[0])) set.shift();
          const open = rows.slice().reverse().find(r => isHead(r[0]));
          if (set.length && open && isHead(set[0][0]) && name(set[0][0]) === name(open[0])) set.shift();
          else if (set.length && rows.length) rows.push(Array(k).fill(''));   // a new block: one empty row before it
        }
        rows = rows.concat(set);
      });
      // pages of LR_PER_PAGE vehicles at most; a page that goes on with a block starts with its name + headings again
      const pages = [];
      let cur = [], n = 0, head = null;
      const close = () => { while (cur.length && !filled(cur[cur.length - 1])) cur.pop(); if (cur.length) pages.push(cur); cur = []; n = 0; };
      rows.forEach(r => {
        if (isHead(r[0])) { head = r; if (n >= LR_PER_PAGE) close(); }
        else if (isVeh(r[0]) && n >= LR_PER_PAGE) { close(); if (head) cur.push(head); }
        if (!cur.length && !filled(r)) return;   // no empty row at the top of a page
        cur.push(r);
        if (isVeh(r[0])) n++;
      });
      close();
      const w = opt.w || (W[pg.name] && W[pg.name].length === k ? W[pg.name] : pg.w.slice(0, k)), sum = w.reduce((a, b) => a + b, 0);
      pages.forEach((list, pi) => {
        const body = list.map(r => '<tr>' + r.map((x, i) => {
          if (isHead(r[0])) return '<td class="' + (i ? 'tun-hd' : headCls(x)) + '">' + esc(x) + '</td>';
          // a vehicle number ("52. CG08AU0411") and a date stay on one line (fitOne makes the text smaller for that)
          return /^\d+\.\s*\S+$|^\d{1,2}\/\d{1,2}\/\d{2,4}$/.test(x) ? '<td class="nw"><span>' + esc(x) + '</span></td>' : '<td>' + esc(x) + '</td>';
        }).join('') + '</tr>').join('');
        out.push('<div class="page ' + orient + '" data-maxfs="19" data-top="19" data-name="' + esc((opt.page || 'L&R All callers ' + pg.name) + (pages.length > 1 ? ' (' + (pi + 1) + ')' : '')) + '">' +
          '<div class="page-inner"><table class="tun lr"><colgroup>' + w.map(x => '<col style="width:' + (x / sum * 100).toFixed(2) + '%">').join('') + '</colgroup>' +
          '<tr class="tun-top"><td colspan="' + k + '">' + esc(cell(0, 0) || String((grid[0] || [])[0] || '').trim()) + '</td></tr>' + body + '</table></div></div>');
      });
    });
    return out.join('');
  }
  function sheetPagesHtml(rep, grid, orient) {
    const sp = SHEET_PRINTS[rep] || {}, kind = sp.kind || rep;   // 2D R&H / 2D L&R: drawn as R&H / L&R
    if (rep === 'lr') return lrPagesHtml(grid, orient);
    if (kind === 'lr') return lrPagesHtml(grid, orient, { layout: [{ from: 0, w: D2_LR_W, sets: [[0, 3]], name: '' }], w: D2_LR_W, page: sp.page });
    const isHead = x => /\(\d+\+?\)\s*$/.test(x) && !/^\d+\./.test(x);
    const headCls = x => (/^repair/i.test(x) ? 'tun-rep' : /^emergency/i.test(x) ? 'tun-emg' : 'tun-cat');
    // 2D R&H with nothing on its right side (E–G, Halted / No Driver …): only A–D, as that tab shows — the first
    // column wide (the sheet's is too), so "Vehicle Under Repair at Office (7)" stays on one line
    const right = grid.slice(1).some(r => [4, 5, 6].some(i => String(r[i] == null ? '' : r[i]).trim()));
    const layout = kind === 'rh' && rep !== 'rh' && !right ? [{ from: 0, w: [36, 16, 20, 28], sets: [[0, 3]], name: '' }] : sheetLayout(kind, grid);
    return layout.map(pg => {
      const n = pg.w.length, sum = pg.w.reduce((a, b) => a + b, 0);
      const cell = (r, i) => String((grid[r] || [])[pg.from + i] == null ? '' : grid[r][pg.from + i]).trim();
      let last = grid.length - 1;   // this page's last row with something in it
      while (last > 0 && !pg.w.some((_, i) => cell(last, i))) last--;
      const rows = [];
      for (let r = 0; r <= last; r++) {
        if (r === 0) { rows.push('<tr class="tun-top"><td colspan="' + n + '">' + esc(cell(0, 0)) + '</td></tr>'); continue; }
        const cls = Array(n).fill(''), span = Array(n).fill(1);
        pg.sets.forEach(([a, b]) => {
          const h = cell(r, a);
          // R&H: "Vehicle Under Repair at Office" — a title across its set (yellow, as in the sheet), then its
          // headings "Vehicle Number · Date · Location · Reason" in blue
          if (h && !isHead(h) && !/^\d+\.|^[A-Z]{2}\d/i.test(h) && /^vehicle\s*(number|no)\b/i.test(cell(r + 1, a)) &&
              Array.from({ length: b - a }, (_, i) => cell(r, a + 1 + i)).every(x => !x)) {
            cls[a] = 'tun-rep tun-title'; span[a] = b - a + 1;
            for (let i = a + 1; i <= b; i++) span[i] = 0;
            return;
          }
          // 2D R&H: "Vehicle Under Repair at Office (7)" (with its count) — bright yellow in its own cell, the rest of
          // the row plain, as that tab shows it; its headings follow in blue
          if (isHead(h) && /^vehicle\s*(number|no)\b/i.test(cell(r + 1, a)) && Array.from({ length: b - a }, (_, i) => cell(r, a + 1 + i)).every(x => !x)) {
            cls[a] = 'tun-ofc';
            return;
          }
          if (/^vehicle\s*(number|no)\b/i.test(h) && r > 1) { for (let i = a; i <= b; i++) cls[i] = 'tun-hd'; return; }
          if (!isHead(h) && r !== 1) return;
          cls[a] = isHead(h) ? headCls(h) : 'tun-cat';
          for (let i = a + 1; i <= b; i++) cls[i] = 'tun-hd';
        });
        // a vehicle number ("52. CG08AU0411" / "CG08AK4411") and a date stay on one line (fitOne makes the text smaller for that)
        cls.forEach((c, i) => { if (!c && /^\d+\.\s*\S+$|^[A-Z]{2}\d{1,2}[A-Z]{0,3}\d{3,4}$|^\d{1,2}\/\d{1,2}\/\d{2,4}$/.test(cell(r, i))) cls[i] = 'nw'; });
        rows.push('<tr>' + cls.map((c, i) => !span[i] ? '' : '<td' + (span[i] > 1 ? ' colspan="' + span[i] + '"' : '') + (c ? ' class="' + c + '"' : '') + '>' +
          (c === 'nw' ? '<span>' + esc(cell(r, i)) + '</span>' : esc(cell(r, i)).replace(/\n/g, '<br>')) + '</td>').join('') + '</tr>');
      }
      return '<div class="page ' + orient + '" data-maxfs="17" data-name="' + esc((sp.page || sp.own + ' All callers') + (pg.name ? ' ' + pg.name : '')) + '"><div class="page-inner"><table class="tun"><colgroup>' +
        pg.w.map(w => '<col style="width:' + (w / sum * 100).toFixed(2) + '%">').join('') + '</colgroup>' + rows.join('') + '</table></div></div>';
    }).join('');
  }
  /** the sheet puts what does not fit — vehicle 56 on, and the blocks after it — in a second column set (H–N);
   *  the print goes on below instead, one list: the right set's rows follow the left set's, its repeated block name
   *  ("Unloading (56)" again) left out, so the numbers simply run on 55, 56, … A set's width is found in the sheet
   *  (the first column after the 4th with a vehicle or a block name in it): it was 6 columns, now 7 with Remark */
  function tunFlow(grid) {
    const isVeh = x => /^\d+\.\s*[A-Z]{2}\d/i.test(x), isName = x => /\(\d+\+?\)\s*$/.test(x) && !/^\d+\./.test(x);
    const most = Math.max(0, ...grid.map(r => r.length));
    let W = 0;
    for (let i = 4; i < most && !W; i++) if (grid.slice(1).some(r => { const x = String(r[i] == null ? '' : r[i]).trim(); return isVeh(x) || isName(x); })) W = i;
    if (!W) return grid;   // no second set
    const filled = r => r.some(Boolean);
    const cut = (r, a) => Array.from({ length: W }, (_, i) => String(r[a + i] == null ? '' : r[a + i]).trim());
    const left = grid.slice(1).map(r => cut(r, 0)), right = grid.slice(1).map(r => cut(r, W));
    if (!right.some(filled)) return grid;
    [left, right].forEach(rows => { while (rows.length && !filled(rows[rows.length - 1])) rows.pop(); });
    while (right.length && !filled(right[0])) right.shift();
    const isHead = x => /\(\d+\+?\)\s*$/.test(x) && !/^\d+\./.test(x), name = x => x.replace(/\s*\(\d+\+?\)\s*$/, '').toUpperCase();
    const open = left.slice().reverse().find(r => isHead(r[0]));   // the block the left set ends in
    if (right.length && open && isHead(right[0][0]) && name(right[0][0]) === name(open[0])) right.shift();
    return [grid[0]].concat(left, right);
  }
  /** U&N for all callers: one page — or, with more than 50 Unloading, two: page 1 Unloading 1–50, page 2 the rest
   *  of Unloading (its block name and headings again) and No Program under it, each page in a readable size */
  function tunPageHtml(grid, orient, page, opt) {   // opt: Dhan Trips (see SHEET_PRINTS)
    page = page || 'U&N All callers';   // the pages' name (2Days: "2D U&N")
    if (!opt) grid = tunFlow(grid);   // (Dhan Trips has no second column set)
    const isHead = r => /\(\d+\)\s*$/.test(String(r[0] || '').trim()) && !/^(\d+\.|date\s*:)/i.test(String(r[0] || '').trim());   // not the date line "… | DHAN MARKFED (41)"
    const h = grid.findIndex(isHead);   // the first block: Unloading
    if (h > 0) {
      let n = 0, cut = -1;
      for (let i = h + 1; i < grid.length && !isHead(grid[i]); i++) {
        if (/^\d+\./.test(String(grid[i][0] || '').trim()) && ++n === 51) { cut = i; break; }
      }
      if (cut > 0) return tunOnePage(grid.slice(0, cut), orient, page, opt) + tunOnePage([grid[0], grid[h]].concat(grid.slice(cut)), orient, page + ' (2)', opt);
    }
    return tunOnePage(grid, orient, page, opt);
  }
  /** U&N for all callers in a readable size: never under 11px — what does not fit goes on to the next page (the date
   *  line and the block's headings again) — and every page in ONE size, the biggest (up to 15px) for that many pages
   *  with no word cut (a place name wider than its column makes the text smaller, not BHATAPAR-A) */
  const TUN_LOW = 11;
  function tunPaginate(pagesEl) {
    if (!pagesEl._tun) return;
    pagesEl.innerHTML = pagesEl._tun;   // start again from the pages as built (fonts may have loaded since)
    const top = Number($('.page', pagesEl).dataset.maxfs) || 15, sec = pagesEl.dataset.sec || '', c = (S.tunFs = S.tunFs || {})[sec];   // (All has three such parts)
    // the same pages as last time (a refresh with nothing changed): the size found then, one layout instead of ~9
    if (c && c.html === pagesEl._tun && tunLay(pagesEl, c.fs) <= c.n) return;
    const n = Math.max($$('.page', pagesEl).length, tunLay(pagesEl, TUN_LOW) % 100);   // the fewest pages at 11px
    let fs = top;
    if (tunLay(pagesEl, top) > n) {
      let lo = TUN_LOW * 4, hi = top * 4;   // in quarter px
      while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (tunLay(pagesEl, mid / 4) <= n) lo = mid; else hi = mid; }
      fs = lo / 4;
      tunLay(pagesEl, fs);
    }
    S.tunFs[sec] = { html: pagesEl._tun, fs: fs, n: n };
  }
  /** lays the U&N pages out again at text size fs: each page filled, what does not fit moved on; returns the pages used
   *  (+100 when a word is wider than its cell at this size) */
  function tunLay(pagesEl, fs) {
    pagesEl.innerHTML = pagesEl._tun;
    const isHead = tr => !!tr.querySelector('td.tun-cat');
    const pages = $$('.page', pagesEl);
    for (let i = 0; i < pages.length; i++) {
      const pg = pages[i], inner = $('.page-inner', pg), tb = $('table.tun', pg).tBodies[0];
      pg.style.setProperty('--fs', fs + 'px');
      const first = Array.from(tb.rows).findIndex(isHead);   // the date line and the first block name stay
      const moved = [];
      let over = inner.scrollHeight - inner.clientHeight;
      if (over > 1) {   // the rows' heights read in one go, then as many rows off the end as the page is too tall
        const hs = Array.from(tb.rows, r => r.offsetHeight);
        let k = hs.length;
        while (over > 1 && k > first + 2) over -= hs[--k];
        while (tb.rows.length > k) moved.unshift(tb.removeChild(tb.rows[tb.rows.length - 1]));
      }
      while (inner.scrollHeight > inner.clientHeight + 1 && tb.rows.length > first + 2) moved.unshift(tb.removeChild(tb.rows[tb.rows.length - 1]));
      while (moved.length && !moved[0].textContent.trim()) moved.shift();   // no empty row at the top of a page
      if (!moved.length) continue;
      let next = pages[i + 1];
      if (next) {   // page 2: under its "Unloading" headings
        const ntb = $('table.tun', next).tBodies[0], at = ntb.rows[Array.from(ntb.rows).findIndex(isHead) + 1] || null;
        moved.forEach(r => ntb.insertBefore(r, at));
      } else {
        next = pg.cloneNode(true);
        const ntb = $('table.tun', next).tBodies[0], head = Array.from(tb.rows).filter(isHead).pop();
        while (ntb.rows.length > 1) ntb.deleteRow(1);   // keep the date line
        if (!isHead(moved[0]) && head) ntb.appendChild(head.cloneNode(true));
        moved.forEach(r => ntb.appendChild(r));
        next.dataset.name = String(pages[0].dataset.name || 'U&N All callers').replace(/\s*\(\d+\)$/, '') + ' (' + (i + 2) + ')';   // 2Days: "2D U&N (2)"
        pg.after(next);
        pages.push(next);
      }
    }
    pages.forEach(p => { p.dataset.maxfs = fs; });   // fitOne then keeps every page at this size
    const cut = $$('table.tun td', pagesEl).some(td => td.scrollWidth > td.clientWidth + 1);   // (words are never broken here)
    return pages.length + (cut ? 100 : 0);
  }
  function tunOnePage(grid, orient, name, opt) {
    opt = opt || {};
    // column widths (A–G: Unloading · From - To Location · Item · Next Load · Aproved · Remark · Duration) — the sheet's
    // 21.38 / 36.5 / 17.63 / 17.63 / 13.88 / 28.63 / 16.38 (v106: From - To Location wide enough for one line,
    // e.g. "SHREE CEMENT - CHANDRAPUR (1)") with Next Load wider (the website's programs go there; in
    // No Program it is the 3rd column: 16 keeps "2) GUNJEWAHI" on one line), Aproved and Duration narrower
    const W = opt.w || [19, 38, 15, 20.5, 11, 21, 12];   // v107: From - To wider again (29-letter places on one line at ~12.5px), Aproved / Duration wide enough for their heading
    const cols =Math.min(Math.max(...grid.map(r => { let k = r.length; while (k && !String(r[k - 1] || '').trim()) k--; return k; })), 10) || W.length;
    const widths = Array.from({ length: cols }, (_, i) => W[i] || 16), sum = widths.reduce((a, b) => a + b, 0);
    let heads = [], blocks = 0, blank = true;
    // Dhan Trips, as that tab's colour rules: only Unloading / No Program have headings up to G, the other blocks A–D;
    // Repair yellow, Emergency navy
    const headCls = (h, i, name) => (!i ? 'tun-cat' + (opt.four && /^repair/i.test(name) ? ' tun-rep' : opt.four && /^emergency/i.test(name) ? ' tun-emg' : '')
      : opt.four && i > 3 && !/^(unloading|no program)/i.test(name) ? '' : 'tun-hd');
    const empty = '<tr>' + '<td></td>'.repeat(cols) + '</tr>';
    const rows = grid.map(r => {
      const c = i => String(r[i] == null ? '' : r[i]).trim();
      const was = blank;
      blank = !r.some(x => String(x || '').trim());
      if (/^DATE:/i.test(c(0))) { blank = true; return '<tr class="tun-top"><td colspan="' + cols + '">' + esc(c(0)) + '</td></tr>'; }
      if (/\(\d+\)\s*$/.test(c(0)) && !/^\d+\./.test(c(0))) {   // a block: "Unloading (39)" + its headings
        heads = Array.from({ length: cols }, (_, i) => c(i));
        return (blocks++ && !was ? empty : '') +   // one empty row between blocks, as in the sheet (gviz leaves it out)
          '<tr>' + heads.map((h, i) => '<td class="' + headCls(h, i, c(0)) + '">' + esc(h) + '</td>').join('') + '</tr>';   // blank headings blue too, as in the sheet
      }
      const m = c(0).match(/^\d+\.\s*([A-Z0-9]+)/i), vno = m ? m[1].toUpperCase() : '', p = vno && S.active[vno];
      const isNext = i => /^next\s*load$/i.test(heads[i] || ''), isBroker = i => /^broker$/i.test(heads[i] || '');
      let tds = '';
      for (let i = 0; i < cols; i++) {
        const next = isNext(i), broker = isBroker(i);
        let x = esc(c(i));
        if (vno && !c(i) && next) x = progCell(S.byVno[vno] || { vno: vno });   // the website's program where the sheet has none
        if (vno && !c(i) && broker && p) x = twoLines(p.broker || '');
        // the vehicle number ("1. CG08AW7711") on one line (tunLay then picks a size at which it fits)
        tds += '<td' + (vno && (next || broker) ? ' class="prog" data-edit="' + esc(vno) + '"' : vno && (!i || (opt.four && /^\d{1,2}\/\d{1,2}\/\d{4}\b/.test(c(i)))) ? ' class="nw"' : '') + '>' + x + '</td>';
      }
      return '<tr>' + tds + '</tr>';
    }).join('');
    return '<div class="page ' + orient + '" data-maxfs="15" data-name="' + esc(name) + '"><div class="page-inner"><table class="tun un' + (opt.cls ? ' ' + opt.cls : '') + '"><colgroup>' +   // 15: a vehicle number stays on one line
      widths.map(w => '<col style="width:' + (w / sum * 100).toFixed(2) + '%">').join('') + '</colgroup>' + rows + '</table></div></div>';
  }

  /* ---------------- PDF / JPG downloads (the tools load only the first time they are used) ---------------- */
  const LIBS = {
    img: 'https://cdn.jsdelivr.net/npm/html-to-image@1.11.11/dist/html-to-image.js',
    pdf: 'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js',
    xlsx: 'https://cdnjs.cloudflare.com/ajax/libs/exceljs/4.4.0/exceljs.min.js'
  };
  const libLoads = {};
  function loadLib(url) {
    return libLoads[url] || (libLoads[url] = new Promise((res, rej) => {
      const s = document.createElement('script');
      s.src = url; s.async = true; s.onload = res;
      s.onerror = () => { delete libLoads[url]; rej(new Error('No internet — could not load the download tool')); };
      document.head.appendChild(s);
    }));
  }
  /** The page's fonts, fetched by the site itself and put inside the picture (Latin letters only).
   *  Without them the picture falls back to a wider font and the text runs into each other. */
  const FONT_CSS_URLS = [
    'https://fonts.googleapis.com/css2?family=Barlow+Condensed:wght@500;600;700&family=Barlow:wght@400;500;600;700&display=swap',
    'https://fonts.googleapis.com/css2?family=Roboto:wght@400;700&family=Carlito:wght@400;700&display=swap'
  ];
  function toBase64(buf) {
    const bytes = new Uint8Array(buf);
    let s = '';
    for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
    return btoa(s);
  }
  async function fontCss() {
    if (S.fontCss) return S.fontCss;
    const sheets = await Promise.all(FONT_CSS_URLS.map(u => fetch(u).then(r => { if (!r.ok) throw new Error('font'); return r.text(); })));
    const blocks = [];
    sheets.forEach(css => css.split(/(?=@font-face)/).forEach(b => {
      if (b.includes('@font-face') && (!/unicode-range/i.test(b) || /U\+0000-00FF/i.test(b))) blocks.push(b.replace(/\/\*[^*]*\*\//g, ''));
    }));
    const done = await Promise.all(blocks.map(async b => {
      const m = b.match(/url\((['"]?)(https:[^)'"]+)\1\)/);
      if (!m) return b;
      const buf = await (await fetch(m[2])).arrayBuffer();
      return b.replace(m[0], 'url(data:font/woff2;base64,' + toBase64(buf) + ')');
    }));
    S.fontCss = done.join('\n');
    return S.fontCss;
  }
  /** every print page as a JPEG, one after another (keeps memory low on phones) */
  async function pageImages(onEach) {
    const [, fonts] = await Promise.all([loadLib(LIBS.img), fontCss()]);
    if (document.fonts && document.fonts.ready) await document.fonts.ready;
    renderPrint(); // lay the pages out again now that every font has loaded
    const pagesEl = $('#printArea .pages');
    const pages = pagesEl ? $$('.page', pagesEl) : [];
    if (!pages.length) throw new Error('Nothing to download');
    unscalePreview(pagesEl);   // each page at its paper size while it is photographed
    try {
      const out = [];
      for (let i = 0; i < pages.length; i++) {
        if (onEach) onEach(i + 1, pages.length);
        const pg = pages[i];
        const url = await window.htmlToImage.toJpeg(pg, { quality: 0.92, pixelRatio: 2, backgroundColor: '#ffffff', fontEmbedCSS: fonts, style: { margin: '0', boxShadow: 'none' } });
        out.push({ url: url, name: String(pg.dataset.name || 'Page ' + (i + 1)).split(' — ').pop(), landscape: pg.classList.contains('landscape'), w: pg.offsetWidth, h: pg.offsetHeight });
      }
      return out;
    } finally { scalePreview(); }
  }
  const safeName = s => String(s).replace(/[^\w\- ]+/g, ' ').trim().replace(/\s+/g, '-');
  function saveFile(href, name) { const a = document.createElement('a'); a.href = href; a.download = name; document.body.appendChild(a); a.click(); a.remove(); }
  async function downloadOut(kind) {
    if (S.exporting) return;
    S.exporting = true;
    const btn = $(kind === 'pdf' ? '#pdfBtn' : '#jpgBtn'), label = $('span', btn), was = label.textContent;
    $$('.out-btns .btn').forEach(b => { b.disabled = true; });
    try {
      loadPrintFont();
      const rep = { caller: 'Caller-wise', un: 'U-N', lr: 'L-R', rh: 'R-H', d2: '2Days', dhan: 'Dhan-Trips', all: 'All' }[S.print.rep] || 'Print';
      const d = S.dataDate || todayKey(), date = d.slice(8, 10) + '-' + d.slice(5, 7) + '-' + d.slice(0, 4);
      const imgs = await pageImages((i, n) => { label.textContent = n > 1 ? i + '/' + n : '…'; });
      if (kind === 'jpg') {
        for (let i = 0; i < imgs.length; i++) {
          saveFile(imgs[i].url, 'Daman_' + rep + '_' + safeName(imgs[i].name) + '_' + date + '.jpg');
          if (i < imgs.length - 1) await new Promise(r => setTimeout(r, 450));
        }
        toast(imgs.length === 1 ? 'JPG downloaded' : imgs.length + ' JPG files downloaded');
      } else {
        label.textContent = 'PDF…';
        await loadLib(LIBS.pdf);
        let pdf = null;
        imgs.forEach(im => {
          const o = im.landscape ? 'landscape' : 'portrait', pw = im.landscape ? 297 : 210, ph = im.landscape ? 210 : 297;
          if (!pdf) pdf = new window.jspdf.jsPDF({ orientation: o, unit: 'mm', format: 'a4' }); else pdf.addPage('a4', o);
          let w = pw, h = im.h * pw / im.w;
          if (h > ph) { w = w * ph / h; h = ph; }
          pdf.addImage(im.url, 'JPEG', (pw - w) / 2, 0, w, h);
        });
        pdf.save('Daman_' + rep + (S.print.caller ? '_' + safeName(S.print.caller) : '') + '_' + date + '.pdf');
        toast('PDF downloaded');
      }
    } catch (e) {
      toast((e && e.message) || 'Could not make the file', true);
    } finally {
      label.textContent = was;
      $$('.out-btns .btn').forEach(b => { b.disabled = false; });
      S.exporting = false;
    }
  }

  /* ---------------- Excel: the print as it is laid out on the screen — each cell's text, colour, bold, size, border,
   * the merged cells, column widths and row heights — read from the pages. "All → Excel": Caller wise (a sheet per
   * caller), U&N, L&R, R&H, 2Days (2D R&H, 2D U&N, 2D L&R) and Dhan Trips of all callers in one file. A4, one page wide when printed from Excel. ---------------- */
  const XL_NAME = { caller: 'Caller wise', un: 'U&N', lr: 'L&R', rh: 'R&H', d2: '2Days', dhan: 'Dhan Trips', all: 'All' };
  const argb = c => {
    const m = String(c).match(/rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?/);
    if (!m || (m[4] != null && +m[4] < 0.05)) return '';
    return 'FF' + [m[1], m[2], m[3]].map(x => (+x).toString(16).padStart(2, '0')).join('').toUpperCase();
  };
  /** a worksheet name Excel takes (31 letters, none of \ / ? * [ ] :) and not used yet in the file */
  function xlName(wb, name) {
    const base = String(name).replace(/[\\\/?*[\]:]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 31) || 'Sheet';
    let n = base, i = 2;
    while (wb.getWorksheet(n)) n = base.slice(0, 27) + ' (' + i++ + ')';
    return n;
  }
  /** one print page's tables into the worksheet from row `at` on; returns the next free row */
  function xlPage(ws, pg, at) {
    const k = 14.67 / (parseFloat(getComputedStyle(pg).getPropertyValue('--fs')) || 11);   // the page's text size = Excel's 11 pt
    const head = $('.ph', pg);   // the website's own reports: their title line
    if (head) {
      const c = ws.getCell(at, 1);
      c.value = head.innerText.replace(/\s*\n\s*/g, '  ·  ').trim();
      c.font = { name: 'Calibri', size: 13, bold: true };
      at += 2;
    }
    $$('table', pg).forEach(t => {
      const rows = Array.from(t.rows), taken = {}, side = ['Top', 'Right', 'Bottom', 'Left'], key = ['top', 'right', 'bottom', 'left'];
      // column widths from a row of single cells (else the colgroup)
      const wide = Math.max(0, ...rows.map(tr => Array.from(tr.cells).reduce((s, td) => s + td.colSpan, 0)));
      const plain = rows.find(tr => tr.cells.length === wide && Array.from(tr.cells).every(td => td.colSpan === 1));
      const px = plain ? Array.from(plain.cells, td => td.offsetWidth) : $$('col', t).map(cl => (parseFloat(cl.style.width) || 0) / 100 * t.offsetWidth);
      px.forEach((w, i) => { const col = ws.getColumn(i + 1), cw = Math.max(4, Math.round(w * k / 7 * 10) / 10); if (!col.width || col.width < cw) col.width = cw; });
      rows.forEach((tr, i) => {
        const r = at + i;
        if (tr.offsetHeight) ws.getRow(r).height = Math.max(12, Math.round(tr.offsetHeight * k * 0.75 * 10) / 10);
        let c = 1;
        Array.from(tr.cells).forEach(td => {
          while (taken[r + ',' + c]) c++;
          const cs = getComputedStyle(td), txt = td.innerText.replace(/ /g, ' ').replace(/[ \t]*\n[ \t]*/g, '\n').trim();
          const fill = argb(cs.backgroundColor), color = argb(cs.color);
          const style = {
            font: Object.assign({ name: 'Calibri', size: Math.max(6, Math.round(parseFloat(cs.fontSize) * k * 0.75 * 2) / 2), bold: parseInt(cs.fontWeight, 10) >= 600 },
              color && color !== 'FF000000' ? { color: { argb: color } } : {}),
            alignment: { horizontal: /center/.test(cs.textAlign) ? 'center' : /right|end/.test(cs.textAlign) ? 'right' : 'left', vertical: 'middle', wrapText: true },
            border: {}
          };
          if (fill && fill !== 'FFFFFFFF') style.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: fill } };
          side.forEach((s, j) => { if (parseFloat(cs['border' + s + 'Width']) > 0) style.border[key[j]] = { style: 'thin', color: { argb: argb(cs['border' + s + 'Color']) || 'FF000000' } }; });
          const cs2 = td.colSpan || 1, rs = td.rowSpan || 1;
          for (let y = 0; y < rs; y++) for (let x = 0; x < cs2; x++) {   // every cell of a merged block gets its look (Excel draws the borders per cell)
            const cell = ws.getCell(r + y, c + x);
            cell.font = style.font; cell.alignment = style.alignment; cell.border = style.border;
            if (style.fill) cell.fill = style.fill;
            if (y || x) taken[(r + y) + ',' + (c + x)] = 1;
          }
          ws.getCell(r, c).value = /^\d+$/.test(txt) ? +txt : txt;
          if (cs2 > 1 || rs > 1) ws.mergeCells(r, c, r + rs - 1, c + cs2 - 1);
          c += cs2;
        });
      });
      at += rows.length + 1;   // an empty row after each table
    });
    return at;
  }
  /** the pages on the screen into worksheets: a sheet per caller (Caller wise), else one sheet with every page,
   *  a page break between them */
  function xlReport(wb, rep, all) {
    const pages = $$('#printArea .page'), name = XL_NAME[rep] || 'Print';
    if (!pages.length) return;
    const sheet = (title, pgs) => {
      const ws = wb.addWorksheet(xlName(wb, title), { views: [{ showGridLines: false }] });
      ws.pageSetup = { paperSize: 9, orientation: pgs[0].classList.contains('landscape') ? 'landscape' : 'portrait', fitToPage: true, fitToWidth: 1, fitToHeight: 0,
        horizontalCentered: true, margins: { left: 0.25, right: 0.25, top: 0.3, bottom: 0.3, header: 0, footer: 0 } };
      let at = 1;
      pgs.forEach((pg, i) => {
        at = xlPage(ws, pg, at);
        if (i < pgs.length - 1) ws.getRow(at - 1).addPageBreak();
      });
    };
    if (ONLY_TABS[rep]) {   // a worksheet per sheet tab — 2Days: "2D R&H", "2D U&N", "2D L&R"; Dhan Trips: "DHAN TRIPS"
      $$('#printArea .psec').forEach(sec => { const pgs = $$('.page', sec); if (pgs.length) sheet(sec.dataset.title || name, pgs); });
      return;
    }
    if ((REPORTS[rep] || {}).perCaller) pages.forEach(pg => sheet((all ? 'CW ' : '') + (pg.dataset.name || name), [pg]));
    else sheet(name + (!all && S.print.caller ? ' ' + S.print.caller : ''), pages);
  }
  /** a sheet tab (U&N / L&R / R&H / the 2D tabs) read before it is put in the file — again when it was read over a
   *  minute ago (the last one read is used if it cannot be read now) */
  async function tabReady(rep) {
    const t = tabOf(rep);
    if (!SHEET_PRINTS[rep].gid() || (t.grid && Date.now() - t.at < 60000)) return;
    if (!t.busy) { t.at = 0; await loadTun(rep); }
    for (let i = 0; t.busy && i < 180; i++) await new Promise(r => setTimeout(r, 250));   // (up to 45 s: the sheet can be slow)
  }
  /** "All → Print": U&N, L&R, R&H, 2Days and Dhan Trips read fresh from the sheet, laid out one after the other in
   *  portrait (the report "All") and handed to the printer in one go. The screen stays on "All": a phone still needs
   *  the pages after window.print() has returned */
  async function printAll() {
    if (S.exporting) return;
    S.exporting = true;
    const btn = $('#printAllBtn'), label = $('span', btn), was = label.textContent;
    $$('.out-btns .btn').forEach(b => { b.disabled = true; });
    let go = false;
    try {
      label.textContent = 'Sheet…';
      const reps = ONLY_TABS.all.filter(r => SHEET_PRINTS[r].gid());
      await Promise.all(reps.map(tabReady));
      const left = reps.filter(r => !tabOf(r).grid).map(r => '“' + SHEET_PRINTS[r].tab + '”');
      if (left.length === reps.length) throw new Error('The Google Sheet could not be read — try again');
      if (left.length && !confirm(left.join(', ') + ' could not be read from the sheet.\nPrint the others?')) return;
      label.textContent = 'Print…';
      S.print.rep = 'all';
      if (S.view !== 'print') setView('print'); else renderPrint();
      if (document.fonts && document.fonts.ready) { await document.fonts.ready; renderPrint(); }   // laid out again once the font is in
      go = true;
    } catch (e) {
      toast((e && e.message) || 'Could not print', true);
    } finally {
      label.textContent = was;
      $$('.out-btns .btn').forEach(b => { b.disabled = false; });
      S.exporting = false;
    }
    if (go) {
      toast('All → Print: ' + $$('#printArea .page').length + ' pages');
      setTimeout(() => window.print(), 80);
    }
  }
  async function exportExcel(all) {
    if (S.exporting) return;
    S.exporting = true;
    const btn = $(all ? '#xlsAllBtn' : '#xlsBtn'), label = $('span', btn), was = label.textContent;
    const keep = { rep: S.print.rep, caller: S.print.caller, orient: S.print.orient };
    $$('.out-btns .btn').forEach(b => { b.disabled = true; });
    try {
      label.textContent = 'Excel…';
      await loadLib(LIBS.xlsx);
      const wb = new window.ExcelJS.Workbook();
      wb.creator = COMPANY;
      const d = S.dataDate || todayKey(), date = d.slice(8, 10) + '-' + d.slice(5, 7) + '-' + d.slice(0, 4);
      let left = [];   // 2D / Dhan Trips tabs that could not be read: said at the end
      if (all) {
        label.textContent = 'Sheet…';
        const only = D2_TABS.concat(ONLY_TABS.dhan).filter(r => SHEET_PRINTS[r].gid());
        await Promise.all(['un', 'lr', 'rh'].concat(only).map(tabReady));   // every sheet tab at the same time
        left = only.filter(r => !tabOf(r).grid).map(r => SHEET_PRINTS[r].tab);
        for (const rep of ['caller', 'un', 'lr', 'rh', 'd2', 'dhan']) {
          label.textContent = XL_NAME[rep] + '…';
          // All → Excel: Caller wise always landscape, the others always portrait (whatever Page is set to)
          S.print.rep = rep; S.print.caller = ''; S.print.orient = rep === 'caller' ? 'landscape' : 'portrait';
          renderPrint();
          xlReport(wb, rep, true);
        }
      } else xlReport(wb, S.print.rep, false);
      if (!wb.worksheets.length) throw new Error('Nothing to put in Excel yet');
      const buf = await wb.xlsx.writeBuffer();
      const url = URL.createObjectURL(new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }));
      saveFile(url, 'Daman_' + (all ? 'All-reports' : safeName(XL_NAME[keep.rep] || 'Print').replace(/-+/g, '-') + (keep.caller ? '_' + safeName(keep.caller) : '')) + '_' + date + '.xlsx');
      setTimeout(() => URL.revokeObjectURL(url), 60000);
      toast((all ? 'Excel downloaded — ' + wb.worksheets.length + ' sheets' : 'Excel downloaded') +
        (left.length ? ' · ' + left.join(', ') + ' could not be read, not in the file' : ''), !!left.length);
    } catch (e) {
      toast((e && e.message) || 'Could not make the Excel file', true);
    } finally {
      if (all) { S.print.rep = keep.rep; S.print.caller = keep.caller; S.print.orient = keep.orient; renderPrint(); }
      label.textContent = was;
      $$('.out-btns .btn').forEach(b => { b.disabled = false; });
      S.exporting = false;
    }
  }

  /** vehicles whose program shows in the current print (only U&N has a program column) */
  function printedPrograms() {
    if (S.print.rep !== 'un') return [];
    return S.vehicles.filter(v => NEEDS_PROGRAM[v.cat] && (!S.print.caller || v.callerName === S.print.caller) &&
      S.active[v.vno] && (S.active[v.vno].program || S.active[v.vno].broker)).map(v => v.vno);
  }
  async function clearPrintedPrograms() {
    const vnos = printedPrograms();
    if (!vnos.length) return;
    const who = S.print.caller ? 'caller ' + S.print.caller : 'all callers';
    if (!confirm('Remove the program of ' + vnos.length + ' vehicle' + (vnos.length > 1 ? 's' : '') + ' (' + who + ')?\nThey go back to “Need program”.')) return;
    if (!(await ensureUser())) return;
    for (const vno of vnos) await saveProgram(vno, { program: '', broker: '', note: '' }, false);
    toast('Programs removed from ' + vnos.length + ' vehicle' + (vnos.length > 1 ? 's' : ''));
    renderAll();
  }

  /** "Auto" page / columns: try each layout on the fullest page and keep the one with the biggest text
   *  (the report's usual layout wins unless another is clearly more readable). */
  const layoutCache = {};
  function chooseLayout(rep, sets, fixedOrient) {
    const P = S.print, PO = P.orient === 'fit' ? 'auto' : P.orient;   // Fit to screen = Auto on paper
    const orients = fixedOrient ? [fixedOrient] : PO === 'auto' ? ['portrait', 'landscape'] : [PO];
    const colsList = P.cols === 'auto' ? [1, 2, 3] : [+P.cols];
    if (orients.length * colsList.length === 1) return { o: orients[0], c: colsList[0] };
    const big = sets.reduce((a, s) => (s.vs.length > a.vs.length ? s : a), sets[0]);
    const key = [P.rep, PO, P.cols, fixedOrient, big.part ? big.part.cats.join() : '', big.caller,
      big.vs.length, big.vs.map(v => v.cat + v.vno).join('').length].join('|');
    if (layoutCache[key]) return layoutCache[key];
    const area = $('#printArea');
    const isUsual = (o, c) => (PO === 'auto' ? o === rep.orient : true) && (P.cols === 'auto' ? c === rep.cols : true);
    const combos = [];
    orients.forEach(o => colsList.forEach(c => combos.push({ o: o, c: c })));
    combos.sort((a, b) => isUsual(b.o, b.c) - isUsual(a.o, a.c)); // the usual layout first
    let best = null;
    for (const k of combos) {
      area.innerHTML = '<div class="pages">' + pageHtml(rep, big.vs, big.caller, k.o, k.c, 1, 1, big.part) + '</div>';
      const fs = fitOne($('#printArea .page'));
      const score = fs + (isUsual(k.o, k.c) ? 1.6 : 0) - k.c * 0.01;
      if (!best || score > best.score) best = { o: k.o, c: k.c, score: score };
      if (best.score >= 13) break; // nothing else can beat it
    }
    return (layoutCache[key] = { o: best.o, c: best.c });
  }

  function setPageSize(orient) {
    let st = $('#pageSize');
    if (!st) { st = document.createElement('style'); st.id = 'pageSize'; document.head.appendChild(st); }
    st.textContent = '@page { size: A4 ' + orient + '; margin: 0; }';
  }

  /** shrink the text of every page until it fits on one sheet of paper */
  function fitPages() {
    const pagesEl = $('#printArea .pages');
    if (!pagesEl) return;
    unscalePreview(pagesEl);
    const parts = [pagesEl].concat($$('.psec', pagesEl));   // 2Days: a part per sheet tab, each laid out on its own
    parts.forEach(el => tunPaginate(el));
    const same = parts.filter(el => el.dataset.same).map(el => $$('.page', el));
    same.forEach(ps => ps.forEach(p => { if (p.dataset.top) p.dataset.maxfs = p.dataset.top; }));
    const pages = $$('.page', pagesEl), size = new Map();
    pages.forEach(p => size.set(p, fitOne(p)));
    // L&R: every page in the size the fullest page can have (not 13px on one page and 19px on the next)
    same.forEach(ps => {
      const least = Math.min(...ps.map(p => size.get(p)).filter(Boolean));
      if (isFinite(least)) ps.forEach(p => { if (size.get(p) !== least) { p.dataset.maxfs = least; fitOne(p); } });
    });
    scalePreview();
  }
  /** returns the font size used, or 0 when even the smallest text does not fit (page then runs onto a 2nd sheet) */
  function fitOne(pg) {
    pg.classList.remove('flow');
    const inner = $('.page-inner', pg);
    const blocks = $$('.pblock', pg);
    const nws = $$('td.nw > span', pg);   // text that must stay on one line, inside its cell's padding
    const padX = nws.length ? (cs => parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight))(getComputedStyle(nws[0].parentNode)) : 0;
    const words = $$('table.pf td', pg).filter(td => td.textContent.trim());   // Caller wise: no word wider than its cell
    const fits = fs => {
      pg.style.setProperty('--fs', fs + 'px');
      if (inner.scrollHeight > inner.clientHeight + 1) return false;
      if (nws.some(s => s.offsetWidth > s.parentNode.clientWidth - padX + 1)) return false;
      if (words.some(td => td.scrollWidth > td.clientWidth + 1)) return false;
      // a table wider than its column would spill over the next column
      // (a table split over two columns has one client rect per column)
      return blocks.every(b => {
        const t = b.firstElementChild, colW = b.getClientRects()[0];
        return !t || !colW || Array.from(t.getClientRects()).every(r => r.width <= colW.width + 1.5);
      });
    };
    let lo = 6.5, hi = Number(pg.dataset.maxfs) || 13;
    if (fits(hi)) return hi;
    if (!fits(lo)) { pg.classList.add('flow'); return 0; }
    for (let i = 0; i < 7; i++) { const mid = (lo + hi) / 2; if (fits(mid)) lo = mid; else hi = mid; }
    const fs = Math.floor(lo * 4) / 4;
    fits(fs);
    return fs;
  }
  /** the print preview no wider than the screen — and with Page "Fit to screen" no taller either (the whole page in
   *  view). Scaled with a transform, not CSS zoom (an iPhone's Safari does not always honour zoom, and the page then
   *  ran off the screen); the pages keep their paper size inside, so the layout is the print's. */
  function unscalePreview(pagesEl) {
    pagesEl.removeAttribute('style');
    pagesEl.parentNode.classList.remove('scaled');
  }
  function scalePreview() {
    const area = $('#printArea'), pagesEl = $('.pages', area);
    if (!pagesEl || !pagesEl.firstElementChild) return;
    unscalePreview(pagesEl);
    const first = $('.page', pagesEl) || pagesEl.firstElementChild, pw = first.offsetWidth, ph = first.offsetHeight, avail = area.clientWidth - 4;   // (2Days: the pages are inside parts)
    if (!pw || avail <= 0) return;
    let s = Math.min(1, avail / pw);
    if (S.print.orient === 'fit') {
      const nav = $('.bottom-nav'), below = nav && nav.offsetParent !== null ? nav.offsetHeight : 0;
      const head = parseInt(getComputedStyle(document.documentElement).getPropertyValue('--sticky-top'), 10) || $('.top').offsetHeight || 96;
      s = Math.min(s, (window.innerHeight - head - below - 24) / ph);
    }
    s = Math.max(0.15, s);
    if (s > 0.995) return;
    const st = pagesEl.style;
    st.width = pw + 'px';
    st.transform = 'scale(' + s.toFixed(4) + ')';
    st.marginLeft = Math.max(0, (avail - pw * s) / 2) + 'px';
    st.marginBottom = -(pagesEl.offsetHeight * (1 - s)) + 'px';   // the room the pages no longer take
    area.classList.add('scaled');
  }

  /* =====================================================================
   *  Views, toast, events
   * ===================================================================== */
  function setView(view, noHash) {
    if (!['board', 'programs', 'print', 'route', 'hub', 'draw'].includes(view)) view = 'board';
    if (view === 'draw' && !canMake() && !canCheck()) { view = 'board'; noHash = false; }   // Route Finder: the Manager and the Director only
    if (['route', 'hub', 'draw'].includes(view)) loadDrawn();   // the Director's drawn roads (again after 2 minutes)
    S.view = view;
    $$('.view').forEach(s => { s.hidden = s.id !== 'view-' + view; });
    gpsFit();
    $$('[data-view]').forEach(b => b.classList.toggle('active', b.dataset.view === view));
    if (!noHash && location.hash !== '#' + view) { try { history.replaceState(history.state, '', '#' + view); } catch (e) { location.hash = view; } }
    renderAll();
    renderBulkBar();
    window.scrollTo(0, 0);
  }

  /* =====================================================================
   *  Route — every From → To as a road, its vehicles as dots: at the loading point, on the way
   *  (grouped by where they are now) or at the unloading point. The sheet has no distances / GPS,
   *  so the place on the road comes from the status and the current location.
   * ===================================================================== */
  /** "CG08BA4211" → "BA42": series letters + first two digits (the fleet's numbers mostly end the same way) */
  function shortNo(vno) {
    const m = String(vno).match(/([A-Z]{1,3})(\d{2,4})$/);
    return m ? m[1] + m[2].slice(0, 2) : String(vno).slice(-4);
  }
  function routeZone(v) {
    const now = spellKey(v.cur);   // "KESKAL" / "Keskal " / "KESKAAL" are the same place
    if (now && now === spellKey(v.to)) return 'end';
    if (now && now === spellKey(v.from)) return 'start';
    if (v.cat === 'loading') return 'start';
    if (v.cat === 'unloading') return 'end';
    return 'way';
  }
  /** a truck the Route search finds: its number (with or without spaces), places, driver, remarks… */
  const rqHit = (v, q) => v.search.includes(q) || v.search.replace(/ /g, '').includes(q.replace(/ /g, ''));
  function routeGroups(noSearch) {   // noSearch: every route (the Hub map), whatever is typed in the Route search / its tab
    const by = {}, free = [], dhan = !noSearch && S.rtab === 'dhan';
    S.vehicles.forEach(v => {
      if (dhan && !isDhan(v)) return;
      if (v.cat === 'sold' || (S.f.caller && v.callerName !== S.f.caller)) return;
      if (!v.from && !v.to) { free.push(v); return; }
      const key = v.from + '→' + v.to;
      (by[key] = by[key] || { from: v.from, to: v.to, vs: [] }).vs.push(v);
    });
    const q = noSearch ? '' : norm(S.rq);
    let routes = Object.keys(by).map(k => by[k]);
    // a search shows only what it found: a route found by its name with all its trucks, otherwise only the trucks found
    if (q) routes = routes.filter(r => norm(r.from + ' ' + r.to).includes(q) || (r.vs = r.vs.filter(v => rqHit(v, q))).length);
    if (S.rcat) routes = routes.filter(r => r.vs.some(v => v.cat === S.rcat));
    routes.sort((a, b) => b.vs.length - a.vs.length || a.from.localeCompare(b.from) || a.to.localeCompare(b.to));
    return { routes: routes, noRoute: free.length, found: q ? free.filter(v => rqHit(v, q)) : [],   // found: trucks the search found that have no From / To
      free: dhan ? free.filter(v => (!q || rqHit(v, q)) && (!S.rcat || v.cat === S.rcat)) : [] };   // Dhan Trips: all its trucks are shown, those with no From / To by where they stand
  }
  /* ---- a route's ways: OSRM's road, its other ways, and the way through a town where trucks stand ---- */
  // colour, edge — pink, gold, sky, lime: none is a truck status colour (Loading blue, Unloading violet, Running green…)
  const LANES = [['#e8368f', '#9c1458'], ['#f0a30a', '#a86b00'], ['#29b6f6', '#0277bd'], ['#8bc34a', '#4b7a0a']];
  const ON_WAY = 25;   // km: a town this near a way is on it
  /** every way a lorry may take from A to B: OSRM's road and its other ways, plus the way through a town where trucks
   *  stand that is on none of them — when that is not much longer (Konsari → Vizianagaram: via Narayanpur, via Aheri ·
   *  Bijapur and, where the trucks are, via Kanker · Keshkal). stops: points, busiest first.
   *  side: stops just off a way (a short trip off the road and back) — no way of their own, not "galat" either */
  function routeWays(A, B, stops, sure, drawn) {   // sure: places the office said the lorries pass on this route (VPT_ROUTE_OK)
    const alts = roadAlts(A, B), main = roadKnown(A, B), side = new Set();   // drawn: the Director's roads from Route Finder
    if (!main && !(drawn && drawn.length)) return { ways: [], side: side };
    const ways = main ? [main] : [], ab = kmApart(A, B);
    const sample = pts => { const step = Math.max(1, Math.floor(pts.length / 40)); return pts.filter((q, i) => i % step === 0); };
    const offAll = pts => sample(pts).filter(q => !ways.some(x => alongLine(x.pts, q).off <= 5));   // the part on none of the ways
    // OSRM's other ways — not one that is nearly the same road
    if (main) alts.forEach(w => { if (ways.length < LANES.length && offAll(w.pts).length >= sample(w.pts).length * 0.15) ways.push(w); });
    // the Director's drawn roads: always a way (counts all its trucks, first on a tie); one that is nearly a way already takes its place
    (drawn || []).forEach(d => {
      const same = (x, y) => sample(x).filter(q => alongLine(y, q).off <= 5).length >= sample(x).length * 0.9;
      const i = ways.findIndex(w => same(d.pts, w.pts) && same(w.pts, d.pts)), way = Object.assign({}, d, { sure: true, via: i >= 0 ? ways[i].via : true });
      if (i >= 0) ways[i] = way;
      else { ways.splice(Math.min(ways.length, LANES.length - 1), 0, way); ways.length = Math.min(ways.length, LANES.length); }
    });
    const best = Math.min(...ways.map(w => w.km));
    // the office's way: one road through all its places in order (Somini → Kondagaon → Vizag → Anakapalli → Kakinada),
    // however long — or, when one of the ways already passes them all, that one
    const told = (sure || []).filter((p, i, l) => l.findIndex(q => q.join() === p.join()) === i && p.join() !== A.join() && p.join() !== B.join());
    if (told.length) {
      const own = ways.findIndex(w => told.every(p => alongLine(w.pts, p).off <= ON_WAY));
      if (own >= 0) ways[own] = Object.assign({}, ways[own], { sure: true });
      else {
        const at = p => kmApart(A, p) / (kmApart(A, p) + kmApart(p, B) || 1);
        const pts = [A].concat(told.sort((x, y) => at(x) - at(y)), [B]), legs = pts.slice(1).map((p, i) => road(pts[i], p));   // asked for once
        const km = legs.every(Boolean) ? legs.reduce((s, l) => s + l.km, 0) : Infinity;
        if (km <= best * 2.2 + 30) {
          ways.splice(Math.min(ways.length, LANES.length - 1), 0, { pts: legs.reduce((s, l, i) => s.concat(i ? l.pts.slice(1) : l.pts), []),
            km: km, min: legs.reduce((s, l) => s + l.min, 0), via: true, sure: true });
          ways.length = Math.min(ways.length, LANES.length);
        }
      }
    }
    stops.forEach(p => {
      if (ways.some(w => alongLine(w.pts, p).off <= ON_WAY) || kmApart(A, p) + kmApart(p, B) > ab * 1.6 + 40) return;   // on a way already / far off: nothing to ask
      const r1 = road(A, p), r2 = road(p, B);   // asked for once
      if (!r1 || !r2 || r1.km + r2.km > best * 1.35 + 30) return;   // a long way round: the current location is probably wrong
      // out to the town and back on the same road (a short trip off the way): no way of its own
      const o1 = offAll(r1.pts), o2 = offAll(r2.pts);
      const back = o1.length + o2.length < 4 || o2.filter(q => alongLine(r1.pts, q).off <= 3).length >= o2.length * 0.6;
      if (back || ways.length >= LANES.length) side.add(p.join());
      else ways.push({ pts: r1.pts.concat(r2.pts.slice(1)), km: r1.km + r2.km, min: r1.min + r2.min, via: true });
    });
    return { ways: ways, side: side };
  }
  // towns a way is called by: one name per point; no states, plants or offices
  let townList = null;
  function towns() {
    if (townList) return townList;
    const seen = {};
    townList = Object.keys(PLACES).filter(n => /^[A-Z]{4,}$/.test(n) && !NOT_PLACE.test(n) && !/^(NAME|PLACE|EMAMI|SOMINI|TELANGANA|KARNATAKA?|GUJA?RAT|GUJRAT)$/.test(n))
      .filter(n => !seen[PLACES[n].join()] && (seen[PLACES[n].join()] = 1)).map(n => ({ n: n.charAt(0) + n.slice(1).toLowerCase(), p: PLACES[n] }));
    return townList;
  }
  const nameMem = {};
  /** "Kanker · Keshkal": the towns on each way that the other ways do not pass (just one way: two towns along it) */
  function wayNames(ways, A, B) {
    const key = A.join() + '>' + B.join() + '|' + ways.map(w => w.km + ':' + w.pts.length).join(',');
    if (nameMem[key]) return nameMem[key];
    const T = towns().filter(t => kmApart(t.p, A) > 30 && kmApart(t.p, B) > 30);
    nameMem[key] = ways.map((w, i) => {
      const la = w.pts.map(q => q[0]), lo = w.pts.map(q => q[1]);
      const box = [Math.min(...la) - .1, Math.max(...la) + .1, Math.min(...lo) - .1, Math.max(...lo) + .1];   // a quick test first
      const near = T.filter(t => t.p[0] > box[0] && t.p[0] < box[1] && t.p[1] > box[2] && t.p[1] < box[3]).map(t => ({ n: t.n, p: t.p, o: alongLine(w.pts, t.p) }));
      const on6 = near.filter(t => t.o.off <= 6), on = on6.length ? on6 : near.filter(t => t.o.off <= 15);   // few known towns there: a bit wider
      let pick = ways.length < 2 ? [] : on.map(t => Object.assign(t, { far: Math.min(...ways.filter((x, j) => j !== i).map(x => alongLine(x.pts, t.p).off)) }))
        .filter(t => t.far > 15).sort((x, y) => y.far - x.far).slice(0, 2);
      if (!pick.length) pick = [0.35, 0.7].map(f => on.slice().sort((x, y) => Math.abs(x.o.along / x.o.total - f) - Math.abs(y.o.along / y.o.total - f))[0])
        .filter((t, k, l) => t && l.indexOf(t) === k);
      return pick.sort((x, y) => x.o.along - y.o.along).map(t => t.n).join(' · ');
    });
    return nameMem[key];
  }
  const truckMin = w => Math.max(w.min * 1.4, w.km * 60 / 45);   // as truckTime
  /** a route for the Road view / the map: its ways as lanes — the one with most trucks on it first, then the quickest —
   *  each with its name, km, truck time and colour; every stop on the way (trucks grouped by where they are now, one
   *  stop per point: GADHCHIROLI / GADCHIROLI are one) on its lane, ≈ km from A, or marked off route */
  function routeLanes(r) {
    const A = placeLL(r.from, true), B = placeLL(r.to, true), ok = !!(A && B && A.join() !== B.join()), byPlace = {};
    r.vs.filter(v => routeZone(v) === 'way').sort((a, b) => CAT[a.cat].i - CAT[b.cat].i).forEach(v => {
      const ll = v.cur && placeOn(v.cur, A, B, true), k = ll ? ll.join() : spellKey(v.cur) || '—';
      const c = byPlace[k] = byPlace[k] || { spell: {}, vs: [] };
      c.vs.push(v);
      if (v.cur) c.spell[v.cur] = (c.spell[v.cur] || 0) + 1;
    });
    const stops = Object.values(byPlace).map(c => {
      const place = Object.keys(c.spell).sort((x, y) => c.spell[y] - c.spell[x])[0] || '—';
      return { place: place, vs: c.vs, p: ok && place !== '—' ? placeOn(place, A, B, true) : null, at: -1, km: null, lane: 0 };
    });
    const told = (ROUTE_VIA[spellKey(r.from) + '>' + spellKey(r.to)] || []).map(n => ({ n: n, p: ok && placeOn(n, A, B, true) })).filter(x => x.p);
    const sure = told.map(x => x.p);
    const W = ok ? routeWays(A, B, stops.filter(c => c.p).sort((x, y) => y.vs.length - x.vs.length).map(c => c.p), sure, drawnFor(r.from, r.to)) : { ways: [], side: new Set() };
    const ways = W.ways, ab = ok ? kmApart(A, B) : 0;
    stops.forEach(c => { c.o = c.p ? ways.map(w => alongLine(w.pts, c.p)) : []; c.on = c.o.map(o => o.off <= ON_WAY); });
    // trucks on each way; a way through a town where trucks stand counts only the trucks on none of OSRM's ways —
    // a truck on the main road and on that way too stays on the main road. The way the office named (Kanker, Keshkal
    // on Konsari → Vizianagaram) counts all its trucks and comes first on a tie: that is the lorries' road
    const onOsrm = c => c.on.some((x, j) => x && !ways[j].via);
    const weight = ways.map((w, i) => stops.reduce((s, c) => s + (c.on[i] && !(w.via && !w.sure && onOsrm(c)) ? c.vs.length : 0), 0));
    const order = ways.map((w, i) => i).sort((x, y) => weight[y] - weight[x] || !!ways[y].sure - !!ways[x].sure || truckMin(ways[x]) - truckMin(ways[y]));
    const names = ways.length ? wayNames(ways, A, B).slice() : [];
    // the office's way is called by the places it named, in the order a lorry meets them ("via Kondagaon · Vishakhapatnam")
    const at = p => kmApart(A, p) / (kmApart(A, p) + kmApart(p, B) || 1);
    ways.forEach((w, i) => {
      if (w.code) { if (w.dname) names[i] = w.dname; }   // a drawn road: the towns it was saved with
      else if (w.sure && told.length) names[i] = told.slice().sort((x, y) => at(x.p) - at(y.p)).slice(0, 2).map(x => x.n.charAt(0) + x.n.slice(1).toLowerCase()).join(' · ');
    });
    const quick = ways.length > 1 ? ways.reduce((x, y) => (truckMin(y) < truckMin(x) ? y : x)) : null;
    const one = ways.length < 2;   // just one road: Google blue as before
    const lanes = order.map((i, li) => ({ w: ways[i], name: names[i], main: !i, code: ways[i].code || '', col: one ? '#1a73e8' : LANES[li][0], edge: one ? '#0b3d91' : LANES[li][1], quick: ways[i] === quick, n: 0 }));
    if (!lanes.length) lanes.push({ w: null, name: '', n: 0 });
    stops.forEach(c => {
      if (!c.p) return;
      const near = order.findIndex(i => c.on[i]);
      // on no way: beside the one it is nearest to, in the order of how far it is from A compared with B
      const li = near >= 0 ? near : ways.length ? order.indexOf(c.o.indexOf(c.o.reduce((x, y) => (y.off < x.off ? y : x)))) : 0;
      const w = lanes[li].w, o = ways.length ? c.o[order[li]] : null, dA = kmApart(A, c.p), dB = kmApart(c.p, B);
      c.lane = li;
      c.at = near >= 0 ? o.along / (o.total || 1) : dA / (dA + dB || 1);
      c.km = Math.round(c.at * (w ? w.km : ab * 1.25) / 5) * 5;   // grows with the order
      c.about = true;
      c.off = near < 0 && !W.side.has(c.p.join()) && alongLine([A, B], c.p).off > Math.max(60, ab * 0.25) && !routeOk(r.from, r.to, c.place);
    });
    // B not set yet (empty trucks going to A to load): the stops in order of how far they are from A, nearest first
    if (!ok && A) stops.forEach(c => { const p = c.place !== "—" && placeLL(c.place, true); c.at = p ? kmApart(A, p) / 1e5 : 0.99; });   // place not known: last
    stops.forEach(c => { if (c.p) lanes[c.lane].n += c.vs.length; });   // place not known: shown on the first lane, not counted on it
    lanes.forEach((l, i) => { l.stops = stops.filter(c => c.lane === i).sort((x, y) => x.at - y.at); });
    return { A: A, B: B, lanes: lanes };
  }
  function routeCard(r) {
    const zones = { start: [], way: [], end: [] }, counts = {};
    r.vs.forEach(v => { zones[routeZone(v)].push(v); counts[v.cat] = (counts[v.cat] || 0) + 1; });
    // vehicles at the same place stand together
    const clusters = z => zones[z].sort((a, b) => CAT[a.cat].i - CAT[b.cat].i);
    // the ways from A to B, one lane each; the trucks on the way on the lane of the way they are on
    const R = routeLanes(r), multi = R.lanes.length > 1, lit = multi ? (S.rlane || {})[r.from + '→' + r.to] : undefined;   // a way tapped to light it up
    let n = 0; // trucks pop in one after another
    const dot = v => '<button type="button" class="rdot rd-' + v.cat + (S.rcat && v.cat !== S.rcat ? ' dim' : '') + '" data-v="' + esc(v.vno) + '" style="--c:' + CAT[v.cat].color + ';--i:' + (n++) + '"' +
      ' aria-label="' + esc(v.vno + ', ' + CAT[v.cat].label + (v.cur ? ', now at ' + v.cur : '')) + '">' + ICO.truck + '<span>' + esc(shortNo(v.vno)) + '</span></button>';
    // a stop on the way is at least as wide as its place name, so the name stays on one line
    const tagW = c => Math.max(c.off ? 150 : 0, Math.min(170, 30 + c.place.length * 7 + (c.vs.length > 1 ? 18 : 0)));   // room for the warning too
    const zone = way => '<div class="rz rz-way">' + way.map(c =>
      '<div class="rc' + (c.off ? ' off' : '') + '" style="--tw:' + tagW(c) + 'px"><div class="rc-dots" style="--rows:' + Math.min(c.vs.length, 4) + '">' + c.vs.map(dot).join('') + '</div>' +
      '<div class="rc-place"><span>' + ICO.pin + esc(c.place) + (c.vs.length > 1 ? ' <b>×' + c.vs.length + '</b>' : '') +
        (c.off ? '<em class="off" title="This place is on none of the roads from A to B — check the current location in the Calling Sheet">⚠ Current location galat hai</em>' : c.km !== null ? '<em>' + (c.about ? '≈ ' : '') + c.km + ' km</em>' : '') + '</span></div></div>').join('') + '</div>';
    // trucks that have reached A / B stand right on that pin, not on a stop before it
    const at = z => {
      const vs = clusters(z);
      return vs.length ? '<div class="r-at"><div class="rc-dots" style="--rows:' + Math.min(vs.length, 4) + '">' + vs.map(dot).join('') + '</div></div>' : '';
    };
    const here = z => zones[z].length ? ' · ' + zones[z].length + ' here' : '';
    const items = [...new Set(r.vs.map(v => v.item).filter(Boolean))];
    return '<article class="route" style="--k:' + Math.min(r.k || 0, 12) + '">' +
      // the route name on a green highway signboard
      '<div class="r-head"><div class="r-title"><div class="r-sign"><span>' + esc(r.from || 'Start not set') + '</span>' +
      '<svg class="rs-arrow" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 12h15M13 6l6 6-6 6"/></svg><span>' + esc(r.to || 'Not set yet') + '</span></div>' +
      (items.length ? '<span class="r-items">' + esc(items.join(' · ')) + '</span>' : '') + '</div>' +
      '<span class="r-count" style="--c:var(--orange-d)">' + ICO.truck + '<b>' + r.vs.length + '</b> vehicle' + (r.vs.length > 1 ? 's' : '') + '</span>' +
      // how this route's trucks split by status, as one coloured bar
      '<div class="r-bar">' + CATS.filter(c => counts[c.key]).map(c => '<i style="--c:' + c.color + ';flex-grow:' + counts[c.key] + '" title="' +
        esc(c.label + ': ' + counts[c.key]) + '"></i>').join('') + '</div></div>' +
      '<div class="r-track-wrap"><div class="r-ways' + (multi ? ' multi' : '') + (R.lanes[lit] ? ' r-picked' : '') + '" data-route="' + esc(r.from + '→' + r.to) + '">' +
      (multi ? '<div class="r-ways-t">🛣️ <b>' + R.lanes.length + ' possible routes</b> from A to B (real roads, like Google Maps) · tap one to highlight it' +
        '<button type="button" class="link" data-rmap="' + esc(r.from + '→' + r.to) + '">See them on the map</button></div>' : '') +
      R.lanes.map((l, i) => '<div class="r-lane' + (l.stops.length ? '' : ' r-bare') + (multi && !l.stops.length ? ' r-none' : '') + (i === lit ? ' on' : '') + '" style="--lc:' + (l.col || '#c3c8dc') + '">' +
        // the way's name, km and truck time ("Fastest" on the quickest of several)
        (l.w ? '<' + (multi ? 'button type="button" data-lane="' + i + '"' : 'div') + ' class="r-lane-h">' + (multi ? '<i class="rw-no">' + (i + 1) + '</i>' : ICO.road) +
          (l.code ? '<span class="rw-code" title="Drawn in Route Finder, added by the Director">' + esc(l.code) + '</span>' : '') + '<b>' + (l.name ? 'via ' + esc(l.name) : multi ? (l.main ? 'Main road' : 'Other road') : 'Road') + '</b><span>' + l.w.km + ' km · ≈ ' + esc(truckTime(l.w.min, l.w.km)) + ' by truck</span>' +
          (multi ? '<span class="rw-n">' + (l.n ? l.n + ' truck' + (l.n > 1 ? 's' : '') + ' on it' : 'no truck on it now') + '</span>' : '') +
          (l.quick ? '<em>Fastest</em>' : '') + '</' + (multi ? 'button' : 'div') + '>' : '') +
        '<div class="r-track"><div class="r-road"></div>' +
        // A / B with their trucks on the first lane; the other lanes start and end at a small A / B
        (i ? '<div class="r-end r-from r-ghost"><span class="node"><i>A</i></span><b>' + esc(r.from) + '</b></div>'
          : '<div class="r-end r-from">' + at('start') + '<span class="node"><i>A</i></span><b>' + esc(r.from || '?') + '</b><small>' + ICO.load + 'Loading point' + here('start') + '</small></div>') +
        zone(l.stops) +
        (i ? '<div class="r-end r-to r-ghost"><span class="node"><i>B</i></span><b>' + esc(r.to) + '</b></div>'
          : '<div class="r-end r-to">' + at('end') + '<span class="node"><i>B</i></span><b>' + esc(r.to || '?') + '</b><small>' + ICO.flag + 'Unloading point' + here('end') + '</small></div>') +
        '</div></div>').join('') +
      '</div></div>' +
      // colour guide: every status, how many of this route's vehicles have it
      '<div class="r-legend"><span class="rl-t">Colour guide</span>' + CATS.map(c =>
        '<span class="rl' + (counts[c.key] ? '' : ' zero') + '" style="--c:' + c.color + '"><i></i>' + esc(c.label) + ' <b>' + (counts[c.key] || 0) + '</b></span>').join('') +
      '<button type="button" class="rl-all">All colours ▾</button>' +
      '<span class="rl-key"><span class="node-mini">A</span> loading point · <span class="node-mini b">B</span> unloading point · ' + ICO.pin + ' where it is now</span></div>' +
      '</article>';
  }

  /* ---- the small window over a vehicle dot (hover on a computer, tap on a phone) ---- */
  let popTimer = null;
  function routePopHtml(v) {
    const p = S.active[v.vno], c = CAT[v.cat];
    const row = (ico, html) => html ? '<div class="rp-row"><span class="rp-i">' + ico + '</span><div>' + html + '</div></div>' : '';
    return '<div class="rp-head" style="--c:' + c.color + '">' + plate(v.vno) + '<span class="badge" style="--c:' + c.color + '">' + esc(c.label) + '</span>' +
      (v.late ? '<span class="badge late">Late</span>' : '') + '</div>' +
      row('📍', 'Now at <b>' + esc(v.cur || '—') + '</b>') +
      row('🛣️', v.from || v.to ? esc(v.from || '?') + ' → ' + esc(v.to || 'not set') + (v.item ? ' · ' + esc(v.item) : '') : '') +
      row('👤', v.driver ? '<b>' + esc(v.driver) + '</b>' + (v.driverId ? ' <span class="muted">' + esc(v.driverId) + '</span>' : '') + (v.phoneDigits ? '<br>' + esc(v.phoneDigits) : '') : '<span class="muted">No driver details</span>') +
      row('☎️', 'Caller <b>' + esc(v.callerName) + '</b>' + (v.callTime ? ' · called ' + esc(v.callTime) : '')) +
      row('📋', p && p.program ? 'Program <b>' + esc(p.program) + '</b>' + (p.informed === 'Yes' ? ' · <span class="m-ok">driver told ✓</span>' : '') : '') +
      row('💬', v.remarks ? '<i>“' + esc(v.remarks) + '”</i>' : '') +
      '<div class="rp-act">' +
      (v.phoneDigits ? '<a class="btn sm call-btn" href="tel:+91' + v.phoneDigits + '">' + ICO.phone + 'Call</a>' +
        '<a class="btn sm wa-btn" href="' + esc(waLink(v)) + '" target="_blank" rel="noopener">' + ICO.wa + 'WhatsApp</a>' : '') +
      '<button type="button" class="btn sm navy" data-rp-open="' + esc(v.vno) + '">Full details</button></div>';
  }
  function showRoutePop(dot) {
    const v = S.byVno[dot.dataset.v];
    if (!v) return;
    clearTimeout(popTimer);
    const pop = $('#rpop');
    if (pop.dataset.v !== v.vno || pop.hidden) { pop.innerHTML = routePopHtml(v); pop.dataset.v = v.vno; }
    pop.hidden = false;
    $$('.rdot.on').forEach(d => d.classList.remove('on'));
    dot.classList.add('on');
    // above the dot when there is room, else below; always inside the screen
    const r = dot.getBoundingClientRect(), w = pop.offsetWidth, h = pop.offsetHeight, m = 8;
    const left = Math.max(m, Math.min(window.innerWidth - w - m, r.left + r.width / 2 - w / 2));
    const above = r.top - h - 10 >= m;
    pop.style.left = left + 'px';
    pop.style.top = (above ? r.top - h - 10 : Math.min(window.innerHeight - h - m, r.bottom + 10)) + 'px';
    pop.style.setProperty('--ax', Math.max(14, Math.min(w - 14, r.left + r.width / 2 - left)) + 'px');
    pop.classList.toggle('below', !above);
  }
  function hideRoutePop(soon) {
    clearTimeout(popTimer);
    const go = () => { $('#rpop').hidden = true; $$('.rdot.on').forEach(d => d.classList.remove('on')); };
    if (soon) popTimer = setTimeout(go, 220); else go();
  }
  /** Route → "All vehicles" / "Dhan Trips" (v129): only the Dhan Markfed trucks on the roads and the map */
  function routeTabs() {
    const el = $('#routeSeg'), h = twoTabs('rtab', S.rtab);
    if (el.dataset.h !== h) { el.innerHTML = h; el.dataset.h = h; }
  }
  /** Dhan Trips: how many trucks of All vehicles the search finds that are not in this tab */
  function notDhanHits() {
    const q = norm(S.rq);
    return S.rtab !== 'dhan' || !q ? 0 : S.vehicles.filter(v => v.cat !== 'sold' && !isDhan(v) && (!S.f.caller || v.callerName === S.f.caller) && (!S.rcat || v.cat === S.rcat) && (rqHit(v, q) || norm(v.from + ' ' + v.to).includes(q))).length;
  }
  /** Dhan Trips: the trucks with no From / To in the sheet (empty, no program, repair…) by the place they stand at */
  function freeCard(vs) {
    if (!vs.length) return '';
    const by = {};
    vs.forEach(v => { const k = spellKey(v.cur) || '?', p = by[k] = by[k] || { name: v.cur || 'Location not written', vs: [] }; p.vs.push(v); });
    return '<section class="rfree"><h3>Not on a route <span class="n">' + vs.length + '</span><small>no From / To in the Calling Sheet — where they are now</small></h3>' +
      Object.values(by).sort((a, b) => b.vs.length - a.vs.length || a.name.localeCompare(b.name)).map(p => '<div class="rf-p"><b>' + ICO.pin + esc(p.name) + ' <span class="n">' + p.vs.length + '</span></b><div>' +
        byStatus(p.vs).map(v => '<button type="button" data-v="' + esc(v.vno) + '" style="--c:' + CAT[v.cat].color + '"><i></i>' + esc(v.vno) + ' <small>' + esc(CAT[v.cat].label) + '</small></button>').join('') + '</div></div>').join('') + '</section>';
  }
  function renderRoutes() {
    warmMap();
    routeTabs();
    const key = [S.ver, S.rtab, S.f.caller, S.rq, S.rcat, S.vehicles.length].join('|');
    if (key === S.routeKey) { if (S.rmode === 'map' && MAPS.routeMap) MAPS.routeMap.map.invalidateSize(); return; }
    S.routeKey = key;
    const list = $('#routeList');
    if (!S.vehicles.length) { list.innerHTML = '<div class="skeleton"></div><div class="skeleton"></div>'; return; }
    const g = routeGroups(), counts = {};
    g.routes.forEach(r => r.vs.forEach(v => { counts[v.cat] = (counts[v.cat] || 0) + 1; }));
    g.free.forEach(v => { counts[v.cat] = (counts[v.cat] || 0) + 1; });
    $('#routeLegend').innerHTML = CATS.filter(c => counts[c.key] || S.rcat === c.key).map(c =>
      '<button type="button" class="chip' + (S.rcat === c.key ? ' on' : '') + '" data-rcat="' + c.key + '" style="--c:' + c.color + '"><span class="sw"></span>' +
      esc(c.label) + ' <b>' + (counts[c.key] || 0) + '</b></button>').join('');
    // summary cards over the routes
    const onRoad = g.routes.reduce((s, r) => s + r.vs.length, 0);
    const kpi = (lbl, n, color, ico) => '<div class="rk" style="--c:' + color + '"><span class="rk-i">' + ico + '</span><b>' + n + '</b><small>' + esc(lbl) + '</small></div>';
    $('#routeSum').innerHTML = kpi('Routes', g.routes.length, 'var(--navy-3)', ICO.road) + kpi('Trucks on routes', onRoad, 'var(--orange)', ICO.truck) +
      ['running', 'loading', 'unloading', 'repair'].map(k => kpi(CAT[k].label, counts[k] || 0, CAT[k].color, ICO.truck)).join('');
    hideRoutePop();
    list.innerHTML = (g.routes.length ? g.routes.map((r, i) => { r.k = i; return routeCard(r); }).join('')
      : S.rtab === 'dhan' && !dhanVehicles().length ? '<div class="empty"><b>No Dhan Markfed vehicle now</b>No vehicle has DHAN MARKFED in the Item column of the Calling Sheet.</div>'
      : g.free.length ? '' : '<div class="empty"><b>No route found</b>' + (S.rq || S.rcat ? 'Clear the search / status to see all routes.' : '') + '</div>') +
      (S.rtab === 'dhan' ? freeCard(g.free) : g.noRoute ? '<p class="hint">' + g.noRoute + ' vehicle' + (g.noRoute > 1 ? 's have' : ' has') + ' no From / To in the Calling Sheet, so ' + (g.noRoute > 1 ? 'they are' : 'it is') + ' not on a route.</p>' : '');
    if (S.rmode === 'map') renderRouteMap();
  }

  /* =====================================================================
   *  Hub Analyzer — one place in the middle of a spider web, all its routes around it.
   *  Loading point X:  in  = empty trucks heading to X to load (their From is X), from where they are now,
   *                          + trucks whose program is X;  at = loading at X;  out = loaded from X, by To.
   *  Unloading point Y: in = loaded trucks on the way to Y, by From;  at = unloading at Y;
   *                     out = empty trucks leaving Y for their next loading point + next-load programs.
   * ===================================================================== */
  const HUB_COL = { load: { in: '#0e9fb8', out: '#16a34a' }, unload: { in: '#16a34a', out: '#0e9fb8' } };
  /** the sheet spells some places several ways (VIZIANAGRAM / VIZIANAGARAM / VIZIANGARAM):
   *  places whose letters differ only in vowels count as one, shown with the spelling used most */
  const spellBare = s => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  const spellLoose = s => spellBare(s).replace(/[AEIOU]/g, '');   // for search as you type only
  // a short name keeps its vowels (doubled letters still count once): PAUNI is not PUNE, PUNE / PUUNE are the same
  const spellKey = s => { const a = spellBare(s), k = a.replace(/[AEIOU]/g, ''); return !k || k.length >= 3 ? k : a.replace(/(.)\1+/g, '$1'); };
  /** how many letters must change to turn a into b (all of them vowels when both have the same spellKey) */
  function editDist(a, b) {
    if (a === b) return 0;
    let prev = Array.from({ length: b.length + 1 }, (x, j) => j);
    for (let i = 1; i <= a.length; i++) {
      const cur = [i];
      for (let j = 1; j <= b.length; j++) cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = cur;
    }
    return prev[b.length];
  }
  function hubGroups(list, key) {
    const m = {}, spell = {};
    list.forEach(x => {
      const name = x[key] || '—', k = spellKey(name) || name;
      (m[k] = m[k] || []).push(x.v);
      (spell[k] = spell[k] || {})[name] = (spell[k][name] || 0) + 1;
    });
    const best = k => Object.keys(spell[k]).sort((a, b) => spell[k][b] - spell[k][a] || a.length - b.length)[0];
    return Object.keys(m).map(k => ({ place: best(k), vs: m[k] })).sort((a, b) => b.vs.length - a.vs.length || a.place.localeCompare(b.place));
  }
  function hubData(mode, hubName) {
    const at = [], inn = [], out = [], used = new Set(), hub = spellKey(hubName);
    const live = S.vehicles.filter(v => v.cat !== 'sold');
    const is = s => !!s && spellKey(s) === hub;
    if (mode === 'load') {
      live.forEach(v => {
        if (v.cat === 'loading' && (is(v.from) || (!v.from && is(v.cur)))) { at.push(v); used.add(v.vno); }
        else if (v.cat === 'empty' && is(v.from)) { inn.push({ v: v, at: v.cur || '—' }); used.add(v.vno); }
        else if (is(v.from) && ['running', 'unloading', 'loadnd'].includes(v.cat)) { out.push({ v: v, to: v.to || 'Not set' }); used.add(v.vno); }
      });
      // trucks given a program to this place are coming here too
      const h = norm(hubName);
      live.forEach(v => {
        const p = S.active[v.vno];
        if (used.has(v.vno) || !p || !p.program || !['unloading', 'noprog', 'empty'].includes(v.cat) || !norm(p.program).includes(h)) return;
        inn.push({ v: v, at: v.cur || v.to || '—', prog: true });
      });
    } else {
      live.forEach(v => {
        if (v.cat === 'unloading' && is(v.to)) {
          at.push(v);
          const p = S.active[v.vno];
          if (p && p.program) out.push({ v: v, to: up(p.program).slice(0, 24), prog: true });
        } else if (is(v.to) && ['running', 'loadnd'].includes(v.cat)) inn.push({ v: v, from: v.from || '—' });
        else if (v.cat === 'empty' && is(v.cur)) out.push({ v: v, to: v.from || 'Not set' });
      });
    }
    return { at: at, inn: hubGroups(inn, mode === 'load' ? 'at' : 'from'), out: hubGroups(out, 'to'),
      nIn: inn.length, nOut: out.length, progs: new Set(inn.concat(out).filter(x => x.prog).map(x => x.v.vno)) };
  }
  /** hubs to choose from, busiest first */
  function hubList(mode) {
    const spell = {}; // one entry per place, named with its most used spelling
    S.vehicles.forEach(v => {
      if (v.cat === 'sold') return;
      const name = mode === 'load' ? v.from : v.to;
      if (!name || !['loading', 'running', 'unloading', 'empty', 'loadnd'].includes(v.cat)) return;
      const k = spellKey(name);
      (spell[k] = spell[k] || {})[name] = (spell[k][name] || 0) + 1;
    });
    return Object.keys(spell).map(k => {
      const n = Object.keys(spell[k]).sort((a, b) => spell[k][b] - spell[k][a] || a.length - b.length)[0], d = hubData(mode, n);
      return { name: n, n: d.nIn + d.at.length + d.nOut };
    }).filter(h => h.n).sort((a, b) => b.n - a.n || a.name.localeCompare(b.name));
  }
  /** where a truck is right now, said short: "at hub" / "reached" (already at the row's place) / its current location */
  function hubNow(v, place) {
    const k = spellKey(v.cur);
    if (!k) return '';
    return k === spellKey(S.hub) ? 'at hub' : place && k === spellKey(place) ? 'reached' : v.cur;
  }
  /** a row's trucks by where they are now: "KORAPUT ×3 · MANPUR · +2" */
  function hubNowLine(vs, place) {
    const gs = hubGroups(vs.map(v => ({ v: v, now: hubNow(v, place) })).filter(x => x.now), 'now');
    if (!gs.length) return '';
    const one = g => esc(g.place) + (g.vs.length > 1 ? ' ×' + g.vs.length : '');
    return gs.slice(0, 2).map(one).join(' · ') + (gs.length > 2 ? ' · +' + (gs.length - 2) : '');
  }
  /** truck pills: 🚚 BA42 (📋 = program given), and with a place given also where it is now */
  function hubTrucks(vs, progs, place) {
    return vs.map(v => {
      const now = place === undefined ? '' : hubNow(v, place);
      return '<button type="button" class="rdot rd-' + v.cat + '" data-v="' + esc(v.vno) + '" style="--c:' + CAT[v.cat].color + '" aria-label="' + esc(v.vno + ', ' + CAT[v.cat].label + (v.cur ? ', now at ' + v.cur : '')) + '">' +
        ICO.truck + '<span>' + esc(shortNo(v.vno)) + (progs.has(v.vno) ? ' 📋' : '') + '</span>' +
        (now ? '<small class="hf-at-now' + (now === 'reached' || now === 'at hub' ? ' ok' : '') + '">' + ICO.pin + esc(now) + '</small>' : '') + '</button>';
    }).join('');
  }
  /** one side of the flow: slim place rows (📍 name · status bar · count) that open to show their trucks;
   *  the busiest 7, then "+ N more" */
  function hubSide(side, d) {
    const gs = side === 'in' ? d.inn : d.out, max = 7, all = S.hubAll[side];
    const show = all || gs.length <= max ? gs : gs.slice(0, max - 1), more = gs.length - show.length;
    const bar = vs => {
      const c = {};
      vs.forEach(v => { c[v.cat] = (c[v.cat] || 0) + 1; });
      return '<span class="hf-bar">' + CATS.filter(k => c[k.key]).map(k => '<i style="--c:' + k.color + ';flex-grow:' + c[k.key] + '"></i>').join('') + '</span>';
    };
    const load = S.hmode === 'load';
    const empty = side === 'in' ? 'No truck is on the way here right now.' : load ? 'No loaded truck from here right now.' : 'No truck is leaving from here right now.';
    // coming to load: the place already is where the trucks are now; everywhere else say it under the name
    const sayNow = !(load && side === 'in');
    return (gs.length ? show.map((g, i) => {
      const now = sayNow ? hubNowLine(g.vs, g.place) : '';
      return '<div class="hf-item">' +
      '<button type="button" class="hf-row ' + (i % 2 ? 'pk' : 'yl') + '" data-hrow="' + side + '|' + esc(g.place) + '" data-n="' + g.vs.length + '" title="Tap to see the trucks">' +
      ICO.pin + '<span class="hf-nm"><b>' + esc(g.place) + '</b>' + (now ? '<small class="hf-now" title="Where these trucks are now"><i>now</i> ' + now + '</small>' : '') + '</span>' +
      bar(g.vs) + '<span class="hf-n">' + g.vs.length + '</span></button>' +
      '<div class="hf-trucks hr-trucks">' + hubTrucks(g.vs, d.progs, sayNow ? g.place : undefined) + '</div></div>';
    }).join('') +
      (more ? '<button type="button" class="hf-more" data-hmore="' + side + '">+ ' + more + ' more place' + (more > 1 ? 's' : '') + '</button>' : '')
      : '<p class="hf-none">' + empty + '</p>');
  }
  /** the whole picture in one piece: coming from → hub → going to (on a phone: top to bottom) */
  function hubFlow(d, mode) {
    const load = mode === 'load', col = HUB_COL[mode];
    const s = k => (k === 1 ? '' : 's');
    return '<section class="hflow2" style="--ci:' + col.in + ';--co:' + col.out + '">' +
      '<div class="hf-grid2">' +
        '<div class="hf-col in"><div class="hf-lh">⬇ ' + (load ? 'Coming to load · now at' : 'Coming to unload · from') + ' <span>' + d.nIn + ' truck' + s(d.nIn) + '</span></div>' + hubSide('in', d) + '</div>' +
        '<div class="hf-lane"></div>' +
        '<div class="hf-hubcol"><div class="hf-hub" role="button" tabindex="0" data-hubbox="1" title="Tap to see the trucks here">' +
          '<small>' + (load ? 'Loading point' : 'Unloading point') + '</small><b>' + esc(S.hub) + '</b>' +
          '<div class="hf-hc"><span class="ci">⬅ ' + d.nIn + '</span><span class="ca">' + d.at.length + ' ' + (load ? 'loading' : 'unloading') + '</span><span class="co">' + d.nOut + ' ➡</span></div>' +
          (d.at.length ? '<em>tap: trucks here</em>' : '') + '</div></div>' +
        '<div class="hf-lane"></div>' +
        '<div class="hf-col out"><div class="hf-lh">' + (load ? 'Loaded · going to' : 'After unloading · going to') + ' ⬆ <span>' + d.nOut + ' truck' + s(d.nOut) + '</span></div>' + hubSide('out', d) + '</div>' +
        '<svg class="hf-links" aria-hidden="true"></svg>' +
      '</div>' +
      '<div class="hf-at" hidden><div class="hf-lh">' + (load ? 'Loading at ' : 'Unloading at ') + esc(S.hub) + ' now <span>' + d.at.length + ' truck' + s(d.at.length) + '</span></div>' +
        '<div class="hr-trucks">' + hubTrucks(d.at, d.progs) + '</div></div>' +
      '</section>';
  }
  /** elbow lines with arrows: every "from" row → hub box, hub box → every "to" row;
   *  on a phone (top to bottom): both columns of places join into the hub, the hub forks out to both columns */
  function drawHubLinks() {
    const gr = $('#hubBody .hf-grid2');
    if (!gr) return;
    const svg = $('.hf-links', gr);
    if (getComputedStyle(svg).display === 'none') return;
    const R = gr.getBoundingClientRect(), H = $('.hf-hub', gr).getBoundingClientRect();
    svg.setAttribute('width', R.width); svg.setAttribute('height', R.height);
    svg.setAttribute('viewBox', '0 0 ' + R.width + ' ' + R.height);
    const mk = (id, side) => '<marker id="' + id + '" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="8" markerHeight="8" markerUnits="userSpaceOnUse" orient="auto"><path class="hf-ah ' + side + '" d="M0 0L10 5L0 10z"/></marker>';
    const defs = '<defs>' + mk('hfArrIn', 'in') + mk('hfArrOut', 'out') + '</defs>';
    const width = n => (1.6 + Math.min(4, Math.sqrt(n) * 1.05)).toFixed(1);
    if (getComputedStyle(gr).display !== 'grid') {
      // phone: down one column, round the corner, across to the middle, down into the hub (and the other way out)
      const down = (x1, y1, my, x2, y2) => {
        if (Math.abs(x2 - x1) < 1) return 'M' + x1 + ' ' + y1 + ' V' + y2;
        const r = Math.min(8, Math.abs(x2 - x1) / 2, my - y1, y2 - my), sx = x2 > x1 ? 1 : -1;
        return 'M' + x1 + ' ' + y1 + ' V' + (my - r) + ' Q' + x1 + ' ' + my + ' ' + (x1 + sx * r) + ' ' + my +
          ' H' + (x2 - sx * r) + ' Q' + x2 + ' ' + my + ' ' + x2 + ' ' + (my + r) + ' V' + y2;
      };
      const lanes = $$('.hf-lane', gr).map(l => l.getBoundingClientRect()), xc = H.left + H.width / 2 - R.left;
      const cols = into => {   // each column of places: its centre, how many trucks, where its last place ends
        const sel = into ? '.hf-col.in' : '.hf-col.out', c = {}, col = $(sel, gr).getBoundingClientRect();
        // an opened place and "+ more" span both columns: a line has to start below them
        const wide = Math.max(0, ...$$(sel + ' .hf-item.open, ' + sel + ' .hf-more', gr).map(e => e.getBoundingClientRect().bottom));
        $$(sel + ' .hf-row', gr).forEach(row => {
          const r = row.getBoundingClientRect();
          if (r.width > col.width * 0.7) return;
          const x = Math.round(r.left + r.width / 2 - R.left), k = c[x] = c[x] || { x: x, n: 0, end: 0 };
          k.n += +row.dataset.n || 0;
          k.end = Math.max(k.end, r.bottom, wide);
        });
        return Object.values(c);
      };
      const path = (p, side, n, k) => '<path class="hf-l ' + side + '" d="' + p + '" stroke-width="' + width(n) + '" marker-end="url(#' + (side === 'in' ? 'hfArrIn' : 'hfArrOut') + ')"/>' +
        '<path class="hf-dash" d="' + p + '"/>' +
        [0, 0.7].map(t => '<circle class="hf-mover ' + side + '" r="3.4"><animateMotion dur="1.4s" begin="-' + (t + k * 0.35).toFixed(2) + 's" repeatCount="indefinite" path="' + p + '"/></circle>').join('');
      let out = defs;
      if (lanes[0]) {
        const L = lanes[0], my = L.top + L.height / 2 - R.top, y2 = H.top - R.top - 2;
        out += cols(true).map((c, k) => path(down(c.x, c.end - R.top, my, xc, y2), 'in', c.n, k)).join('');
      }
      if (lanes[1]) {
        const L = lanes[1], y1 = H.bottom - R.top, my = L.top + L.height / 2 - R.top, y2 = L.bottom - R.top - 2;
        out += cols(false).map((c, k) => path(down(xc, y1, my, c.x, y2), 'out', c.n, k)).join('');
      }
      svg.innerHTML = out;
      return;
    }
    const elbow = (x1, y1, mx, x2, y2) => {
      if (Math.abs(y2 - y1) < 1) return 'M' + x1 + ' ' + y1 + ' H' + x2;
      const r = Math.min(9, Math.abs(y2 - y1) / 2, Math.abs(mx - x1), Math.abs(x2 - mx)), sy = y2 > y1 ? 1 : -1, sx = x2 > x1 ? 1 : -1;
      return 'M' + x1 + ' ' + y1 + ' H' + (mx - sx * r) + ' Q' + mx + ' ' + y1 + ' ' + mx + ' ' + (y1 + sy * r) +
        ' V' + (y2 - sy * r) + ' Q' + mx + ' ' + y2 + ' ' + (mx + sx * r) + ' ' + y2 + ' H' + x2;
    };
    const lines = (into) => {
      const rows = $$((into ? '.hf-col.in' : '.hf-col.out') + ' .hf-row', gr), n = rows.length;
      return rows.map((row, i) => {
        const r = row.getBoundingClientRect(), ry = r.top + r.height / 2 - R.top;
        const hy = H.top - R.top + H.height * (i + 1) / (n + 1);   // spread along the hub box side
        const w = width(+row.dataset.n);
        const x1 = into ? r.right - R.left : H.right - R.left, x2 = into ? H.left - R.left - 2 : r.left - R.left - 2;
        const mx = x1 + (x2 - x1) * (n > 1 ? 0.25 + 0.5 * (into ? i : n - 1 - i) / (n - 1) : 0.5);
        const p = elbow(x1, into ? ry : hy, mx, x2, into ? hy : ry);
        return '<path class="hf-l ' + (into ? 'in' : 'out') + '" d="' + p + '" stroke-width="' + w + '" marker-end="url(#' + (into ? 'hfArrIn' : 'hfArrOut') + ')"/><path class="hf-dash" d="' + p + '"/>';
      }).join('');
    };
    svg.innerHTML = defs + lines(true) + lines(false);
  }
  function renderHub() {
    warmMap();
    const body = $('#hubBody'), narrow = body.clientWidth < 760;
    const key = [S.ver, S.hmode, S.hub, S.vehicles.length, narrow, JSON.stringify(S.hubAll)].join('|');
    if (key === S.hubKey) { drawHubLinks(); if (S.hview === 'map' && MAPS.hubMap) MAPS.hubMap.map.invalidateSize(); return; }
    S.hubKey = key;
    $$('#hubSeg [data-hmode]').forEach(b => b.classList.toggle('on', b.dataset.hmode === S.hmode));
    if (!S.vehicles.length) { body.innerHTML = '<div class="skeleton"></div>'; return; }
    const hubs = hubList(S.hmode);
    if (!hubs.length) { body.innerHTML = '<div class="empty"><b>No hub found</b>The Calling Sheet has no From / To yet.</div>'; return; }
    S.hub = (hubs.find(h => spellKey(h.name) === spellKey(S.hub)) || hubs[0]).name;
    $('#hubSel').innerHTML = hubs.map(h => '<option value="' + esc(h.name) + '"' + (h.name === S.hub ? ' selected' : '') + '>' + esc(h.name) + ' (' + h.n + ')</option>').join('');
    $('#hubChips').innerHTML = hubs.slice(0, narrow ? 6 : 10).map(h => '<button type="button" class="chip' + (h.name === S.hub ? ' on' : '') + '" data-hub="' + esc(h.name) + '">' + esc(h.name) + ' <b>' + h.n + '</b></button>').join('');
    const d = hubData(S.hmode, S.hub), col = HUB_COL[S.hmode], load = S.hmode === 'load';
    const stat = (lbl, n, sub, c) => '<div class="hst" style="--c:' + c + '"><b>' + n + '</b><span>' + esc(lbl) + '</span><small>' + esc(sub) + '</small></div>';
    body.innerHTML =
      '<div class="hub-stats">' +
        stat(load ? 'Coming to load' : 'Coming to unload', d.nIn, 'from ' + d.inn.length + ' place' + (d.inn.length === 1 ? '' : 's'), col.in) +
        stat(load ? 'Loading here now' : 'Unloading here now', d.at.length, S.hub, 'var(--navy-3)') +
        stat(load ? 'Loaded, going out' : 'Leaving after unloading', d.nOut, 'to ' + d.out.length + ' place' + (d.out.length === 1 ? '' : 's'), col.out) +
      '</div>' + hubFlow(d, S.hmode) +
      '<p class="hint hf-key">Tap a place to see its trucks · tap the hub for the trucks there · 📋 = program given · <b>now</b> = where the trucks are right now<span class="hk-lines"> · thicker line = more trucks</span></p>';
    requestAnimationFrame(drawHubLinks);
    setTimeout(drawHubLinks, 400); // again once the fonts have settled
    if (S.hview === 'map') renderHubMap(d);
  }

  /* =====================================================================
   *  Map — Route and Hub Analyzer on a real map (OpenStreetMap through Leaflet, loaded only when
   *  the map is opened). The Calling Sheet has place names, not GPS, so a vehicle stands at its
   *  current location's town. Where each place is comes from places.js; a name missing there is
   *  looked up once on OpenStreetMap (one name a second at most) and remembered in this browser.
   * ===================================================================== */
  const PLACES = window.VPT_PLACES || {};
  const placeAlts = {};  // spellKey → every different point under it: SELUR (Gadchiroli) and SALUR (Andhra) are both "SLR"
  const placeNms = {};   // spellKey → [[letters, point], …] — to check a spelling is really close
  Object.keys(PLACES).forEach(k => {
    const s = spellKey(k), p = PLACES[k], l = placeAlts[s] = placeAlts[s] || [];
    (placeNms[s] = placeNms[s] || []).push([spellBare(k), p]);
    if (!l.some(q => q.join() === p.join())) l.push(p);
  });
  /** a known place spelled a little differently (at most 2 vowels): KESKAAL → KESKAL, VIZIANGARAM → VIZIANAGARAM.
   *  More than that is another place, looked up by itself (KARADA is not KURUD) */
  function nearSpell(name) {
    const l = placeNms[spellKey(name)];
    if (!l) return null;
    const b = spellBare(name);
    let best = null, bd = 3;
    l.forEach(([n, p]) => { const d = editDist(n, b); if (d < bd) { bd = d; best = p; } });
    return best;
  }
  const GEO_KEY = 'vpt_geo_v1';
  const geoMem = store.get(GEO_KEY, {});
  Object.keys(geoMem).forEach(n => { if (!geoMem[n].ll && Date.now() - geoMem[n].t > 14 * 864e5) delete geoMem[n]; }); // ask again after two weeks
  /** [lat, lng] of a place name, or null. loose: only look in what is known (for free text such as programs) */
  function placeLL(name, loose) {
    const n = up(name), k = spellKey(n);
    if (!k || n === '—') return null;
    if (PLACES[n]) return PLACES[n];
    const near = nearSpell(n);
    if (near) return near;
    const made = madePlace(n, k);   // a new place set in Route Finder (here, or the end of a saved drawn road)
    if (made) return made;
    if (geoMem[n] && geoMem[n].ll) return geoMem[n].ll;   // found on OpenStreetMap before ("not found" there: still try the known places inside the name)
    // a known place inside a longer name: "BHANDARA STM", "GADCHIROULI LAHERI M", "KONSARI LOADING"
    const w = n.split(/[^A-Z0-9]+/).filter(Boolean);
    for (let len = Math.min(3, w.length); len >= 1; len--) {
      for (let i = 0; i + len <= w.length; i++) {
        const part = w.slice(i, i + len).join(''), hit = spellLoose(part).length >= 3 && nearSpell(part);
        if (hit) return hit;
      }
    }
    if (!loose && !geoMem[n]) geoAsk(n);
    return null;
  }
  /** the office said this place is right on this route although it is far off the straight way (places.js VPT_ROUTE_OK) */
  const ROUTE_OK = {}, ROUTE_VIA = {};   // ROUTE_VIA: from>to → those places (each makes a way of the route)
  Object.keys(window.VPT_ROUTE_OK || {}).forEach(k => {
    const [f, t] = k.split('>').map(spellKey);
    window.VPT_ROUTE_OK[k].forEach(p => { ROUTE_OK[f + '>' + t + ':' + spellKey(p)] = true; });
    ROUTE_VIA[f + '>' + t] = window.VPT_ROUTE_OK[k];
  });
  const routeOk = (from, to, place) => !!ROUTE_OK[spellKey(from) + '>' + spellKey(to) + ':' + spellKey(place)];
  /** a place on the way from a to b: its own point, unless that is far off the way and another place of nearly the same
   *  name is on it — "SELUR" on Vizag → Shree Cement is Salur (Andhra), on Konsari → Raipur it is Selur (Gadchiroli) */
  function placeOn(name, a, b, loose) {
    const own = placeLL(name, loose), alts = placeAlts[spellKey(name)];
    if (!own || !alts || alts.length < 2 || !a || !b || a.join() === b.join()) return own;
    const way = Math.max(60, kmApart(a, b) * 0.25), off = p => alongLine([a, b], p).off;
    if (off(own) <= way) return own;
    const best = alts.reduce((x, p) => (off(p) < off(x) ? p : x), own);
    return off(best) <= way ? best : own;
  }
  const geoQ = [];
  let geoBusy = false, geoAsked = 0;
  // not places: never looked up (OpenStreetMap would find some office / garage somewhere)
  const NOT_PLACE = /\b(OFFICE|GARAGE|WORKSHOP|HOME|YARD|PARKING|DEPOT|PLANT|SITE|AGRO|ARGO|PUMP|SERVICE|STAND|HOTEL|DHABA|REPAIR)\b/;
  // what OpenStreetMap may answer with: a town / village / area, not a shop or a building
  const GEO_KINDS = ['city', 'town', 'village', 'hamlet', 'suburb', 'quarter', 'neighbourhood', 'municipality', 'city_district', 'county', 'district', 'state_district', 'locality', 'industrial'];
  function geoAsk(n) {
    if (geoQ.includes(n) || geoAsked >= 25 || !/[A-Z]{3}/.test(n) || NOT_PLACE.test(n)) return;
    geoQ.push(n);
    geoRun();
  }
  async function geoRun() {
    if (geoBusy) return;
    geoBusy = true;
    while (geoQ.length) {
      const n = geoQ.shift();
      geoAsked++;
      try {
        // only around where the fleet runs (Maharashtra → Jharkhand, Telangana / Andhra → Chhattisgarh)
        const r = await fetch('https://nominatim.openstreetmap.org/search?format=jsonv2&limit=6&countrycodes=in&viewbox=75.5,24,89,15.5&bounded=1&q=' + encodeURIComponent(n));
        const j = r.ok ? await r.json() : null;
        if (j) {
          // many villages share a name: take the one nearest the middle of the fleet's area (Raipur side) —
          // a town / city counts ~150 km nearer than a village of the same name (TUMSAR = the town, not a village near Gondia)
          const far = x => Math.hypot(x.lat - 20.8, x.lon - 81) - (/^(city|town|municipality)$/.test(x.addresstype) ? 1.4 : 0);
          const hit = j.filter(x => GEO_KINDS.includes(x.addresstype)).sort((a, b) => far(a) - far(b))[0];
          geoMem[n] = { ll: hit ? [+(+hit.lat).toFixed(4), +(+hit.lon).toFixed(4)] : null, t: Date.now() };
          store.set(GEO_KEY, geoMem);
          if (hit) mapSoon();
        }
      } catch (e) { /* offline: asked again next time */ }
      await new Promise(res => setTimeout(res, 1200));
    }
    geoBusy = false;
  }
  /* ---- roads: the real road between two places, like Google Maps (OSRM — OpenStreetMap's free route finder).
   *  Today's routes come with the site (roads.js); a new pair is asked for once and kept in this browser. */
  const ROADS = window.VPT_ROADS || {};
  const ROAD_KEY = 'vpt_roads_v1';
  const roadMem = store.get(ROAD_KEY, {});
  Object.keys(roadMem).forEach(k => { if (!roadMem[k][0] && Date.now() - roadMem[k][1] > 7 * 864e5) delete roadMem[k]; });
  const roadPts = {};   // decoded once per pair
  /** Google's "encoded polyline" (5 decimals) ⇄ [[lat, lng], …] */
  function polyDecode(s) {
    const out = [];
    let i = 0, lat = 0, lng = 0;
    while (i < s.length) {
      for (let k = 0; k < 2; k++) {
        let r = 0, sh = 0, b;
        do { b = s.charCodeAt(i++) - 63; r |= (b & 31) << sh; sh += 5; } while (b >= 32);
        const d = r & 1 ? ~(r >> 1) : r >> 1;
        if (k) lng += d; else lat += d;
      }
      out.push([lat / 1e5, lng / 1e5]);
    }
    return out;
  }
  function polyEncode(pts) {
    let o = '', pl = 0, pg = 0;
    const e = v => { v = v < 0 ? ~(v << 1) : v << 1; let s = ''; while (v >= 32) { s += String.fromCharCode((32 | (v & 31)) + 63); v >>= 5; } return s + String.fromCharCode(v + 63); };
    pts.forEach(p => { const la = Math.round(p[0] * 1e5), lo = Math.round(p[1] * 1e5); o += e(la - pl) + e(lo - pg); pl = la; pg = lo; });
    return o;
  }
  /** fewer points, same shape (Douglas–Peucker, tol in degrees: 0.0012 ≈ 130 m) */
  function simplify(pts, tol) {
    if (pts.length < 3) return pts;
    const keep = new Uint8Array(pts.length), st = [[0, pts.length - 1]];
    keep[0] = keep[pts.length - 1] = 1;
    while (st.length) {
      const [s, e] = st.pop(), y1 = pts[s][0], x1 = pts[s][1], dx = pts[e][1] - x1, dy = pts[e][0] - y1, L = dx * dx + dy * dy;
      let md = 0, mi = -1;
      for (let i = s + 1; i < e; i++) {
        const t = L ? Math.max(0, Math.min(1, ((pts[i][1] - x1) * dx + (pts[i][0] - y1) * dy) / L)) : 0;
        const d = Math.hypot(pts[i][1] - x1 - t * dx, pts[i][0] - y1 - t * dy);
        if (d > md) { md = d; mi = i; }
      }
      if (md > tol) { keep[mi] = 1; st.push([s, mi], [mi, e]); }
    }
    return pts.filter((p, i) => keep[i]);
  }
  const roadKey = (a, b) => a.join(',') + '>' + b.join(',');
  /** the road a → b as { pts, km, min } (min = car time from OSRM), or null — then asked for once, the map redraws when it comes */
  function road(a, b) {
    if (!a || !b || a.join() === b.join()) return null;
    const k = roadKey(a, b), r = ROADS[k] || roadMem[k];
    if (!r) { roadAsk(k, a, b); return null; }
    if (!r[0]) return null;   // no road found between them
    return roadPts[k] || (roadPts[k] = { pts: polyDecode(r[0]), km: r[1], min: r[2] });
  }
  /** the road a → b only when it is already known (roads.js / this browser): the road view never goes asking */
  function roadKnown(a, b) {
    if (!a || !b || a.join() === b.join()) return null;
    const k = roadKey(a, b), r = ROADS[k] || roadMem[k];
    if (!r || !r[0]) return null;
    return roadPts[k] || (roadPts[k] = { pts: polyDecode(r[0]), km: r[1], min: r[2] });
  }
  /* ---- the other ways from a to b, like Google Maps' route choices: OSRM's alternatives (roads.js VPT_ALTS, a new pair
   *  is asked for once and kept in this browser) — [[road, km, car minutes], …], [] when there is no other way */
  const ALTS = window.VPT_ALTS || {};
  const ALT_KEY = 'vpt_alts_v1';
  const altMem = store.get(ALT_KEY, {});
  Object.keys(altMem).forEach(k => { if (!Array.isArray(altMem[k]) && Date.now() - altMem[k] > 7 * 864e5) delete altMem[k]; });   // not found: ask again after a week
  function roadAlts(a, b) {
    if (!a || !b || a.join() === b.join()) return [];
    const k = roadKey(a, b), r = ALTS[k] || altMem[k];
    if (!r) { roadAsk(k, a, b, true); return []; }
    return Array.isArray(r) ? r.map((x, i) => roadPts[k + '#' + i] || (roadPts[k + '#' + i] = { pts: polyDecode(x[0]), km: x[1], min: x[2] })) : [];
  }
  /** the point of a line nearest to p: how far along the line it is (along / total, km) and how far p is from it (off, km) */
  function alongLine(pts, p) {
    const kx = Math.cos(p[0] * Math.PI / 180);
    let along = 0, off = Infinity, run = 0;
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i];
      const ax = (a[1] - p[1]) * kx, ay = a[0] - p[0], dx = (b[1] - a[1]) * kx, dy = b[0] - a[0], L = dx * dx + dy * dy, seg = Math.sqrt(L) * 111;
      const t = L ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / L)) : 0, x = ax + t * dx, y = ay + t * dy, d = Math.sqrt(x * x + y * y) * 111;
      if (d < off) { off = d; along = run + t * seg; }
      run += seg;
    }
    return { along: along, total: run, off: off };
  }
  const roadQ = [];
  let roadBusy = false, roadAsked = 0;
  function roadAsk(k, a, b, alts) {   // alts: OSRM's other ways too (the road comes with them)
    if (roadAsked >= 40 || roadQ.some(x => x[0] === k && x[3] === !!alts)) return;
    roadQ.push([k, a, b, !!alts]);
    roadRun();
  }
  async function roadRun() {
    if (roadBusy) return;
    roadBusy = true;
    while (roadQ.length) {
      const [k, a, b, alts] = roadQ.shift();
      if (alts ? ALTS[k] || altMem[k] : ROADS[k] || roadMem[k]) continue;   // came meanwhile with another answer
      roadAsked++;
      try {
        const r = await fetch('https://router.project-osrm.org/route/v1/driving/' + a[1] + ',' + a[0] + ';' + b[1] + ',' + b[0] + '?overview=full&geometries=polyline' + (alts ? '&alternatives=3' : ''));
        const j = r.ok ? await r.json() : null;
        if (j) {
          const ok = j.code === 'Ok' && j.routes.length > 0;
          const pack = rt => [polyEncode(simplify(polyDecode(rt.geometry), 0.0012)), Math.round(rt.distance / 1000), Math.round(rt.duration / 60)];
          if (!ROADS[k]) roadMem[k] = ok ? pack(j.routes[0]) : [0, Date.now()];
          store.set(ROAD_KEY, roadMem);
          if (alts) { altMem[k] = ok ? j.routes.slice(1).map(pack) : Date.now(); store.set(ALT_KEY, altMem); }
          if (ok) mapSoon();
        }
      } catch (e) { /* offline / busy: asked again next time */ }
      await new Promise(res => setTimeout(res, 1100));
    }
    roadBusy = false;
  }
  /** a loaded lorry is much slower than OSRM's car: 1.4 × the car time, and never faster than 45 km/h on average */
  function truckTime(min, km) {
    const m = Math.round(Math.max(min * 1.4, (km || 0) * 60 / 45)), h = Math.floor(m / 60);
    return ((h ? h + ' hr ' : '') + (m % 60 || !h ? (m % 60) + ' min' : '')).trim();
  }
  /** the point on a road nearest to p, if it is within maxKm (a truck in a town on the road stands on the road) */
  function snapOn(pts, p, maxKm) {
    let best = null, bd = Infinity;
    const kx = Math.cos(p[0] * Math.PI / 180);
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i];
      const ax = (a[1] - p[1]) * kx, ay = a[0] - p[0], dx = (b[1] - a[1]) * kx, dy = b[0] - a[0], L = dx * dx + dy * dy;
      const t = L ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / L)) : 0, x = ax + t * dx, y = ay + t * dy, d = x * x + y * y;
      if (d < bd) { bd = d; best = [+(a[0] + t * (b[0] - a[0])).toFixed(4), +(a[1] + t * (b[1] - a[1])).toFixed(4)]; }
    }
    return best && Math.sqrt(bd) * 111 <= maxKm ? best : null;
  }
  /* ---- live GPS (v118 + Code.gs fleet-19): where each vehicle really is, from Tata FleetEdge through the Apps Script —
   *  only for somebody logged in, only while a map or a vehicle's details are open, once a minute. A vehicle FleetEdge
   *  does not know, or not heard of for a day, stays at its Calling Sheet town as before. */
  S.gps = { on: !!store.get('vpt_gps_on', false), track: Number(store.get('vpt_gps_track', 0)) || 0, first: '', n: 0, at: 0, asked: 0, busy: false, err: '', by: {} };
  const GPS_MS = 60000, GPS_DAY = 86400, GPS_NOW = 1800;   // seen in the last half hour = live, in the last day = still used
  const gpsAge = g => Date.now() / 1000 - g.t;
  const gpsOf = v => { const g = v && S.gps.by[v.vno]; return g && (!g.t || gpsAge(g) < GPS_DAY) ? g : null; };
  const gpsFresh = g => !!g.t && gpsAge(g) < GPS_NOW;
  const PLACE_PTS = (() => { const at = {}; Object.keys(PLACES).forEach(k => { const c = PLACES[k].join(); at[c] = at[c] || [k, PLACES[k]]; }); return Object.values(at); })();
  /** a GPS point in words: the nearest place the map knows — "KESHKAL", or "KESHKAL · 14 km" when that far from it */
  function gpsPlace(g) {
    if (g.near == null) {
      let km = Infinity, name = '';
      PLACE_PTS.forEach(p => { const d = kmApart(g.ll, p[1]); if (d < km) { km = d; name = p[0]; } });
      g.near = !name ? '' : km < 1.5 ? name : name + ' · ' + Math.max(2, Math.round(km)) + ' km';
    }
    return g.near;
  }
  function gpsAgo(g) {
    if (!g.t) return 'time not given';
    const m = Math.max(0, Math.round(gpsAge(g) / 60));
    return m < 2 ? 'just now' : m < 60 ? m + ' min ago' : Math.floor(m / 60) + ' hr ago';
  }
  /** "42 km/h · just now" / "standing, engine off · 12 min ago" / "last seen 3 hr ago" */
  function gpsText(g) {
    if (g.t && !gpsFresh(g)) return 'last seen ' + gpsAgo(g);
    return (g.sp >= 3 ? g.sp + ' km/h' : 'standing' + (g.on === 1 ? ', engine on' : g.on === 0 ? ', engine off' : '')) + ' · ' + gpsAgo(g);
  }
  const gpsMoving = g => g && gpsFresh(g) && g.sp >= 3;
  /** km from the town the sheet says to the GPS place (0 = the sheet has no place the map knows): the call is old, or the
   *  place told was not right */
  function gpsOff(v, g) {
    const t = v.cur && placeOn(v.cur, placeLL(v.from, true), placeLL(v.to, true), true);
    return t ? Math.round(kmApart(t, g.ll)) : 0;
  }
  /** the line in a vehicle's details */
  function gpsHtml(vno) {
    const G = S.gps, v = S.byVno[vno], g = v && gpsOf(v);
    if (!G.on || !v) return '';
    if (!g) return '<div class="gps-line off">📡 ' + (G.at ? 'No live GPS for this vehicle from FleetEdge' : G.err ? 'Live GPS did not come: ' + esc(G.err) : 'Reading live GPS…') + '</div>';
    const off = gpsOff(v, g);
    return '<div class="gps-line' + (gpsFresh(g) ? '' : ' old') + '"><div class="gps-t"><i></i><b>Live GPS</b> <span>' + esc(gpsText(g)) + '</span></div>' +
      '<div class="gps-p">' + esc(gpsPlace(g) || g.ll.join(', ')) + (g.fuel != null ? '<small> · fuel ' + g.fuel + '%</small>' : '') + '</div>' +
      (off > 40 ? '<div class="gps-w">⚠ Calling Sheet says ' + esc(v.cur) + ' — ' + off + ' km from here</div>' : '') +
      '<div class="gps-b"><button type="button" class="btn sm navy" data-gpsmap="' + esc(vno) + '">Show on the map</button><button type="button" class="btn sm" data-gpsplay="' + esc(vno) + '">Play Back</button>' +
      '<a class="btn sm" target="_blank" rel="noopener" href="https://www.google.com/maps?q=' + g.ll.join(',') + '">Google Maps</a></div></div>';
  }
  /* ---- Board → "Live GPS": only the vehicles FleetEdge sends, on a map of their own and as cards — where each one is,
   *  how fast, and how far that is from the place the Calling Sheet says ---- */
  /** a tab with its count; key: 'btab' (Board) / 'rtab' (Route) */
  const tabHtml = (key, k, on, html, n) => '<button type="button" role="tab" data-' + key + '="' + k + '" aria-selected="' + (on === k) + '"' + (on === k ? ' class="on"' : '') + '>' + html + (n == null ? '' : ' <span class="n">' + n + '</span>') + '</button>';
  const twoTabs = (key, on) => tabHtml(key, 'all', on, 'All vehicles', S.vehicles.filter(v => v.cat !== 'sold').length) + tabHtml(key, 'dhan', on, 'Dhan Trips', dhanVehicles().length);
  /** "All vehicles" / "Dhan Trips" / "Live GPS" (only once the live GPS is on) over the Board. Returns: is it the Live GPS one? */
  function boardTabs() {
    const G = S.gps, el = $('#boardSeg'), gps = G.on && S.btab === 'gps', n = G.at ? Object.keys(G.by).length : G.n;
    const on = gps ? 'gps' : S.btab === 'dhan' ? 'dhan' : 'all';
    const h = twoTabs('btab', on) + (G.on ? tabHtml('btab', 'gps', on, '<i class="gdot"></i>Live GPS', n || null) : '');
    el.hidden = false;
    if (el.dataset.h !== h) { el.innerHTML = h; el.dataset.h = h; }
    return gps;
  }
  /** a vehicle FleetEdge sends that is not in the Calling Sheet: just its number */
  const gpsStray = no => ({ vno: no, cat: 'other', stray: true, search: norm(no), callerName: '', from: '', to: '', cur: '', where: '', item: '', driver: '', phoneDigits: '', remarks: '' });
  const GSTATE = [['move', 'Moving', '#16a34a'], ['stand', 'Standing', '#2563eb'], ['old', 'No signal for 30 min', '#d97706', 'No signal']];
  const gpsState = g => (!gpsFresh(g) ? 'old' : gpsMoving(g) ? 'move' : 'stand');
  /** a small card beside the map (phone: in a strip over it); a tap opens the vehicle on the map, all its details are there */
  function gpsCard(x) {
    const v = x.v, g = x.g, st = GSTATE.find(s => s[0] === x.st), sub = [v.stray ? 'Not in the Calling Sheet' : CAT[v.cat].label, g.fuel != null ? 'fuel ' + g.fuel + '%' : '', gpsAgo(g)].filter(Boolean).join(' · ');
    return '<article class="gcard g-' + x.st + '" tabindex="0" ' + (gpsOf(v) ? 'data-gfly' : v.stray ? 'data-gfplay' : 'data-v') + '="' + esc(v.vno) + '">' +
      '<div class="gc-top">' + plate(v.vno) + '<span class="gc-sp" style="--c:' + st[2] + '"><i></i>' + esc(x.st === 'move' ? g.sp + ' km/h' : x.st === 'stand' ? (g.on === 1 ? 'Engine on' : 'Standing') : 'Old signal') + '</span></div>' +
      '<div class="gc-at">' + ICO.pin + '<b>' + esc(gpsPlace(g) || g.ll.join(', ')) + '</b></div>' +
      '<div class="gc-l"><small>' + esc(sub) + '</small><button type="button" class="gc-pb" data-gfplay="' + esc(v.vno) + '" title="Play Back" aria-label="Play Back of ' + esc(v.vno) + '">▶</button></div>' +
      (x.off > 40 ? '<div class="gps-w">⚠ ' + x.off + ' km from the sheet’s place</div>' : '') + '</article>';
  }
  /** the open vehicle's card stands out */
  const gpsMark = () => { const gp = MAPS.gpsMap && MAPS.gpsMap.gp; $$('#boardList .gcard').forEach(c => c.classList.toggle('on', !!gp && (c.dataset.gfly || c.dataset.gfplay || c.dataset.v) === gp.no)); };
  function renderGpsBoard() {
    const G = S.gps, f = S.f, list = $('#boardList'), tiles = $('#kpis'), line = $('#resultLine');
    loadGps();
    // the minute is in it: "2 min ago" goes on counting
    const key = ['gps', S.ver, f.caller, f.q, S.gfil, G.at, G.err, !!S.auth.token, S.vehicles.length, Math.floor(Date.now() / 60000)].join('|');
    if (key === S.boardKey) return;
    S.boardKey = key;
    if (!G.at) {
      tiles.innerHTML = line.innerHTML = '';
      list.innerHTML = !S.auth.token ? '<div class="empty"><b>Log in to see the live GPS</b><button type="button" class="btn navy" data-glogin>Log in</button></div>'
        : G.err ? '<div class="empty"><b>Live GPS did not come</b>' + esc(G.err) + '<br>It is asked again by itself.</div>'
        : '<div class="skeleton"></div><div class="skeleton"></div><div class="skeleton"></div>';
      return;
    }
    const q = norm(f.q), all = Object.keys(G.by).map(no => { const v = S.byVno[no] || gpsStray(no), g = G.by[no]; return { v: v, g: g, st: gpsState(g), off: gpsOff(v, g) }; })
      .filter(x => (!f.caller || x.v.callerName === f.caller) && (!q || rqHit(x.v, q) || norm(gpsPlace(x.g)).includes(q)));
    const is = { move: x => x.st === 'move', stand: x => x.st === 'stand', old: x => x.st === 'old', far: x => x.off > 40 };
    const tile = (k, t, c, tip) => { const n = k ? all.filter(is[k]).length : all.length; return '<button type="button" class="kpi' + (k ? '' : ' total') + (S.gfil === k ? ' on' : '') + (n ? '' : ' zero') + '" data-gfil="' + k + '" title="' + (tip || t) + '" style="--c:' + c + '"><span class="k-lbl">' + t + '</span><span class="k-n">' + n + '</span></button>'; };
    tiles.innerHTML = tile('', 'All', 'var(--orange)') + GSTATE.map(s => tile(s[0], s[3] || s[1], s[2], s[1])).join('') + tile('far', 'Not at sheet place', '#dc2626', 'More than 40 km from where the Calling Sheet says');
    const xs = all.filter(x => !S.gfil || is[S.gfil](x)).sort((a, b) => a.v.vno.localeCompare(b.v.vno));
    // the callers as one small box; it is left alone while it is open, only the words beside it change
    const mine = Object.keys(G.by).map(no => S.byVno[no]).filter(Boolean), opt = (k, t, n) => '<option value="' + esc(k) + '"' + (f.caller === k ? ' selected' : '') + '>' + esc(t) + ' (' + n + ')</option>';
    const pick = '<select data-gcaller aria-label="Caller">' + opt('', 'All callers', Object.keys(G.by).length) + S.callers.map(c => opt(c, c, mine.filter(v => v.callerName === c).length)).join('') + '</select>';
    if (line.dataset.pick !== pick || !line.querySelector('[data-gcaller]')) { line.innerHTML = '<span data-gl></span>' + pick; line.dataset.pick = pick; }
    line.querySelector('[data-gl]').innerHTML = (f.caller || f.q || S.gfil ? '<button type="button" class="btn link sm" data-gclear>' + (f.q ? '“' + esc(f.q) + '” ✕ ' : '') + 'Show all</button> ' : '') +
      (G.err ? '<b class="gps-w" title="' + esc(G.err) + '">⚠ not renewed since ' + clock(new Date(G.at)) + '</b>' : '<i>read <b>' + clock(new Date(G.at)) + '</b></i>');
    list.innerHTML = !xs.length ? '<div class="empty"><b>No vehicle with live GPS here</b>' + (f.caller ? 'None of ' + esc(f.caller) + '’s vehicles. ' : '') + 'Tap “Show all”.</div>'
      : GSTATE.map(s => { const g = xs.filter(x => x.st === s[0]), id = 'gps:' + s[0]; return !g.length ? '' : '<section class="group' + (S.closed.has(id) ? ' closed' : '') + '">' +
        '<button type="button" class="g-head" data-group="' + id + '" style="--c:' + s[2] + '"><span class="sw"></span><h3>' + s[1] + '</h3><span class="n">' + g.length + '</span>' + ICO.chev + '</button>' +
        '<div class="g-body gcards">' + g.map(gpsCard).join('') + '</div></section>'; }).join('');
    gpsMark();
    gpsBoardMap(xs.map(x => x.v).filter(gpsOf));   // not heard of for a day: only its card
  }
  /** the map over the cards: the same vehicles = only their places move (not under an open window), others = drawn anew */
  async function gpsBoardMap(vs) {
    const seq = S.gmapSeq = (S.gmapSeq || 0) + 1, sig = vs.map(v => v.vno).join();
    $('#gpsMapWrap').hidden = !vs.length;
    if (!vs.length) return;
    let m = MAPS.gpsMap;
    if (m && m.sig === sig && m.map.getContainer().clientWidth && m.wide === m.map.getContainer().clientWidth) { m.vs = vs; gpsMarks('gpsMap'); return; }
    try { m = await mapFor('gpsMap'); } catch (e) { $('#gpsMap').innerHTML = '<div class="mp-loading">The map could not load — the list is complete.</div>'; return; }
    if (S.view !== 'board' || S.btab !== 'gps' || seq !== S.gmapSeq) { m.sig = ''; return; }   // a newer drawing of it is on its way
    m.sig = sig; m.wide = m.map.getContainer().clientWidth;
    truckMarks(m, vs);
    const pts = [];
    m.trucks.eachLayer(l => pts.push([l.getLatLng().lat, l.getLatLng().lng]));
    m.padX = 48; m.padB = window.innerWidth <= 760 ? 125 : 30;   // a phone: the strip of cards is over the map's foot
    mapFit(m, pts, sig, false);
    declutterSoon(m);
  }
  /** the line under a map: how many trucks stand at their GPS place, and since when */
  function gpsNote(vs) {
    const G = S.gps, town = 'trucks stand at their current location from the Calling Sheet (town, not GPS). ';
    if (!G.on) return town;
    if (!G.at) return G.err ? '⚠ Live GPS did not come (' + esc(G.err) + ') — ' + town : 'reading live GPS… until then ' + town;
    const n = (vs || []).filter(gpsOf).length, k = (vs || []).length - n;
    return '📡 <b>Live GPS</b> from FleetEdge for ' + n + ' of ' + (n + k) + ' trucks, read ' + clock(new Date(G.at)) + (G.err ? ' <b>(not renewed: ' + esc(G.err) + ')</b>' : '') +
      (k ? '; the other ' + k + ' stand at their Calling Sheet town' : '') + '. “KESHKAL · 14 km” = 14 km from Keshkal. ';
  }
  const gpsWanted = () => !document.hidden && ((S.view === 'board' && S.btab === 'gps') || (S.view === 'route' && S.rmode === 'map') || (S.view === 'hub' && S.hview === 'map') || !!S.detail);
  async function loadGps() {
    const G = S.gps;
    if (LOCAL || !G.on || !S.auth.token || G.busy || Date.now() - G.asked < (G.err ? 1.5 * GPS_MS : Object.values(MAPS).some(m => m.gp) ? 13000 : GPS_MS)) return;   // a vehicle's panel is open: every 15 s
    G.busy = true; G.asked = Date.now();
    const first = !G.at;
    try {
      const r = await api('fleetLive', { token: S.auth.token }), by = {};
      (r.v || []).forEach(x => { by[x[0]] = { ll: [x[1], x[2]], sp: x[3] || 0, on: x[4], t: x[5] || 0, fuel: x[6] == null ? null : Math.round(x[6]), fuel1: x[6], dir: x[7],
        since: x[8] || 0, odo: x[9], tank: x[10], def: x[11], bat: x[12], hrs: x[13], vin: x[14] || '', lit: x[15] }; });   // from Code.gs "fleet-22"; litres "fleet-23"
      G.by = by; G.at = r.at || Date.now(); G.err = r.err || '';
    } catch (e) {
      G.err = String((e && e.message) || e);
      if (e.code === 'auth') { logoutLocal(); openLogin(); }
    }
    G.busy = false;
    gpsShow(first && !!G.at);
  }
  /** new places: the open details' GPS line, the trucks on the open map (the first time the whole map: a searched truck
   *  is flown to where it really is) */
  function gpsShow(all) {
    $$('[data-gps]').forEach(el => { el.innerHTML = gpsHtml(el.dataset.gps); });
    Object.values(MAPS).forEach(m => { if (m.gp) gpRefresh(m); });   // the vehicle's panel on a map
    if (S.view === 'board') { renderBoard(); return; }
    if (all && S.view === 'route' && S.rmode === 'map') { renderRouteMap(); return; }
    if (all && S.view === 'hub' && S.hview === 'map' && S.hub) { renderHubMap(hubData(S.hmode, S.hub)); return; }
    ['routeMap', 'hubMap'].forEach(id => { if (MAPS[id]) gpsMarks(id); });
  }
  function gpsMarks(id) {
    const m = MAPS[id], el = m.map.getContainer(), nt = $('#' + id + 'Note [data-gpsnote]');
    if (!m.vs || !el.clientWidth) return;
    if (nt) nt.innerHTML = gpsNote(m.vs);
    clearTimeout(m.gpsT);
    // a window or a fanned-out group is open, or the map is moving: not from under the finger — a little later
    if (el.querySelector('.leaflet-popup') || m.trucks._spiderfied || el.classList.contains('mp-moving')) { m.gpsT = setTimeout(() => gpsMarks(id), 3000); return; }
    m.trucks.clearLayers();
    truckMarks(m, m.vs);
    declutterSoon(m);
  }

  /** where a truck stands on the map: its live GPS place, else exactly the place written as its current location (v125:
   *  no longer moved onto its road — "MUL" in the sheet stands at Mul) */
  function truckAt(v) {
    const gp = gpsOf(v);
    return gp ? gp.ll : truckTown(v);
  }
  /** the town a truck is in now (loading / unloading ones with no current location: their From / To) */
  function truckTown(v) {
    const name = v.cur || (v.cat === 'loading' ? v.from : v.cat === 'unloading' ? v.to : '');
    if (!name) return null;
    placeLL(name);   // looks a new name up on OpenStreetMap
    return placeOn(name, placeLL(v.from, true), placeLL(v.to, true), true);
  }
  const kmApart = (a, b) => Math.hypot(a[0] - b[0], (a[1] - b[1]) * Math.cos(a[0] * Math.PI / 180)) * 111;
  /** where a truck is going next: a loaded one to its To, an empty one to its From (the loading point it heads to) */
  function truckNext(v) {
    if (['running', 'loadnd'].includes(v.cat)) return v.to;
    if (v.cat === 'empty') return v.from;
    return '';
  }
  /** trucks standing away from every road on the map get their own road: from where they are now to where they go
   *  (target(v) → [lat, lng]), a thinner line in the same colour, so no truck floats alone. Returns the legs drawn. */
  function legLines(m, vs, target, o) {
    const legs = {};
    vs.forEach(v => {
      const a = truckTown(v), b = target(v);
      if (!a || !b || kmApart(a, b) < 15) return;
      const gp = gpsOf(v), at = gp ? gp.ll : a;
      if (gp && kmApart(gp.ll, a) > 40) return;   // it is not at the sheet's town: no way drawn from there
      const f = placeLL(v.from, true), t = placeLL(v.to, true), own = road(f, t), ok = own && m.drawn.has(roadKey(f, t));
      if (ok && (m.ways[roadKey(f, t)] || [own.pts]).some(pts => snapOn(pts, at, 30))) return;   // already on a road shown
      const k = roadKey(a, b);
      if (m.drawn.has(k)) return;
      (legs[k] = legs[k] || { a: a, b: b, name: v.cur || '', vs: [] }).vs.push(v);
    });
    return Object.values(legs).map(l => {
      const n = l.vs.length;
      l.rd = flowLine(m, l.a, l.b, { color: o.color(l.vs[0]), edge: o.edge ? o.edge(l.vs[0]) : '#fff', n: n, look: 'leg',
        tip: esc((l.name || '?') + ' → ' + o.name(l.vs[0])) + ' · ' + n + ' truck' + (n > 1 ? 's' : '') + ' on the way (from where ' + (n > 1 ? 'they are' : 'it is') + ' now)' });
      return l;
    });
  }

  let mapT = null;
  function mapSoon() {
    clearTimeout(mapT);
    mapT = setTimeout(() => {
      if (S.view === 'route' && S.rmode === 'map') renderRouteMap();
      else if (S.view === 'route') { if (!roadQ.length) { S.routeKey = ''; renderRoutes(); } }   // the road view: once all asked-for ways / roads came (no jumping page)
      else if (S.view === 'draw') renderDraw();   // Route Finder: a From / To just found on OpenStreetMap
      else if (S.view === 'hub' && S.hview === 'map' && S.hub) renderHubMap(hubData(S.hmode, S.hub));
    }, 600);
  }

  const addCss = href => { const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = href; document.head.appendChild(l); return l; };
  const addJs = src => new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = src; s.onload = () => res(s); s.onerror = () => { s.remove(); rej(new Error(src)); };
    document.head.appendChild(s);
  });
  let leaflet = null;
  /** Leaflet + its marker-cluster add-on (trucks in nearby towns merge into one count when zoomed out) */
  function loadLeaflet() {
    if (leaflet) return leaflet;
    const cdn = 'https://cdnjs.cloudflare.com/ajax/libs/', css = [addCss(cdn + 'leaflet/1.9.4/leaflet.min.css'), addCss(cdn + 'leaflet.markercluster/1.5.3/MarkerCluster.css')];
    leaflet = addJs(cdn + 'leaflet/1.9.4/leaflet.min.js').then(() => addJs(cdn + 'leaflet.markercluster/1.5.3/leaflet.markercluster.js')).then(() => window.L)
      .catch(() => { leaflet = null; css.forEach(x => x.remove()); throw new Error('map'); });
    return leaflet;
  }
  let glLib = null;
  /** MapLibre + its Leaflet bridge, which draw OpenFreeMap's map (free, no key, no limits, commercial use allowed);
   *  false when the phone has no WebGL or it does not load — then the map uses OpenStreetMap's own tiles */
  function loadGL() {
    if (glLib) return glLib;
    let webgl = false;
    try { const c = document.createElement('canvas'); webgl = !!(c.getContext('webgl2') || c.getContext('webgl')); } catch (e) { /* no WebGL */ }
    if (!webgl) return (glLib = Promise.resolve(false));
    const npm = 'https://cdn.jsdelivr.net/npm/';
    addCss(npm + 'maplibre-gl@5.22.0/dist/maplibre-gl.css');
    // MapLibre comes at the same time as Leaflet (it does not need it); only the bridge waits for both
    glLib = Promise.all([addJs(npm + 'maplibre-gl@5.22.0/dist/maplibre-gl.js'), loadLeaflet()])
      .then(() => addJs(npm + '@maplibre/maplibre-gl-leaflet@0.1.4/leaflet-maplibre-gl.js'))
      .then(() => { mapProtocol(window.maplibregl); return !!window.L.maplibreGL; }).catch(() => false);
    return glLib;
  }
  /** start fetching the map's code and look while the page is open on Route / Hub Analyzer (the Map button then opens at once) */
  let mapWarm = false;
  function warmMap() {
    if (mapWarm) return;
    mapWarm = true;
    const go = () => { if (!satOn()) { loadGL(); mapStyle(true); } };
    if (window.requestIdleCallback) requestIdleCallback(go, { timeout: 2500 }); else setTimeout(go, 800);
  }

  /* ---- the map's own copy: OpenFreeMap's server answers slowly in India (~35 KB/s in a browser, a whole map took
   *  20–60 s), so the clean map of the fleet's area (zoom 3–8 = the whole map down to district level, India 72–90° E,
   *  14–27° N), its relief, road-sign pictures and letters come with the site (map/ — same fast place as the site).
   *  Closer in (or far away) the tiles still come from OpenFreeMap, and each is kept in this browser
   *  (Cache Storage, without the weekly version in its name — so it opens at once the next time, even after an update). */
  const SITE = location.href.replace(/[#?].*$/, '').replace(/[^/]*$/, '');
  const OFM = 'https://tiles.openfreemap.org/';
  const MAP_VER = '20261214_190122_pt';   // the OpenFreeMap week the tiles in map/t were copied from
  const MAP_HERE = { W: 72, E: 90, N: 27, S: 14, t: [3, 8], ne: [0, 6] };
  const MAP_FONTS = /^Noto Sans (Regular|Bold|Italic)$/, MAP_RANGES = /^(0-255|256-511|8192-8447)$/;
  const CAN_GUNZIP = typeof DecompressionStream === 'function';
  const tileXY = (lon, lat, z) => {
    const n = 2 ** z, r = lat * Math.PI / 180;
    return [Math.floor((lon + 180) / 360 * n), Math.floor((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2 * n)];
  };
  /** is this tile in map/ ? (kind 't' = the map, 'ne' = the relief) */
  function mapHere(kind, z, x, y) {
    const zz = MAP_HERE[kind];
    if (z < zz[0] || z > zz[1] || (kind === 't' && !CAN_GUNZIP)) return false;
    const a = tileXY(MAP_HERE.W, MAP_HERE.N, z), b = tileXY(MAP_HERE.E, MAP_HERE.S, z);
    return x >= a[0] && x <= b[0] && y >= a[1] && y <= b[1];
  }
  const gunzip = buf => new Response(new Blob([buf]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  async function localBytes(path, signal) {
    const r = await fetch(SITE + 'map/' + path, { signal });
    if (!r.ok) throw new Error(path);
    const b = await r.arrayBuffer(), h = new Uint8Array(b, 0, Math.min(2, b.byteLength));
    return h[0] === 0x1f && h[1] === 0x8b ? gunzip(b) : b;   // the map tiles are kept gzipped (half the size)
  }
  let ofmTiles = null;
  /** OpenFreeMap's tile address of this week (it changes with every weekly update) — asked once a day */
  function ofmTemplate() {
    if (ofmTiles) return ofmTiles;
    const had = store.get('vpt_ofm_tiles', null), last = had ? had.u : OFM + 'planet/' + MAP_VER + '/{z}/{x}/{y}.pbf';
    if (had && Date.now() - had.t < 864e5) return (ofmTiles = Promise.resolve(had.u));
    return (ofmTiles = fetchWithTimeout(OFM + 'planet', {}, 15000).then(r => r.json())
      .then(j => { const u = j.tiles[0]; store.set('vpt_ofm_tiles', { u: u, t: Date.now() }); return u; }).catch(() => last));
  }
  let tileBox = null, tilePuts = 0;
  const openTileBox = () => tileBox || (tileBox = (window.caches ? caches.open('vpt-map-ofm') : Promise.reject(new Error('no cache'))).catch(() => null));
  /** a file from OpenFreeMap, kept in this browser under a name without the week (the newest 900 are kept) */
  async function remoteBytes(key, url, signal) {
    const box = await openTileBox();
    if (box) { const hit = await box.match(key).catch(() => null); if (hit) return hit.arrayBuffer(); }
    const r = await fetch(url, { signal });
    if (!r.ok) throw new Error(url);
    const b = await r.arrayBuffer();
    if (box) {
      box.put(key, new Response(b.slice(0))).catch(() => {});
      if (++tilePuts % 60 === 0) box.keys().then(ks => Promise.all(ks.slice(0, Math.max(0, ks.length - 900)).map(k => box.delete(k)))).catch(() => {});
    }
    return b;
  }
  /** vpt://t/z/x/y (map), vpt://ne/z/x/y (relief), vpt://fonts/<font>/<range> (letters): from map/ when it is there */
  function mapProtocol(gl) {
    if (!gl || gl._vpt) return;
    gl._vpt = true;
    gl.addProtocol('vpt', async (params, ctl) => {
      const u = params.url.replace(/^vpt:\/\//, ''), signal = ctl && ctl.signal;
      let m = /^(t|ne)\/(\d+)\/(\d+)\/(\d+)/.exec(u);
      if (m) {
        const kind = m[1], z = +m[2], x = +m[3], y = +m[4], zxy = z + '/' + x + '/' + y;
        if (mapHere(kind, z, x, y)) {
          try { return { data: await localBytes(kind + '/' + zxy + (kind === 't' ? '.pbf' : '.jpg'), signal) }; } catch (e) { if (signal && signal.aborted) throw e; }
        }
        const url = kind === 't' ? (await ofmTemplate()).replace('{z}', z).replace('{x}', x).replace('{y}', y) : OFM + 'natural_earth/ne2sr/' + zxy + '.png';
        return { data: await remoteBytes(OFM + 'keep/' + kind + '/' + zxy, url, signal) };
      }
      m = /^fonts\/([^/]+)\/(\d+-\d+)/.exec(u);
      if (m) {
        const font = decodeURIComponent(m[1]).split(',')[0].trim(), range = m[2];
        if (MAP_FONTS.test(font) && MAP_RANGES.test(range)) {
          try { return { data: await localBytes('fonts/' + font.replace(/ /g, '-') + '/' + range + '.pbf', signal) }; } catch (e) { if (signal && signal.aborted) throw e; }
        }
        return { data: await remoteBytes(OFM + 'keep/fonts/' + encodeURIComponent(font) + '/' + range, OFM + 'fonts/' + encodeURIComponent(font) + '/' + range + '.pbf', signal) };
      }
      throw new Error('vpt: ' + u);
    });
  }
  /** the map underneath: OpenFreeMap's clean map (free, no key, no limits, commercial use allowed), drawn by MapLibre.
   *  On phones it draws at most 2× sharp (3× phones would do 2.25× the work for no visible gain).
   *  Only a phone without WebGL gets OpenStreetMap's plain tiles instead. */
  const OSM_DATA = 'Data &copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>';
  /** the fleet maps in colour, as Google Maps / Tata FleetEdge show India: cream land, green forests and national parks,
   *  blue water, yellow-orange highways, white roads. OpenFreeMap's "liberty" with these colours (fetched once and
   *  coloured before it is drawn — no flash of other colours), without 3-D buildings and shop icons (lighter, smoother) */
  const FLEET_COLOURS = {
    background: { 'background-color': '#f3f1e9' },
    natural_earth: { 'raster-opacity': ['interpolate', ['linear'], ['zoom'], 0, 0.7, 5, 0.55, 7, 0.3] },
    park: { 'fill-color': '#a9d8a0', 'fill-opacity': 0.75, 'fill-outline-color': '#7cc275' },
    landcover_wood: { 'fill-color': '#bfe2b1', 'fill-opacity': 0.85 },
    landcover_grass: { 'fill-color': '#d3ebc4', 'fill-opacity': 0.6 },
    landcover_wetland: { 'fill-color': '#c4e3d8' },
    landuse_residential: { 'fill-color': ['interpolate', ['linear'], ['zoom'], 9, '#e6e2d8', 12, '#eeebe4'] },
    water: { 'fill-color': '#aadaff' },
    waterway_river: { 'line-color': '#9fd2fb' },
    waterway_other: { 'line-color': '#a9d6fb' },
    road_motorway: { 'line-color': '#f8c45a' },
    road_motorway_casing: { 'line-color': '#dd9a2f' },
    road_motorway_link: { 'line-color': '#f8c45a' },
    road_trunk_primary: { 'line-color': '#fddc8c' },
    road_trunk_primary_casing: { 'line-color': '#e3ac55' },
    road_secondary_tertiary: { 'line-color': '#ffffff' },
    road_secondary_tertiary_casing: { 'line-color': '#d8d2c2' },
    bridge_motorway: { 'line-color': '#f8c45a' },
    bridge_trunk_primary: { 'line-color': '#fddc8c' },
    boundary_3: { 'line-color': '#a8a0c2' },
    label_state: { 'text-color': '#8b7fae' }
  };
  const FLEET_DROP = /^(building-3d|poi_r\d+|poi_transit|road_one_way_arrow)/;
  // place names in English letters only (the Hindi / Odia / Telugu line under them came out broken and needed big font files)
  const LATIN_NAME = ['coalesce', ['get', 'name:latin'], ['get', 'name:en'], ['get', 'name']];
  const mapStyles = {};
  /** OpenFreeMap's "liberty" look from map/style.json, reading its tiles / relief / letters / road signs through the
   *  site's own copy (vpt://, see mapProtocol). colour: the fleet maps' Google-like colours (FLEET_COLOURS).
   *  If map/ cannot be read: OpenFreeMap's own style, as before */
  function mapStyle(colour) {
    const k = colour ? 'colour' : 'plain';
    if (mapStyles[k]) return mapStyles[k];
    const fix = st => {
      if (colour) {
        st.layers = st.layers.filter(l => !FLEET_DROP.test(l.id));
        st.layers.forEach(l => { if (FLEET_COLOURS[l.id]) l.paint = Object.assign(l.paint || {}, FLEET_COLOURS[l.id]); });
      }
      return st;
    };
    return (mapStyles[k] = fetch(SITE + 'map/style.json').then(r => { if (!r.ok) throw new Error('style'); return r.json(); }).then(st => {
      st.sources.openmaptiles = { type: 'vector', tiles: ['vpt://t/{z}/{x}/{y}'], minzoom: 0, maxzoom: 14 };
      if (st.sources.ne2_shaded) st.sources.ne2_shaded.tiles = ['vpt://ne/{z}/{x}/{y}'];
      st.glyphs = 'vpt://fonts/{fontstack}/{range}';
      st.sprite = SITE + 'map/sprite/ofm';
      st.layers.forEach(l => { const tf = l.layout && l.layout['text-field']; if (tf && JSON.stringify(tf).includes('name:nonlatin')) l.layout['text-field'] = LATIN_NAME; });
      return fix(st);
    }).catch(() => fetch(OFM + 'styles/liberty').then(r => r.json()).then(fix).catch(() => 'liberty')));
  }
  // style: a style made above (an object), or the name of one of OpenFreeMap's own
  const cleanMap = (L, style) => L.maplibreGL({ style: typeof style === 'object' ? style : 'https://tiles.openfreemap.org/styles/' + (style || 'liberty'), pixelRatio: LITE ? 1 : Math.min(window.devicePixelRatio || 1, 2),
    padding: LITE ? 0.02 : IS_PHONE ? 0.08 : 0.15, fadeDuration: IS_PHONE ? 0 : 300,
    attribution: '<a href="https://openfreemap.org" target="_blank" rel="noopener">OpenFreeMap</a> &copy; <a href="https://www.openmaptiles.org/" target="_blank" rel="noopener">OpenMapTiles</a> ' + OSM_DATA });
  const plainMap = L => L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, referrerPolicy: 'strict-origin-when-cross-origin',
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a>' });
  /** the satellite photo (Esri), with road lines and place names over it. The photo is months or years old, not live. */
  function satMap(L) {
    const u = 'https://server.arcgisonline.com/ArcGIS/rest/services/', o = x => Object.assign({ maxZoom: 18, keepBuffer: IS_PHONE ? 1 : 2, updateWhenIdle: IS_PHONE }, x);
    return [L.tileLayer(u + 'World_Imagery/MapServer/tile/{z}/{y}/{x}', o({ zIndex: 2, attribution: 'Satellite photo &copy; <a href="https://www.esri.com" target="_blank" rel="noopener">Esri</a>, Maxar, Earthstar Geographics' })),
      L.tileLayer(u + 'Reference/World_Transportation/MapServer/tile/{z}/{y}/{x}', o({ zIndex: 3, minZoom: 7, maxNativeZoom: 16, opacity: .7 })),
      L.tileLayer(u + 'Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}', o({ zIndex: 4, minZoom: 5, maxNativeZoom: 17 }))];
  }
  const satOn = () => !!store.get('vpt_sat', false);   // one choice for every map, kept
  /** the background of the map in #el: the clean map, or the satellite photo. Says "Loading the map…" until it has drawn (a
   *  few seconds the first time). Gives back set(satellite?); the old background goes when the new one is there */
  function addBaseMap(L, map, style) {
    const el = map.getContainer();
    let base = null, gm = null, sat = null, now = null, turn = 0;
    // the bridge resizes its box when the map changes size (full screen, turning the phone) but not the drawing in it
    map.on('resize', () => setTimeout(() => {
      if (!base || !gm || !map.hasLayer(base)) return;
      base._resizeContainer();
      gm.resize();
      base._update();
    }, 80));
    return on => {
      if (on === now) return;
      now = on;
      const my = ++turn, end = () => {
        if (my !== turn) return;
        el.classList.remove('mp-busy');
        if (on && base) { map.removeLayer(base); base = gm = null; }
        if (!on && sat) { sat.forEach(x => map.removeLayer(x)); sat = null; }
      };
      el.classList.add('mp-busy');
      el.classList.toggle('mp-sat', on);
      const b = el.querySelector('.mp-satb');
      if (b) { b.lastChild.textContent = on ? 'Map' : 'Satellite'; b.title = on ? 'Back to the map' : 'Satellite photo'; }
      if (on) {
        if (!sat) { sat = satMap(L); sat[0].once('load', () => setTimeout(end, 250)); sat.forEach(x => x.addTo(map)); setTimeout(end, 6000); } else end();
        return;
      }
      if (base) { end(); return; }
      Promise.all([loadGL(), mapStyle(style === 'colour')]).then(([ok, st]) => {
        if (my !== turn) return;
        base = (ok ? cleanMap(L, st) : plainMap(L)).addTo(map);
        gm = ok && base.getMaplibreMap && base.getMaplibreMap();
        if (!gm) { end(); return; }
        gm.once('idle', end);
        setTimeout(end, 8000);
      });
    };
  }
  /** ⛶ the map over the whole screen (phones: the back button closes it again) */
  function mapFull(el, on) {
    if (el.classList.contains('mp-full') === on) return;
    el.classList.toggle('mp-full', on);
    document.body.classList.toggle('map-full', on);
    const b = el.querySelector('.mp-fs');
    if (b) { b.textContent = on ? '✕' : '⛶'; b.title = on ? 'Close full screen' : 'Full screen'; }
    if (on) try { history.pushState({ vpt: 'map' }, ''); } catch (e) { /* ignore */ }
    const m = Object.values(MAPS).find(x => x.map.getContainer() === el);
    if (m) setTimeout(() => m.map.invalidateSize(), 60);
  }
  /** a ring in the trucks' status colours with their count in the middle */
  /** several trucks: a pill with one count per status, each in its status colour (3 Running · 1 Unloading = 🟢3 🟣1) */
  function pillHtml(vs) {
    const c = {};
    vs.forEach(v => { c[v.cat] = (c[v.cat] || 0) + 1; });
    return '<div class="mk-pill">' + CATS.filter(x => c[x.key]).map(x => '<i style="--c:' + x.color + '">' + c[x.key] + '</i>').join('') + '</div>';
  }
  /** a status in a few letters, for the truck cards on the map */
  const CAT_SHORT = { loading: 'Loading', unloading: 'Unloading', running: 'Running', empty: 'Empty', noprog: 'No program', repair: 'Repair',
    halted: 'Halted', loadnd: 'Load·No drv', emergency: 'Emergency', other: 'Other' };
  const byStatus = vs => vs.slice().sort((a, b) => CAT[a.cat].i - CAT[b.cat].i || a.vno.localeCompare(b.vno));
  const CARD_Z = 10, CARD_MAX = 6;   // zoomed in this far, every place opens into a card with its trucks (the first 6)
  const MAPS = {};
  /** the map in #id (made once): the clean map underneath, layers for lines, places and trucks */
  async function mapFor(id, plain) {   // plain: no Trucks / Route lines switch (the Route Finder's drawing map)
    if (!satOn()) { loadGL(); mapStyle(!plain); }   // the clean map's code and look come at the same time as Leaflet
    const L = await loadLeaflet();
    let m = MAPS[id];
    if (!m) {
      const el = $('#' + id);
      el.innerHTML = '';
      // the mouse wheel zooms in / out around the cursor, half a level per notch
      const map = L.map(el, { scrollWheelZoom: true, wheelPxPerZoomLevel: 120, wheelDebounceTime: 30, zoomSnap: 0.5, minZoom: 4, maxZoom: 18, tapTolerance: 20 }).setView([21.5, 82], 6);
      map.attributionControl.setPrefix(false);
      const setBase = addBaseMap(L, map, plain ? 'liberty' : 'colour');   // drawing roads: every road; the fleet maps: Google-like colours
      // while the map moves the running dashes stand still (smoother panning / zooming, above all on phones)
      map.on('movestart zoomstart', () => el.classList.add('mp-moving'));
      map.on('moveend zoomend', () => el.classList.remove('mp-moving'));
      // ⛶ full screen, under the zoom buttons
      const Fs = L.Control.extend({ options: { position: 'topleft' }, onAdd: () => {
        const b = L.DomUtil.create('button', 'mp-fs');
        b.type = 'button'; b.textContent = '⛶'; b.title = 'Full screen';
        L.DomEvent.disableClickPropagation(b);
        L.DomEvent.on(b, 'click', () => { if (el.classList.contains('mp-full')) history.back(); else mapFull(el, true); });
        return b;
      } });
      new Fs().addTo(map);
      // the satellite photo on / off, under it
      const Sat = L.Control.extend({ options: { position: 'topleft' }, onAdd: () => {
        const b = L.DomUtil.create('button', 'mp-fs mp-satb');
        b.type = 'button'; b.title = 'Satellite photo';
        b.innerHTML = '<svg class="ico" viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c2.6 2.3 3.8 5.2 3.8 8.5S14.6 18.2 12 20.5C9.4 18.2 8.2 15.3 8.2 12S9.4 5.8 12 3.5z"/></svg><small>Satellite</small>';
        L.DomEvent.disableClickPropagation(b);
        L.DomEvent.on(b, 'click', () => { store.set('vpt_sat', !satOn()); setBase(satOn()); });
        return b;
      } });
      new Sat().addTo(map);
      const near = () => { el.classList.toggle('mp-near', map.getZoom() >= 7.5); el.classList.toggle('mp-close', map.getZoom() >= CARD_Z); };
      map.on('zoomend', near);
      near();
      map.on('zoomend moveend', () => MAPS[id] && declutterSoon(MAPS[id]));
      countsAtPlaces(L);
      // places near each other share one pill; zoomed in (cards) they must be further apart to stand alone
      const trucks = L.markerClusterGroup({
        maxClusterRadius: z => (z >= CARD_Z ? 64 : 56), showCoverageOnHover: false, spiderfyOnMaxZoom: true, zoomToBoundsOnClick: true,
        iconCreateFunction: cl => L.divIcon({ className: 'mk', iconSize: null, html: topAt(cl.getAllChildMarkers().flatMap(x => x.options.vs || []), [cl.getLatLng().lat, cl.getLatLng().lng]) + '<div class="mk-in mk-grp mk-many"><div class="mk-sum">' + pillHtml(cl.getAllChildMarkers().flatMap(x => x.options.vs || [])) + '</div></div>' })
      });
      trucks.on('animationend', () => MAPS[id] && declutterSoon(MAPS[id], 260));   // the add-on says so 0.1 s before the markers have come to rest
      m = MAPS[id] = { map: map, lines: L.layerGroup().addTo(map), marks: L.layerGroup().addTo(map), trucks: trucks.addTo(map), fit: '', office: officeMark(L, map), setBase: setBase };
      // + and − with a vehicle's panel open: around that vehicle (the middle of the map is under the panel)
      ['zoomIn', 'zoomOut'].forEach(f => {
        const plainZoom = map[f];
        map[f] = (d, o) => {
          const gp = MAPS[id] && MAPS[id].gp, g = gp && S.gps.by[gp.no], ll = !gp ? null : gp.mode === 'info' ? g && g.ll : MAPS[id].head && MAPS[id].head.getLatLng();
          if (!ll || !map.getBounds().contains(ll)) return plainZoom.call(map, d, o);
          return map.setZoomAround(ll, map.getZoom() + (d || map.options.zoomDelta) * (f === 'zoomIn' ? 1 : -1), o);
        };
      });
      if (!plain) findBox(id, el);
      if (!plain) L.control.layers(null, { 'Trucks now': m.trucks, 'Route lines': m.lines }, { position: 'topright' }).addTo(map);
      el.addEventListener('click', e => {
        const v = e.target.closest('[data-v]'), p = e.target.closest('[data-rplace]');
        if (v) { const no = v.dataset.v; if (gpsOf(gpsV(no))) { map.closePopup(); openGps(MAPS[id], no); } else openDetail(no); }   // with live GPS: its panel on the map
        if (p) { map.closePopup(); S.rpick = ''; S.rplace = p.dataset.rplace; renderRouteMap(); }   // light up every route to / from this point
      });
    }
    m.map.invalidateSize();
    m.setBase(satOn());   // as chosen, here or on another map
    m.lines.clearLayers(); m.marks.clearLayers(); m.trucks.clearLayers();
    m.drawn = new Set();   // roads on the map now (a → b), so a truck's own road is not drawn twice
    m.ways = {};           // a → b: every way of it drawn (the chosen route), [pts, …]
    const oc = m.office && m.office.getElement() && m.office.getElement().querySelector('.mk-office span');
    if (oc) oc.textContent = officeVs().length || '';   // how many vehicles are at the office now
    return m;
  }
  /** a count of several places stands at the one with the most trucks (the marker-cluster add-on would put it in the
   *  middle of them, where no truck is) */
  function countsAtPlaces(L) {
    const P = L.MarkerCluster && L.MarkerCluster.prototype, was = P && P._recalculateBounds;
    if (!was || P.vptPlace) return;
    P.vptPlace = true;
    P._recalculateBounds = function () {
      was.call(this);
      let best = null;
      this._markers.forEach(x => { const n = (x.options.vs || []).length; if (!best || n > best.n) best = { n: n, ll: x.getLatLng() }; });
      this._childClusters.forEach(x => { if (x.vptBest && (!best || x.vptBest.n > best.n)) best = x.vptBest; });
      this.vptBest = best;
      if (best) this._latlng = best.ll;
    };
  }
  /** every vehicle whose current location is the office */
  const officeVs = () => S.vehicles.filter(v => v.cat !== 'sold' && /\bOFFICE\b/.test(up(v.cur)));
  /** the company office — Daman Mandeep Roadlines, NH53 just past the Rajnandgaon bypass — on every map: an OFFICE tag
   *  with how many vehicles are there; tap it: all of them (status, route), tap one for its details */
  function officeMark(L, map) {
    const ll = PLACES.OFFICE;
    if (!ll) return null;
    const mk = L.marker(ll, { zIndexOffset: -1000, riseOnHover: true, keyboard: false,   // under the trucks' pills / cards, over the route ends
      // a small photo of the office building over the OFFICE tag; tapped: the photo bigger, then the vehicles there now
      icon: L.divIcon({ className: 'mk', iconSize: null, html: '<div class="mk-in mk-office" title="Daman Group office">' +
        '<img class="mk-ophoto" src="map/office-thumb.jpg" alt="Daman Group office" width="176" height="71" decoding="async">' +
        '<div class="mk-orow"><i>🏢</i><b>OFFICE</b><span></span></div></div>' }) });
    mk.bindPopup(() => {
      const vs = officeVs(), photo = '<img class="mp-ophoto" src="map/office.jpg" alt="Daman Group office" width="640" height="259" decoding="async">';
      return photo + (vs.length ? mapPopup('OFFICE', vs, 'Daman Mandeep Roadlines · here now')
        : '<div class="mp-h">' + ICO.pin + '<b>OFFICE</b><span>Daman Mandeep Roadlines</span></div><div class="mp-tip">No vehicle at the office now</div>');
    }, { maxWidth: 290, className: 'mp-pop' });
    return mk.addTo(map);
  }
  /** a gentle curve from a to b, so A → B and B → A do not lie on top of each other */
  function arc(a, b, bend) {
    const dy = b[0] - a[0], dx = b[1] - a[1], c = [(a[0] + b[0]) / 2 + dx * bend, (a[1] + b[1]) / 2 - dy * bend], pts = [];
    for (let i = 0; i <= 24; i++) {
      const t = i / 24, u = 1 - t;
      pts.push([u * u * a[0] + 2 * u * t * c[0] + t * t * b[0], u * u * a[1] + 2 * u * t * c[1] + t * t * b[1]]);
    }
    return pts;
  }
  /** a line a → b along the real road (a gentle curve until the road is known), Google style: coloured with an edge,
   *  white dashes running the way the trucks go. No lorry on it: a lorry on a map is always a vehicle, where it is now
   *  (v125). Returns the road ({ pts, km, min }) or null.
   *  o.look: 'all' (many routes at once), 'sel' (the chosen route, thick), 'dim' (the others while one is chosen), 'hub' */
  function flowLine(m, a, b, o) {   // o.rd: draw this way of a → b instead of its road
    const L = window.L, rd = o.rd || road(a, b), pts = rd ? rd.pts : arc(a, b, 0.14), n = o.n || 1, look = o.look || 'hub';
    m.drawn.add(roadKey(a, b));
    const w = o.w || (look === 'sel' ? 7 : look === 'leg' ? 4 : look === 'dim' || look === 'faint' ? 3 : look === 'all' ? 2.6 + Math.min(3, Math.sqrt(n) * 0.6) : 3 + Math.min(4, Math.sqrt(n) * 0.9));
    const tip = o.tip + (rd ? ' · ' + rd.km + ' km · ~' + truckTime(rd.min, rd.km) + ' by truck' : '');
    // 'faint': a way of the chosen route with no truck on it now — its colour, but thin, light and still
    const quiet = look === 'dim' || look === 'faint';
    // 'all' (every route at once): a little see-through, so the trucks on top stand out
    m.lines.addLayer(L.polyline(pts, { color: o.edge || '#fff', weight: w + 3, opacity: look === 'faint' ? .3 : look === 'dim' ? .5 : look === 'all' ? .4 : .95, interactive: false, className: 'mp-edge' }));
    const line = L.polyline(pts, { color: look === 'dim' ? '#9aa0a6' : o.color, weight: w, opacity: look === 'faint' ? .55 : look === 'dim' ? .7 : look === 'all' ? .45 : 1, className: 'mp-line' }).bindTooltip(tip, { sticky: true });
    if (o.click) line.on('click', o.click);
    m.lines.addLayer(line);
    if (quiet) return rd;
    // running dashes: only on the chosen route / hub lines (dozens of moving lines make panning stutter; a phone: not on
    // the trucks' own ways either)
    if (look !== 'all' && !(IS_PHONE && look === 'leg')) m.lines.addLayer(L.polyline(pts, { color: '#fff', weight: look === 'sel' ? 2.2 : 1.4, opacity: look === 'all' ? .5 : .85, dashArray: look === 'sel' ? '3 13' : '2 10', interactive: false, className: 'mp-flow' }));
    return rd;
  }
  /** Google-style box on the road: 🕒 8 hr 28 min / 286 km */
  function etaBox(m, rd, from, i) {   // from: the place it starts at, i: which box — several boxes stand at different spots
    const L = window.L, at = [0.5, 0.3, 0.7, 0.18, 0.42, 0.6, 0.25, 0.8, 0.36, 0.52][(i || 0) % 10];
    const mid = rd.pts[Math.floor((rd.pts.length - 1) * (i === undefined ? 0.5 : at))];
    m.lines.addLayer(L.tooltip({ permanent: true, direction: i % 2 ? 'left' : 'right', offset: [i % 2 ? -10 : 10, 0], className: 'mp-eta-tip', interactive: false })
      .setLatLng(mid).setContent('<div class="mp-eta">' + ICO.clock + '<div><b>~' + esc(truckTime(rd.min, rd.km)) + '</b><small>' + (from ? esc(from) + ' · ' : '') + rd.km + ' km</small></div></div>'));
  }
  /** a box on one way of the chosen route — its number, truck time, name and km — where it runs apart from the others */
  function wayBox(m, l, i, ls) {
    const L = window.L, pts = l.w.pts, step = Math.max(1, Math.floor(pts.length / 60));
    let at = pts[Math.floor(pts.length / 2)], far = -1;
    if (ls.length > 1) {
      for (let k = Math.floor(pts.length * 0.15); k < pts.length * 0.85; k += step) {
        const d = Math.min(...ls.filter(x => x !== l).map(x => alongLine(x.w.pts, pts[k]).off));
        if (d > far) { far = d; at = pts[k]; }
      }
    }
    const faint = ls.length > 1 && !l.stops.length;   // no truck on this way now: a softer box, the first to give way
    m.lines.addLayer(L.tooltip({ permanent: true, direction: i % 2 ? 'left' : 'right', offset: [i % 2 ? -10 : 10, 0], className: 'mp-eta-tip' + (faint ? ' mp-faint' : ''), interactive: false, opacity: faint ? .6 : .9 })
      .setLatLng(at).setContent('<div class="mp-eta mp-way" style="--lc:' + l.col + '">' + (ls.length > 1 ? '<i class="rw-no">' + (i + 1) + '</i>' : ICO.clock) +
        '<div><b>~' + esc(truckTime(l.w.min, l.w.km)) + '</b><small>' + (l.code ? esc(l.code) + ' · ' : '') + (l.name ? 'via ' + esc(l.name) + ' · ' : '') + l.w.km + ' km</small></div></div>'));
  }
  /** one route with 2–3 ways (the same From → To): every way on the map in its own colour — pink, gold, sky, lime as in
   *  the Road view — the ways with trucks on them bold, the others light. Returns its ways (busiest first), or null when
   *  the route has just one road. o: { look ('all' | 'sel'), n, w, click } */
  function laneLines(m, r, a, b, o) {
    const ls = routeLanes(r).lanes.filter(l => l.w);
    if (ls.length < 2) return null;
    m.ways[roadKey(a, b)] = ls.map(l => l.w.pts);   // trucks stand on the way they are on
    const any = ls.some(l => l.stops.length);
    ls.slice().reverse().sort((x, y) => !!x.stops.length - !!y.stops.length).forEach(l => {   // the ways with trucks on top
      const i = ls.indexOf(l), busy = l.stops.length > 0 || (!any && !i);   // no truck on any way: route 1 stays bold
      flowLine(m, a, b, { rd: l.w, color: l.col, edge: l.edge, n: o.n, look: busy ? o.look : 'faint', w: busy && o.w ? (i ? o.w * .8 : o.w) : undefined, click: o.click,
        tip: esc(r.from + ' → ' + r.to) + ' · route ' + (i + 1) + ' of ' + ls.length + (l.name ? ' · via ' + esc(l.name) : '') + ' · ' + l.n + ' truck' + (l.n === 1 ? '' : 's') + ' on it' });
    });
    return ls;
  }
  /** the colour key line for those: one line in the three first way colours */
  const LANE_KEY = ['linear-gradient(90deg, ' + LANES[0][0] + ' 0 33%, ' + LANES[1][0] + ' 0 66%, ' + LANES[2][0] + ' 0)', 'one route, 2–3 ways — each its own colour'];
  /** trucks at their current location (loading / unloading ones at From / To when the location is empty), one marker
   *  per place. Zoomed out: one truck = a small lorry with its number, more = a pill with a count per status. Zoomed in
   *  (CARD_Z): a card — the place, then each truck's number and status (tap one: its details; tap "+n more": all) */
  function truckMarks(m, vs) {
    const L = window.L, at = {}, lost = {}, own = [];   // own: trucks with a live GPS place
    m.vmk = {};   // vehicle → its marker (the Status box flies to it)
    m.vs = vs;    // put on the map again when new GPS places come
    vs.forEach(v => {
      const gp = gpsOf(v);
      if (gp) { own.push({ ll: gp.ll, name: gpsPlace(gp), vs: [v], gps: true }); return; }
      const name = v.cur || (v.cat === 'loading' ? v.from : v.cat === 'unloading' ? v.to : '');
      const ll = truckAt(v);
      if (!ll) { (lost[name || 'No current location'] = lost[name || 'No current location'] || []).push(v); return; }
      // one marker per town
      const k = name ? 'n:' + spellKey(name) : ll.join(','), g = at[k] = at[k] || { ll: ll, name: name, vs: [] };
      if (g.ll.join() !== ll.join()) g.ll = truckTown(v) || g.ll;   // on more than one road: the town itself
      g.vs.push(v);
    });
    // places a stone's throw apart (two names for one spot, a village by its town): one marker, never one card on another
    // (GPS places: only trucks standing together, half a kilometre)
    const groups = [];
    Object.values(at).concat(own).sort((a, b) => b.vs.length - a.vs.length).forEach(g => {
      const near = groups.find(x => kmApart(x.ll, g.ll) < (g.gps || x.gps ? 0.5 : 3));
      if (!near) { groups.push(g); return; }
      near.vs.push(...g.vs);
      if (g.gps || near.gps) { if (!g.gps) { near.name = g.name || near.name; near.gps = false; } return; }   // the sheet's name for the spot wins
      if (g.name && !near.name.split(' · ').includes(g.name)) near.name = near.name ? near.name + ' · ' + g.name : g.name;
    });
    groups.forEach(g => {
      const n = g.vs.length, list = byStatus(g.vs), v = list[0], g1 = n === 1 && gpsOf(v);
      const small = n === 1 ? '<div class="mk-one' + (g1 && gpsFresh(g1) ? ' live' : '') + '" style="--c:' + CAT[v.cat].color + '"><span>' + esc(shortNo(v.vno)) + '</span></div>' : pillHtml(list);
      const card = '<div class="mk-card"><div class="mk-card-h">' + ICO.pin + '<b>' + esc(g.name || '?') + '</b><span>' + n + '</span></div>' +
        list.slice(0, CARD_MAX).map(x => '<button type="button" class="mk-v" data-v="' + esc(x.vno) + '" style="--c:' + CAT[x.cat].color + '"><i></i><b>' + esc(shortNo(x.vno)) + '</b><small>' + esc(gpsMoving(gpsOf(x)) ? gpsOf(x).sp + ' km/h' : CAT_SHORT[x.cat] || CAT[x.cat].label) + '</small></button>').join('') +
        (n > CARD_MAX ? '<div class="mk-more">+' + (n - CARD_MAX) + ' more · tap to see all</div>' : '') + '</div>';
      const mk = L.marker(g.ll, { icon: L.divIcon({ className: 'mk', iconSize: null, html: (g1 ? topNow(g1) : topAt(g.vs, g.ll)) + '<div class="mk-in mk-grp"><div class="mk-sum">' + small + '</div>' + card + '</div>' }),
        zIndexOffset: 2000 + n, riseOnHover: true, vs: g.vs });   // over the OFFICE tag: zoomed in, the card says who is there
      const c = {};
      list.forEach(x => { c[x.cat] = (c[x.cat] || 0) + 1; });
      mk.bindTooltip(esc(g.name) + ' · ' + Object.keys(c).map(x => c[x] + ' ' + esc(CAT[x].label)).join(' · ') + (g1 ? ' · 📡 ' + esc(gpsText(g1)) : ''), { direction: 'top', offset: [0, -16] });
      mk.bindPopup(() => mapPopup(g.name, g.vs, 'Here now'), { maxWidth: 290, className: 'mp-pop' });
      mk.on('click', e => {
        if (e.originalEvent && e.originalEvent.target.closest('.mk-v')) mk.closePopup();   // a truck in the card: its details only
        else if (n === 1 && gpsOf(v)) { mk.closePopup(); openGps(m, v.vno); }              // one truck with live GPS: straight to its panel
      });
      list.forEach(x => { m.vmk[x.vno] = mk; });
      m.trucks.addLayer(mk);
    });
    return lost;
  }
  /** the small lorry at a place of the Calling Sheet: in the colour of the status most trucks there have, its nose the way
   *  they go next (along the road, when their road passes here); standing ones nose up */
  function topAt(vs, ll) {
    const c = {};
    vs.forEach(v => { c[v.cat] = (c[v.cat] || 0) + 1; });
    const cat = Object.keys(c).sort((x, y) => c[y] - c[x])[0], v = vs.find(x => x.cat === cat), next = truckNext(v);
    return '<i class="mk-top" style="--c:' + CAT[cat].color + ';--r:' + (next ? headNext(v, next, ll) : 0) + 'deg">' + ICO.top + '</i>';
  }
  /** which way a truck at ll looks when it goes on to its next place; worked out once per place and route (asked at every zoom) */
  const headMem = new Map();
  function headNext(v, next, ll) {
    const k = v.from + '|' + v.to + '|' + next + '|' + ll[0] + ',' + ll[1], was = headMem.get(k);
    if (was != null) return was;
    const to = placeLL(next, true);
    if (!to) return 0;
    if (kmApart(ll, to) <= 3) return 0;
    const a = placeLL(v.from, true), b = placeLL(v.to, true), rd = road(a, b);
    let at = to;
    if (rd && kmApart(to, b) < 3) {   // the road's direction at the point nearest to it
      const kx = Math.cos(ll[0] * Math.PI / 180), P = rd.pts;
      let i = 0, d = Infinity;
      for (let n = 0; n < P.length; n++) { const y = P[n][0] - ll[0], x = (P[n][1] - ll[1]) * kx, q = y * y + x * x; if (q < d) { d = q; i = n; } }
      const p = P[Math.min(P.length - 1, i + 1)], q = P[Math.max(0, i - 1)];
      if (Math.sqrt(d) * 111 < 10 && kmApart(q, p) > 0.01) at = [ll[0] + p[0] - q[0], ll[1] + p[1] - q[1]];
    }
    const deg = Math.round(headTo(ll, at));
    if (rd || !a || !b) headMem.set(k, deg);   // the road may still be on its way: then once more
    return deg;
  }
  /** where a vehicle with live GPS is: the lorry from above, turned the way it goes (green), standing orange, old signal grey */
  const topNow = g => '<i class="mk-top mk-now" style="--c:' + { move: '#16a34a', stand: '#f28a1c', old: '#8a90a6' }[gpsState(g)] + ';--r:' + (g.dir || 0) + 'deg">' + ICO.top + '</i>';
  /** the map goes to a truck (zoomed in so its place shows as a card) and its line in the card blinks */
  function flyToTruck(m, vno) {
    // its marker as it is at that moment: the trucks may be put on the map again while it is on its way
    const now = () => { const x = m.vmk && m.vmk[vno]; return x && m.trucks.hasLayer(x) ? x : null; };
    const mk = m.vmk && m.vmk[vno];
    if (!mk) { openDetail(vno); return; }   // not on the map: its details
    const hit = () => {
      const x = now(), el = x && x.getElement(), b = el && [...el.querySelectorAll('.mk-v')].find(x => x.dataset.v === vno);
      if (b) { b.classList.remove('mk-hit'); void b.offsetWidth; b.classList.add('mk-hit'); }
    };
    const show = again => {
      const x = now();
      if (!x || !m.map.hasLayer(m.trucks)) return;   // "Trucks now" is off
      if (!again && m.map.getZoom() < CARD_Z) { centerOn(m, x.getLatLng(), CARD_Z + 0.5); setTimeout(() => show(true), 400); return; }   // another zoom was in the way
      m.trucks.zoomToShowLayer(x, () => {
        const p = gpPads(m), c = m.map.latLngToContainerPoint(x.getLatLng()), z = m.map.getSize();   // not under the open panel
        if (c.x > z.x - p.r - 60 || c.y > z.y - p.b - 20 || c.x < 60 || c.y < 90) centerOn(m, x.getLatLng(), m.map.getZoom());
        setTimeout(hit, 200);
      });
    };
    if (m.map.getZoom() < CARD_Z) { m.map.once('zoomend', () => setTimeout(show, 60)); centerOn(m, mk.getLatLng(), CARD_Z + 0.5); } else show();
  }
  /** what the truck colours mean: one dot per status on the map */
  const truckKey = vs => CATS.filter(c => vs.some(v => v.cat === c.key)).map(c => [c.color, c.label, 'dot'])
    .concat([['', 'a place: trucks per status', 'pill'], ['', 'zoom in: every truck by number and status', 'tip']]);
  function mapPopup(title, vs, sub) {
    return '<div class="mp-h">' + ICO.pin + '<b>' + esc(title) + '</b><span>' + vs.length + ' truck' + (vs.length > 1 ? 's' : '') + (sub ? ' · ' + esc(sub) : '') + '</span></div>' +
      '<div class="mp-list">' + byStatus(vs).map(v => '<button type="button" class="mp-v" data-v="' + esc(v.vno) + '" style="--c:' + CAT[v.cat].color + '">' + ICO.truck +
        '<b>' + esc(shortNo(v.vno)) + '</b><span>' + esc(CAT[v.cat].label) + '</span><small>' + esc((v.from || '?') + ' → ' + (v.to || '?')) +
        (v.cur ? ' · now ' + esc(v.cur) : '') + '</small>' + (gpsOf(v) ? '<small class="mp-g">📡 ' + esc(gpsPlace(gpsOf(v)) + ' · ' + gpsText(gpsOf(v))) + '</small>' : '') + '</button>').join('') + '</div><div class="mp-tip">Tap a truck for its details</div>';
  }
  /** what could not go on the map (so nobody wonders where a truck went) and what was placed by itself */
  function mapNote(el, lost, places, vs, key) {
    const nl = Object.keys(lost).map(k => esc(k) + ' (' + lost[k].length + ')');
    const ps = [...new Set(places)].filter(p => !lost[p]).map(esc);
    const auto = [...new Set(vs.flatMap(v => [v.cur, v.from, v.to]).map(up))]
      .filter(n => n && geoMem[n] && geoMem[n].ll && !PLACES[n] && !nearSpell(n)).map(esc);
    el.innerHTML = (key ? mapKey(key) : '') + '<b>Map:</b> <span data-gpsnote>' + gpsNote(vs) + '</span>' +
      (nl.length ? '<br><b>Not on the map</b> — place not known: ' + nl.join(', ') + '.' : '') +
      (ps.length ? '<br><b>Route place not found:</b> ' + ps.join(', ') + '.' : '') +
      (auto.length ? '<br><b>Found by itself on OpenStreetMap</b> (check they are right): ' + auto.join(', ') + '.' : '') +
      (nl.length || ps.length || auto.length ? ' Tell us where these are and they will be fixed.' : '');
  }
  /** what the colours on the map mean, in one line under it: [[colour, words, 'line' | 'dot' | 'pill' | 'tip'], …] */
  function mapKey(items) {
    const pill = '<span class="mk-pill"><i style="--c:' + CAT.running.color + '">3</i><i style="--c:' + CAT.unloading.color + '">1</i></span>';
    return '<span class="mp-key">' + items.map(([c, t, kind]) =>
      '<span>' + (kind === 'pill' ? pill : kind === 'dot' ? '<i class="dot" style="--c:' + c + '"></i>' : kind === 'tip' ? '👆' : '<i class="ln" style="--c:' + c + '"></i>') + esc(t) + '</span>').join('') + '</span>';
  }
  /** no label on top of another: the hub label first, then place tags (busiest first), time boxes, place names.
   *  A tag that would sit on one already shown shrinks to its count (the full tag shows on hover / tap or when
   *  zoomed in); a time box or name that would, hides. Runs again after every zoom / move. */
  function declutter(m) {
    const el = m.map.getContainer();
    // first everything back to its own place, then all sizes read at once, then the moves: reading and moving by turns
    // makes the browser lay out the page again for every label
    const shown = e => e.offsetParent !== null, box = e => e.getBoundingClientRect(), area = r => Math.max(1, (r.right - r.left) * (r.bottom - r.top));
    const over = (p, q) => Math.max(0, Math.min(p.right, q.right) - Math.max(p.left, q.left) - 1) * Math.max(0, Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top) - 1);
    const signs = [...el.querySelectorAll('.mk-office, .mk-hub, .mk-tag, .mk-pinw')], cards = [...el.querySelectorAll('.mk-grp > .mk-card, .mk-grp > .mk-sum')];
    const all = [...el.querySelectorAll('.mk-hub, .mk-tag, .mp-eta-tip, .mk-lbl')];
    signs.forEach(e => e.classList.remove('on-top'));
    cards.forEach(e => { if (e.style.transform) e.style.transform = ''; e.classList.remove('moved'); });
    all.forEach(e => { e.classList.remove('mk-small', 'mk-off', 'mk-flip'); if (e.style.marginLeft || e.style.marginTop) e.style.marginLeft = e.style.marginTop = ''; });
    // the lorries stand on their spots and never move; a place's own label over its spot stands clear of the lorry there
    const R = box(el);
    const tops = [...el.querySelectorAll('.mk-top')].filter(shown).map(e => { const r = box(e); return { e: e, r: r, x: (r.left + r.right) / 2, y: (r.top + r.bottom) / 2, g: e.offsetHeight / 2 + 3, w: 1 }; });
    signs.filter(e => { const p = box(e.parentElement); return shown(e) && tops.some(t => Math.hypot(t.x - p.left, t.y - p.top) < 14); }).forEach(e => e.classList.add('on-top'));
    // each place's number / counts / card: next to its own lorry, on the side where it covers no other lorry or label (and
    // not over the edge of the map, when the place itself is on it)
    const busy = tops.concat(signs.filter(e => shown(e) && !e.classList.contains('mk-tag')).map(e => ({ r: box(e), w: 2 }))), moves = [];
    cards.filter(shown).map(e => ({ e: e, r: box(e), own: tops.find(t => t.e === e.parentElement.previousElementSibling) })).sort((x, y) => area(y.r) - area(x.r)).forEach(({ e, r, own }) => {
      const w = r.width, h = r.height, inside = own && own.x > R.left && own.x < R.right && own.y > R.top && own.y < R.bottom;
      const cost = q => (inside ? .6 * (1 - over(R, q) / Math.max(1, (w - 1) * (h - 1))) : 0) +
        busy.reduce((n, k) => { if (k === own) return n; const o = over(k.r, q); return o ? n + o / (k.w === 3 ? Math.min(area(k.r), area(q)) : area(k.r)) * k.w : n; }, 0);
      let best = r, n = cost(r);
      if (n < .02) n = 0;
      if (n && own) {
        const g = own.g, x = own.x, y = own.y;
        [[x - w / 2, y + g], [x - w / 2, y - g - h], [x + g, y - h / 2], [x - g - w, y - h / 2], [x - 16, y + g], [x + 16 - w, y + g], [x - 16, y - g - h], [x + 16 - w, y - g - h], [x + g, y - h], [x - g - w, y - h], [x + g, y], [x - g - w, y]].forEach(([l, t]) => {
          if (n < .02) return;
          const q = { left: l, top: t, right: l + w, bottom: t + h }, k = cost(q);
          if (k < n - .02) { n = k; best = q; }
        });
        if (best !== r) moves.push([e, best.left - r.left, best.top - r.top]);
      }
      busy.push({ r: best, w: 3 });
    });
    moves.forEach(([e, x, y]) => { e.style.transform = 'translate(' + x.toFixed(1) + 'px,' + y.toFixed(1) + 'px)'; e.classList.add('moved'); });
    const rank = e => e.classList.contains('mk-hub') ? 1e6 : e.classList.contains('mk-tag') ? 1e4 + (+e.dataset.n || 0)
      : e.classList.contains('mp-eta-tip') ? (e.classList.contains('mp-faint') ? 4e3 : 5e3) : e.classList.contains('major') ? 2e3 : 1e3;
    // the big A / B pins, the OFFICE tag and the trucks (pills, lorries, cards) stay uncovered
    const kept = [...el.querySelectorAll('.mk-pinw, .mk-office, .mk-card, .mk-pill, .mk-one, .mk-top')].filter(e => e.offsetParent !== null && !e.closest('.mp-key')).map(e => e.getBoundingClientRect()), pad = 2;
    const hits = r => kept.some(k => r.left < k.right + pad && k.left < r.right + pad && r.top < k.bottom + pad && k.top < r.bottom + pad);
    all.filter(e => e.offsetParent !== null).sort((a, b) => rank(b) - rank(a)).forEach(e => {
      let r = e.getBoundingClientRect();
      if (!hits(r) || e.classList.contains('mk-hub')) { kept.push(r); return; }   // the hub's own name is always there
      if (e.classList.contains('mp-eta-tip')) {   // a time box: try the other side of its road, a bit above, a bit below
        const base = e.classList.contains('leaflet-tooltip-left') ? -6 : 6, flip = base < 0 ? r.width + 32 : -r.width - 32, h = r.height + 6;   // Leaflet's own margin ±6px
        const ok = [[flip, 0], [0, -h], [0, h], [flip, -h], [flip, h]].some(([dx, dy]) => {
          e.style.marginLeft = base + dx + 'px';
          e.style.marginTop = dy + 'px';
          r = e.getBoundingClientRect();
          return !hits(r);
        });
        if (ok) { e.classList.add('mk-flip'); kept.push(r); return; }
        e.style.marginLeft = e.style.marginTop = '';
      }
      if (e.classList.contains('mk-tag')) {   // try it as just its count; if even that is in the way, hide it until zoomed in
        e.classList.add('mk-small');
        r = e.getBoundingClientRect();
        if (!hits(r)) { kept.push(r); return; }
        e.classList.remove('mk-small');
      }
      e.classList.add('mk-off');
    });
  }
  function declutterSoon(m, ms) {
    clearTimeout(m.dcT);
    m.dcT = setTimeout(() => declutter(m), ms || 60);
  }
  /** zoom to where most of it is: a few far places (Bangalore, Gujarat) stay a zoom-out away */
  function mapFit(m, pts, key, trim, maxZ) {
    if (m.gp) return;   // a vehicle's panel / Play Back is open: the map stays where it is
    key += '|' + (m.map.getContainer().clientWidth < 600);   // phone ⇄ computer size: fit again
    if (m.fit === key || !pts.length) return;
    m.fit = key;
    const cut = (xs, p) => xs.slice().sort((a, b) => a - b)[Math.min(xs.length - 1, Math.max(0, Math.round((xs.length - 1) * p)))];
    const lat = pts.map(p => p[0]), lng = pts.map(p => p[1]), edge = trim !== false && pts.length > 12 ? 0.06 : 0;
    m.map.fitBounds([[cut(lat, edge), cut(lng, edge)], [cut(lat, 1 - edge), cut(lng, 1 - edge)]], { paddingTopLeft: [m.padX || 30, 72], paddingBottomRight: [m.padX || 30, m.padB || 30], maxZoom: maxZ || 9 });   // room on top for the hub box / pins
  }

  /** Route tab on the map, like Google Maps: every route along its real road. Pick a route to see it alone with its
   *  time and km — or pick a loading / unloading point (or tap its pin) to light up every route coming to it (blue,
   *  with time and km) and going out from it (green). A / B pins, the trucks on the road where they are now. */
  /* =====================================================================
   *  One vehicle on a map (v120), like in FleetEdge: 🔍 a search box in the map, and a panel over the map when a vehicle
   *  with live GPS is tapped — what Tata sends about it, a destination with km and time, Nearby, Track Route (today's way,
   *  live), Play Back (a day's way played like a film, with its stops). The ways come from Code.gs "fleet-22" (fleetTrack).
   * ===================================================================== */
  const GP_ICO = {
    pin: ICO.pin,
    search: '<svg class="ico" viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>',
    user: '<svg class="ico" viewBox="0 0 24 24"><circle cx="12" cy="7.5" r="4"/><path d="M4 21c0-4.4 3.6-7 8-7s8 2.6 8 7"/></svg>',
    drop: '<svg class="ico" viewBox="0 0 24 24"><path d="M12 3s6.5 7 6.5 11.5a6.5 6.5 0 0 1-13 0C5.5 10 12 3 12 3z"/></svg>',
    fuel: '<svg class="ico" viewBox="0 0 24 24"><path d="M4 21V5a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v16M3 21h12M6.5 7h5v4h-5zM14 11h2a2 2 0 0 1 2 2v4a1.5 1.5 0 0 0 3 0V9l-3-3"/></svg>'
  };
  const gpsV = no => S.byVno[no] || gpsStray(no);
  /** 3 h 05 min / 12 min */
  const hrMin = s => { const m = Math.max(0, Math.round(s / 60)), h = Math.floor(m / 60); return (h ? h + ' hr ' : '') + (m % 60 || !h ? m % 60 + ' min' : ''); };
  const tkm = n => Math.round(n).toLocaleString('en-IN');

  /* ---- 🔍 in the map: a number (or a part of it), a driver, a place. One vehicle left → the map goes to it by itself ---- */
  function findBox(id, el) {
    const L = window.L, box = document.createElement('div');
    box.className = 'mp-find';
    box.innerHTML = '<label>' + GP_ICO.search + '<input type="search" placeholder="Search vehicle" autocomplete="off" enterkeyhint="search" aria-label="Search a vehicle on this map"></label><div class="mp-fl" hidden></div>';
    el.appendChild(box);
    L.DomEvent.disableClickPropagation(box); L.DomEvent.disableScrollPropagation(box);
    const inp = box.querySelector('input'), list = box.querySelector('.mp-fl'), flat = s => norm(s).replace(/[^a-z0-9]/g, '');
    let t = null, went = '';
    const hits = () => {
      const q = norm(inp.value), c = flat(q), on = (MAPS[id] && MAPS[id].vs) || [], have = new Set(on.map(v => v.vno));
      if (!c) return [];
      const all = on.concat(S.vehicles.filter(v => v.cat !== 'sold' && !have.has(v.vno)));
      const nos = all.filter(v => flat(v.vno).includes(c));
      return nos.length ? nos : all.filter(v => rqHit(v, q) || (gpsOf(v) && norm(gpsPlace(gpsOf(v))).includes(q)));
    };
    const go = no => {
      const m = MAPS[id], v = gpsV(no);
      went = no; inp.value = no; list.hidden = true; inp.blur();
      if (!m) return;
      if (m.vmk && m.vmk[no]) { m.map.closePopup(); if (gpsOf(v)) openGps(m, no); flyToTruck(m, no); }
      else if (id === 'gpsMap' && S.gps.by[no]) gpsGo(no);                 // hidden by a filter of the tab
      else if (el.classList.contains('mp-full') && id !== 'routeMap') { history.back(); setTimeout(() => showOnRoute(no), 300); }
      else showOnRoute(no);                                                // no live GPS / not on this map: the Route map with only it
    };
    const draw = () => {
      const m = MAPS[id], vs = hits(), c = flat(inp.value);
      if (!c) { list.hidden = true; went = ''; return; }
      const here1 = m && m.vmk ? vs.filter(v => m.vmk[v.vno]) : [];   // the only one of them on this map: straight to it
      if (here1.length === 1 && c.length >= (vs.length === 1 ? 3 : 4) && went !== here1[0].vno) { go(here1[0].vno); return; }
      list.hidden = false;
      list.innerHTML = !vs.length ? '<div class="mp-f0">No vehicle found</div>'
        : vs.slice(0, 7).map(v => { const g = gpsOf(v), here = m && m.vmk && m.vmk[v.vno]; return '<button type="button" data-find="' + esc(v.vno) + '" style="--c:' + CAT[v.cat].color + '"><b>' + esc(v.vno) + '</b><i>' + esc(CAT[v.cat].label) + '</i><small>' + (g ? '📡 ' + esc(gpsPlace(g)) : esc(v.cur || 'no location')) + (here ? '' : ' · opens the Route map') + '</small></button>'; }).join('') +
          (vs.length > 7 ? '<div class="mp-f0">+' + (vs.length - 7) + ' more — type more of the number</div>' : '');
    };
    inp.addEventListener('input', () => { clearTimeout(t); went = ''; t = setTimeout(draw, IS_PHONE ? 450 : 300); });
    inp.addEventListener('focus', () => { if (inp.value) { if (went) inp.select(); else draw(); } });
    inp.addEventListener('blur', () => setTimeout(() => { list.hidden = true; }, 250));
    inp.addEventListener('keydown', e => {
      if (e.key === 'Enter') { e.preventDefault(); clearTimeout(t); const v = hits()[0]; if (v) go(v.vno); }
      if (e.key === 'Escape') { e.stopPropagation(); inp.value = ''; draw(); inp.blur(); }
    });
    list.addEventListener('click', e => { const b = e.target.closest('[data-find]'); if (b) go(b.dataset.find); });
  }
  /** the Route map with only this vehicle */
  function showOnRoute(no) { if (S.rtab === 'dhan' && !isDhan(gpsV(no))) S.rtab = 'all'; setView('route'); $('#rq').value = no; S.rq = ''; routeSearch(no); routeMapInView(); }
  /** to a vehicle on the Live GPS tab's map (from its card, its details, the search); mode: 'track' / 'play' opens that */
  async function gpsGo(no, mode) {
    if (S.view !== 'board' || S.btab !== 'gps') { S.btab = 'gps'; setView('board'); }
    const there = () => { const m = MAPS.gpsMap; return m && m.sig && (m.vmk && m.vmk[no] || !gpsOf(gpsV(no))); };
    if (S.gps.at && !there()) { S.gfil = ''; S.f.q = ''; $('#q').value = ''; S.f.caller = ''; renderAll(); }
    for (let i = 0; i < 50 && !there(); i++) await new Promise(r => setTimeout(r, 200));
    const m = MAPS.gpsMap;
    if (!m || !S.gps.by[no] || S.view !== 'board') return;
    if (mode) openTrack(m, no, mode); else { openGps(m, no); flyToTruck(m, no); }
    mapToTop(m.map.getContainer());
    if (!mode) setTimeout(() => { if (m.gp && m.gp.no === no && m.gp.mode === 'info' && m.map.getZoom() < CARD_Z) flyToTruck(m, no); }, 1300);   // the map was still settling: once more
  }

  /* ---- the panel ---- */
  /** how much of the map the panel covers: at the right on a computer, at the bottom on a phone */
  function gpPads(m) {
    const el = m.map.getContainer(), p = el.querySelector('.mp-gp');
    if (!p) return { r: 0, b: 0 };
    return p.offsetWidth > el.clientWidth * 0.7 ? { r: 0, b: Math.min(p.offsetHeight, el.clientHeight * 0.7) } : { r: p.offsetWidth + 12, b: 0 };
  }
  /** a point into the middle of what is still to be seen of the map */
  function centerOn(m, ll, z) {
    const p = gpPads(m);
    m.map.setView(m.map.unproject(m.map.project(ll, z).add([p.r / 2, p.b / 2]), z), z);
  }
  function gpBox(m) {
    const el = m.map.getContainer(), L = window.L;
    let b = el.querySelector('.mp-gp');
    if (b) return b;
    b = document.createElement('div');
    b.className = 'mp-gp';
    el.appendChild(b);
    L.DomEvent.disableClickPropagation(b); L.DomEvent.disableScrollPropagation(b);
    b.addEventListener('click', e => gpClick(m, e));
    b.addEventListener('submit', e => { e.preventDefault(); gpDest(m); });
    b.addEventListener('input', e => { if (e.target.matches('[data-pseek]')) { playOn(m, false); playAt(m, Number(e.target.value) / 2000 * m.gp.tr.len, true); } });
    b.addEventListener('change', e => {
      const d = e.target, v = d.value;
      if (d.matches('[data-pfrom], [data-pto]') && v > '2026-01-01' && v <= todayKey()) {   // (while a year is being typed it is 0002)
        const from = d.matches('[data-pfrom]');
        openTrack(m, m.gp.no, 'play', from ? v : v < m.gp.from ? v : m.gp.from, from ? (v > m.gp.to ? v : m.gp.to) : v);
      }
      if (d.matches('[data-prate]')) { m.gp.rate = Number(v); store.set(m.gp.multi ? 'vpt_prate2' : 'vpt_prate', m.gp.rate); }
    });
    return b;
  }
  function gpLayers(m) {
    const L = window.L;
    ['track', 'dest', 'ring'].forEach(k => { if (!m[k]) m[k] = L.layerGroup().addTo(m.map); });
  }
  /** the map a little higher while a panel is open */
  function gpTall(m, on) {
    const el = m.map.getContainer(), h = el.clientHeight;
    el.classList.toggle('mp-open', on);
    if (m === MAPS.gpsMap) { $('#gpsMapWrap').classList.toggle('open', on); gpsMark(); }
    if (el.clientHeight !== h) m.map.invalidateSize({ pan: false });
    if (on && !el.classList.contains('mp-full')) mapToTop(el);
  }
  /** the page to the map, when part of it is outside the screen */
  function mapToTop(el) {
    if (document.body.classList.contains('gps-fit')) return;   // it fills the screen already
    const r = el.getBoundingClientRect(), head = $('.top').offsetHeight || 96;
    if (r.top < head || r.bottom > window.innerHeight - (IS_PHONE ? 0 : 8)) window.scrollTo({ top: r.top + window.scrollY - head - 8, behavior: 'smooth' });
  }
  function openGps(m, no) {
    const g = S.gps.by[no];
    if (!g) { if (S.byVno[no]) openDetail(no); return; }
    if (m.gp && m.gp.no === no && m.gp.mode === 'info') { gpRefresh(m); return; }
    gpLayers(m);
    gpEnd(m);
    m.dest.clearLayers();
    m.gp = { no: no, mode: 'info' };
    gpTall(m, true);
    gpDraw(m);
    gpRing(m);
    loadGps();
    const p = gpPads(m), c = m.map.latLngToContainerPoint(g.ll), sz = m.map.getSize();   // not under its own panel
    if (gpsOf(gpsV(no)) && (c.x > sz.x - p.r - 30 || c.y > sz.y - p.b - 20 || c.x < 20 || c.y < 60)) centerOn(m, g.ll, m.map.getZoom());
  }
  function closeGps(m) {
    if (!m || !m.gp) return;
    gpEnd(m);
    m.gp = null;
    m.dest.clearLayers(); m.ring.clearLayers();
    const b = m.map.getContainer().querySelector('.mp-gp');
    if (b) b.remove();
    gpTall(m, false);
  }
  /** Track Route / Play Back off: the other vehicles and lines back on the map */
  function gpEnd(m) {
    if (m.gp) m.gp.on = false;
    m.map.getContainer().classList.remove('mp-play');
    if (m.track) m.track.clearLayers();
    m.head = m.done = m.tail = null;
  }
  function gpRing(m) {
    const g = S.gps.by[m.gp.no], L = window.L;
    m.ring.clearLayers();
    const mk = m.vmk && m.vmk[m.gp.no], own = mk && mk.options.vs.length === 1 && mk._icon && m.trucks.hasLayer(mk);   // its marker shows the lorry already
    if (g && m.gp.mode === 'info') m.ring.addLayer(L.marker(g.ll, { interactive: false, keyboard: false, zIndexOffset: 1500, icon: L.divIcon({ className: 'mk tk', iconSize: null, html: '<i class="tk-ring"></i>' + (own ? '' : topNow(g)) }) }));
  }
  /** "17 min 43 s" it has been standing / moving */
  function gpSince(g) {
    if (!gpsFresh(g)) return gpsAgo(g);
    if (!g.since) return gpsAgo(g);
    const s = Math.max(0, Math.floor(Date.now() / 1000 - Math.abs(g.since))), h = Math.floor(s / 3600), d = Math.floor(h / 24);
    return (g.since < 0 ? 'over ' : '') + (d ? d + 'd ' + h % 24 + 'h' : h ? h + 'h ' + Math.floor(s % 3600 / 60) + 'm' : Math.floor(s / 60) + 'm ' + s % 60 + 's');
  }
  const gpHead = (m, back) => {
    const no = m.gp.no, v = gpsV(no), g = S.gps.by[no] || { t: 0, sp: 0 };
    return '<div class="gp-h gp-' + gpsState(g) + '">' + (back ? '<button type="button" class="gp-x" data-gback aria-label="Back">‹</button>' : '<span class="gp-logo">' + ICO.truck + '</span>') +
      '<div class="gp-n"><b>' + esc(no) + '</b><small>' + esc(back || g.vin || CAT[v.cat].label) + '</small>' + (back ? '' : (v.stray || g.vin || v.item ? '<small>' + esc(v.stray ? 'Not in the Calling Sheet' : (g.vin ? CAT[v.cat].label : '') + (v.item ? (g.vin ? ' · ' : '') + v.item : '')) + '</small>' : '')) + '</div>' +
      '<span class="gp-t" title="' + (g.sp >= 3 ? 'Moving' : 'Standing') + ' since"><small>' + (gpsFresh(g) ? (g.sp >= 3 ? 'Moving' : 'Standing') : 'Last seen') + '</small><span data-gpsince>' + esc(gpSince(g)) + '</span></span>' +
      '<button type="button" class="gp-x" data-gclose aria-label="Close">✕</button></div>';
  };
  /* ---- Last Refuelling (v123), over the fuel level: the newest of the fillings passed in the Diesel Approval System and
     the ones written in the pump sheet. That system takes 4–6 s to answer, so it is asked only for the vehicle whose panel
     is open; the answer is kept on this device — there at once the next time — and asked for again after 10 minutes. ---- */
  const FILLS = store.get('vpt_fills', {}), fillAsk = {};
  const istDay = t => Math.floor((t + 19800000) / 864e5);
  const istText = (t, day) => { const d = new Date(t + 19800000), h = d.getUTCHours(); return d.getUTCDate() + ' ' + MON[d.getUTCMonth()] + (day ? '' : ', ' + (h % 12 || 12) + ':' + String(d.getUTCMinutes()).padStart(2, '0') + (h < 12 ? ' AM' : ' PM')); };
  function fillList(j) {
    const one = r => {
      const x = { t: Date.parse(r.sortAt || r.dispensedAt || r.createdAt), l: +r.actualLiters, km: +r.odometerKm || 0 };
      if (!(x.t > 0) || x.t > Date.now() + 864e5 || !(x.l > 0)) return null;
      if (r.isPump) { x.day = 1; x.pump = String(r.pumpName || ''); return x; }   // the pump sheet: a date without a time
      if (r.isBackDate) x.day = 1;
      return Object.assign(x, { id: String(r.id || ''), drv: String(r.driverName || ''), rate: +r.ratePerLiter || 0, amt: +r.amount || 0 });
    };
    const a = (j.rows || []).map(one).filter(Boolean), p = (j.pumpRows || []).map(one).filter(Boolean);
    // one filling written in both places counts once
    const twice = x => a.some(y => Math.abs(istDay(x.t) - istDay(y.t)) < 2 && Math.abs(x.l - y.l) < 0.6 && x.km && y.km && Math.abs(x.km - y.km) < 15);
    // the newest first; two on one day: by their km when one of them has no time
    return a.concat(p.filter(x => !twice(x))).sort((x, y) => istDay(y.t) - istDay(x.t) || ((x.day || y.day) && x.km && y.km && Math.abs(x.km - y.km) < 2000 ? y.km - x.km : y.t - x.t)).slice(0, 4);
  }
  async function loadFills(no, again) {
    const a = fillAsk[no] = fillAsk[no] || {}, old = FILLS[no], now = Date.now();
    if (!CFG.DIESEL_URL || a.busy || (!again && (old && now - old.at < 6e5 || now - (a.failed || 0) < 6e4))) return;
    const ask = async q => {
      const r = await fetchWithTimeout(CFG.DIESEL_URL + '?' + q, {}, 30000), j = await r.json();
      if (!j.ok) throw new Error(j.error || 'no answer');
      return j;
    };
    a.busy = true; a.failed = 0;
    fillShow(no);
    try {
      const list = fillList(await ask('action=history&limit=4&fuelType=Diesel&withPump=1&vehicle=' + encodeURIComponent(no))), x = list[0];
      const same = x && x.id && old && old.list.find(y => y.id === x.id);
      if (same && same.pump) x.pump = same.pump;
      FILLS[no] = { at: Date.now(), list: list };
      fillShow(no);
      if (x && x.id && !x.pump) await ask('action=get&id=' + encodeURIComponent(x.id)).then(j => { x.pump = String(j.row && j.row.pumpLocation || '').trim(); }).catch(() => {});   // at which pump: only there
      const keep = Object.keys(FILLS).sort((p, q) => FILLS[q].at - FILLS[p].at);
      keep.slice(60).forEach(k => { delete FILLS[k]; });
      store.set('vpt_fills', FILLS);
    } catch (e) { a.failed = Date.now(); }
    a.busy = false;
    fillShow(no);
  }
  function fillHtml(no, g) {
    if (!CFG.DIESEL_URL) return '';
    const f = FILLS[no], a = fillAsk[no] || {}, x = f && f.list[0];
    const box = (right, body, cls) => '<div class="gp-refuel' + (cls || '') + '"><div class="gr-h">' + GP_ICO.fuel + '<b>Last Refuelling</b><span>' + right + '</span></div>' + body + '</div>';
    if (!x) {
      if (a.failed) return box('', '<p>The diesel system did not answer. <button type="button" data-gfill>Try again</button></p>');
      if (f && !a.busy) return box('', '<p>No diesel filling found for this vehicle.</p>');
      return box('<small>reading…</small>', '<div class="gp-grid"><i></i><i></i><i></i></div>', ' wait');
    }
    const ago = istDay(Date.now()) - istDay(x.t), since = g && g.odo && x.km ? Math.round(g.odo - x.km) : -1;
    const cells = [[istText(x.t, x.day), ago < 1 ? 'today' : ago === 1 ? 'yesterday' : ago + ' days ago']];
    if (x.km) cells.push([tkm(x.km) + ' Kms', 'Odometer then']);
    if (since >= 0 && since < 6000) cells.push([tkm(since) + ' Kms', 'Driven since']);   // more: the km was written wrong
    const line = [x.pump && '<b>' + esc(x.pump) + '</b>', x.drv && esc(x.drv), x.amt && '₹' + tkm(x.amt) + (x.rate ? ' (₹' + x.rate + '/L)' : '')].filter(Boolean).join(' · ');
    const old = Date.now() - f.at > 12e5 && !a.busy ? ' · read ' + istText(f.at) : '';
    return box(+x.l.toFixed(2) + ' L', '<div class="gp-grid">' + cells.map(c => '<div><b>' + c[0] + '</b><small>' + c[1] + '</small></div>').join('') + '</div>' + (line ? '<p>' + line + '</p>' : '') +
      (f.list.length > 1 || old ? '<small>' + (f.list.length > 1 ? 'Before: ' + f.list.slice(1).map(y => istText(y.t, 1) + ' – ' + +y.l.toFixed(2) + ' L').join(' · ') : '') + old + '</small>' : ''));
  }
  const fillShow = no => Object.values(MAPS).forEach(m => {
    const e = m.gp && m.gp.no === no && m.gp.mode === 'info' && m.map.getContainer().querySelector('[data-gpf]');
    if (e) e.innerHTML = fillHtml(no, S.gps.by[no]);
  });
  const gpLive = (v, g) => {
    // what Tata does not give for a vehicle is left out, and named in one small line
    const lit = g.lit != null ? g.lit : g.tank && g.fuel != null ? Math.round(g.tank * g.fuel / 100) : null, u = (x, s) => (x == null ? null : esc(x + s));
    const all = [[gpsFresh(g) ? g.sp + ' Km/Hr' : null, 'Speed'], [g.odo == null ? null : tkm(g.odo) + ' Kms', 'Odometer Reading'], [u(g.fuel, ' %'), 'Fuel Level'], [u(g.def, ' %'), 'DEF Level'], [u(g.bat, ' V'), 'Battery Voltage'], [u(g.hrs, ''), 'Engine Run Hrs']];
    const miss = all.filter(x => x[0] == null && x[1] !== 'Speed').map(x => x[1]);
    const bar = (ic, name, pct, l, c) => (pct == null ? '' : '<div class="gp-fuel">' + ic + '<b>' + name + '</b><span>' + (l == null ? '' : '<i>' + l + '</i> / ' + g.tank + 'L &nbsp; ') + '<i>' + pct + '%</i></span></div><div class="gp-bar' + c + (pct < 15 ? ' low' : '') + '"><i style="width:' + pct + '%"></i></div>');
    return '<h4>Live Vehicle Information <small title="When the vehicle sent these numbers">' + (g.t ? clock(new Date(g.t * 1000)) + ' · ' : '') + esc(gpsAgo(g)) + '</small></h4><div class="gp-grid">' + all.filter(x => x[0] != null).map(x => '<div><b>' + x[0] + '</b><small>' + x[1] + '</small></div>').join('') + '</div>' +
      '<div data-gpf>' + fillHtml(v.vno, g) + '</div>' + bar(GP_ICO.fuel, 'Primary Fuel Level', g.fuel, g.tank ? lit : null, '') + bar(GP_ICO.drop, 'DEF Level' + (g.on === 0 ? ' <small>last known, engine off</small>' : ''), g.def, null, ' def') +
      (miss.length ? '<p class="gp-none">Not coming from Tata for this vehicle: ' + miss.join(', ') + '</p>' : '');
  };
  const gpAddr = (m, v, g) => {
    const off = v.stray ? 0 : gpsOff(v, g);
    return GP_ICO.pin + '<div><b>' + esc(gpsPlace(g)) + '</b><span data-gpaddr>' + esc(addrMem[addrKey(g.ll)] || '') + '</span><a class="gp-gm" target="_blank" rel="noopener" href="https://www.google.com/maps?q=' + g.ll.join(',') + '">Google Maps ↗</a>' + (off > 40 ? '<span class="gps-w">⚠ Calling Sheet says ' + esc(v.cur) + ' — ' + off + ' km from here</span>' : '') + '</div>';
  };
  function gpDraw(m) {
    const b = gpBox(m), no = m.gp.no, v = gpsV(no), g = S.gps.by[no];
    if (m.gp.mode !== 'info') { b.innerHTML = gpHead(m, m.gp.mode === 'play' ? 'Play Back' : 'Track Route — live') + trackHtml(m); return; }
    const dl = $('#gpPlaces');
    if (!dl.children.length) dl.innerHTML = [...new Set(S.vehicles.flatMap(x => [x.from, x.to]).filter(Boolean))].sort().map(x => '<option value="' + esc(x) + '">').join('');
    b.innerHTML = '<div data-gph>' + gpHead(m) + '</div><div class="gp-body">' +
      '<div class="gp-row">' + GP_ICO.user + '<div class="gp-drv">' + (v.stray ? 'Driver: <b>NA</b>' : driverHtml(v)) + '</div></div>' +
      '<div class="gp-row" data-gpa>' + gpAddr(m, v, g) + '</div>' +
      '<form class="gp-dest"><label>Destination :</label><input type="text" list="gpPlaces" value="' + esc(v.to || '') + '" placeholder="Enter Destination" autocomplete="off"><button type="submit">Apply</button></form><div class="gp-eta" data-gpeta hidden></div>' +
      '<div class="gp-near" data-gpnear hidden></div>' +
      '<div class="gp-live" data-gpl>' + gpLive(v, g) + '</div><div class="gp-live gp-st" data-gpst></div>' +
      (v.stray ? '' : '<div class="gp-sheet"><span>Calling Sheet</span> <b>' + esc(v.cur || 'no location') + '</b>' + (v.from || v.to ? ' · ' + esc((v.from || '?') + ' → ' + (v.to || '?')) : '') + (v.callerName ? ' · ' + esc(v.callerName) : '') + '</div>') +
      '</div><div class="gp-foot"><button type="button" data-gnear>Nearby</button><button type="button" data-gtrack>Track Route</button><button type="button" data-gplay>Play Back</button>' + (v.stray ? '' : '<button type="button" data-gdet>Detail</button>') + '</div>';
    gpAddress(m); gpStat(m, true); loadFills(no);
  }
  /** the panel's live parts again (a new reading came); what is typed in it stays */
  function gpRefresh(m) {
    const b = m.map.getContainer().querySelector('.mp-gp'), g = m.gp && S.gps.by[m.gp.no];
    if (!b || !m.gp) return;
    if (!g) { closeGps(m); return; }
    if (m.gp.mode === 'track') { trackMore(m); return; }
    if (m.gp.mode !== 'info') return;
    const v = gpsV(m.gp.no);
    b.querySelector('[data-gph]').innerHTML = gpHead(m);
    b.querySelector('[data-gpl]').innerHTML = gpLive(v, g);
    b.querySelector('[data-gpa]').innerHTML = gpAddr(m, v, g);
    gpAddress(m); gpRing(m); gpStat(m); loadFills(m.gp.no);
  }
  setInterval(() => Object.values(MAPS).forEach(m => { const g = m.gp && S.gps.by[m.gp.no], s = g && !document.hidden && m.map.getContainer().querySelector('[data-gpsince]'); if (s) s.textContent = gpSince(g); }), 1000);
  /* the address of the open vehicle's point, from OpenStreetMap (only the point is sent, not whose it is) */
  const addrMem = {}, addrKey = ll => ll[0].toFixed(3) + ',' + ll[1].toFixed(3);
  async function gpAddress(m) {
    const gp = m.gp, g = S.gps.by[gp.no], k = addrKey(g.ll);
    if (addrMem[k] != null || Date.now() - (gp.asked || 0) < 20000) return;
    gp.asked = Date.now();
    try {
      const r = await fetchWithTimeout('https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=17&accept-language=en&lat=' + g.ll[0].toFixed(5) + '&lon=' + g.ll[1].toFixed(5), {}, 12000);
      const j = r.ok ? await r.json() : null;
      if (j && j.display_name) addrMem[k] = j.display_name.replace(/, India$/, ' (India)');
    } catch (e) { return; }   // without it: the nearest town is there anyway
    const s = m.gp === gp && m.map.getContainer().querySelector('[data-gpaddr]');
    if (s && S.gps.by[gp.no] && addrMem[addrKey(S.gps.by[gp.no].ll)]) s.textContent = addrMem[addrKey(S.gps.by[gp.no].ll)];
  }
  /** Destination → the road from where the vehicle is now: km, a lorry's time, when it gets there */
  async function gpDest(m) {
    const b = gpBox(m), gp = m.gp, g = S.gps.by[gp.no], out = b.querySelector('[data-gpeta]'), name = up(b.querySelector('.gp-dest input').value), L = window.L;
    m.dest.clearLayers();
    out.hidden = !name;
    if (!name) return;
    document.activeElement && document.activeElement.blur();
    out.textContent = 'Finding the road…';
    try {
      let to = placeLL(name, true);
      if (!to) {
        const r = await fetchWithTimeout('https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&countrycodes=in&viewbox=75.5,24,89,15.5&q=' + encodeURIComponent(name), {}, 12000), j = r.ok ? await r.json() : [];
        if (j[0]) to = [Number(j[0].lat), Number(j[0].lon)];
      }
      if (m.gp !== gp) return;
      if (!to) { out.textContent = '“' + name + '” was not found on the map'; return; }
      const r = await fetchWithTimeout('https://router.project-osrm.org/route/v1/driving/' + g.ll[1] + ',' + g.ll[0] + ';' + to[1] + ',' + to[0] + '?overview=full&geometries=polyline', {}, 20000);
      const j = r.ok ? await r.json() : null, rt = j && j.routes && j.routes[0];
      if (m.gp !== gp) return;
      if (!rt) { out.textContent = 'The road finder did not answer — try again'; return; }
      const km = rt.distance / 1000, min = Math.max(rt.duration / 60 * 1.4, km * 60 / 45), at = new Date(Date.now() + min * 60000), pts = simplify(polyDecode(rt.geometry), 0.0006);
      out.innerHTML = ICO.truck + ' <b>' + tkm(km) + ' km</b> to ' + esc(name) + ' · ~<b>' + esc(hrMin(min * 60)) + '</b> · there about <b>' + esc((todayKey(at) === todayKey() ? '' : prettyDate(todayKey(at)) + ', ') + clock(at)) + '</b>';
      m.dest.addLayer(L.polyline(pts, { color: '#fff', weight: 8, opacity: .9, interactive: false, className: 'tk' }));
      m.dest.addLayer(L.polyline(pts, { color: '#1a73e8', weight: 5, interactive: false, className: 'tk' }));
      m.dest.addLayer(L.marker(to, { interactive: false, icon: L.divIcon({ className: 'mk tk', iconSize: null, html: '<div class="tk-end" style="--c:#ea4335"><b>🏁</b> ' + esc(name) + '</div>' }) }));
      trackFit(m, pts);
    } catch (e) { if (m.gp === gp) out.textContent = 'The road finder did not answer — try again'; }
  }
  /** Nearby: help on the road (Google Maps around the vehicle) and our own vehicles near it */
  function gpNear(m) {
    const n = gpBox(m).querySelector('[data-gpnear]'), g = S.gps.by[m.gp.no];
    n.hidden = !n.hidden;
    if (n.hidden) return;
    const link = (q, t) => '<a target="_blank" rel="noopener" href="https://www.google.com/maps/search/' + encodeURIComponent(q) + '/@' + g.ll[0] + ',' + g.ll[1] + ',13z">' + t + '</a>';
    const own = Object.keys(S.gps.by).filter(no => no !== m.gp.no && gpsOf(gpsV(no))).map(no => [no, kmApart(g.ll, S.gps.by[no].ll)]).filter(x => x[1] < 150).sort((a, b) => a[1] - b[1]).slice(0, 4);
    n.innerHTML = '<div>' + link('Tata Motors commercial vehicle service', 'Tata workshop') + link('petrol pump', 'Petrol pump') + link('truck tyre puncture repair', 'Tyre / puncture') + link('dhaba', 'Dhaba') + '</div>' +
      (own.length ? '<small>Our vehicles near it</small><div>' + own.map(x => '<button type="button" data-gother="' + esc(x[0]) + '">' + esc(shortNo(x[0])) + ' · ' + Math.round(x[1]) + ' km</button>').join('') + '</div>' : '<small>None of our live vehicles within 150 km</small>');
    n.scrollIntoView({ block: 'nearest' });
  }
  function gpClick(m, e) {
    const gp = m.gp, on = s => e.target.closest(s);
    if (!gp) return;
    if (on('[data-gclose]')) { closeGps(m); return; }
    if (on('[data-gback]')) { const no = gp.no; gpEnd(m); m.gp = null; openGps(m, no); flyToTruck(m, no); return; }
    if (on('[data-gnear]')) { gpNear(m); return; }
    if (on('[data-gtrack]')) { openTrack(m, gp.no, 'track'); return; }
    if (on('[data-gplay]')) { openTrack(m, gp.no, 'play'); return; }
    if (on('[data-gdet]')) { openDetail(gp.no); return; }
    if (on('[data-gfill]')) { loadFills(gp.no, true); return; }
    const o = on('[data-gother]'), s = on('[data-pstop]'), d = on('[data-pgo]'), r = on('[data-prng]');
    if (o) { openGps(m, o.dataset.gother); flyToTruck(m, o.dataset.gother); return; }
    if (on('[data-pplay]')) { playOn(m, !gp.on); return; }
    if (d && !d.disabled) { openTrack(m, gp.no, 'play', ...d.dataset.pgo.split(',')); return; }
    if (r) { if (/^[0137]$/.test(r.dataset.prng)) store.set('vpt_prange', r.dataset.prng); openTrack(m, gp.no, 'play', '', '', r.dataset.prng); return; }   // the choice is kept for the next vehicle (not the long ones)
    if (s && gp.tr) {
      const x = gp.tr.pts[Number(s.dataset.pstop)];
      if (gp.mode === 'play') { playOn(m, false); playAt(m, gp.tr.axis[Number(s.dataset.pstop)], true); }
      centerOn(m, x.ll, Math.max(13, m.map.getZoom()));
    }
  }

  /* ---- Track Route / Play Back ---- */
  const TK = { FAST: 60, STOP: 300, GAP: 1800, RATE: 120, PINS: 40 };   // km/h shown red · a stop from 5 min · no signal from 30 min · seconds of the day in one second at 1× · halts marked on the map at most
  const RANGES = [['0', 'Today'], ['1', 'Yesterday'], ['3', '3 days'], ['7', '7 days'], ['30', '30 days'], ['all', 'All days']];
  const rangeOf = k => { const t = todayKey(), y = n => addDays(t, -n); return k === '1' ? [y(1), y(1)] : k === 'all' ? [S.gps.first || y(179), t] : [y(Math.max(0, Number(k) - 1)), t]; };
  const dayStart = k => new Date(k + 'T00:00:00') / 1000;
  const trackMem = {}, trackBusy = {};   // vehicle + day → { at, whole, pts }
  /** one vehicle's points of the days from … to into trackMem (a week per question, three questions at a time) */
  function trackOf(no, from, to, tell) {
    const key = no + from + to;
    return trackBusy[key] || (trackBusy[key] = trackGet(no, from, to, tell).finally(() => { delete trackBusy[key]; }));
  }
  async function trackGet(no, from, to, tell) {
    const today = todayKey(), num = k => Number(k.replace(/-/g, '')), size = S.gps.track > 1 ? 7 : 3, jobs = [];
    for (let d = from; d <= to; d = addDays(d, 1)) {
      const h = trackMem[no + d], j = jobs[jobs.length - 1];
      if (h && (h.whole || Date.now() - h.at < 45000)) continue;
      if (j && j.n < size && addDays(j.to, 1) === d) { j.to = d; j.n++; } else jobs.push({ from: d, to: d, n: 1 });
    }
    const all = jobs.length;
    let done = 0;
    const work = async () => {
      for (let j; (j = jobs.shift());) {
        const r = await api('fleetTrack', { token: S.auth.token, vno: no, from: num(j.from), to: num(j.to) }), by = {}, seen = {}, f = String(r.first || '');
        if (f.length === 8) S.gps.first = f.slice(0, 4) + '-' + f.slice(4, 6) + '-' + f.slice(6);
        (r.pts || []).forEach(p => {
          const d = todayKey(new Date(p[0] * 1000));
          if (d < j.from || d > j.to || seen[p[0]]) return;
          seen[p[0]] = 1;
          (by[d] = by[d] || []).push({ t: p[0], ll: [p[1] / 1e5, p[2] / 1e5], sp: p[3], on: p[4], odo: p[5] || 0, fuel: p[6] || 0, hrs: p[7] || 0 });
        });
        for (let d = j.from; d <= j.to; d = addDays(d, 1)) trackMem[no + d] = { at: Date.now(), whole: d < today, pts: (by[d] || []).sort((x, y) => x.t - y.t) };
        done++;
        if (tell) tell(done, all);
      }
    };
    await Promise.all([work(), work(), work()]);
  }
  /** the live reading on to today's points */
  function trackLive(no) {
    const g = S.gps.by[no], h = trackMem[no + todayKey()], l = h && h.pts[h.pts.length - 1];
    if (g && h && g.t >= dayStart(todayKey()) && (!l || g.t > l.t)) h.pts.push({ t: g.t, ll: g.ll, sp: g.sp, on: g.on == null ? 2 : g.on, odo: g.odo || 0, fuel: g.fuel1 || 0, hrs: g.hrs || 0 });
  }
  /** the points of the days from … to. A vehicle that stands still sends little: where it stood at midnight, until it drove
   *  on, and that it still stands there now, is filled in */
  function trackPts(no, from, to) {
    const raw = [], out = [], put = (p, t, off) => out.push(Object.assign({}, p, { t: t, sp: 0, on: off && p.on === 1 ? 0 : p.on }));
    for (let d = from; d <= to; d = addDays(d, 1)) { const h = trackMem[no + d]; if (h) h.pts.forEach(p => raw.push(p)); }
    const b = trackMem[no + addDays(from, -1)], before = b && b.pts[b.pts.length - 1], a = dayStart(from), today = to === todayKey();
    if (before && before.sp < 3 && (raw.length ? raw[0].t > a + 60 && kmApart(raw[0].ll, before.ll) < 2 : today)) put(before, a, true);
    raw.forEach(p => {
      const l = out[out.length - 1], dt = l ? p.t - l.t : 0;
      if (l && l.sp < 3 && dt > 300) {
        const km = kmApart(l.ll, p.ll), go = p.t - (p.sp >= 3 ? km / Math.max(20, p.sp) * 3600 : 0);
        if (go - l.t > 240 && (km <= 2 || dt <= TK.GAP)) put(l, Math.round(go), dt > TK.GAP);
      }
      if (!l || p.t > out[out.length - 1].t) out.push(p);
    });
    const e = out[out.length - 1], now = Math.floor(S.gps.at / 1000);
    if (today && e && e.sp < 3 && now - e.t > 300 && Date.now() - S.gps.at < 600000) put(e, now, now - e.t > TK.GAP);
    return out;
  }
  /** the points → stops, gaps without signal, km, driving / standing time, and the film's time axis (a long stop is short in it) */
  function trackSum(pts) {
    const n = pts.length, stops = [], kind = ['drive'], axis = [0], lost = (a, b, d) => b.t - a.t > TK.GAP && d > 2;
    for (let i = 0; i < n; i++) {
      if (pts[i].sp >= 3) continue;
      let j = i;
      while (j + 1 < n && pts[j + 1].sp < 3 && kmApart(pts[j + 1].ll, pts[i].ll) < 0.3) j++;
      const nx = pts[j + 1], dn = nx ? kmApart(nx.ll, pts[j].ll) : 0, end = nx && !lost(pts[j], nx, dn) ? Math.max(pts[j].t, nx.t - dn / Math.max(20, nx.sp) * 3600) : pts[j].t, p = stops[stops.length - 1], pv = pts[i - 1], dp = pv ? kmApart(pv.ll, pts[i].ll) : 0;
      const beg = pv && !lost(pv, pts[i], dp) ? Math.min(pts[i].t, pv.t + dp / Math.max(20, pv.sp) * 3600) : pts[i].t;   // it came to a stand between two readings
      if (p && pts[i].t - p.t1 < 300 && kmApart(p.ll, pts[i].ll) < 0.3) { p.b = j; p.t1 = end; } else stops.push({ a: i, b: j, t0: beg, t1: end, ll: pts[i].ll });
      i = j;
    }
    const long = stops.filter(s => s.t1 - s.t0 >= TK.STOP);
    let gps = 0, gap = 0, max = 0, k = 0, pre = 0, odo = 0;
    for (let i = 1; i < n; i++) {
      const a = pts[i - 1], b = pts[i], dt = b.t - a.t, d = kmApart(a.ll, b.ll);
      while (k < long.length && long[k].b < i) k++;
      const s = long[k], inS = s && i - 1 >= s.a && i <= s.b;
      kind[i] = inS ? 'stop' : lost(a, b, d) ? 'gap' : 'drive';
      if (kind[i] === 'gap') gap += dt;
      if (!inS) { gps += d; if (!odo && !a.odo) pre += d; }
      if (a.odo && b.odo > a.odo && b.odo - a.odo < dt / 3600 * 130 + 3) odo += b.odo - a.odo; else if (a.odo && !b.odo) b.odo = a.odo;
      axis[i] = axis[i - 1] + (inS ? dt * Math.min(1, 700 / (s.t1 - s.t0)) : kind[i] === 'gap' ? Math.min(dt, 300) : Math.min(dt, 420));
    }
    pts.forEach(p => { max = Math.max(max, p.sp); });
    const stand = long.reduce((x, s) => x + s.t1 - s.t0, 0), od = odo + pre * 1.04;
    const km = odo && od >= gps * 0.6 && od <= gps * 2 + 5 ? od : gps * 1.04;   // the odometer when it fits; else the points (straight between them: a little short)
    return { pts: pts, stops: long, kind: kind, axis: axis, len: n ? axis[n - 1] : 0, km: km, gps: gps, stand: stand, gap: gap, drive: n ? Math.max(0, pts[n - 1].t - pts[0].t - stand - gap) : 0, max: max };
  }
  /** engine on but standing, engine off, engine hours, km per litre (from how the tank went down; filled up in between counts out) */
  function trackStat(T, tank) {
    const P = T.pts, n = P.length, h = P.filter(p => p.hrs);
    let idle = 0, run = 0, off = 0, known = false, used = 0, f = 0;
    for (let i = 1; i < n; i++) {
      const a = P[i - 1], dt = P[i].t - a.t;
      if (T.kind[i] === 'gap') continue;
      if (a.on === 0 || a.on === 1) known = true;
      const x = Math.min(dt, TK.GAP);
      if (a.sp >= 3) { run += x; off += dt - x; } else if (a.on === 1) { idle += x; off += dt - x; } else off += dt;
    }
    P.forEach(p => { if (!p.fuel) return; if (f && p.fuel - f < 4) used += f - p.fuel; f = p.fuel; });
    const lit = used * (tank || 0) / 100, eff = lit >= 8 && T.km >= 15 ? T.km / lit : 0;
    let hrs = 0;
    for (let i = 1; i < h.length; i++) { const d = h[i].hrs - h[i - 1].hrs; if (d > 0 && d < (h[i].t - h[i - 1].t) / 3600 + 0.3) hrs += d; }
    const eng = h.length > 1 && h[0].t - P[0].t < 1800 ? hrs : known ? (run + idle) / 3600 : null;
    return { idle: known ? idle : null, off: off, eng: eng, eff: eff >= 0.8 && eff <= 15 ? eff : 0 };
  }
  /** the points day by day: km, standing time, the halts that began that day */
  function trackDays(T) {
    const at = {}, P = T.pts, f = T.gps ? T.km / T.gps : 1;
    let cur = null, a = 0, z = 0;
    const row = t => {
      if (t >= a && t < z) return cur;
      const k = todayKey(new Date(t * 1000));
      a = dayStart(k); z = dayStart(addDays(k, 1));
      return (cur = at[k] = at[k] || { k: k, i: -1, km: 0, stand: 0, stops: [] });
    };
    for (let i = 0; i < P.length; i++) {
      const r = row(P[i].t);
      if (r.i < 0) r.i = i;
      if (i && T.kind[i] !== 'stop') r.km += kmApart(P[i - 1].ll, P[i].ll) * f;
    }
    T.stops.forEach((s, i) => {
      row(s.t0).stops.push(i);
      for (let t = s.t0; t < s.t1;) { const r = row(t), e = Math.min(s.t1, z); r.stand += e - t; if (r.i < 0) r.i = s.a; r.at = r.at || s.ll; t = e; }
    });
    return Object.values(at).sort((x, y) => (x.k < y.k ? -1 : 1));
  }
  const tClock = t => clock(new Date(t * 1000));
  /** the days in one strip: green driving, orange halted, grey no signal */
  function trackStrip(T) {
    const c = { drive: '#22c55e', stop: '#f59e0b', gap: '#cbd5e1' }, out = [], tiny = T.len / 300;
    let k = '', from = 0;
    for (let i = 1; i <= T.pts.length; i++) {
      if (T.kind[i] === k || (k && i < T.pts.length && T.axis[i - 1] - from < tiny)) continue;
      if (k) { const to = T.axis[i - 1]; out.push(c[k] + ' ' + (from / (T.len || 1) * 100).toFixed(1) + '% ' + (to / (T.len || 1) * 100).toFixed(1) + '%'); from = to; }
      k = T.kind[i] || '';
    }
    return 'linear-gradient(90deg,' + (out.length ? out.join(',') : c.stop + ',' + c.stop) + ')';
  }
  const gpT = (gp, t) => (gp.multi ? prettyDate(todayKey(new Date(t * 1000))) + ', ' : '') + tClock(t);
  /** which days: buttons, or from – to */
  function rangeHtml(gp) {
    const t = todayKey(), first = S.gps.first || '', n = Math.round((dayStart(gp.to) - dayStart(gp.from)) / 86400) + 1, inp = (k, v) => '<input type="date" data-p' + k + ' value="' + v + '" max="' + t + '" aria-label="' + k + '">';
    const go = (d, dis, ch, l) => '<button type="button" data-pgo="' + addDays(gp.from, d) + ',' + (addDays(gp.to, d) > t ? t : addDays(gp.to, d)) + '"' + (dis ? ' disabled' : '') + ' aria-label="' + l + '">' + ch + '</button>';
    return '<div class="pb-rng">' + RANGES.map(r => { const x = rangeOf(r[0]); return '<button type="button" data-prng="' + r[0] + '"' + (gp.rng === r[0] || (!gp.rng && x[0] === gp.from && x[1] === gp.to) ? ' class="on"' : '') + '>' + r[1] + '</button>'; }).join('') + '</div>' +
      '<div class="pb-day">' + go(-n, first && gp.from <= first, '‹', 'Earlier') + inp('from', gp.from) + '<i>to</i>' + inp('to', gp.to) + go(n, gp.to >= t, '›', 'Later') + '</div>' +
      (first && !gp.load && (gp.from < first || (gp.rng === 'all' && first > addDays(t, -30))) ? '<div class="pb-old">Recording began on ' + esc(prettyDate(first)) + '. Days before it were not saved; every new day is added by itself.</div>' : '');
  }
  function trackHtml(m) {
    const gp = m.gp, T = gp.tr, play = gp.mode === 'play', now = gp.to === todayKey(), first = S.gps.first, day = play ? rangeHtml(gp) : '';
    if (gp.load) return day + '<div class="pb-msg" data-pmsg>Reading the way it went…</div>';
    if (gp.err || !T || T.pts.length < 2) return day + '<div class="pb-msg">' + (gp.err ? esc(gp.err) : !first ? '<b>Nothing recorded yet.</b><br>The way is being saved from now on — look again in about 15 minutes.' : '<b>No way saved for this vehicle in these days.</b>' + (gp.from >= first ? '<br>Recording began on ' + esc(prettyDate(first)) + '.' : '')) + '</div>';
    const P = T.pts, z = P.length - 1, long = Math.max(1, ...T.stops.map(s => s.t1 - s.t0)), tile = (b, l) => '<div><b>' + b + '</b><small>' + l + '</small></div>';
    const ev = (i, ic, t, h, sub, c) => '<button type="button" data-pstop="' + i + '"' + (c ? ' class="' + c + '"' : '') + '><i>' + ic + '</i><span><b>' + h + '</b><small>' + sub + '</small></span><em>' + t + '</em></button>';
    const at = ll => esc(gpsPlace({ ll: ll })), halt = i => { const s = T.stops[i];
      return ev(s.a, i + 1, '<u>' + esc(hrMin(s.t1 - s.t0)) + '</u>', at(s.ll), tClock(s.t0) + ' – ' + (s.b === z ? 'still there at the last reading' : (gp.multi && todayKey(new Date(s.t0 * 1000)) !== todayKey(new Date(s.t1 * 1000)) ? prettyDate(todayKey(new Date(s.t1 * 1000))) + ', ' : '') + tClock(s.t1)) +
        '<span class="pb-len"><span style="width:' + Math.max(4, Math.round((s.t1 - s.t0) / long * 100)) + '%"></span></span>'); };
    const start = ev(0, 'S', tClock(P[0].t), 'Start · ' + at(P[0].ll), 'first place of ' + (gp.multi ? 'these days' : 'this day'), 'st'), end = ev(z, 'E', tClock(P[z].t), (now ? 'Now · ' : 'End · ') + at(P[z].ll), 'last place saved', 'en');
    let list;
    if (gp.multi) {   // several days: one line per day, its halts under it
      const days = trackDays(T);
      list = days.map((d, i) => '<details class="pb-dd"' + (days.length < 4 || i === days.length - 1 ? ' open' : '') + '><summary><b>' + esc(d.k === todayKey() ? 'Today' : prettyDate(d.k)) + '</b><span>' + tkm(d.km) + ' km</span><em>' + (d.stand ? 'halted ' + esc(hrMin(d.stand)) : 'no halt') + '</em></summary>' +
        '<div class="pb-ev">' + (i ? '' : start) + d.stops.map(halt).join('') + (d.stops.length || !d.at ? '' : '<p>Stood the whole time at ' + at(d.at) + '</p>') + (i === days.length - 1 ? end : '') + '</div></details>').join('');
    } else list = '<div class="pb-ev">' + start + T.stops.map((s, i) => halt(i)).join('') + end + '</div>';
    const rates = gp.multi ? [4, 8, 16, 32, 64] : [1, 2, 4, 8, 16];
    return day + (play ? '<div class="pb-bar"><button type="button" class="pb-go" data-pplay aria-label="Play">▶</button><div class="pb-sl"><div class="pb-strip" style="background:' + trackStrip(T) + '"></div><input type="range" data-pseek min="0" max="2000" value="0" aria-label="Time"></div><select data-prate aria-label="How fast">' + rates.map(x => '<option value="' + x + '"' + (x === gp.rate ? ' selected' : '') + '>' + x + '×</option>').join('') + '</select></div>' : '') +
      '<div class="pb-now" data-pnow></div>' +
      '<div class="gp-body"><div class="pb-sum">' + tile(tkm(T.km) + ' km', 'Distance') + tile(hrMin(T.drive), 'Driving') + tile(hrMin(T.stand), 'Halted') + tile(T.max + ' km/h', 'Top speed') + '</div>' +
      '<h4 class="pb-ht">' + (T.stops.length ? 'Halted at ' + T.stops.length + ' place' + (T.stops.length > 1 ? 's' : '') + ' <small>5 min or more · tap one to see it on the map' + (T.stops.length > TK.PINS ? ' (the ' + TK.PINS + ' longest are marked)' : '') + '</small>' : 'No halt of 5 min or more') + '</h4>' + list +
      '<div class="pb-key"><i style="--c:#16a34a"></i>driving <i style="--c:#dc2626"></i>over ' + TK.FAST + ' km/h <i style="--c:#d97706"></i>halted <i class="dash"></i>no signal</div></div>';
  }
  async function openTrack(m, no, mode, from, to, rng) {
    const today = todayKey(), y = addDays(today, -1);
    if (!from) {
      rng = mode === 'play' ? rng || store.get('vpt_prange', '0') : '';
      [from, to] = rng ? rangeOf(rng) : [new Date().getHours() < 6 ? y : today, today];
    }
    gpLayers(m); gpEnd(m);
    m.map.closePopup(); m.dest.clearLayers(); m.ring.clearLayers();
    const gp = m.gp = { no: no, mode: mode, from: from, to: to, rng: rng || '', load: true, u: 0 };
    m.map.getContainer().classList.add('mp-play');
    gpTall(m, true);
    gpDraw(m);
    try {
      if (!S.gps.track) throw new Error('Track Route / Play Back is not switched on yet: the new Code.gs has to be deployed once.');
      if (!S.gps.first) await trackOf(no, y, today);   // says since when there is anything
      const first = S.gps.first || today;
      if (rng === 'all') gp.from = first;
      const lo = gp.from < first ? first : gp.from, pre = addDays(lo, -1);
      if (gp.to >= lo) {
        await trackOf(no, pre < first && lo !== today ? lo : pre, gp.to, (d, n) => { const x = m.gp === gp && n > 1 && gpBox(m).querySelector('[data-pmsg]'); if (x) x.textContent = 'Reading the way it went… ' + Math.round(d / n * 100) + '%'; });
        trackLive(no);
        gp.multi = lo !== gp.to;
        gp.lo = lo;
        gp.tr = trackSum(trackPts(no, lo, gp.to));
      }
    } catch (e) {
      gp.err = String((e && e.message) || e);
      if (e.code === 'auth') { logoutLocal(); openLogin(); }
    }
    if (m.gp !== gp) return;
    gp.rate = gp.multi ? store.get('vpt_prate2', 16) : store.get('vpt_prate', 2);
    gp.load = false;
    gpDraw(m);
    if (gp.tr && gp.tr.pts.length > 1) trackDraw(m, true);
    else if (S.gps.by[no]) centerOn(m, S.gps.by[no].ll, 9);
  }
  function trackFit(m, pts) {
    const p = gpPads(m), L = window.L;
    m.map.fitBounds(L.latLngBounds(pts), { paddingTopLeft: [40, 64], paddingBottomRight: [40 + p.r, 30 + p.b], maxZoom: 14 });
  }
  function trackDraw(m, fit) {
    const L = window.L, gp = m.gp, T = gp.tr, P = T.pts, n = P.length, play = gp.mode === 'play';
    m.track.clearLayers();
    T.LL = P.map(p => L.latLng(p.ll[0], p.ll[1]));
    // every kind of road is one line in pieces (few things to draw, however many days)
    const parts = { drive: [], fast: [], gap: [] };
    let was = '';
    for (let i = 1; i < n; i++) {
      const k = T.kind[i] === 'stop' ? 'drive' : T.kind[i] === 'gap' ? 'gap' : Math.min(P[i].sp, P[i - 1].sp) > TK.FAST ? 'fast' : 'drive', r = parts[k];
      if (k === was) r[r.length - 1].push(P[i].ll); else r.push([P[i - 1].ll, P[i].ll]);
      was = k;
    }
    const thin = a => (n > 1500 ? simplify(a, 0.0002) : a), all = P.map(p => p.ll), add = x => m.track.addLayer(x), line = (pts, o) => add(L.polyline(pts, Object.assign({ interactive: false, className: 'tk' }, o)));
    line(thin(all), { color: '#fff', weight: 8, opacity: .85 });
    [['drive', '#16a34a'], ['fast', '#dc2626'], ['gap', '#64748b']].forEach(c => { if (parts[c[0]].length) line(parts[c[0]].map(thin), { color: c[1], weight: c[0] === 'gap' ? 3 : 4.5, dashArray: c[0] === 'gap' ? '6 8' : null }); });
    m.done = m.tail = null;
    if (play) { const o = { color: '#1b1e4f', weight: 5, interactive: false, className: 'tk' }; add(m.done = L.polyline([], o)); add(m.tail = L.polyline([], o)); }
    const mark = (ll, h, c, tip, z) => { const k = L.marker(ll, { zIndexOffset: z, icon: L.divIcon({ className: 'mk tk', iconSize: null, html: '<div class="tk-stop" style="--c:' + c + '">' + h + '</div>' }) }); k.bindPopup(tip, { className: 'mp-pop', maxWidth: 240 }); add(k); };
    const least = T.stops.length > TK.PINS ? T.stops.map(s => s.t1 - s.t0).sort((a, b) => b - a)[TK.PINS - 1] : 0;
    T.stops.forEach((s, i) => { if (s.t1 - s.t0 >= least) mark(s.ll, i + 1, '#d97706', '<b>Halt ' + (i + 1) + ' · ' + esc(gpsPlace({ ll: s.ll })) + '</b><br>' + gpT(gp, s.t0) + ' – ' + gpT(gp, s.t1) + ' · <b>' + esc(hrMin(s.t1 - s.t0)) + '</b><br><a target="_blank" rel="noopener" href="https://www.google.com/maps?q=' + s.ll.join(',') + '">Google Maps</a>', 100); });
    mark(P[0].ll, 'S', '#15803d', '<b>Start</b> · ' + gpT(gp, P[0].t) + '<br>' + esc(gpsPlace({ ll: P[0].ll })), 200);
    if (play) mark(P[n - 1].ll, 'E', '#b91c1c', '<b>' + (gp.to === todayKey() ? 'Now' : 'End') + '</b> · ' + gpT(gp, P[n - 1].t) + '<br>' + esc(gpsPlace({ ll: P[n - 1].ll })), 150);
    m.head = L.marker(P[0].ll, { interactive: false, zIndexOffset: 5000, icon: L.divIcon({ className: 'mk tk tk-go', iconSize: null, html: '<div class="tk-head"><i>' + ICO.top + '</i><b></b></div>' }) });
    add(m.head);
    gp.d0 = -1; gp.deg = null;
    if (fit) trackFit(m, all);
    playAt(m, play ? 0 : T.len);
  }
  /** from a to b: degrees from north, clockwise */
  const headTo = (a, b) => Math.atan2((b[1] - a[1]) * Math.cos(a[0] * Math.PI / 180), b[0] - a[0]) * 180 / Math.PI;
  /** the film at u (on its time axis): the lorry, the line behind it, the clock. jump: not the next picture but another place */
  function playAt(m, u, jump) {
    const gp = m.gp, T = gp && gp.tr, P = T && T.pts, L = window.L;
    if (!P || P.length < 2 || !m.head) return;
    u = Math.max(0, Math.min(T.len, u));
    gp.u = u;
    let a = 0, b = P.length - 1;
    while (b - a > 1) { const c = (a + b) >> 1; if (T.axis[c] <= u) a = c; else b = c; }
    const w = T.axis[b] - T.axis[a], f = w ? Math.min(1, (u - T.axis[a]) / w) : 1, A = P[a], B = P[b], kind = T.kind[b];
    const ll = [A.ll[0] + (B.ll[0] - A.ll[0]) * f, A.ll[1] + (B.ll[1] - A.ll[1]) * f], t = A.t + (B.t - A.t) * f, cur = L.latLng(ll[0], ll[1]);
    const tick = performance.now(), slow = LITE ? 3 : IS_PHONE ? 2 : 1, still = jump || !gp.on, el = m.head.getElement(), st = kind === 'stop' ? T.stops.find(s => s.a <= a && b <= s.b) : null;
    // the lorry: between the pixels too, so it glides; its nose turns, it does not jump
    m.head._latlng = cur;
    if (el) {
      if (!m.map._animatingZoom) L.DomUtil.setPosition(el, m.map.project(cur).subtract(m.map.getPixelOrigin()));
      const ui = m.head.ui = m.head.ui || { i: el.querySelector('i'), b: el.querySelector('b'), box: el.firstChild };
      if (kind !== 'stop' && kmApart(A.ll, B.ll) > 0.02) {
        const to = headTo(A.ll, B.ll);
        gp.deg = gp.deg == null || still ? to : gp.deg + (((to - gp.deg) % 360 + 540) % 360 - 180) * Math.min(1, (tick - (gp.turnAt || tick)) / 110);
        ui.i.style.transform = 'rotate(' + gp.deg.toFixed(1) + 'deg)';
      } else if (gp.deg == null || jump) {   // it stands: the way it goes on (or, at the end, the way it came)
        let k = b;
        while (k < P.length && kmApart(P[k].ll, ll) < 0.05) k++;
        if (k === P.length) for (k = a; k >= 0 && kmApart(P[k].ll, ll) < 0.05;) k--;
        if (P[k]) { gp.deg = headTo(k > a ? ll : P[k].ll, k > a ? P[k].ll : ll); ui.i.style.transform = 'rotate(' + gp.deg.toFixed(1) + 'deg)'; }
      }
      gp.turnAt = tick;
    }
    // the line behind it: a long finished part, and a short one that grows
    if (m.done && (still || tick - (gp.lineAt || 0) > 55 * slow)) {
      gp.lineAt = tick;
      if (gp.d0 < 0 || a < gp.d0 || a - gp.d0 > 100) { gp.d0 = a; m.done.setLatLngs(T.LL.slice(0, a + 1)); }
      m.tail.setLatLngs(T.LL.slice(gp.d0, a + 1).concat([cur]));
    }
    if ((gp.on || jump) && Date.now() - (gp.pan || 0) > 1000) {   // the map goes along before the lorry is out of the picture
      const c = m.map.latLngToContainerPoint(cur), s = m.map.getSize(), p = gpPads(m), W = s.x - p.r, H = s.y - p.b, mx = Math.min(110, W * 0.2), my = Math.min(100, H * 0.24);
      if (c.x < mx || c.y < my + 20 || c.x > W - mx || c.y > H - my) {
        gp.pan = Date.now();
        const r = (gp.deg || 0) * Math.PI / 180, far = still ? 0 : 0.2;   // more room ahead of it than behind
        m.map.panTo(m.map.unproject(m.map.project(cur).add([p.r / 2 + Math.sin(r) * W * far, p.b / 2 - Math.cos(r) * H * far])), { animate: true, duration: still ? .5 : 1.1, easeLinearity: .5 });
      }
    }
    if (!still && tick - (gp.txtAt || 0) < 130 * slow && u < T.len) return;
    gp.txtAt = tick;
    const sp = Math.round(A.sp + (B.sp - A.sp) * f), ui = m.head.ui, txt = shortNo(gp.no) + ' · ' + (st ? 'standing' : kind === 'gap' ? 'no signal' : sp + ' km/h');
    if (ui && ui.txt !== txt) { ui.txt = txt; ui.b.textContent = txt; ui.box.className = 'tk-head' + (kind === 'gap' ? ' lost' : st || sp < 3 ? ' stand' : ''); }
    const box = gpBox(m), now = box.querySelector('[data-pnow]'), rng = box.querySelector('[data-pseek]');
    if (now) now.innerHTML = '<b>' + gpT(gp, t) + '</b> <span>' + (st ? 'standing ' + esc(hrMin(st.t1 - st.t0)) : kind === 'gap' ? 'no signal' : sp + ' km/h') + ' · ' + esc(gpsPlace({ ll: ll })) + '</span>';
    if (rng && (gp.on || document.activeElement !== rng)) rng.value = T.len ? Math.round(u / T.len * 2000) : 0;
  }
  function playOn(m, on) {
    const gp = m.gp, b = m.map.getContainer().querySelector('[data-pplay]');
    if (!gp || !gp.tr || gp.mode !== 'play') return;
    gp.on = on;
    if (b) { b.textContent = on ? '❚❚' : '▶'; b.setAttribute('aria-label', on ? 'Pause' : 'Play'); }
    if (!on) return;
    if (gp.u >= gp.tr.len - 1) gp.u = 0;
    let last = performance.now(), late = 0;
    const step = t => {
      if (m.gp !== gp || !gp.on) return;
      if (!m.map.getContainer().clientWidth) { playOn(m, false); return; }   // another tab of the website
      if (LITE && t - last < 45) { requestAnimationFrame(step); return; }
      if (IS_PHONE && !LITE) {   // this phone does not keep up: lighter from now on
        late = t - last > 120 ? late + 1 : Math.max(0, late - 0.2);
        if (late > 8) { LITE = true; store.set('vpt_lite', true); document.documentElement.classList.add('lite'); }
      }
      const dt = Math.min(200, Math.max(0, t - last)) / 1000;
      last = t;
      playAt(m, gp.u + dt * TK.RATE * gp.rate);
      if (gp.u >= gp.tr.len) { playOn(m, false); return; }
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }
  /** Track Route: the newest reading put on to the line, the map goes along */
  function trackMore(m) {
    const gp = m.gp, g = S.gps.by[gp.no], T = gp.tr;
    const h = m.map.getContainer().querySelector('.gp-h');
    if (h) h.outerHTML = gpHead(m, 'Track Route — live');
    if (gp.load || !g || !gp.lo) return;
    const had = T ? T.pts.length : 0;
    trackLive(gp.no);
    gp.tr = trackSum(trackPts(gp.no, gp.lo, gp.to));
    if (gp.tr.pts.length < 2) return;
    const b = m.map.getContainer().querySelector('.mp-gp .gp-body'), y = b ? b.scrollTop : 0;
    gpDraw(m);
    trackDraw(m, had < 2);
    playAt(m, gp.tr.len, true);
    const nb = m.map.getContainer().querySelector('.mp-gp .gp-body');
    if (nb) nb.scrollTop = y;
  }
  /** Today's Statistics in the panel */
  function gpStat(m, ask) {
    const gp = m.gp, no = gp.no, g = S.gps.by[no], t = todayKey(), box = () => m.gp === gp && gp.mode === 'info' && m.map.getContainer().querySelector('[data-gpst]');
    const show = () => {
      const el = box();
      if (!el || !trackMem[no + t]) return;
      trackLive(no);
      const T = trackSum(trackPts(no, t, t)), P = T.pts, cell = (b, l) => '<div><b>' + b + '</b><small>' + l + '</small></div>';
      if (P.length < 2 || P[P.length - 1].t - P[0].t < 300) { el.innerHTML = '<h4>Today’s Statistics</h4><p>Being recorded — the first figures come in about 10 minutes.</p>'; return; }
      const s = trackStat(T, g.tank);
      el.innerHTML = '<h4>Today’s Statistics' + (P[0].t > dayStart(t) + 1200 ? ' <small>since ' + tClock(P[0].t) + '</small>' : '') + '</h4><div class="gp-grid">' + cell((T.km < 100 ? Math.round(T.km * 10) / 10 : tkm(T.km)) + ' kms', 'Distance Travelled') +
        (s.idle == null ? '' : cell(esc(hrMin(s.idle)), 'Idling Duration')) + cell(esc(hrMin(s.off)), 'Stoppage Duration') + (s.eng == null ? '' : cell(s.eng.toFixed(1), 'Engine Run Hrs')) + (s.eff ? cell('~' + s.eff.toFixed(1) + ' Km/L', 'Fuel Efficiency') : '') + cell(T.max + ' Km/Hr', 'Top Speed') + '</div>';
    };
    show();
    if (ask && S.gps.track) trackOf(no, addDays(t, -1), t).then(show, () => { /* the rest of the panel is there anyway */ });
  }

  async function renderRouteMap() {
    const note = $('#routeMapNote'), seq = S.rmapSeq = (S.rmapSeq || 0) + 1;
    let m;
    try { m = await mapFor('routeMap'); } catch (e) { note.innerHTML = '<b>The map could not load.</b> Check the internet and open Map again.'; return; }
    if (S.view !== 'route' || S.rmode !== 'map' || seq !== S.rmapSeq) return;   // a newer drawing of it is on its way
    loadGps();
    const L = window.L, g = routeGroups(), ends = {}, pts = [], missing = [], narrow = m.map.getContainer().clientWidth < 600;
    const rkey = r => r.from + '→' + r.to;
    // every From / To once (spellings merged): how many vehicles come to it, how many leave from it
    const byPoint = {};
    g.routes.forEach(r => [[r.to, 'in'], [r.from, 'out']].forEach(([name, k]) => {
      if (!name) return;
      const p = byPoint[spellKey(name)] = byPoint[spellKey(name)] || { spell: {}, in: 0, out: 0 };
      p.spell[name] = (p.spell[name] || 0) + r.vs.length;
      p[k] += r.vs.length;
    }));
    const points = Object.values(byPoint).map(p => Object.assign(p, { name: Object.keys(p.spell).sort((a, b) => p.spell[b] - p.spell[a])[0] }))
      .sort((a, b) => b.in + b.out - a.in - a.out);
    const focus = S.rplace ? points.find(p => spellKey(p.name) === spellKey(S.rplace)) || null : null, fk = focus ? spellKey(focus.name) : '';
    const sel = focus ? null : g.routes.find(r => rkey(r) === S.rpick) || null;
    $('#routePick').innerHTML = '<option value="">All routes (' + g.routes.length + ')</option>' +
      g.routes.map(r => '<option value="' + esc(rkey(r)) + '"' + (sel === r ? ' selected' : '') + '>' + esc(r.from + ' → ' + r.to) + ' (' + r.vs.length + ')</option>').join('');
    $('#placePick').innerHTML = '<option value="">All loading / unloading points</option>' +
      points.map(p => '<option value="' + esc(p.name) + '"' + (focus === p ? ' selected' : '') + '>' + esc(p.name) + ' — ' + p.in + ' coming · ' + p.out + ' going</option>').join('');
    const role = r => !fk ? '' : spellKey(r.to) === fk ? 'in' : spellKey(r.from) === fk ? 'out' : '';
    const lit = r => r === sel || !!role(r), some = !!(sel || focus);
    const end = (name, ll, kind, n) => {
      const k = ll.join(','), e = ends[k] = ends[k] || { ll: ll, name: name, roles: {}, n: 0 };
      e.roles[kind] = 1; e.n += n;
    };
    let selRoad = null, boxes = 0, multi = false;   // multi: a route drawn with its 2–3 ways
    const sum = { in: [0, 0], out: [0, 0] };   // routes, vehicles
    // the dimmed ones first (under), then going out, then coming in / the chosen one (on top); busiest first
    const rank = r => (r === sel || role(r) === 'in' ? 3 : role(r) === 'out' ? 2 : 1);
    g.routes.slice().sort((x, y) => rank(x) - rank(y) || y.vs.length - x.vs.length).forEach(r => {
      const a = placeLL(r.from), b = placeLL(r.to), n = r.vs.length, on = lit(r), rl = role(r);
      if (r.from && !a) missing.push(r.from);
      if (r.to && !b) missing.push(r.to);
      if (rl) { sum[rl][0]++; sum[rl][1] += n; }
      if (!some || on) {
        if (a) { end(r.from, a, 'A', n); pts.push(a); }
        if (b) { end(r.to, b, 'B', n); pts.push(b); }
      }
      if (!a || !b || a.join() === b.join()) return;
      if (r === sel) {   // the chosen route: every way it can go, in the Road view's lane colours (route 1 on top)
        const ls = routeLanes(r).lanes.filter(l => l.w);
        if (ls.length) {
          m.ways[roadKey(a, b)] = ls.map(l => l.w.pts);
          ls.slice().reverse().sort((x, y) => !!x.stops.length - !!y.stops.length).forEach(l => {   // the ways with trucks on top
            const i = ls.indexOf(l);
            const busy = ls.length < 2 || l.stops.length > 0;   // a way with no truck on it now stays quiet
            flowLine(m, a, b, { rd: l.w, color: l.col, edge: l.edge, look: busy ? 'sel' : 'faint', w: busy ? (i ? 5 : 7) : 3.5, n: n,
              tip: (ls.length > 1 ? 'Route ' + (i + 1) + ' · ' : '') + (l.name ? 'via ' + esc(l.name) : esc(r.from + ' → ' + r.to)) + ' · ' + l.n + ' truck' + (l.n === 1 ? '' : 's') + ' on it' });
            l.w.pts.forEach(p => pts.push(p));
          });
          ls.forEach((l, i) => wayBox(m, l, i, ls));
          selRoad = ls;
          return;
        }
      }
      const click = () => { S.rplace = ''; S.rpick = rkey(r); renderRouteMap(); };
      // 2–3 ways from the same From to the same To: each way in its own colour (a dimmed route keeps one grey line)
      const ls = !some || on ? laneLines(m, r, a, b, { look: some ? 'sel' : 'all', n: n, click: click }) : null;
      if (ls) multi = true;
      const dr = drawnFor(r.from, r.to)[0];   // the Director's drawn road, when there is one, is the route's line
      if (dr && !ls) m.ways[roadKey(a, b)] = [dr.pts];
      const rd = ls ? ls[0].w : flowLine(m, a, b, { rd: dr, color: rl === 'out' ? '#188038' : on ? '#1a73e8' : '#4285f4', edge: rl === 'out' ? '#0b5d1e' : on ? '#0b3d91' : '#fff', n: n,
        look: some ? (on ? 'sel' : 'dim') : 'all', tip: esc(r.from + ' → ' + r.to) + ' · ' + n + ' vehicle' + (n > 1 ? 's' : ''), click: click });
      if (!rd || !on) return;
      (ls ? ls.map(l => l.w) : [rd]).forEach(w => w.pts.forEach(p => pts.push(p)));
      if (rl === 'in' && boxes < (narrow ? 4 : 10)) etaBox(m, rd, r.from, boxes++);   // time and km on the busiest roads coming in
    });
    // a loading point also has empty trucks driving to it to load (their From is it): a road from where each group is now
    const coming = [];
    if (focus) {
      const to = placeLL(focus.name);
      if (to && !ends[to.join(',')]) { end(focus.name, to, 'B', 0); pts.push(to); }   // its pin, even when no route starts / ends here
      hubData('load', focus.name).inn.forEach(gp => {
        const gvs = S.rtab === 'dhan' ? gp.vs.filter(isDhan) : gp.vs, a = placeLL(gp.place), n = gvs.length;
        if (!n || !a || !to || a.join() === to.join()) return;
        coming.push(...gvs);
        sum.in[0]++; sum.in[1] += n;
        const rd = flowLine(m, a, to, { color: '#1a73e8', edge: '#0b3d91', n: n, look: 'sel',
          tip: esc(gp.place + ' → ' + focus.name) + ' · ' + n + ' empty truck' + (n > 1 ? 's' : '') + ' coming to load' });
        if (rd) { rd.pts.forEach(p => pts.push(p)); if (boxes < (narrow ? 4 : 10)) etaBox(m, rd, gp.place, boxes++); }
      });
      // those empty trucks are on routes starting here, but they are not going out
      sum.out[1] -= coming.filter(v => spellKey(v.from) === fk).length;
    }
    const s = k => (k === 1 ? '' : 's'), all = ' <button type="button" class="link" data-rpick="">Show all routes</button>';
    $('#routeEta').innerHTML = focus
      ? '<b>' + esc(focus.name) + '</b> · <span class="ms-in">● ' + sum.in[0] + ' route' + s(sum.in[0]) + ' coming in · ' + sum.in[1] + ' truck' + s(sum.in[1]) + '</span>' +
        ' · <span class="ms-out">● ' + sum.out[0] + ' going out · ' + sum.out[1] + ' truck' + s(sum.out[1]) + '</span>' + all
      : sel
        ? '<b>' + esc(sel.from + ' → ' + sel.to) + '</b>' + (!selRoad ? '' : selRoad.length > 1
          ? ' · <b>' + selRoad.length + ' possible routes</b> (' + selRoad.map((l, i) => '<span class="mp-wk" style="--lc:' + l.col + '">' + (i + 1) + '</span> ' + l.w.km + ' km').join(' · ') + ')'
          : ' · ' + selRoad[0].w.km + ' km · ~' + esc(truckTime(selRoad[0].w.min, selRoad[0].w.km)) + ' by truck') +
          ' · ' + sel.vs.length + ' truck' + s(sel.vs.length) + all
        : S.rtab === 'dhan' && !dhanVehicles().length ? '<b>No Dhan Markfed vehicle now</b>'
        : (S.rtab === 'dhan' ? '<b>Dhan Trips</b> · only the Dhan Markfed trucks. ' : '') + 'Pick a loading / unloading point (or tap its pin) to light up every route coming to it — or tap a route line to see it alone.';
    const major = new Set(Object.keys(ends).sort((x, y) => ends[y].n - ends[x].n).slice(0, narrow ? 6 : 12));
    Object.keys(ends).forEach(k => {
      const e = ends[k], kind = e.roles.A && e.roles.B ? 'ab' : e.roles.A ? 'a' : 'b', big = sel || (focus && spellKey(e.name) === fk);
      // the chosen route / point: Google-style pins (A orange, B red); otherwise small round A / B
      const html = big ? '<div class="mk-in mk-pinw' + (focus ? ' focus' : '') + '"><div class="mk-pin ' + kind + '"><i>' + (kind === 'b' ? 'B' : 'A') + '</i></div></div>'
        : '<div class="mk-in mk-end ' + kind + '"><i>' + (kind === 'b' ? 'B' : 'A') + '</i></div>';
      const mk = L.marker(e.ll, { icon: L.divIcon({ className: 'mk', iconSize: null, html: html }), zIndexOffset: -2000 });   // under the trucks (their shared pills too): a count at A / B stays readable
      mk.bindTooltip(esc(e.name), { permanent: true, direction: 'right', offset: big ? [14, -16] : [12, 0], className: 'mk-lbl' + (some || major.has(k) ? ' major' : '') });
      mk.bindPopup(() => {
        const vs = g.routes.filter(r => spellKey(r.from) === spellKey(e.name) || spellKey(r.to) === spellKey(e.name)).flatMap(r => r.vs)
          .filter(v => [v.cur, v.cat === 'loading' ? v.from : '', v.cat === 'unloading' ? v.to : ''].some(x => spellKey(x) === spellKey(e.name)));
        return mapPopup(e.name, vs, (kind === 'ab' ? 'Loading + unloading point' : kind === 'a' ? 'Loading point' : 'Unloading point')) +
          (focus && spellKey(e.name) === fk ? '' : '<button type="button" class="btn sm navy mp-lit" data-rplace="' + esc(e.name) + '">Show every route to / from here</button>');
      }, { maxWidth: 290, className: 'mp-pop' });
      m.marks.addLayer(mk);
    });
    const seen = new Set();
    const vs = (sel ? sel.vs : g.routes.filter(r => !focus || role(r)).flatMap(r => r.vs).concat(coming, some ? [] : g.free, S.rq && !some ? g.found.filter(gpsOf) : []))   // no From / To: Dhan Trips at the place they stand; a searched truck by its GPS
      .filter(v => (!S.rcat || v.cat === S.rcat) && !seen.has(v.vno) && seen.add(v.vno));
    // a truck away from every road shown: its own road from where it is now to where it goes next
    const focusLL = focus && placeLL(focus.name);
    legLines(m, vs, v => placeLL(truckNext(v), true), { color: () => '#5b8def', name: v => truckNext(v) }).forEach(l => {
      if (!l.rd) return;
      if (some) l.rd.pts.forEach(p => pts.push(p));   // all routes: the zoom keeps to where most of it is
      if (focusLL && l.b.join() === focusLL.join() && boxes < (narrow ? 4 : 10)) etaBox(m, l.rd, l.name || '?', boxes++);   // coming to the chosen point
    });
    const lost = truckMarks(m, vs), tp = [];
    m.trucks.eachLayer(l => tp.push([l.getLatLng().lat, l.getLatLng().lng]));
    // the Route search: only what it found is on the map; a line over the map says what, with ✕ to clear it
    const searching = !!S.rq && !some, one = searching && vs.length === 1 ? vs[0] : null;
    if (searching) {
      const nr = g.routes.length, more = vs.length ? 0 : notDhanHits();
      $('#routeEta').innerHTML = '<span class="ms-q">🔍 “' + esc(S.rq) + '”</span> ' +
        (one ? '<b>' + esc(one.vno) + '</b> · ' + esc(CAT[one.cat].label) + ' · ' + esc((one.from || '?') + ' → ' + (one.to || '?')) + (one.cur ? ' · now <b>' + esc(one.cur) + '</b>' : '') + (gpsOf(one) ? ' · 📡 <b>' + esc(gpsPlace(gpsOf(one))) + '</b> · ' + esc(gpsText(gpsOf(one))) : '')
          : vs.length ? '<b>' + vs.length + ' trucks</b> on ' + nr + ' route' + s(nr) : more ? '<b>not in Dhan Trips</b> · <button type="button" class="link" data-rtab="all">' + more + ' found in All vehicles — show</button>' : '<b>nothing found on the routes</b>' + (S.rcat ? ' (with ' + esc(CAT[S.rcat].label) + ' only)' : '')) +
        (g.found.length ? ' · no From / To in the sheet: ' + g.found.map(v => '<button type="button" class="link" data-v="' + esc(v.vno) + '">' + esc(shortNo(v.vno)) + '</button>').join(' ') : '') +
        ' <button type="button" class="link ms-clear" data-rqclear>✕ Clear search</button>';
    }
    // all routes: zoom to where the trucks are (the far route ends stay a zoom-out away); a route / point: all of it;
    // a search: to the trucks it found — just one: right to it, its card open and a pulse on it
    const fitKey = [S.rtab, S.f.caller, searching ? 'q:' + vs.map(v => v.vno).join() + (S.gps.at ? '+gps' : '') : '', S.rcat, sel ? rkey(sel) + (selRoad ? '+road' : '') : '', focus ? '@' + fk : ''].join('|');
    if (one && m.vmk && m.vmk[one.vno]) { if (m.fit !== fitKey) { m.fit = fitKey; setTimeout(() => flyToTruck(m, one.vno), 250); } }
    else mapFit(m, searching && tp.length ? tp : !some && tp.length >= 3 ? tp : pts.concat(tp), fitKey, !some, sel || focus ? 11 : S.rtab === 'dhan' ? CARD_Z - 0.4 : 9);   // a short road (paddy: 20–50 km) is brought near
    // the Status box counts every truck shown whatever status is picked
    const keep = S.rcat;
    S.rcat = '';
    const g0 = routeGroups(), sel0 = sel && g0.routes.find(r => rkey(r) === rkey(sel)), seen0 = new Set();
    S.rcat = keep;
    routeStat(m, (sel0 ? sel0.vs : g0.routes.filter(r => !focus || role(r)).flatMap(r => r.vs).concat(coming, some ? [] : g0.free)).filter(v => !seen0.has(v.vno) && seen0.add(v.vno)), vs);
    const lk = multi ? [LANE_KEY] : [], tk = truckKey(vs);
    mapNote(note, lost, missing, vs, focus ? [['#1a73e8', 'coming in'], ['#188038', 'going out']].concat(lk, [['#9aa0a6', 'other routes']], tk, [['', 'tap a place for its trucks', 'tip']])
      : sel ? (selRoad && selRoad.length > 1 ? selRoad.map((l, i) => [l.col, 'route ' + (i + 1) + (l.name ? ' (via ' + l.name + ')' : '') + (l.stops.length ? '' : ' · no truck now')]) : [['#1a73e8', 'this route']]).concat([['#9aa0a6', 'other routes']], tk, [['', 'tap a truck for details', 'tip']])
      : [['#4285f4', 'route (from A to B)']].concat(lk, [['#5b8def', 'a truck’s own way']], tk, [['', 'tap a pin: every route there · tap a line: that route', 'tip']]));
    declutterSoon(m);
  }
  /** Route map: its trucks by status in a box (top right) — tap a status: only its trucks (as the status chips over the
   *  map), listed under it with where each is now; tap a truck: the map goes to it. all: the trucks shown with no status
   *  picked; vs: the ones on the map now */
  function routeStat(m, all, vs) {
    const L = window.L;
    if (!m.rstat) {
      const Box = L.Control.extend({ options: { position: 'topright' }, onAdd: () => {
        const el = L.DomUtil.create('div', 'mp-stat');
        L.DomEvent.disableClickPropagation(el);
        L.DomEvent.disableScrollPropagation(el);   // the wheel scrolls the truck list, not the map
        el.addEventListener('click', e => {
          const v = e.target.closest('[data-fly]'), t = e.target.closest('[data-rs]');
          if (v) {
            if (m.map.getContainer().clientWidth < 600) { S.rstatShut = true; routeStat(m, m.rsAll, m.rsVs); }   // a phone: the box out of the way of the truck
            flyToTruck(m, v.dataset.fly);
            return;
          }
          if (!t) return;
          if (t.dataset.rs === '~') { S.rstatShut = !S.rstatShut; store.set('vpt_rstat_shut', S.rstatShut); routeStat(m, m.rsAll, m.rsVs); return; }
          S.rcat = S.rcat === t.dataset.rs ? '' : t.dataset.rs;
          if (S.rcat) S.rstatShut = false;
          renderRoutes();
        });
        return el;
      } });
      m.rstat = new Box().addTo(m.map);
      if (S.rstatShut === undefined) S.rstatShut = store.get('vpt_rstat_shut', IS_PHONE);   // a phone starts with it closed
    }
    m.rsAll = all; m.rsVs = vs;
    const by = {};
    all.forEach(v => (by[v.cat] = by[v.cat] || []).push(v));
    const cats = CATS.filter(c => by[c.key] || S.rcat === c.key), shut = S.rstatShut, pick = S.rcat && CAT[S.rcat];
    const where = v => v.cur ? 'now ' + v.cur : (v.from || '?') + ' → ' + (v.to || '?');
    // closed with a status picked: the head says which (RUNNING 42)
    m.rstat.getContainer().innerHTML = '<button type="button" class="hs-head" data-rs="~"' + (shut && pick ? ' style="background:' + pick.color + '"' : '') + ' title="' + (shut ? 'Show' : 'Hide') + ' the status list">' +
      (shut && pick ? esc(pick.label) + '<b>' + (by[S.rcat] || []).length + '</b>' : '<span class="hs-fl">Fleet </span>status<b>' + all.length + '</b>') + '<i>' + (shut ? '▸' : '▾') + '</i></button>' +
      // one bar, each status its share of the trucks
      (shut ? '' : '<div class="hs-bar">' + cats.filter(c => by[c.key]).map(c => '<i style="--c:' + c.color + ';flex:' + by[c.key].length + '" title="' + esc(c.label) + ' ' + by[c.key].length + '"></i>').join('') + '</div>' +
        '<div class="hs-rows">' + cats.map(c => {
        const on = S.rcat === c.key, list = (by[c.key] || []).slice().sort((a, b) => (a.cur || '').localeCompare(b.cur || '') || a.vno.localeCompare(b.vno));
        return '<button type="button" class="hs-row' + (on ? ' on' : '') + '" data-rs="' + c.key + '" style="--c:' + c.color + '" title="' + (on ? 'Show every truck again' : 'Only the ' + esc(c.label) + ' trucks') + '">' +
          '<i></i><span>' + esc(c.label) + '</span><b>' + list.length + '</b>' + (on ? '<em>✕</em>' : '') + '</button>' +
          (on ? '<div class="hs-list" style="--c:' + c.color + '">' + list.map(v => '<button type="button" class="hs-v" data-fly="' + esc(v.vno) + '" title="Show it on the map"><b>' + esc(shortNo(v.vno)) + '</b>' +
            '<small>' + esc(where(v)) + '</small></button>').join('') + '</div>' : '');
      }).join('') + '</div><div class="hs-tip">Tap a status: only its trucks</div>');
    // bottom left: ● LIVE · 196 trucks on 72 routes (or the picked status)
    if (!m.rinfo) {
      const Info = L.Control.extend({ options: { position: 'bottomleft' }, onAdd: () => L.DomUtil.create('div', 'mp-live') });
      m.rinfo = new Info().addTo(m.map);
    }
    const nr = new Set(vs.map(v => v.from + '→' + v.to)).size;
    m.rinfo.getContainer().innerHTML = '<i></i><b>LIVE</b><span>' + vs.length + (pick ? ' ' + esc(pick.label) : '') + ' truck' + (vs.length === 1 ? '' : 's') +
      ' · ' + nr + ' route' + (nr === 1 ? '' : 's') + (S.gps.at ? ' · 📡 ' + vs.filter(gpsOf).length + ' GPS' : '') + '</span>';
  }

  /** trucks by status in a small box on the map (Loading 13 · Unloading 4 · Repair 2 …) — the whole fleet ("All trucks")
   *  or this hub's trucks ("This hub"). Tap a status: its trucks are listed under it (tap one: its details) and only
   *  they are on the map; tap it again: the hub's trucks again. redraw: put the trucks on the map again */
  function hubStat(m, redraw) {
    const L = window.L, h = m.hs;
    if (!m.stat) {
      const Box = L.Control.extend({ options: { position: 'topright' }, onAdd: () => {
        const el = L.DomUtil.create('div', 'mp-stat');
        L.DomEvent.disableClickPropagation(el);
        L.DomEvent.disableScrollPropagation(el);   // the wheel scrolls the truck list, not the map
        el.addEventListener('click', e => {
          const v = e.target.closest('[data-v]'), t = e.target.closest('[data-hs]'), sc = e.target.closest('[data-hsc]');
          if (v) { openDetail(v.dataset.v); return; }
          if (sc) { if (sc.dataset.hsc !== S.hscope) { S.hscope = sc.dataset.hsc; store.set('vpt_hscope', S.hscope); const had = S.hstat; S.hstat = ''; hubStat(m, !!had); } return; }
          if (!t) return;
          if (t.dataset.hs === '~') { S.hstatShut = !S.hstatShut; store.set('vpt_hstat_shut', S.hstatShut); hubStat(m, false); }
          else { S.hstat = S.hstat === t.dataset.hs ? '' : t.dataset.hs; hubStat(m, true); }
        });
        return el;
      } });
      m.stat = new Box().addTo(m.map);
    }
    const all = S.hscope !== 'hub', fleet = S.vehicles.filter(v => v.cat !== 'sold'), list = all ? fleet : h.vs;
    const by = {}, where = {}, load = S.hmode === 'load';
    h.d.at.forEach(v => { where[v.vno] = 0; });
    h.d.inn.forEach(gp => gp.vs.forEach(v => { if (!(v.vno in where)) where[v.vno] = 1; }));
    h.d.out.forEach(gp => gp.vs.forEach(v => { if (!(v.vno in where)) where[v.vno] = 2; }));
    const said = [load ? 'loading here' : 'unloading here', load ? 'coming to load' : 'coming to unload', load ? 'loaded, going' : 'going next'];
    // under each truck: what it is to this hub, else where it is now (or its route)
    const line = v => v.vno in where ? said[where[v.vno]] + (v.cur && where[v.vno] ? ' · now ' + v.cur : '')
      : v.cur ? 'now ' + v.cur : (v.from || v.to ? (v.from || '?') + ' → ' + (v.to || '?') : 'no location');
    list.forEach(v => (by[v.cat] = by[v.cat] || []).push(v));
    if (S.hstat && !by[S.hstat]) S.hstat = '';
    const cats = Object.keys(by).sort((a, b) => CAT[a].i - CAT[b].i), shut = S.hstatShut && !S.hstat;
    m.stat.getContainer().innerHTML = '<button type="button" class="hs-head" data-hs="~" title="' + (shut ? 'Show' : 'Hide') + ' the status list">Status<b>' + list.length + '</b><i>' + (shut ? '▸' : '▾') + '</i></button>' +
      (shut ? '' : '<div class="hs-seg"><button type="button" data-hsc="all"' + (all ? ' class="on"' : '') + '>All trucks <b>' + fleet.length + '</b></button>' +
        '<button type="button" data-hsc="hub"' + (all ? '' : ' class="on"') + ' title="' + esc(S.hub) + '">This hub <b>' + h.vs.length + '</b></button></div>' +
        '<div class="hs-rows">' + cats.map(k => {
          const c = CAT[k], on = S.hstat === k;
          const vs = by[k].slice().sort((a, b) => (a.vno in where ? where[a.vno] : 9) - (b.vno in where ? where[b.vno] : 9) || (a.cur || '').localeCompare(b.cur || ''));
          return '<button type="button" class="hs-row' + (on ? ' on' : '') + '" data-hs="' + k + '" style="--c:' + c.color + '" title="' + (on ? 'Show the hub\'s trucks again' : 'Only the ' + esc(c.label) + ' trucks') + '">' +
            '<i></i><span>' + esc(c.label) + '</span><b>' + by[k].length + '</b>' + (on ? '<em>✕</em>' : '') + '</button>' +
            (on ? '<div class="hs-list" style="--c:' + c.color + '">' + vs.map(v => '<button type="button" class="hs-v" data-v="' + esc(v.vno) + '"><b>' + esc(shortNo(v.vno)) + '</b>' +
              '<small>' + esc(line(v)) + '</small></button>').join('') + '</div>' : '');
        }).join('') + '</div>');
    if (!redraw) return;
    m.trucks.clearLayers();
    truckMarks(m, S.hstat ? by[S.hstat] : h.vs);
    // the picked trucks all in view (the hub too)
    const b = L.latLngBounds([]);
    m.trucks.eachLayer(l => b.extend(l.getLatLng()));
    if (S.hstat && b.isValid() && !m.map.getBounds().contains(b)) m.map.fitBounds(h.hub ? b.extend(h.hub) : b, { paddingTopLeft: [40, 40], paddingBottomRight: [IS_PHONE ? 150 : 200, 40], maxZoom: 9 });
    declutterSoon(m);
  }
  /** Hub Analyzer on the map: places trucks come from → hub → places they go to, and the trucks where they are now */
  async function renderHubMap(d) {
    const note = $('#hubMapNote'), seq = S.hmapSeq = (S.hmapSeq || 0) + 1;
    let m;
    try { m = await mapFor('hubMap'); } catch (e) { note.innerHTML = '<b>The map could not load.</b> Check the internet and open Map again.'; return; }
    if (S.view !== 'hub' || S.hview !== 'map' || seq !== S.hmapSeq) return;   // a newer drawing of it is on its way
    loadGps();
    const L = window.L, col = HUB_COL[S.hmode], load = S.hmode === 'load', hub = placeLL(S.hub), pts = [], missing = [];
    if (!hub) missing.push(S.hub);
    else {
      pts.push(hub);
      // a slim one-line hub label (the counts are in the tiles above the map)
      const mk = L.marker(hub, { icon: L.divIcon({ className: 'mk', iconSize: null, html: '<div class="mk-in mk-hub" title="' + (load ? 'Loading point' : 'Unloading point') + '">' +
        '<i class="mk-hub-k">' + (load ? 'Loading' : 'Unloading') + '</i><b>' + esc(S.hub) + '</b><span>' + d.at.length + ' here</span></div>' }), zIndexOffset: 2000 });
      mk.bindPopup(() => mapPopup(S.hub, d.at, load ? 'Loading here now' : 'Unloading here now'), { maxWidth: 290, className: 'mp-pop' });
      m.marks.addLayer(mk);
    }
    // every road into the hub and out of it lit up (dark edge, running dashes; thicker = more trucks); each place's tag
    // says its km and truck time — no separate boxes on this map, they crowd it
    const EDGE = { '#0e9fb8': '#075e6e', '#16a34a': '#0b5d2a' };
    const RG = routeGroups(true).routes, routeOf = (f, t) => RG.find(r => spellKey(r.from) === spellKey(f) && spellKey(r.to) === spellKey(t));
    let multi = false;   // a route drawn with its 2–3 ways
    const side = (gs, into) => gs.forEach(gp => {
      const ll = placeLL(gp.place, !into && !load); // programs are free text: only places already known
      if (!ll) { missing.push(gp.place); return; }
      pts.push(ll);
      const c = into ? col.in : col.out, n = gp.vs.length, w = 3.5 + Math.min(3.5, Math.sqrt(n) * 0.9);
      // a route of the sheet (loading point: hub → where they go · unloading point: where they come from → hub)
      // with 2–3 ways from the same From to the same To: each way in its own colour
      const rt = hub && ll.join() !== hub.join() && into !== load ? routeOf(into ? gp.place : S.hub, into ? S.hub : gp.place) : null;
      const ls = rt ? laneLines(m, rt, into ? ll : hub, into ? hub : ll, { look: 'sel', n: n, w: w }) : null;
      if (ls) multi = true;
      const dr = drawnFor(into ? gp.place : S.hub, into ? S.hub : gp.place)[0];   // the Director's drawn road for it, if any
      const rd = ls ? ls[0].w : hub && ll.join() !== hub.join() ? flowLine(m, into ? ll : hub, into ? hub : ll, { rd: dr, color: c, edge: EDGE[c], n: n, look: 'sel', w: w,
        tip: esc(into ? gp.place + ' → ' + S.hub : S.hub + ' → ' + gp.place) + ' · ' + n + ' truck' + (n > 1 ? 's' : '') }) : null;
      if (rd) (ls ? ls.map(l => l.w) : [rd]).forEach(x => x.pts.forEach(p => pts.push(p)));
      const ways = ls ? ' · ' + ls.length + ' ways' : '';
      const mk = L.marker(ll, { icon: L.divIcon({ className: 'mk', iconSize: null, html: '<div class="mk-in mk-tag" data-n="' + n + '" style="--c:' + c + '">' +
        '<span class="t">' + esc(gp.place) + (rd ? '<small>' + rd.km + ' km · ~' + esc(truckTime(rd.min, rd.km).replace(' hr', 'h').replace(' min', 'm')) + ways + '</small>' : '') + '</span><b>' + n + '</b></div>' }), zIndexOffset: 800 + n });
      mk.bindPopup(() => mapPopup(gp.place, gp.vs, (into ? (load ? 'Coming to load' : 'Coming to unload') : (load ? 'Loaded, going here' : 'Going here next')) +
        (rd ? ' · ' + rd.km + ' km · ~' + truckTime(rd.min, rd.km) + ways : '')), { maxWidth: 290, className: 'mp-pop' });
      m.marks.addLayer(mk);
    });
    side(d.inn, true);
    side(d.out, false);
    const seen = new Set(), vs = d.at.concat(...d.inn.map(x => x.vs), ...d.out.map(x => x.vs)).filter(v => !seen.has(v.vno) && seen.add(v.vno));
    // a truck away from these roads: its own road from where it is now — to the hub (coming), or to where it goes (going)
    const goes = {};
    if (hub) d.inn.forEach(gp => gp.vs.forEach(v => { goes[v.vno] = { ll: hub, name: S.hub, into: true }; }));
    d.out.forEach(gp => { const ll = placeLL(gp.place, !load); if (ll) gp.vs.forEach(v => { goes[v.vno] = goes[v.vno] || { ll: ll, name: gp.place, into: false }; }); });
    legLines(m, vs.filter(v => goes[v.vno]), v => goes[v.vno].ll, { color: v => (goes[v.vno].into ? col.in : col.out), name: v => goes[v.vno].name })
      .forEach(l => { if (l.rd) l.rd.pts.forEach(p => pts.push(p)); });
    const lost = truckMarks(m, vs);
    m.trucks.eachLayer(l => pts.push([l.getLatLng().lat, l.getLatLng().lng]));
    mapFit(m, pts, S.hmode + '|' + S.hub, false);
    if (m.hs && m.hs.key !== S.hmode + '|' + S.hub) S.hstat = '';   // another hub: all its trucks again
    m.hs = { key: S.hmode + '|' + S.hub, d: d, vs: vs, hub: hub };
    hubStat(m, !!S.hstat);
    mapNote(note, lost, missing, vs, [[col.in, load ? 'empty trucks coming to load' : 'loaded trucks coming to unload'], [col.out, load ? 'loaded, going out' : 'leaving after unloading']]
      .concat(multi ? [LANE_KEY] : [], truckKey(vs), [['', 'thicker line = more trucks · tap a place for its trucks', 'tip']]));
    declutterSoon(m);
  }
  /** road ⇄ map on the Route tab (quiet: only set the buttons, the view draws itself when shown) */
  function setRouteMode(mode, quiet, forNow) {   // forNow: the search opened the Map — not kept for next time
    S.rmode = mode === 'map' ? 'map' : 'road';
    if (!forNow) store.set('vpt_rmode', S.rmode);
    $$('#routeModeSeg [data-rmode]').forEach(b => b.classList.toggle('on', b.dataset.rmode === S.rmode));
    $('#view-route').classList.toggle('is-map', S.rmode === 'map');
    $('#routeMapWrap').hidden = S.rmode !== 'map';
    if (quiet) return;
    hideRoutePop();
    if (S.rmode === 'map') renderRouteMap();
  }
  /** the Route search: typing goes straight to the Map with only the trucks / places found on it; clearing it goes
   *  back to the Road view when the search opened the Map */
  function routeSearch(q) {
    if (q === S.rq) return;
    S.rq = q;
    if (q) {
      S.rpick = ''; S.rplace = '';   // the whole search result, not one route / point of it
      if (S.rmode !== 'map') { S.rqBack = true; setRouteMode('map', true, true); }
    } else if (S.rqBack) { S.rqBack = false; setRouteMode('road', true, true); }
    renderRoutes();
  }
  /** the page to the Route map (under the header) — the search done on a phone, Enter pressed */
  function routeMapInView() {
    if (S.rmode !== 'map') return;
    const head = parseInt(getComputedStyle(document.documentElement).getPropertyValue('--sticky-top'), 10) || $('.top').offsetHeight || 96;
    setTimeout(() => window.scrollTo({ top: $('#routeMapWrap').getBoundingClientRect().top + window.scrollY - head - 6, behavior: 'smooth' }), 120);
  }
  /** flow ⇄ map on the Hub Analyzer */
  function setHubView(mode, quiet) {
    S.hview = mode === 'map' ? 'map' : 'flow';
    store.set('vpt_hview', S.hview);
    $$('#hubViewSeg [data-hview]').forEach(b => b.classList.toggle('on', b.dataset.hview === S.hview));
    $('#view-hub').classList.toggle('is-map', S.hview === 'map');
    $('#hubMapWrap').hidden = S.hview !== 'map';
    if (quiet) return;
    if (S.hview === 'map' && S.hub) renderHubMap(hubData(S.hmode, S.hub));
    else drawHubLinks();
  }

  /* =====================================================================
   *  Route Finder — draw a route's real road: A and B are pinned, every tap on the map adds a point from A towards B
   *  and the road follows the real roads through them (OSRM). Saved in the "Drawn Routes" tab (Code.gs) as "Waiting";
   *  the Director gives it a Route ID ("Approved") and from then on it is one of that route's ways in Route & Hub.
   * ===================================================================== */
  const DRAWN_KEY = 'vpt_drawn_v1';
  S.drawn = store.get(DRAWN_KEY, []);              // every drawn road: Waiting / Approved / Rejected
  S.drawOk = !!store.get('vpt_draw_ok', false);    // the deployed Apps Script can save them (Code.gs "routes-5")
  S.drawPass = !!store.get('vpt_draw_pass', false); // … and checks the Director's password ("routes-6")
  let drawnIdx = null;                             // the approved ones by From>To (spellings merged)
  /** the Director's drawn roads of a route, as ways { pts, km, min, code, dname } */
  function drawnFor(from, to) {
    if (!drawnIdx) {
      drawnIdx = {};
      S.drawn.filter(d => d.status === 'Approved' && d.road).forEach(d => {
        const k = spellKey(d.from) + '>' + spellKey(d.to);
        (drawnIdx[k] = drawnIdx[k] || []).push(d);
      });
    }
    return (drawnIdx[spellKey(from) + '>' + spellKey(to)] || [])
      .map(d => d.way || (d.way = { pts: polyDecode(d.road), km: +d.km || 0, min: +d.min || 0, code: d.code, dname: d.via }));
  }
  const DRAWN_HEAD = {
    'id': 'id', 'date': 'date', 'from': 'from', 'to': 'to', 'road': 'road', 'km': 'km', 'car minutes': 'min', 'via': 'via', 'points': 'points',
    'drawn by': 'by', 'drawn at': 'at', 'status': 'status', 'route id': 'code', 'checked by': 'okBy', 'checked at': 'okAt', 'note': 'note'
  };
  let drawnAt = 0, drawnBusy = null;
  /** the drawn roads: straight from the sheet (public CSV, ≈1 s), else from the Apps Script; again after 2 minutes */
  function loadDrawn(force) {
    if (LOCAL || drawnBusy || (!force && Date.now() - drawnAt < 120000)) return drawnBusy || Promise.resolve();
    drawnAt = Date.now();
    const viaSheet = async () => {
      const url = 'https://docs.google.com/spreadsheets/d/' + encodeURIComponent(CFG.SHEET_ID) + '/gviz/tq?tqx=out:csv&headers=1&sheet=' +
        encodeURIComponent(CFG.ROUTE_TAB || 'Drawn Routes');
      const r = await fetchWithTimeout(url, { cache: 'no-store' }, 15000), text = await r.text();
      if (!r.ok || /^\s*</.test(text)) throw new Error('tab not readable');
      const grid = parseCsv(text), keys = (grid[0] || []).map(h => DRAWN_HEAD[normHead(h)] || '');
      if (!['id', 'road', 'status'].every(k => keys.includes(k))) throw new Error('no tab yet');   // a missing tab gives the first sheet
      return grid.slice(1).map(row => { const o = {}; keys.forEach((k, i) => { if (k) o[k] = String(row[i] == null ? '' : row[i]); }); return o; }).filter(o => o.id);
    };
    drawnBusy = viaSheet().catch(() => (S.drawOk ? api('routes').then(r => r.routes || []) : null))
      .then(list => { if (list) setDrawn(list); }).catch(() => { /* keep what we have */ })
      .then(() => { drawnBusy = null; });
    return drawnBusy;
  }
  function setDrawn(list) {
    const sig = l => JSON.stringify(l.map(d => [d.id, d.status, d.code]));
    const changed = sig(list) !== sig(S.drawn);
    S.drawn = list.map(d => { const o = Object.assign({}, d); delete o.way; return o; });   // its way is made again (with its new Route ID)
    drawnIdx = null; drawnEnds = null;
    store.set(DRAWN_KEY, S.drawn);
    if (!changed) return;
    S.routeKey = '';
    renderBadges();
    if (['route', 'hub', 'draw'].includes(S.view)) renderAll();
  }
  const canCheck = () => isTop(S.user) || (!!S.user && S.auth.admin);   // the Director: adds drawn roads to Route & Hub (with the password)
  const canMake = () => isMid(S.user);                                  // the Manager: draws and saves them (Code.gs ROUTE_MAKERS)
  /** Route Finder is shown to the Manager and the Director only (callers do not see the tab); the Director checks, the Manager draws */
  function drawAccess() {
    const on = canMake() || canCheck();
    $$('[data-view="draw"]').forEach(b => { b.hidden = !on; });
    $('.tabs').classList.toggle('no-draw', !on);
    $('#view-draw').classList.toggle('dw-check', !canMake());
    if (!on && S.view === 'draw') setView('board');
  }

  // the drawing: From / To (any place — the sheet's loading / unloading points first, any town, or a new name), the points
  // on the way (any order: each goes where it fits) — the road always runs A → points → B. Kept in this browser until saved.
  const D = { from: '', to: '', pts: [], hist: [], road: null, busy: false, seq: 0, msg: '', fitKey: '' };
  (draft => {
    if (draft.key && !draft.from) [draft.from, draft.to] = String(draft.key).split('→');   // a drawing kept by the first version
    D.from = draft.from || ''; D.to = draft.to || ''; D.pts = Array.isArray(draft.pts) ? draft.pts : []; D.hist = D.pts.slice();
  })(store.get('vpt_draw_draft', {}));
  D.follow = store.get('vpt_draw_follow', true);
  const keepDraft = () => store.set('vpt_draw_draft', { from: D.from, to: D.to, pts: D.pts });
  /* ---- new places (in no list): set on this phone with the blue ＋ (kept here), and the ends of every drawn road —
   *  so a new route's From / To is on the map for everybody once its road is saved ---- */
  const MY_PLACES_KEY = 'vpt_my_places';
  const myPlaces = store.get(MY_PLACES_KEY, {});
  let drawnEnds = null;   // NAME / spellKey → [lat, lng]: where each drawn road starts and ends
  function madePlace(n, k) {
    if (myPlaces[n]) return myPlaces[n];
    if (!drawnEnds) {
      drawnEnds = {};
      S.drawn.forEach(d => {
        if (!d.road) return;
        const pts = polyDecode(d.road), put = (name, p) => { const u = up(name); if (u && !drawnEnds[u]) drawnEnds[u] = drawnEnds['~' + spellKey(u)] = p; };
        if (pts.length) { put(d.from, pts[0]); put(d.to, pts[pts.length - 1]); }
      });
    }
    return drawnEnds[n] || drawnEnds['~' + k] || null;
  }
  /** names for the From / To lists: the Calling Sheet's loading (or unloading) points, busiest first, the new places
   *  made here, then every known town */
  function drawPlaces(kind) {
    const n = {}, seen = new Set(), out = [];
    S.vehicles.forEach(v => { const p = v.cat !== 'sold' && (kind === 'from' ? v.from : v.to); if (p) n[p] = (n[p] || 0) + 1; });
    const add = p => { const k = spellKey(p); if (k && !seen.has(k)) { seen.add(k); out.push(p); } };
    Object.keys(n).sort((a, b) => n[b] - n[a]).forEach(add);
    Object.keys(myPlaces).concat(S.drawn.flatMap(d => [up(d.from), up(d.to)])).sort().forEach(add);
    Object.keys(PLACES).filter(p => /^[A-Z]/.test(p) && !NOT_PLACE.test(p)).sort().forEach(add);
    return out;
  }
  /* ---- "➕ New place": its name, then where it is — found on OpenStreetMap, or the blue ＋ put on it ---- */
  let newFor = '';   // 'from' / 'to' while a new place is being made
  function drawNewOpen(kind, name) {
    newFor = kind;
    $('#drawNew').hidden = false;
    $('#drawNewFor').textContent = kind === 'from' ? 'A — From' : 'B — To';
    $('#drawNewName').value = name || '';
    $('#drawNew').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    if (!name) $('#drawNewName').focus();
  }
  function drawNewClose() { newFor = ''; $('#drawNew').hidden = true; S.drawListSig = ''; drawDropdowns(); }
  async function drawNewFind() {
    const name = up($('#drawNewName').value.trim()), m = MAPS.drawMap;
    if (!name) { toast('Write the name of the place first', true); return; }
    const known = placeLL(name, true);
    if (known) { if (m) m.map.setView(known, 11); toast(name + ' is known already — it is on the map'); return; }
    const b = $('#drawNewFind');
    b.disabled = true; b.textContent = 'Finding…';
    try {
      // as the place lookup: around where the fleet runs, a town / village, the one nearest the middle (Raipur side)
      const r = await fetchWithTimeout('https://nominatim.openstreetmap.org/search?format=jsonv2&limit=8&countrycodes=in&viewbox=75.5,24,89,15.5&bounded=1&q=' + encodeURIComponent(name), {}, 15000);
      const far = x => Math.hypot(x.lat - 20.8, x.lon - 81), all = r.ok ? await r.json() : [];
      const hit = all.filter(x => GEO_KINDS.includes(x.addresstype)).sort((a, b) => far(a) - far(b))[0] || all.sort((a, b) => far(a) - far(b))[0];
      if (hit && m) { m.map.setView([+hit.lat, +hit.lon], 12); toast('Found — check the blue ＋ is on it (move the map if not), then “Set here”'); }
      else toast('Not found on the map — zoom in, move the map until the blue ＋ is on it, then “Set here”', true);
    } catch (e) { toast('The map search did not answer — move the map to the place yourself, then “Set here”', true); }
    finally { b.disabled = false; b.textContent = '🔍 Find on map'; }
  }
  function drawNewSet() {
    const name = up($('#drawNewName').value.trim()), m = MAPS.drawMap;
    if (!name) { toast('Write the name of the place first', true); return; }
    if (!placeLL(name, true)) {   // a name that is known already keeps its own place
      if (!m) return;
      const c = m.map.getCenter();
      myPlaces[name] = [+c.lat.toFixed(5), +c.lng.toFixed(5)];
      store.set(MY_PLACES_KEY, myPlaces);
    }
    const kind = newFor;
    D[kind] = name; D.road = null; D.fitKey = ''; D.seq++;
    keepDraft();
    drawNewClose();
    toast(name + ' set as ' + (kind === 'from' ? 'A (From)' : 'B (To)') + ' ✓');
    drawRoad();
  }
  /** From / To on the map, or null (a name not known yet is looked up on OpenStreetMap — the map draws itself when found) */
  function drawSel() {
    if (!D.from || !D.to) return null;
    const A = placeLL(D.from), B = placeLL(D.to);
    return A && B && A.join() !== B.join() ? { from: D.from, to: D.to, A: A, B: B } : null;
  }
  /** every route of the Calling Sheet with its trucks, busiest first — the same list as the Route map's dropdown */
  function drawRoutes() {
    const by = {};
    S.vehicles.forEach(v => {
      if (v.cat === 'sold' || !v.from || !v.to) return;
      const k = v.from + '→' + v.to;
      (by[k] = by[k] || { from: v.from, to: v.to, n: 0 }).n++;
    });
    return Object.values(by).sort((a, b) => b.n - a.n || a.from.localeCompare(b.from) || a.to.localeCompare(b.to));
  }
  /** the dropdowns: Route (fills From / To), From / To (the sheet's points first, then every town), a place on the way */
  /** the Route dropdown (fills From / To) and what From / To show (they open the place picker with its search box) */
  function drawDropdowns() {
    const field = (id, v, empty) => { const b = $(id); b.querySelector('span').textContent = v || empty; b.classList.toggle('empty', !v); };
    field('#drawFrom', D.from, 'From — loading point');
    field('#drawTo', D.to, 'To — unloading point');
    const routes = drawRoutes(), key = D.from + '→' + D.to;
    const sig = routes.map(r => r.from + '→' + r.to + r.n).join('|') + '#' + key;
    if (sig === S.drawListSig) return;   // not made again while nothing changed (a list open on a phone stays open)
    S.drawListSig = sig;
    const opt = (v, label, on) => '<option value="' + esc(v) + '"' + (on ? ' selected' : '') + '>' + esc(label) + '</option>';
    $('#drawRoute').innerHTML = opt('', 'Pick a route (' + routes.length + ')', !routes.some(r => r.from + '→' + r.to === key)) +
      opt('__new__', '➕ New route — choose From and To') +
      routes.map(r => opt(r.from + '→' + r.to, r.from + ' → ' + r.to + ' (' + r.n + ')', r.from + '→' + r.to === key)).join('');
  }

  /* ---- the place picker: a search box on top, the sheet's points (busiest first), the new places, every town; a name
   *  in no list is found on the map (OpenStreetMap, around the fleet's area) or put on it with the blue ＋ ---- */
  let pickKind = '', pickHits = [];
  function pickOpen(kind) {
    pickKind = kind; pickHits = [];
    $('#pickTitle').textContent = kind === 'from' ? 'A — From (loading point)' : kind === 'to' ? 'B — To (unloading point)' : '＋ A place on the way';
    $('#pickQ').value = '';
    pickList();
    const ov = $('#pickOverlay');
    ov.hidden = false;
    requestAnimationFrame(() => ov.classList.add('show'));
    setTimeout(() => { ov.classList.add('show'); $('#pickQ').focus(); }, 60);
  }
  function pickClose() { const ov = $('#pickOverlay'); ov.classList.remove('show'); ov.hidden = true; pickKind = ''; }
  function pickList() {
    const q = $('#pickQ').value.trim(), uq = up(q), sq = spellKey(q), sl = spellLoose(q);
    const all = drawPlaces(pickKind === 'to' ? 'to' : 'from'), routes = drawRoutes();
    const sheet = new Set(routes.map(r => spellKey(pickKind === 'to' ? r.to : r.from)));
    const made = new Set(Object.keys(myPlaces).concat(S.drawn.flatMap(d => [up(d.from), up(d.to)])).map(spellKey));
    const hit = p => !q || up(p).includes(uq) || (sl.length >= 2 && spellLoose(p).startsWith(sl));   // KESKAL / KESHKAL alike, not RAIPUR in CHANDRAPUR
    const list = all.filter(hit).slice(0, q ? 80 : 400);
    const row = p => '<button type="button" class="pk-row" data-pk-name="' + esc(p) + '">' + ICO.pin + '<span>' + esc(p) + '</span></button>';
    const group = (title, l) => l.length ? '<div class="pk-g">' + esc(title) + '</div>' + l.map(row).join('') : '';
    const inSheet = list.filter(p => sheet.has(spellKey(p))), isNew = list.filter(p => !sheet.has(spellKey(p)) && made.has(spellKey(p)));
    const rest = list.filter(p => !inSheet.includes(p) && !isNew.includes(p));
    const exact = list.some(p => spellKey(p) === sq);
    $('#pickList').innerHTML =
      (q && !exact ? '<button type="button" class="pk-row pk-find" data-pk-find="1">🔍<span>Find “' + esc(uq) + '” on the map</span></button>' : '') +
      pickHits.map((h, i) => '<button type="button" class="pk-row pk-hit" data-pk-hit="' + i + '">📍<span><b>' + esc(h.name) + '</b><small>' + esc(h.where) + '</small></span></button>').join('') +
      group(pickKind === 'way' ? 'In the sheet' : pickKind === 'to' ? 'Unloading points in the sheet' : 'Loading points in the sheet', inSheet) +
      group('New places (made here)', isNew) + group('Other places', rest) +
      (q ? '<button type="button" class="pk-row pk-self" data-pk-self="1">✋<span>Put “' + esc(uq) + '” on the map yourself (blue ＋)</span></button>' : '') +
      (!list.length && !q ? '<p class="pk-none">No place yet.</p>' : '');
  }
  /** a place from the list (or a found one, with where it is) → From / To, or a point on the way */
  function pickChoose(name, ll) {
    const kind = pickKind;
    name = up(name);
    if (ll && !placeLL(name, true)) { myPlaces[name] = ll; store.set(MY_PLACES_KEY, myPlaces); }   // a new place, found on the map
    pickClose();
    if (kind === 'way') {
      const p = placeLL(name);
      if (!p) { toast('“' + name + '” is not on the map yet — zoom in and add it with ＋', true); return; }
      D.tapAt = null;
      drawAdd(p.slice());
      return;
    }
    D[kind] = name; D.road = null; D.msg = ''; D.fitKey = ''; D.seq++;
    keepDraft(); drawDropdowns(); drawRoad();
    if (D.from && D.to) drawFocus();
  }
  /** on a phone: the page to the map (it fits the screen under the header), so the road and its buttons are in view */
  function drawFocus() {
    if (window.innerWidth > 760) return;
    const head = parseInt(getComputedStyle(document.documentElement).getPropertyValue('--sticky-top'), 10) || $('.top').offsetHeight || 96;
    setTimeout(() => window.scrollTo({ top: $('#drawMap').getBoundingClientRect().top + window.scrollY - head - 6, behavior: 'smooth' }), 120);
  }
  /** a name in no list: looked up on OpenStreetMap around the fleet's area, the places found listed to pick from */
  async function pickFind() {
    const q = $('#pickQ').value.trim();
    if (!q) return;
    const b = $('#pickList [data-pk-find]');
    if (b) { b.disabled = true; b.querySelector('span').textContent = 'Finding “' + up(q) + '”…'; }
    try {
      const r = await fetchWithTimeout('https://nominatim.openstreetmap.org/search?format=jsonv2&limit=8&countrycodes=in&viewbox=75.5,24,89,15.5&bounded=1&q=' + encodeURIComponent(q), {}, 15000);
      const far = x => Math.hypot(x.lat - 20.8, x.lon - 81), all = r.ok ? await r.json() : [];
      pickHits = all.sort((a, b) => (GEO_KINDS.includes(b.addresstype) - GEO_KINDS.includes(a.addresstype)) || far(a) - far(b)).slice(0, 5)
        .map(x => ({ name: up(x.name || q).includes(up(q)) ? up(q) : up(x.name || q),   // "BODLA", not "BODLA TAHSIL"
          ll: [+(+x.lat).toFixed(5), +(+x.lon).toFixed(5)], where: String(x.display_name || '').split(',').slice(0, 4).join(',').trim() }));
      if (!pickHits.length) toast('Not found on the map — use “Put it on the map yourself”', true);
    } catch (e) { toast('The map search did not answer — try again, or put it on the map yourself', true); }
    pickList();
  }
  async function renderDraw() {
    drawDropdowns();
    renderDrawList();
    loadDrawn();
    let m = MAPS.drawMap;
    if (!m) {
      try { m = await mapFor('drawMap', true); } catch (e) { $('#drawNote').innerHTML = '<b>The map could not load.</b> Check the internet and open Route Finder again.'; return; }
      m.map.doubleClickZoom.disable();   // a double tap would be two points here
      m.map.on('click', e => drawAdd([+e.latlng.lat.toFixed(5), +e.latlng.lng.toFixed(5)]));
      drawTools(m);
      if (!drawSel()) m.map.setView([22.5, 80.5], 5);   // all India
    }
    if (S.view !== 'draw') return;
    m.map.invalidateSize();
    drawPaint();
    if (!D.road && !D.busy && !D.idle && drawSel()) drawRoad();   // a drawing kept from before (or just From / To): its road again
  }
  /** the tools on the map itself (so they stay in full screen): what is drawn, on top; a cross in the middle —
   *  zoom in, move the map until the cross is on the place, "＋ Add point here" (exact on a phone); Undo, Clear, Save */
  function drawTools(m) {
    const L = window.L, ov = document.createElement('div');
    ov.className = 'dw-ov';
    ov.innerHTML = '<div class="dw-sum" id="drawSum"></div><div class="dw-cross" aria-hidden="true"></div>' +
      '<label class="dw-follow" title="On: the road follows the real roads between your points. Off: straight lines."><input type="checkbox" id="drawFollow"> Follow roads</label>' +
      '<div class="dw-bar">' +
        '<button type="button" class="dw-b" id="drawUndo" title="Take back the last point added">↶<span>Undo</span></button>' +
        '<button type="button" class="dw-b dw-here" id="drawHere" title="Add a point where the cross is">＋<span>Add point here</span></button>' +
        '<button type="button" class="dw-b" id="drawClear" title="Take out every point">✕<span>Clear</span></button>' +
        '<button type="button" class="dw-b dw-save" id="drawSave" title="Save this road for the Director">💾<span>Save</span></button>' +
      '</div>';
    m.map.getContainer().appendChild(ov);
    [...ov.children].forEach(c => { L.DomEvent.disableClickPropagation(c); L.DomEvent.disableScrollPropagation(c); });   // a tap on a tool is not a point
    $('#drawFollow').checked = D.follow;
    $('#drawFollow').addEventListener('change', e => { D.follow = e.target.checked; store.set('vpt_draw_follow', D.follow); drawRoad(); });
    $('#drawHere').addEventListener('click', () => { const c = m.map.getCenter(); D.tapAt = null; drawAdd([+c.lat.toFixed(5), +c.lng.toFixed(5)]); });
    $('#drawUndo').addEventListener('click', () => { const p = D.hist.pop(); drawTake(D.pts.includes(p) ? D.pts.indexOf(p) : D.pts.length - 1); });
    $('#drawClear').addEventListener('click', () => {
      if (D.pts.length > 2 && !confirm('Take out all ' + D.pts.length + ' points and start again?')) return;
      D.pts = []; D.hist = []; drawChanged();
    });
    $('#drawSave').addEventListener('click', drawSave);
  }
  function drawFit(g) {
    const m = MAPS.drawMap;
    D.fitKey = g.from + '→' + g.to;
    if (m) m.map.fitBounds([g.A, g.B].concat(D.pts), { paddingTopLeft: [40, 80], paddingBottomRight: [40, 100], maxZoom: 9 });
  }
  /** the map: A / B pins, the road (or a dotted A – B line before the first point), the points (drag to move, tap to
   *  take out), and this route's roads drawn before (faint: green = in Route & Hub, amber = waiting for the Director) */
  function drawPaint() {
    const m = MAPS.drawMap, g = drawSel(), L = window.L;
    if (D.road) drawTollsFor(D.road); else { D.tolls = null; D.tollKey = ''; }   // its toll plazas, before the summary that counts them
    drawSum(g);
    drawChips(g);
    if (!m || !L) return;
    m.lines.clearLayers(); m.marks.clearLayers(); m.drawn = new Set();
    if (!g) return;
    if (D.fitKey !== g.from + '→' + g.to) drawFit(g);   // a new From / To (or one just found): show both
    S.drawn.filter(d => d.road && d.status !== 'Rejected' && spellKey(d.from) === spellKey(g.from) && spellKey(d.to) === spellKey(g.to)).forEach(d => {
      const ok = d.status === 'Approved', w = d.way || (d.way = { pts: polyDecode(d.road), km: +d.km || 0, min: +d.min || 0, code: d.code, dname: d.via });
      flowLine(m, g.A, g.B, { rd: w, color: ok ? '#0f9d58' : '#f0a30a', edge: ok ? '#0b5d36' : '#a86b00', look: 'faint', w: 4,
        tip: (ok ? 'In Route & Hub as ' + esc(d.code) : 'Waiting for the Director') + ' · drawn by ' + esc(d.by) });
    });
    const pin = (ll, kind, name) => {
      const mk = L.marker(ll, { zIndexOffset: 500, icon: L.divIcon({ className: 'mk', iconSize: null, html: '<div class="mk-in mk-pinw"><div class="mk-pin ' + kind + '"><i>' + (kind === 'b' ? 'B' : 'A') + '</i></div></div>' }) });
      mk.bindTooltip(esc(name), { permanent: true, direction: 'right', offset: [14, -16], className: 'mk-lbl major' });
      m.marks.addLayer(mk);
    };
    pin(g.A, 'a', g.from);
    pin(g.B, 'b', g.to);
    if (D.road) flowLine(m, g.A, g.B, { rd: D.road, color: '#1a73e8', edge: '#0b3d91', look: 'sel', w: 6, tip: 'Your road' });
    else m.lines.addLayer(L.polyline([g.A, g.B], { color: '#5f6368', weight: 2.5, opacity: .75, dashArray: '2 9', interactive: false }));
    // tolls: the road a little before / after each toll plaza in red-orange, a ₹ badge on the plaza
    D.tollMk = [];
    if (D.road && Array.isArray(D.tolls)) D.tolls.forEach((t, i) => {
      const near = lineAround(D.road.pts, t.ll, 2);
      // a wide yellow glow under it and the stretch itself flash (CSS), so every toll on the road stands out
      m.lines.addLayer(L.polyline(near, { color: '#ffd400', weight: 24, opacity: .35, interactive: false, className: 'dw-tollglow' }));
      m.lines.addLayer(L.polyline(near, { color: '#7a1f00', weight: 13, opacity: .9, interactive: false, className: 'dw-tolledge' }));
      m.lines.addLayer(L.polyline(near, { color: '#ff6d00', weight: 9, opacity: 1, interactive: false, className: 'dw-tollway' }));
      const mk = L.marker(t.ll, { zIndexOffset: 950, icon: L.divIcon({ className: 'mk', iconSize: null, html: '<div class="mk-in dw-toll">₹<b>' + (i + 1) + '</b></div>' }) });
      mk.bindTooltip(esc(tollName(t)) + ' · ≈ ' + t.km + ' km from A', { direction: 'top', offset: [0, -14] });
      m.marks.addLayer(mk);
      D.tollMk[i] = mk;
    });
    D.pts.forEach((p, i) => {
      const mk = L.marker(p, { draggable: canMake(), keyboard: false, zIndexOffset: 900,
        icon: L.divIcon({ className: 'mk', iconSize: null, html: '<div class="mk-in dw-pt">' + (i + 1) + '</div>' }) });
      mk.bindTooltip(esc(nearTown(p)) + ' · drag to move · tap to take out', { direction: 'top', offset: [0, -14] });
      mk.on('dragend', e => {
        const ll = e.target.getLatLng(), nw = [+ll.lat.toFixed(5), +ll.lng.toFixed(5)], h = D.hist.indexOf(D.pts[i]);
        if (h >= 0) D.hist[h] = nw;
        D.pts[i] = nw;
        drawChanged();
      });
      mk.on('click', () => drawTake(i));
      m.marks.addLayer(mk);
    });
  }
  function drawSum(g) {
    const el = $('#drawSum'), w = D.road, n = D.pts.length;
    if (el) {
      el.innerHTML = !canMake() && !g ? 'Director: tap <b>🗺️ Show</b> on a road below to see it here'
        : !D.from || !D.to ? '<b>1.</b> Choose <b>From</b> and <b>To</b> above the map'
        : !g ? '<b>' + esc(D.from + ' → ' + D.to) + '</b> — finding this place on the map… (if it never shows, check the spelling)'
        : '<b>' + esc(g.from + ' → ' + g.to) + '</b>' + (w ? ' · <b>' + w.km + ' km</b> · ≈ ' + esc(truckTime(w.min, w.km)) : '') +
          (!w ? '' : D.tolls === 'busy' ? ' · <span class="dw-busy">₹ looking for tolls…</span>'
            : Array.isArray(D.tolls) ? (D.tolls.length ? ' · <b class="dw-tollc">₹ ' + D.tolls.length + ' toll' + (D.tolls.length > 1 ? 's' : '') + '</b>' : ' · no toll') : '') + ' · ' +
          (!canMake() ? '<span class="dw-ok">the road the Manager drew</span> — Route ID + password below to add it'
            : D.busy ? '<span class="dw-busy">Finding the road…</span>'
            : n ? '<span class="dw-ok">' + n + ' point' + (n > 1 ? 's' : '') + ' ✓</span> add more or 💾 Save'
            : w ? '<span class="dw-ok">Road found ✓</span> 💾 Save it — or add the places the lorries pass to change it'
            : '<span class="dw-next">Zoom in, put the ＋ on the road and “Add point here” — or tap the map</span>');
    }
    $('#drawNote').innerHTML = !canMake() ? 'Director: check each road the Manager drew on the map (🗺️ Show), then give it a Route ID, type the password and “Add to Route &amp; Hub”.'
      : (D.msg ? '<b>' + esc(D.msg) + '</b><br>' : '') + 'Add the places the lorries pass in any order — each goes where it fits between A and B. ' +
      'Drag a point to move it, tap it to take it out. ' + (D.follow ? 'The road follows the real roads (OpenStreetMap).' : 'Straight lines between your points.');
    // the toll plazas on the road, under the map: tap one to see it
    const tl = $('#drawTolls'), tolls = g && w && Array.isArray(D.tolls) ? D.tolls : null;
    tl.hidden = !tolls && !(g && w && D.tolls === 'err');
    tl.innerHTML = !tolls ? (D.tolls === 'err' ? '₹ The toll finder (OpenStreetMap) did not answer — tolls are not known for this road yet.' : '')
      : !tolls.length ? '₹ <b>No toll plaza</b> on this road (OpenStreetMap)'
      : '<b>₹ ' + tolls.length + ' toll plaza' + (tolls.length > 1 ? 's' : '') + ' on this road</b> <small>(OpenStreetMap — tap one to see it)</small>' +
        tolls.map((t, i) => '<button type="button" class="dw-tchip" data-tgo="' + i + '"><i>₹' + (i + 1) + '</i>' + esc(tollName(t)) + ' <small>≈ ' + t.km + ' km</small></button>').join('');
    const off = (id, v) => { const b = $(id); if (b) b.disabled = v; };
    off('#drawUndo', !n); off('#drawClear', !n); off('#drawHere', !g);
    const sv = $('#drawSave');   // never disabled: a tap always says what is still missing
    if (sv) sv.classList.toggle('dw-off', !(g && w && !D.busy));
  }
  /** the points as chips with the town they are at: tap one to zoom to it, ✕ to take it out */
  function drawChips(g) {
    $('#drawPts').innerHTML = !g ? '' : !D.pts.length ? '<span class="dw-pts-t">On the way: no place yet</span>'
      : '<span class="dw-pts-t">On the way:</span>' + D.pts.map((p, i) => '<span class="dw-chip"><button type="button" data-pgo="' + i + '"><i>' + (i + 1) + '</i>' +
        esc(nearTown(p)) + '</button><button type="button" class="x" data-pdel="' + i + '" aria-label="Take out point ' + (i + 1) + '">✕</button></span>').join('');
  }
  /** the town a point is at (or near), else its position */
  function nearTown(p) {
    let best = null, bd = 25;
    towns().forEach(t => { const d = kmApart(t.p, p); if (d < bd) { bd = d; best = t; } });
    return best ? (bd < 4 ? best.n : 'near ' + best.n) : p[0].toFixed(2) + ', ' + p[1].toFixed(2);
  }
  /** a point on the way: put where it makes the least detour between A, the points and B — so any order works */
  function drawAdd(ll) {
    const g = drawSel(), now = Date.now();
    if (D.tapAt && now - D.tapAt.t < 600 && kmApart(D.tapAt.ll, ll) < 1) return;   // one tap on a phone can come twice
    D.tapAt = { t: now, ll: ll };
    if (!canMake()) return;   // the Director checks the roads here, the Manager draws them
    if (!g) { toast('Choose From and To first (above the map)'); return; }
    const chain = [g.A].concat(D.pts, [g.B]);
    let at = 0, cost = Infinity;
    for (let i = 0; i < chain.length - 1; i++) {
      const c = kmApart(chain[i], ll) + kmApart(ll, chain[i + 1]) - kmApart(chain[i], chain[i + 1]);
      if (c < cost) { cost = c; at = i; }
    }
    D.pts.splice(at, 0, ll);
    D.hist.push(ll);
    drawChanged();
  }
  function drawTake(i) {
    if (i < 0 || i >= D.pts.length) return;
    const p = D.pts.splice(i, 1)[0], h = D.hist.indexOf(p);
    if (h >= 0) D.hist.splice(h, 1);
    drawChanged();
  }
  function drawChanged() { keepDraft(); drawRoad(); }

  /* ---- tolls on a road: the toll plazas of tolls.js (OpenStreetMap, the fleet's area) within 600 m of it, in the order
   *  a lorry meets them — found at once, nothing to wait for ---- */
  const TOLLS = window.VPT_TOLLS || [];
  const tollKey = w => w.km + ':' + w.pts.length + ':' + w.pts[0].join() + ':' + w.pts[w.pts.length - 1].join();
  function roadTolls(w) {
    const la = w.pts.map(p => p[0]), lo = w.pts.map(p => p[1]);
    const box = [Math.min(...la) - .02, Math.max(...la) + .02, Math.min(...lo) - .02, Math.max(...lo) + .02];   // a quick test first
    return TOLLS.filter(t => t[0] > box[0] && t[0] < box[1] && t[1] > box[2] && t[1] < box[3])
      .map(t => ({ ll: [t[0], t[1]], name: t[2], on: alongLine(w.pts, [t[0], t[1]]) }))
      .filter(z => z.on.off <= 0.6)   // on this road, not one beside it
      .map(z => ({ ll: z.ll, name: z.name, km: Math.round(z.on.along) }))
      .sort((a, b) => a.km - b.km);
  }
  /** the tolls of the road on the map now (worked out once per road) */
  function drawTollsFor(w) {
    if (!w || w.pts.length < 3 || (!D.follow && !w.saved)) { D.tolls = null; D.tollKey = ''; return; }   // straight lines: no road to look along
    const k = tollKey(w);
    if (D.tollKey === k) return;
    D.tollKey = k;
    D.tolls = roadTolls(w);
  }
  /** the road a little before and after p (km each way), cut out of the line pts — even where the line has few points */
  function lineAround(pts, p, km) {
    let best = Infinity, at = 1, q = p;
    for (let i = 1; i < pts.length; i++) {   // the place of the line nearest to p
      const a = pts[i - 1], b = pts[i], kx = Math.cos(a[0] * Math.PI / 180);
      const dx = (b[1] - a[1]) * kx, dy = b[0] - a[0], L = dx * dx + dy * dy;
      const t = L ? Math.max(0, Math.min(1, ((p[1] - a[1]) * kx * dx + (p[0] - a[0]) * dy) / L)) : 0;
      const c = [a[0] + t * dy, a[1] + t * (b[1] - a[1])], d = kmApart(c, p);
      if (d < best) { best = d; at = i; q = c; }
    }
    const walk = (i, step) => {   // from there along the line, one way, till km is used up
      const out = [];
      let left = km, cur = q;
      for (; i >= 0 && i < pts.length; i += step) {
        const d = kmApart(cur, pts[i]);
        if (d >= left) { const f = left / d; out.push([cur[0] + f * (pts[i][0] - cur[0]), cur[1] + f * (pts[i][1] - cur[1])]); break; }
        out.push(pts[i]); left -= d; cur = pts[i];
      }
      return out;
    };
    return walk(at - 1, -1).reverse().concat([q], walk(at, 1));
  }
  const tollName = t => (t.name || 'Toll plaza near ' + nearTown(t.ll).replace(/^near /, ''));
  /** "Tolls: 3 — Kumhari Toll Plaza, …" for the saved road's note (the Director sees it on its card) */
  const tollNote = () => Array.isArray(D.tolls) ? (D.tolls.length ? 'Tolls: ' + D.tolls.length + ' — ' + D.tolls.map(tollName).join(', ') : 'Tolls: none') : '';
  /** the road A → points → B along the real roads (one OSRM ask for the whole chain); straight lines when it cannot */
  async function drawRoad() {
    const g = drawSel(), seq = ++D.seq;
    D.msg = ''; D.idle = false;
    if (!g) { D.road = null; D.busy = false; drawPaint(); return; }   // with no point yet: the road A → B itself (it can be saved as it is)
    const chain = [g.A].concat(D.pts, [g.B]);
    const straight = () => { let km = 0; for (let i = 1; i < chain.length; i++) km += kmApart(chain[i - 1], chain[i]); return { pts: chain.slice(), km: Math.round(km), min: Math.round(km) }; };
    if (!D.follow) { D.road = straight(); D.busy = false; drawPaint(); return; }
    D.busy = true;
    drawPaint();
    let road = null, msg = '';
    try {
      const r = await fetchWithTimeout('https://router.project-osrm.org/route/v1/driving/' + chain.map(p => p[1] + ',' + p[0]).join(';') + '?overview=full&geometries=polyline', {}, 20000);
      const j = r.ok ? await r.json() : null, rt = j && j.code === 'Ok' && j.routes[0];
      if (rt) road = { pts: simplify(polyDecode(rt.geometry), 0.0012), km: Math.round(rt.distance / 1000), min: Math.round(rt.duration / 60) };
      else msg = 'No road found through these points — joined with straight lines';
    } catch (e) { msg = 'The road finder did not answer — joined with straight lines (move a point to try again)'; }
    if (seq !== D.seq) return;   // changed again meanwhile: that answer counts
    D.road = road || straight(); D.msg = msg; D.busy = false;
    drawPaint();
  }
  async function drawSave() {
    const g = drawSel(), b = $('#drawSave');
    if (b.disabled) return;   // saving already
    if (!canMake()) { toast('Only the Manager saves drawn roads', true); return; }
    if (!g) { toast(!D.from || !D.to ? 'Choose From and To first (above the map)' : 'Wait — finding ' + (placeLL(D.from, true) ? D.to : D.from) + ' on the map…', true); return; }
    if (D.busy) { toast('Wait a moment — the road is being found…'); return; }
    if (!D.road) { toast('No road yet — add a place on the way, or tap the map', true); return; }
    if (!S.drawOk) {   // not known yet on this phone (the Apps Script was slow at start): ask it now
      try { const p = await api('ping'); S.drawOk = !!p.routes; store.set('vpt_draw_ok', S.drawOk); } catch (e) { /* offline: said below */ }
    }
    if (!S.drawOk) { toast('Saving needs the new Apps Script (Code.gs), or there is no internet — try again', true); renderDrawList(); return; }
    if (!(await ensureUser())) return;
    if (!S.auth.token) { toast('Log in first to save a road', true); return; }
    b.disabled = true;
    b.querySelector('span').textContent = 'Saving…';
    try {
      const res = await api('saveRoute', { token: S.auth.token, from: g.from, to: g.to, road: polyEncode(simplify(D.road.pts, 0.0015)),
        km: D.road.km, min: D.road.min, via: wayNames([D.road], g.A, g.B)[0] || '', points: polyEncode(D.pts), note: tollNote() });
      setDrawn(S.drawn.concat([res.route]));
      D.pts = []; D.hist = []; D.road = null; D.idle = true; keepDraft();   // idle: the same road is not offered again at once
      toast('Saved ✓ — waiting for the Director to add it to Route & Hub');
      renderDraw();
      $('#drawList').scrollIntoView({ block: 'start', behavior: 'smooth' });
    } catch (e) {
      if (e.code === 'auth') { logoutLocal(); openLogin(); }
      toast(e.message, true);
    } finally { b.disabled = false; b.querySelector('span').textContent = 'Save'; drawSum(drawSel()); }
  }
  /** the Director: Approved (with a Route ID) / Rejected; whoever drew a waiting road (or the Director) may delete it */
  async function drawSet(id, status, code, pass) {   // pass: the Director's password, to put a road into Route & Hub or take it out
    if (!S.drawOk) { toast('This needs the new Apps Script (Code.gs) — see the note under the map', true); return; }
    if (!(await ensureUser()) || !S.auth.token) return;
    try {
      const res = await api('setRoute', { token: S.auth.token, id: id, status: status, code: code || '', pass: pass || '' });
      setDrawn(status === 'Deleted' ? S.drawn.filter(d => d.id !== id) : S.drawn.map(d => (d.id === id ? Object.assign({}, d, res.route) : d)));
      toast(status === 'Approved' ? 'Added to Route & Hub as ' + code + ' ✓' : status === 'Deleted' ? 'Deleted' : status === 'Rejected' ? 'Taken out — not used in Route & Hub' : 'Done');
      renderDraw();
    } catch (e) {
      if (e.code === 'auth') { logoutLocal(); openLogin(); }
      toast(e.message, true);
    }
  }
  /** a saved road on the map again (to check it, or to change it and save it as a new one) */
  function drawShow(id) {
    const d = S.drawn.find(x => x.id === id);
    if (!d) return;
    D.from = d.from; D.to = d.to; D.pts = d.points ? polyDecode(d.points) : []; D.hist = D.pts.slice(); D.busy = false; D.msg = ''; D.seq++;
    D.road = { pts: polyDecode(d.road), km: +d.km || 0, min: +d.min || 0, saved: true };   // saved: its tolls are looked for too
    keepDraft();
    D.fitKey = D.from + '→' + D.to;   // fit to the road itself, below
    renderDraw().then(() => { const m = MAPS.drawMap; if (m) m.map.fitBounds(window.L.latLngBounds(D.road.pts), { paddingTopLeft: [40, 80], paddingBottomRight: [40, 100] }); });
    $('#drawMap').scrollIntoView({ block: 'center' });
  }
  function renderDrawList() {
    const boss = canCheck(), me = String(S.user || '').toLowerCase();
    const rank = { Waiting: 0, Approved: 1, Rejected: 2 };
    const list = S.drawn.slice().sort((a, b) => (rank[a.status] == null ? 3 : rank[a.status]) - (rank[b.status] == null ? 3 : rank[b.status]) || String(b.at).localeCompare(String(a.at)));
    const n = st => S.drawn.filter(d => d.status === st).length;
    const next = 'R-' + (101 + n('Approved'));
    const card = d => {
      const st = d.status === 'Approved' ? 'ok' : d.status === 'Rejected' ? 'no' : 'wait', own = String(d.by).toLowerCase() === me && st === 'wait';
      return '<div class="dl-card dl-' + st + '"><div class="dl-top"><b>' + esc(d.from + ' → ' + d.to) + '</b><span class="dl-st">' +
        (st === 'ok' ? '✓ In Route &amp; Hub · ' + esc(d.code) : st === 'no' ? '✕ Not used' : '⏳ Waiting for the Director') + '</span></div>' +
        '<div class="dl-meta">' + esc(d.km) + ' km · ≈ ' + esc(truckTime(+d.min || 0, +d.km || 0)) + ' by truck' + (d.via ? ' · via ' + esc(d.via) : '') +
        ' · drawn by <b>' + esc(d.by) + '</b> ' + esc(d.at) + (d.okBy && st !== 'wait' ? ' · ' + (st === 'ok' ? 'added' : 'checked') + ' by ' + esc(d.okBy) : '') + '</div>' +
        (d.note ? '<div class="dl-note">' + (/^Tolls:/.test(d.note) ? '₹ ' : '') + esc(d.note) + '</div>' : '') +
        '<div class="dl-act"><button type="button" class="btn sm" data-dshow="' + esc(d.id) + '">🗺️ Show</button>' +
        (boss && st !== 'ok' ? '<input class="dl-code" data-dcode="' + esc(d.id) + '" value="' + esc(d.code || next) + '" maxlength="30" aria-label="Route ID" title="Route ID">' : '') +
        // the Director's password: into Route & Hub (or out of it) only with it
        (boss && st !== 'no' ? '<input class="dl-pass" type="password" data-dpass="' + esc(d.id) + '" placeholder="Password" autocomplete="off" aria-label="Director password">' : '') +
        (boss && st !== 'ok' ? '<button type="button" class="btn sm primary" data-dok="' + esc(d.id) + '">✓ Add to Route &amp; Hub</button>' : '') +
        (boss && st === 'wait' ? '<button type="button" class="btn sm" data-dno="' + esc(d.id) + '">✕ Don’t use</button>' : '') +
        (boss && st === 'ok' ? '<button type="button" class="btn sm" data-dno="' + esc(d.id) + '">Take out of Route &amp; Hub</button>' : '') +
        (boss || own ? '<button type="button" class="btn sm dl-del" data-ddel="' + esc(d.id) + '">🗑 Delete</button>' : '') + '</div></div>';
    };
    $('#drawList').innerHTML = '<div class="dl-head"><h3>Drawn roads</h3><span>' + n('Waiting') + ' waiting · ' + n('Approved') + ' in Route &amp; Hub</span>' +
      (boss ? '<em>Director: check a road the Manager drew (🗺️ Show), give it a Route ID, type the password and “Add to Route &amp; Hub”.</em>'
        : '<em>The Manager draws the roads; the Director checks each one and adds it to Route &amp; Hub.</em>') + '</div>' +
      (boss && !S.drawPass ? '<p class="dl-warn">⚠ The password check needs the new Apps Script once (Code.gs “routes-6”): Apps Script → paste the new Code.gs → Deploy → Manage deployments → ✏ Edit → New version.</p>' : '') +
      (S.drawOk ? '' : '<p class="dl-warn">⚠ Saving needs the new Apps Script once: Apps Script → paste the new Code.gs → Save → Deploy → Manage deployments → ✏ Edit → Version: New version → Deploy. Until then you can draw, but not save.</p>') +
      (list.length ? list.map(card).join('') : '<p class="dl-empty">No road drawn yet. Pick a route above and draw its road from A to B.</p>');
  }

  /** sticky group headings sit right under the header (two rows high on phones) */
  function setStickyTop() { document.documentElement.style.setProperty('--sticky-top', $('.top').offsetHeight + 'px'); }

  let toastTimer = null;
  function toast(msg, isError) {
    const el = $('#toast');
    el.textContent = msg;
    el.className = 'toast show' + (isError ? ' error' : '');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.className = 'toast'; }, isError ? 5000 : 2600);
  }

  function setCaller(name) {
    S.f.caller = name;
    store.set(K.caller, name);
    if (S.view === 'print') S.print.caller = name;
    renderAll();
  }

  function bind() {
    // navigation
    $$('[data-view]').forEach(b => b.addEventListener('click', e => { e.preventDefault(); setView(b.dataset.view); }));
    window.addEventListener('hashchange', () => setView(location.hash.slice(1), true));
    window.addEventListener('popstate', () => { if (S.detail) closeDetail(true); });

    $('#syncBtn').addEventListener('click', () => refresh(true));
    $('#userBtn').addEventListener('click', () => { if (S.auth.on) openUserMenu(); else openWho(); });
    $('#callsBtn').addEventListener('click', openCalls);
    $('#callsOverlay').addEventListener('click', e => { if (e.target.id === 'callsOverlay' || e.target.closest('[data-close-calls]')) closeCalls(); });
    $('#inboxBtn').addEventListener('click', openInbox);
    $('#inboxOverlay').addEventListener('click', onInboxClick);

    // caller chips (board + programs)
    ['#callerChips', '#callerChips2', '#callerChips3'].forEach(sel => $(sel).addEventListener('click', e => {
      const b = e.target.closest('[data-caller]'); if (b) setCaller(b.dataset.caller);
    }));
    // route view: its tabs (also "show in All vehicles" when a search finds nothing in Dhan Trips)
    $('#view-route').addEventListener('click', e => {
      const b = e.target.closest('[data-rtab]');
      if (b && b.dataset.rtab !== S.rtab) { S.rtab = b.dataset.rtab; S.rpick = S.rplace = ''; renderAll(); }
    });
    // search, status filter, tap a vehicle
    let rqt = null;
    $('#rq').addEventListener('input', e => { clearTimeout(rqt); rqt = setTimeout(() => routeSearch(e.target.value.trim()), IS_PHONE ? 220 : 120); });
    $('#rq').addEventListener('keydown', e => {   // Enter: search now, close the phone keyboard, the map in view
      if (e.key !== 'Enter') return;
      e.preventDefault(); clearTimeout(rqt); routeSearch(e.target.value.trim());
      if (S.rq) { e.target.blur(); routeMapInView(); }
    });
    $('#routeLegend').addEventListener('click', e => { const b = e.target.closest('[data-rcat]'); if (b) { S.rcat = S.rcat === b.dataset.rcat ? '' : b.dataset.rcat; renderRoutes(); } });
    // the Route banner: three trucks in the company colours driving across
    ['#rhLane1', '#rhLane2', '#rhLane3'].forEach((s, i) => { $(s).innerHTML = '<span class="rh-truck" style="--c:' + ['#f28a1c', '#ffffff', '#7c83d6'][i] + '">' + ICO.truck + '</span>'; });
    // a vehicle dot: hover (computer) or tap (phone) opens a small window about it; "Full details" opens everything
    const hoverable = !!(window.matchMedia && matchMedia('(hover: hover) and (pointer: fine)').matches);
    const pop = $('#rpop');
    [$('#routeList'), $('#hubBody')].forEach(rl => { // Route and Hub Analyzer trucks behave the same
      rl.addEventListener('mouseover', e => { const d = hoverable && e.target.closest('.rdot'); if (d) showRoutePop(d); });
      rl.addEventListener('mouseout', e => {
        if (!hoverable || !e.target.closest('.rdot')) return;
        const to = e.relatedTarget;
        if (!(to && to.closest && (to.closest('#rpop') || to.closest('.rdot')))) hideRoutePop(true);
      });
      rl.addEventListener('focusin', e => { const d = e.target.closest('.rdot'); if (d) showRoutePop(d); });
      rl.addEventListener('click', e => {
        const all = e.target.closest('.rl-all');
        if (all) { const lg = all.closest('.r-legend'); lg.classList.toggle('open'); all.textContent = lg.classList.contains('open') ? 'Fewer colours ▴' : 'All colours ▾'; return; }
        // a route's ways: tap one to light it up (the others fade), again to see all; or see them on the map
        const lh = e.target.closest('.r-lane-h[data-lane]');
        if (lh) {
          const ws = lh.closest('.r-ways'), lane = lh.closest('.r-lane'), on = !lane.classList.contains('on');
          ws.querySelectorAll('.r-lane').forEach(l => l.classList.toggle('on', on && l === lane));
          ws.classList.toggle('r-picked', on);
          S.rlane = S.rlane || {};
          S.rlane[ws.dataset.route] = on ? +lh.dataset.lane : undefined;   // kept when the list is drawn again
          return;
        }
        const rm = e.target.closest('[data-rmap]');
        if (rm) { S.rpick = rm.dataset.rmap; S.rplace = ''; setRouteMode('map'); $('#routeMapWrap').scrollIntoView({ block: 'start' }); return; }
        // hub analyzer: a place row opens / closes its trucks (one at a time), "+ N more", the hub box shows its trucks
        const hrow = e.target.closest('.hf-row');
        if (hrow) {
          const it = hrow.closest('.hf-item'), was = it.classList.contains('open');
          $$('#hubBody .hf-item.open').forEach(x => x.classList.remove('open'));
          if (!was) it.classList.add('open');
          drawHubLinks();
          return;
        }
        const more = e.target.closest('[data-hmore]');
        if (more) { S.hubAll[more.dataset.hmore] = true; renderHub(); return; }
        if (e.target.closest('[data-hubbox]')) { const p = $('#hubBody .hf-at'); if (p) { p.hidden = !p.hidden; drawHubLinks(); } return; }
        const fr = e.target.closest('.rfree [data-v]');   // Dhan Trips: a truck that is not on a route
        if (fr) { openDetail(fr.dataset.v); return; }
        const d = e.target.closest('.rdot');
        if (!d) return;
        if (hoverable) { hideRoutePop(); openDetail(d.dataset.v); } else showRoutePop(d);
      });
    });
    // hub analyzer controls
    $('#hubSeg').addEventListener('click', e => { const b = e.target.closest('[data-hmode]'); if (b && b.dataset.hmode !== S.hmode) { S.hmode = b.dataset.hmode; S.hub = ''; S.hubAll = {}; renderHub(); } });
    $('#hubSel').addEventListener('change', e => { S.hub = e.target.value; S.hubAll = {}; renderHub(); });
    // road / flow ⇄ map
    $('#routeModeSeg').addEventListener('click', e => { const b = e.target.closest('[data-rmode]'); if (b) { S.rqBack = false; setRouteMode(b.dataset.rmode); } });
    $('#hubViewSeg').addEventListener('click', e => { const b = e.target.closest('[data-hview]'); if (b) setHubView(b.dataset.hview); });
    $('#routePick').addEventListener('change', e => { S.rpick = e.target.value; S.rplace = ''; renderRouteMap(); });
    $('#placePick').addEventListener('change', e => { S.rplace = e.target.value; S.rpick = ''; renderRouteMap(); });
    // Route Finder: From / To (any place), ⇅ swap, a place on the way by name, the point chips (tap: zoom to it, ✕: take
    // it out); the tools on the map are bound when the map is made. The list: show a saved road, the Director adds it
    // to Route & Hub (Route ID) / does not use it / deletes it
    const setEnd = (k, v) => {
      v = up(String(v || '').trim());
      if (v === D[k]) return;
      D[k] = v; D.road = null; D.msg = ''; D.seq++;
      keepDraft();
      if (v) placeLL(v);   // a name not known yet: looked up on OpenStreetMap
      drawRoad();
    };
    // From / To / a place on the way: the place picker (search box, lists, find on the map, put it on the map yourself)
    $$('[data-pick]').forEach(b => b.addEventListener('click', () => pickOpen(b.dataset.pick)));
    $('#pickQ').addEventListener('input', () => { pickHits = []; pickList(); });
    $('#pickQ').addEventListener('keydown', e => {
      if (e.key !== 'Enter') return;
      e.preventDefault();
      const names = $$('#pickList [data-pk-name]'), sq = spellKey($('#pickQ').value);
      const exact = names.find(b => spellKey(b.dataset.pkName) === sq) || (names.length === 1 ? names[0] : null);
      if (exact) pickChoose(exact.dataset.pkName); else pickFind();   // the place itself — or look it up on the map
    });
    $('#pickOverlay').addEventListener('click', e => {
      const t = e.target;
      if (t === $('#pickOverlay') || t.closest('[data-pk-close]')) { pickClose(); return; }
      const name = t.closest('[data-pk-name]'), hit = t.closest('[data-pk-hit]');
      if (name) pickChoose(name.dataset.pkName);
      else if (hit) { const h = pickHits[+hit.dataset.pkHit]; if (h) pickChoose(h.name, h.ll); }
      else if (t.closest('[data-pk-find]')) pickFind();
      else if (t.closest('[data-pk-self]')) {   // put it on the map with the blue ＋
        const kind = pickKind, name = up($('#pickQ').value.trim());
        pickClose();
        if (kind === 'way') { toast('Zoom in, move the map until the blue ＋ is on it, then “＋ Add point here”'); $('#drawMap').scrollIntoView({ block: 'center', behavior: 'smooth' }); }
        else drawNewOpen(kind, name);
      }
    });
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('#pickOverlay').hidden) pickClose(); });
    $('#drawNewFind').addEventListener('click', drawNewFind);
    $('#drawNewSet').addEventListener('click', drawNewSet);
    $('#drawNewCancel').addEventListener('click', drawNewClose);
    $('#drawNewName').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); drawNewFind(); } });
    $('#drawRoute').addEventListener('change', e => {   // a route of the sheet: its From and To — or a new route
      if (e.target.value === '__new__') {
        D.from = ''; D.to = ''; D.pts = []; D.hist = []; D.road = null; D.msg = ''; D.seq++;
        keepDraft(); S.drawListSig = ''; drawDropdowns(); drawPaint();
        toast('New route: choose From and To below — “➕ New place” for one that is in no list');
        return;
      }
      if (!e.target.value) return;
      const [f, t] = e.target.value.split('→');
      if (spellKey(f) !== spellKey(D.from) || spellKey(t) !== spellKey(D.to)) D.pts = [];   // another route: its own points
      D.hist = D.pts.slice();
      setEnd('from', f); setEnd('to', t);
      drawDropdowns(); drawRoad(); drawFocus();
    });
    $('#drawSwap').addEventListener('click', () => {
      [D.from, D.to] = [D.to, D.from]; D.pts.reverse(); D.road = null; D.seq++;
      keepDraft(); drawDropdowns(); drawRoad();
    });
    $('#drawTolls').addEventListener('click', e => {   // a toll plaza: the map to it
      const b = e.target.closest('[data-tgo]'), t = b && Array.isArray(D.tolls) ? D.tolls[+b.dataset.tgo] : null;
      if (!t || !MAPS.drawMap) return;
      const map = MAPS.drawMap.map, z = 14;
      map.setView(map.unproject(map.project(t.ll, z).add([0, 70]), z), z);   // the plaza a little above the cross, not under it
      const mk = (D.tollMk || [])[+b.dataset.tgo];
      if (mk) mk.openTooltip();
      $('#drawMap').scrollIntoView({ block: 'center', behavior: 'smooth' });
    });
    $('#drawPts').addEventListener('click', e => {
      const go = e.target.closest('[data-pgo]'), del = e.target.closest('[data-pdel]');
      if (del) drawTake(+del.dataset.pdel);
      else if (go && MAPS.drawMap) { MAPS.drawMap.map.setView(D.pts[+go.dataset.pgo], 11); $('#drawMap').scrollIntoView({ block: 'center', behavior: 'smooth' }); }
    });
    $('#drawList').addEventListener('click', e => {
      const t = e.target.closest('button');
      if (!t) return;
      const id = t.dataset.dok || t.dataset.dno || t.dataset.ddel || '', d = S.drawn.find(x => x.id === id);
      const pass = () => { const p = $$('#drawList [data-dpass]').find(x => x.dataset.dpass === id); return p ? p.value : ''; };
      const needPass = () => { if (pass()) return true; toast('Type the Director password first', true); const p = $$('#drawList [data-dpass]').find(x => x.dataset.dpass === id); if (p) p.focus(); return false; };
      if (t.dataset.dshow) drawShow(t.dataset.dshow);
      else if (t.dataset.dok) {
        const inp = $$('#drawList [data-dcode]').find(x => x.dataset.dcode === id), code = inp ? inp.value.trim() : '';
        if (!code) { toast('Give the road a Route ID first', true); return; }
        if (needPass()) drawSet(id, 'Approved', code, pass());
      } else if (t.dataset.dno) {
        if (d && d.status === 'Approved' && !needPass()) return;   // out of Route & Hub: the password too
        drawSet(id, 'Rejected', '', pass());
      } else if (t.dataset.ddel && confirm('Delete this drawn road?')) {
        if (d && d.status === 'Approved' && !needPass()) return;
        drawSet(id, 'Deleted', '', pass());
      }
    });
    // full-screen map: the back button / Esc close it (but a detail sheet over it closes first)
    window.addEventListener('popstate', () => { const f = $('.mp-map.mp-full'); if (f && !(history.state && history.state.vpt === 'map')) mapFull(f, false); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && !S.detail && $('.mp-map.mp-full')) history.back(); });
    $('#routeEta').addEventListener('click', e => {
      if (e.target.closest('[data-rpick]')) { S.rpick = ''; S.rplace = ''; renderRouteMap(); return; }
      if (e.target.closest('[data-rqclear]')) { $('#rq').value = ''; routeSearch(''); return; }
      const v = e.target.closest('[data-v]');
      if (v) openDetail(v.dataset.v);   // found by the search but not on a route (no From / To)
    });
    setRouteMode(S.rmode, true);
    setHubView(S.hview, true);
    $('#hubChips').addEventListener('click', e => { const b = e.target.closest('[data-hub]'); if (b) { S.hub = b.dataset.hub; S.hubAll = {}; renderHub(); } });
    $('#hubBody').addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && e.target.closest('[data-hubbox]')) { e.preventDefault(); e.target.click(); } });
    let hubRt = null;
    window.addEventListener('resize', () => { clearTimeout(hubRt); hubRt = setTimeout(() => { if (S.view === 'hub') renderHub(); }, 200); });
    pop.addEventListener('mouseenter', () => clearTimeout(popTimer));
    pop.addEventListener('mouseleave', () => hideRoutePop(true));
    pop.addEventListener('click', e => { const o = e.target.closest('[data-rp-open]'); if (o) { hideRoutePop(); openDetail(o.dataset.rpOpen); } });
    document.addEventListener('click', e => { if (!pop.hidden && !e.target.closest('#rpop, .rdot')) hideRoutePop(); });
    document.addEventListener('scroll', () => { if (!pop.hidden) hideRoutePop(); }, { passive: true, capture: true });
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && !pop.hidden) hideRoutePop(); });

    // search
    let qt = null;
    $('#q').addEventListener('input', e => { clearTimeout(qt); qt = setTimeout(() => { S.f.q = e.target.value.trim(); renderBoard(); }, IS_PHONE ? 220 : 120); });
    let pqt = null;
    $('#pq').addEventListener('input', e => { clearTimeout(pqt); pqt = setTimeout(() => { S.pq = e.target.value.trim(); renderPrograms(); }, IS_PHONE ? 220 : 120); });
    document.addEventListener('keydown', e => {
      if (e.key === '/' && S.view === 'board' && !/input|select|textarea/i.test((document.activeElement || {}).tagName || '')) { e.preventDefault(); $('#q').focus(); }
      if (e.key === 'Escape') { if (!$('#whoOverlay').hidden) closeWho(); else if (!$('#callsOverlay').hidden) closeCalls(); else if (!$('#inboxOverlay').hidden) closeInbox(); else if (S.detail) closeDetail(); }
    });

    // group + filters
    $('#groupBy').addEventListener('change', e => { S.group = e.target.value; store.set(K.group, S.group); renderBoard(); });
    $('#filterBtn').addEventListener('click', () => {
      const f = $('#filters'); f.hidden = !f.hidden; $('#filterBtn').setAttribute('aria-expanded', String(!f.hidden));
    });
    $('#catChips').addEventListener('click', e => {
      const b = e.target.closest('[data-cat]'); if (!b) return;
      const k = b.dataset.cat; if (S.f.cats.has(k)) S.f.cats.delete(k); else S.f.cats.add(k);
      renderBoard();
    });
    $('#fLoc').addEventListener('change', e => { S.f.loc = e.target.value; renderBoard(); });
    $('#fItem').addEventListener('change', e => { S.f.item = e.target.value; renderBoard(); });
    $('#fProg').addEventListener('change', e => { S.f.prog = e.target.value; renderBoard(); });
    $$('[data-flag]').forEach(b => b.addEventListener('click', () => {
      const k = b.dataset.flag; if (S.f.flags.has(k)) S.f.flags.delete(k); else S.f.flags.add(k); renderBoard();
    }));
    const resetAll = () => { S.f.cats.clear(); S.f.loc = ''; S.f.item = ''; S.f.prog = ''; S.f.flags.clear(); };
    $('#resetFilters').addEventListener('click', () => { resetAll(); renderBoard(); });

    $('#kpis').addEventListener('click', e => {
      const b = e.target.closest('[data-kpi]'); if (!b) return;
      const k = b.dataset.kpi;
      if (!k) S.f.cats.clear(); else if (S.f.cats.has(k)) S.f.cats.delete(k); else S.f.cats.add(k);
      renderBoard();
    });
    $('#resultLine').addEventListener('click', e => {
      if (!e.target.closest('[data-clear-all]')) return;
      resetAll(); S.f.q = ''; $('#q').value = ''; setCaller('');
    });

    // board list: open a vehicle, collapse groups, sort table
    // Board: All vehicles ⇄ Dhan Trips ⇄ Live GPS
    $('#boardSeg').addEventListener('click', e => { const b = e.target.closest('[data-btab]'); if (b && b.dataset.btab !== S.btab) { S.btab = b.dataset.btab; S.gfil = ''; if (S.btab === 'dhan') S.f.item = ''; renderAll(); } });   // (Dhan Trips is one item already)
    $('#boardList').addEventListener('click', e => { if (e.target.closest('[data-goall]')) { S.btab = 'all'; renderAll(); } });
    $('#kpis').addEventListener('click', e => { const b = e.target.closest('[data-gfil]'); if (b) { S.gfil = S.gfil === b.dataset.gfil ? '' : b.dataset.gfil; renderBoard(); } });
    $('#resultLine').addEventListener('change', e => { if (e.target.matches('[data-gcaller]')) setCaller(e.target.value); });
    $('#resultLine').addEventListener('click', e => { if (e.target.closest('[data-gclear]')) { S.gfil = ''; S.f.q = ''; $('#q').value = ''; S.f.caller = ''; store.set(K.caller, ''); renderAll(); } });
    $('#boardList').addEventListener('click', e => {
      if (e.target.closest('a')) return;
      if (e.target.closest('[data-glogin]')) { openLogin(); return; }
      const fly = e.target.closest('[data-gfly]');
      const pb = e.target.closest('[data-gfplay]');
      if (fly || pb) { gpsGo(pb ? pb.dataset.gfplay : fly.dataset.gfly, pb ? 'play' : ''); return; }   // a Live GPS card / its ▶
      const g = e.target.closest('[data-group]');
      if (g) {
        const id = g.dataset.group;
        if (S.closed.has(id)) S.closed.delete(id); else S.closed.add(id);
        store.set(K.closed, [...S.closed]);
        g.parentElement.classList.toggle('closed');
        return;
      }
      const th = e.target.closest('[data-sort]');
      if (th) { const k = th.dataset.sort; S.sort = { key: k, dir: S.sort.key === k ? -S.sort.dir : 1 }; renderBoard(); return; }
      const r = e.target.closest('[data-v]'); if (r) openDetail(r.dataset.v);
    });
    $('#boardList').addEventListener('keydown', e => {
      if (e.key === 'Enter' && e.target.matches('.vrow, .gcard[data-v]')) openDetail(e.target.dataset.v);
      else if (e.key === 'Enter' && e.target.matches('.gcard')) e.target.click();
    });

    // programs view
    $('#progSeg').addEventListener('click', e => { const b = e.target.closest('[data-pseg]'); if (b) { S.pseg = b.dataset.pseg; S.sel.clear(); renderPrograms(); } });
    // pick several vehicles → one program for all of them
    $('#ploc').addEventListener('change', e => { S.ploc = e.target.value; renderPrograms(); });
    $('#progList').addEventListener('change', e => {
      const c = e.target.closest('[data-pick]');
      if (!c) return;
      if (c.checked) S.sel.add(c.dataset.pick); else S.sel.delete(c.dataset.pick);
      renderPrograms();
    });
    $('#progList').addEventListener('click', e => {
      const b = e.target.closest('[data-pickall]');
      if (!b) return;
      const vnos = $$('#progList .pcard').map(c => c.dataset.card).filter(vno => S.byVno[vno] && progPlace(S.byVno[vno]) === b.dataset.pickall);
      const all = vnos.every(x => S.sel.has(x));
      vnos.forEach(x => { if (all) S.sel.delete(x); else S.sel.add(x); });
      renderPrograms();
    });
    $('#bulkClear').addEventListener('click', () => { S.sel.clear(); if (S.view === 'print') renderPsel(); else renderPrograms(); });
    $('#bulkRemove').addEventListener('click', bulkRemove);
    $('#bulkGive').addEventListener('click', () => bulkGive(false));
    $('#bulkDirect').addEventListener('click', () => bulkGive(true));
    // Enter in a Rate / Broker / Remark box gives too (not in a place box: there Enter picks a suggestion)
    $('#bulkBar').addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.matches('input:not([list])')) bulkGive(); });
    $('#progList').addEventListener('click', e => {
      if (e.target.closest('[data-sendall]')) { sendToCaller(S.mgrShown || []); return; }
      if (e.target.closest('a, button, input, label')) return;
      const card = e.target.closest('[data-card]'); if (card) openDetail(card.dataset.card);
    });

    // program editor (cards + detail)
    document.addEventListener('click', e => {
      const b = e.target.closest('.pg [data-act]');
      if (b) { e.preventDefault(); onProgAction(b); }
    });
    document.addEventListener('input', e => {
      const i = e.target.closest('.pg [data-f]'); if (!i) return;
      const vno = i.closest('.pg').dataset.v;
      (S.drafts[vno] = S.drafts[vno] || {})[i.dataset.f] = i.value;
    });
    document.addEventListener('keydown', e => {
      if (e.key !== 'Enter') return;
      const i = e.target.closest && e.target.closest('.pg [data-f]'); if (!i) return;
      e.preventDefault();
      const btn = $('[data-act="give"]', i.closest('.pg'));
      if (btn) btn.click();
    });
    document.addEventListener('focusout', () => setTimeout(() => { if (S.pending && !editingNow()) renderAll(); }, 250));

    // detail sheet
    $('#sheetOverlay').addEventListener('click', e => {
      if (e.target.id === 'sheetOverlay' || e.target.closest('[data-close]')) { closeDetail(); return; }
      const gm = e.target.closest('[data-gpsmap]');   // a vehicle's details → the Route map with only it
      if (gm) { const no = gm.dataset.gpsmap; closeDetail(); setTimeout(() => showOnRoute(no), 250); return; }
      const gb = e.target.closest('[data-gpsplay]');
      if (gb) { const no = gb.dataset.gpsplay, f = $('.mp-map.mp-full'); closeDetail(); setTimeout(() => { if (f) mapFull(f, false); gpsGo(no, 'play'); }, 300); return; }
      const s = e.target.closest('[data-seen-id]');
      if (s) { markSeen([s.dataset.seenId]); renderDetail(); }
    });

    // who
    $('#whoList').addEventListener('click', e => { const b = e.target.closest('[data-who]'); if (b) closeWho(b.dataset.who); });
    $('#whoForm').addEventListener('submit', e => { e.preventDefault(); const n = $('#whoInput').value.trim(); if (n) closeWho(n); });
    $('#whoOverlay').addEventListener('click', e => { if (e.target.id === 'whoOverlay') closeWho(); });

    // banner
    $('#banner').addEventListener('click', e => {
      if (e.target.closest('[data-hide-banner]')) { try { sessionStorage.setItem(K.banner, '1'); } catch (er) { /* ignore */ } showBanner(); }
    });

    // print
    const savePrint = () => store.set(K.print, S.print);
    // a font that arrives late changes text widths → fit the print pages again
    if (document.fonts && document.fonts.addEventListener) {
      document.fonts.addEventListener('loadingdone', () => { if (S.view === 'print') fitPages(); });
    }
    // tap a Next Load / Program / Broker cell in the print preview → change that vehicle's program
    $('#printArea').addEventListener('click', e => {
      const c = e.target.closest('[data-edit]');
      if (!c) return;
      const vno = c.dataset.edit;
      if (S.active[vno] && S.active[vno].program) S.editing[vno] = true;
      openDetail(vno);
      setTimeout(() => { const i = $('#sheet .pg [data-f="from1"], #sheet .pg [data-f="program"]'); if (i) i.focus(); }, 250);
    });
    $('#repSeg').addEventListener('click', e => { const b = e.target.closest('[data-rep]'); if (b) { S.print.rep = b.dataset.rep; savePrint(); renderPrint(); } });
    // U&N: tick vehicles → one program for all of them (the bottom bar)
    $('#pselBox').addEventListener('click', e => {
      const t = e.target.closest('[data-ps], [data-psall], [data-psv]');
      if (!t) return;
      if (t.dataset.ps) { S.pselOpen = !S.pselOpen; if (!S.pselOpen) { S.sel.clear(); S.pselLoc = ''; } }
      else if (t.dataset.psv) { if (S.sel.has(t.dataset.psv)) S.sel.delete(t.dataset.psv); else S.sel.add(t.dataset.psv); }
      else {
        const vnos = [...$('#pselBox').querySelectorAll('.ps-grp[data-k="' + t.dataset.psall + '"] [data-psv]')].map(x => x.dataset.psv), all = vnos.every(x => S.sel.has(x));
        vnos.forEach(x => { if (all) S.sel.delete(x); else S.sel.add(x); });
      }
      renderPsel();
    });
    // a location picked: the list shows only it and every vehicle there is ticked, ready for one program
    $('#pselBox').addEventListener('change', e => {
      if (e.target.id !== 'pselLoc') return;
      S.pselLoc = e.target.value;
      S.pselOpen = true;
      S.sel.clear();
      if (S.pselLoc) S.vehicles.forEach(v => { if (NEEDS_PROGRAM[v.cat] && (!S.print.caller || v.callerName === S.print.caller) && progPlace(v) === S.pselLoc) S.sel.add(v.vno); });
      renderPsel();
      if (S.pselLoc) setTimeout(() => { const p = $('#bulkFrom1'); if (p && !IS_PHONE) p.focus(); }, 50);   // straight to writing the program (a phone keeps its keyboard down)
    });
    $('#tunStatus').addEventListener('click', e => { const reps = tabReps(); if (reps.length && e.target.closest('[data-tun-again]')) reps.forEach(r => { tabOf(r).at = 0; loadTun(r); }); });   // the sheet's tab(s) again, now
    $('#repCaller').addEventListener('change', e => { S.print.caller = e.target.value; savePrint(); renderPrint(); });
    $('#repOrient').addEventListener('change', e => { S.print.orient = e.target.value; savePrint(); renderPrint(); });
    $('#repCols').addEventListener('change', e => { S.print.cols = e.target.value; savePrint(); renderPrint(); });
    $('#printBtn').addEventListener('click', () => { renderPrint(); setTimeout(() => window.print(), 60); });
    $('#pdfBtn').addEventListener('click', () => downloadOut('pdf'));
    $('#clearProgBtn').addEventListener('click', clearPrintedPrograms);
    $('#uploadBtn').addEventListener('click', openUpload);
    $('#jpgBtn').addEventListener('click', () => downloadOut('jpg'));
    $('#xlsBtn').addEventListener('click', () => exportExcel(false));
    $('#xlsAllBtn').addEventListener('click', () => exportExcel(true));
    $('#printAllBtn').addEventListener('click', printAll);
    window.addEventListener('beforeprint', () => { if (S.view !== 'print') setView('print'); });
    let rt = null;
    window.addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(() => { if (S.view === 'print') scalePreview(); }, 150); });

    // live sync with the Google Sheet
    document.addEventListener('visibilitychange', refreshIfStale);
    window.addEventListener('focus', refreshIfStale);
    window.addEventListener('online', refreshIfStale);
    window.addEventListener('online', flushOutbox);
    setInterval(refreshPrograms, 10000);
    setInterval(() => { if (!gpsWanted()) return; loadGps(); if (S.view === 'board') renderBoard(); }, 15000);   // live GPS: asked once a minute, only while a map / a vehicle's details are open
    document.addEventListener('visibilitychange', () => { if (gpsWanted()) loadGps(); });
    setInterval(() => { if (!document.hidden) loadCalls(); }, CALLS_MS);
    document.addEventListener('visibilitychange', () => { if (!document.hidden && Date.now() - (S.callsAt || 0) > CALLS_MS) loadCalls(); });
    window.addEventListener('resize', setStickyTop);
    if (window.ResizeObserver) new ResizeObserver(setStickyTop).observe($('.top'));
    window.addEventListener('beforeunload', e => { if (S.outbox.length) { e.preventDefault(); e.returnValue = ''; } });
  }

  /* ---------------- install as an app ----------------
   * Chrome / Edge / Android hand over an install prompt → our Install button shows it.
   * iPhone Safari has no prompt → the strip says how: Share → Add to Home Screen. */
  let installEvt = null;
  const IS_IOS = /iPhone|iPad|iPod/i.test(navigator.userAgent);
  const K_INSTALL = 'vpt_install_hidden_until';
  const isInstalled = () => (window.matchMedia && matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true;
  function showInstallBar(how) {
    if (isInstalled() || Date.now() < (store.get(K_INSTALL, 0) || 0)) return;
    if (how) $('#installHow').textContent = how;
    $('#installBar').hidden = false;
  }
  window.addEventListener('beforeinstallprompt', e => {
    e.preventDefault();
    installEvt = e;
    $('#installBtn').hidden = false;
    showInstallBar();
  });
  window.addEventListener('appinstalled', () => {
    installEvt = null;
    $('#installBar').hidden = true;
    toast('App installed ✓ — open it from your home screen');
  });
  function bindInstall() {
    $('#installBtn').addEventListener('click', async () => {
      if (!installEvt) return;
      installEvt.prompt();
      const choice = await installEvt.userChoice.catch(() => null);
      installEvt = null;
      if (choice && choice.outcome === 'accepted') $('#installBar').hidden = true;
    });
    $('#installClose').addEventListener('click', () => {
      $('#installBar').hidden = true;
      store.set(K_INSTALL, Date.now() + 3 * 86400000); // ask again after 3 days
    });
    if (IS_IOS && !isInstalled()) {
      $('#installBtn').hidden = true;
      showInstallBar('iPhone: tap Share ⬆ then “Add to Home Screen”');
    }
  }

  /* ---------------- start ---------------- */
  function start() {
    bind();
    if (S.print.caller === undefined) S.print.caller = '';
    // instant first paint from the last loaded sheet
    const cache = store.get(K.cache, null);
    if (cache && cache.grid) {
      try {
        setData(parseCalling(cache.grid, cache.order));
        S.loadedAt = cache.at || 0; S.gridSig = JSON.stringify(cache.grid); S.fromCache = true;
      } catch (e) { /* ignore a bad cache */ }
    }
    S.programs = LOCAL ? Local.list() : store.get(K.progCache, []); // last known programs until the server answers
    S.msgs.forEach(m => S.msgKnown.add(m.id)); // already-known messages are not announced again
    computeActive();
    setView(location.hash.slice(1) || 'board', true);
    showBanner();
    setSaveState();
    flushOutbox(); // saves left over from last time
    bindInstall();
    bindAuth();
    if (S.auth.on && !S.auth.token) openLogin(); // login known to be on and nobody logged in on this phone
    checkAuth();
    if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
      // a new version of the site took over (on a slow phone the saved old copy may have opened first):
      // reload once so the new one shows — unless somebody is typing, then just say so
      const hadController = !!navigator.serviceWorker.controller;
      let reloading = false;
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (!hadController || reloading) return;
        if (editingNow()) { toast('A new version of the website is ready — refresh the page'); return; }
        reloading = true;
        location.reload();
      });
      navigator.serviceWorker.register('sw.js').catch(() => {}); // offline copy: opens at once on slow networks
    }
    const cc = store.get(K_CALLS, null); // last calls figures: shown at once, refreshed right after
    if (cc && cc.calls) { S.calls = cc.calls; S.callsAt = cc.at; }
    renderCallsBtn();
    renderInboxBtn();
    loadCalls();
    setStickyTop();
    refresh().then(schedulePoll);
  }
  start();
})();
