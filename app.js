(() => {
'use strict';
const C = window.APP_CONFIG;
const sb = supabase.createClient(C.SUPABASE_URL, C.SUPABASE_ANON_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'pkce' }
});

/* ---------- עזרים ---------- */
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const TZ = 'Asia/Jerusalem';
const isoIL = d => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(d);
const today = () => isoIL(new Date());
const monthStart = () => today().slice(0, 8) + '01';
const hm = ts => new Date(ts).toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit', timeZone: TZ });
const dmy = s => { const [y, m, d] = s.split('-'); return +d + '.' + +m + '.' + y; };
const HE = ['יום א׳', 'יום ב׳', 'יום ג׳', 'יום ד׳', 'יום ה׳', 'יום ו׳', 'שבת'];
const dow = s => HE[new Date(s + 'T12:00:00').getDay()];
// תפקידים: ערך הבחירה מקודד תפקיד + ספק ('ספק:3')
const ROLE_INFO = {
  'חניך': 'רואה רק את ממשק הזמנת הארוחה: מזמין ארוחה אחת ביום ומציג פתק בקופה.',
  'ספק': 'רואה רק את ממשק הספק של הספק שנבחר: ההזמנות אצלו בזמן אמת וסימון איסוף.',
  'מנהל': 'רואה את כל הממשקים: הזמנת ארוחה, ממשק קמ״ט (הרשאות, ביטולים, פתקים נוספים, סיכומים) וממשק הספקים.',
  'חברה כלכלית': 'רואה רק את ממשק החברה הכלכלית: ניטור ההזמנות בכל הספקים, היום ואחורה. צפייה בלבד, בלי הזמנה.'
};
const roleVal = u => u.role === 'ספק' ? 'ספק:' + u.supplier_id : u.role;
const roleOpts = sel => `<option value="חניך" ${sel === 'חניך' ? 'selected' : ''}>חניך</option><option value="מנהל" ${sel === 'מנהל' ? 'selected' : ''}>מנהל</option><option value="חברה כלכלית" ${sel === 'חברה כלכלית' ? 'selected' : ''}>חברה כלכלית</option>` +
  suppliers.map(x => `<option value="ספק:${x.id}" ${sel === 'ספק:' + x.id ? 'selected' : ''}>ספק – ${esc(x.name)}</option>`).join('');
const parseRole = v => v.startsWith('ספק:') ? { role: 'ספק', supplier_id: +v.slice(4) } : { role: ['מנהל', 'חברה כלכלית'].includes(v) ? v : 'חניך', supplier_id: null };
const ORD = u => u.role === 'חניך' || u.role === 'מנהל';
const SUP_ORDER = [2, 3, 4, 5, 6, 7, 1];
const supSorted = () => [...suppliers].sort((a, b) => (b.active - a.active) || (SUP_ORDER.indexOf(a.id) - SUP_ORDER.indexOf(b.id)));
const COLORS = ['#2E7D5B', '#1F4E79', '#3B6EA5', '#B4532A', '#7A4E2D', '#5B615A', '#8A5A9E'];
function toast(t) { const e = $('toast'); e.textContent = t; e.classList.add('on'); clearTimeout(e._t); e._t = setTimeout(() => e.classList.remove('on'), 2200); }
const RM = matchMedia('(prefers-reduced-motion: reduce)').matches;
function countUp(el, to) {
  to = +to || 0; const from = +(el.dataset.v || 0); el.dataset.v = to;
  if (RM || from === to) { el.textContent = to.toLocaleString('he-IL'); return; }
  const t0 = performance.now(), d = 700;
  const step = n => { const p = Math.min(1, (n - t0) / d), e = 1 - Math.pow(1 - p, 3);
    el.textContent = Math.round(from + (to - from) * e).toLocaleString('he-IL'); if (p < 1) requestAnimationFrame(step); };
  requestAnimationFrame(step);
}
// שעון חי על הפתקים – צילום מסך קופא, פתק אמיתי זז
setInterval(() => {
  const t = new Date().toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit', second: '2-digit', timeZone: TZ });
  document.querySelectorAll('[data-clock]').forEach(e => e.textContent = t);
}, 1000);
function showErr(id, msg) { const e = $(id); e.textContent = msg; e.hidden = !msg; }
function errText(error) {
  const m = error?.message || String(error || '');
  if (/fetch|network/i.test(m)) return 'אין חיבור לשרת. בדוק אינטרנט ונסה שוב';
  return m || 'אירעה שגיאה';
}
async function rpc(name, args) {
  const { data, error } = await sb.rpc(name, args);
  if (error) throw error;
  return data;
}

/* ---------- ניווט ---------- */
let cur = 'boot', me = null, suppliers = [];
function show(id) {
  cur = id;
  document.querySelectorAll('[data-scr]').forEach(s => s.hidden = s.id !== id);
  window.scrollTo(0, 0);
}
document.addEventListener('click', e => {
  const w = e.target.closest('[data-switch]'); if (w) { e.preventDefault(); stopLive(); showPick(); return; }
  const o = e.target.closest('[data-out]'); if (o) { e.preventDefault(); signOut(); }
});
async function signOut() { stopLive(); me = null; await sb.auth.signOut(); show('cadet-login'); }

async function route() {
  const { data: { session } } = await sb.auth.getSession();
  if (!session) { show('cadet-login'); return; }
  try {
    me = await rpc('whoami');
  } catch (e) { toast(errText(e)); show('cadet-login'); return; }
  if (!suppliers.length) {
    const { data } = await sb.from('suppliers').select('id,name,active').order('id');
    suppliers = data || [];
  }
  if (me.kind !== 'person') { $('den-mail').textContent = me.email || session.user.email; show('cadet-denied'); return; }
  const doors = myDoors();
  document.querySelectorAll('[data-switch]').forEach(b => b.hidden = doors.length < 2);
  if (!doors.length) { $('den-mail').textContent = session.user.email; show('cadet-denied'); return; }
  const last = sessionStorage.getItem('door');
  const d = doors.find(x => x.k === last) || (doors.length === 1 ? doors[0] : null);
  if (d) enter(d.k); else showPick();
}

/* ---------- בחירת ממשק ---------- */
function myDoors() {
  const d = [];
  if (me.can_order) d.push({ k: 'cadet', t: 'הזמנת ארוחה', s: 'הזמנה והצגת פתק בקופה', c: 'var(--g)', ic: '<path d="M4 11h16a8 8 0 0 1-16 0z"/><path d="M8 7c0-1.5 1-2 1-3.5M12 7c0-1.5 1-2 1-3.5M16 7c0-1.5 1-2 1-3.5"/>' });
  if (me.is_admin) d.push({ k: 'admin', t: 'ממשק קמ״ט', s: 'בקרה, הרשאות וסיכום לספקים', c: 'var(--kam)', ic: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>' });
  if (me.supplier_id || me.is_admin) d.push({ k: 'supplier', t: me.is_admin ? 'ממשק ספקים' : 'ממשק ספק – ' + (me.supplier_name || ''), s: me.is_admin ? 'צפייה בכל ספק כפי שהספק רואה' : 'ניטור ההזמנות אצל הספק', c: 'var(--sup)', ic: '<path d="M3 9l1.5-5h15L21 9"/><path d="M3 9h18v2a3 3 0 0 1-6 0 3 3 0 0 1-6 0 3 3 0 0 1-6 0z"/><path d="M5 13v7h14v-7"/>' });
  if (me.is_econ || me.is_admin) d.push({ k: 'econ', t: 'ממשק החברה הכלכלית', s: 'ניטור ההזמנות בכל הספקים, היום ואחורה', c: 'var(--eco)', ic: '<path d="M3 3v18h18"/><path d="M7 15l4-5 3 3 5-7"/>' });
  return d;
}
function showPick() {
  sessionStorage.removeItem('door');
  $('pick-hello').textContent = 'שלום ' + (me.name || '').split(/\s+/)[0];
  $('pick-list').innerHTML = myDoors().map(d => `<button class="door" data-door="${d.k}" style="--c:${d.c}"><i><svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d.ic}</svg></i><span class="dt"><b>${esc(d.t)}</b><span>${esc(d.s)}</span></span></button>`).join('');
  show('pick');
}
$('pick-list').onclick = e => { const b = e.target.closest('[data-door]'); if (b) enter(b.dataset.door); };
function enter(k) {
  sessionStorage.setItem('door', k);
  if (k === 'admin') { show('kam'); startLive(); kgo('today'); }
  else if (k === 'supplier') {
    $('s-pick').hidden = !me.is_admin; $('sname').hidden = me.is_admin;
    if (me.is_admin && !$('s-pick').options.length) $('s-pick').innerHTML = supSorted().map(x => `<option value="${x.id}">${esc(x.name)}${x.active ? '' : ' (סגור)'}</option>`).join('');
    $('sname').textContent = me.supplier_name || ''; show('supv'); startLive(); renderS();
  }
  else if (k === 'econ') { show('econ'); startLive(); if (!$('e-sup').options.length) { $('e-sup').innerHTML = '<option value="">כל הספקים</option>' + supSorted().map(x => `<option value="${x.id}">${esc(x.name)}</option>`).join(''); ePreset('today'); } else renderE(); }
  else { startLive(); cadetHome(); }
}

/* ---------- עדכונים בזמן אמת ---------- */
let channel = null, rt = null;
function startLive() {
  stopLive();
  channel = sb.channel('orders-live')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'orders' }, () => {
      clearTimeout(rt); rt = setTimeout(refresh, 400);
    }).subscribe();
}
function stopLive() { if (channel) { sb.removeChannel(channel); channel = null; } }
function refresh() {
  if (cur === 'kam') KR[kview]();
  else if (cur === 'supv') renderS();
  else if (cur === 'econ') renderE();
  else if (cur === 'cadet-tix') renderTix();
  else if (cur === 'cadet-sel') cadetHome();
}
document.addEventListener('visibilitychange', () => { if (!document.hidden && me) refresh(); });

/* ================= חניך ================= */
$('b-google').onclick = async () => {
  showErr('cl-err', '');
  const { error } = await sb.auth.signInWithOAuth({
    provider: 'google',
    options: { redirectTo: location.origin + location.pathname, queryParams: { prompt: 'select_account' } }
  });
  if (error) showErr('cl-err', errText(error));
};

let tickets = [], collectorOpts = null, monthRows = [], printNext = false, stampId = null, extras = [], extraMode = false, cancelled = [];
const PLATE = inner => `<svg viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="29" class="rim"/><circle cx="32" cy="32" r="20" class="well"/>${inner}</svg>`;
function todayHTML(o) {
  if (!o) return `<div class="plate none">${PLATE('<path d="M24 26v6a3 3 0 0 0 6 0v-6M27 32v8M38 26c-2 0-3 3-3 6s1 3 3 3v5" class="ut"/>')}</div>
    <div class="tdx"><b>עוד לא הזמנת היום</b><span>ארוחת צהריים אחת זמינה לך</span></div>`;
  if (!o.collected_at) return `<div class="plate wait">${PLATE('<path d="M32 22v10l6 4" class="hand"/>')}</div>
    <div class="tdx"><b>הזמנת מ${esc(o.supplier)}</b><span>${hm(o.created_at)} · עוד לא נאסף</span><button class="btn pri" data-showtix>הצגת הפתק בקופה</button></div>`;
  return `<div class="plate ate">${PLATE('<path d="M23 33l6 6 12-13" class="ck"/>')}</div>
    <div class="tdx"><b>אכלת היום</b><span>${esc(o.supplier)} · נאסף ב-${hm(o.collected_at)}</span><button class="btn" data-showtix>הפתק שלי</button></div>`;
}
function renderCal() {
  const t = today(), [y, m] = t.split('-').map(Number);
  const offset = new Date(Date.UTC(y, m - 1, 1)).getUTCDay(), n = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const by = {}; monthRows.forEach(r => by[r.meal_day] = r);
  let h = ['א', 'ב', 'ג', 'ד', 'ה', 'ו', 'ש'].map(d => `<span class="wd">${d}</span>`).join('') + '<span></span>'.repeat(offset);
  for (let d = 1; d <= n; d++) {
    const iso = t.slice(0, 8) + String(d).padStart(2, '0'), r = by[iso], dw = (offset + d - 1) % 7;
    const cls = [r ? (r.collected_at ? 'ate' : 'ord') : '', iso === t ? 'now' : '', iso > t ? 'fut' : '', dw >= 5 ? 'wk' : ''].join(' ');
    h += `<span class="cd ${cls}" style="--i:${d}" title="${r ? esc(r.supplier) + (r.collected_at ? ' · נאסף' : ' · טרם נאסף') : ''}">${d}</span>`;
  }
  $('cal').innerHTML = h;
  countUp($('m-count'), monthRows.length);
  $('m-label').textContent = monthRows.length === 1 ? 'ארוחה החודש' : 'ארוחות החודש';
}
async function cadetHome() {
  let sp;
  try { [tickets, monthRows, extras, cancelled, sp] = await Promise.all([rpc('my_tickets'), rpc('my_month', { p_from: monthStart() }), me.can_order ? rpc('my_extras') : [], rpc('my_cancelled_today'), sb.from('suppliers').select('id,name,active').order('id')]); }
  catch (e) { toast(errText(e)); return; }
  if (sp && sp.data) suppliers = sp.data;
  const mine = tickets.find(t => t.mine && !t.extra_reason);
  if (!extras.length) extraMode = false;
  const h = +new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hour12: false, timeZone: TZ }).format(new Date());
  $('hello').textContent = (h < 12 ? 'בוקר טוב' : h < 17 ? 'צהריים טובים' : 'ערב טוב') + ', ' + (me.name || '').split(/\s+/)[0];
  $('home-h').textContent = !mine ? 'איפה אוכלים היום?' : mine.collected_at ? 'בתיאבון!' : 'הארוחה שלך מחכה';
  const td = $('today'), st = !mine ? 'none' : mine.collected_at ? 'ate' : 'wait';
  if (td.dataset.st !== st) { td.dataset.st = st; td.innerHTML = todayHTML(mine); }
  $('cxnote').hidden = !!mine || !cancelled.length;
  if (cancelled.length) $('cxnote').innerHTML = `<b>ההזמנה שלך מ${esc(cancelled[0].supplier)} בוטלה ע״י הקמ״ט</b>${cancelled[0].cancel_reason ? '<span>' + esc(cancelled[0].cancel_reason) + '</span>' : ''}<span>אפשר להזמין שוב</span>`;
  $('xbox').hidden = !extras.length || extraMode;
  $('xbox').innerHTML = extras.length ? `<span class="xic" dir="ltr" aria-hidden="true">+1</span><div class="tdx"><b>קיבלת ${extras.length > 1 ? extras.length + ' פתקים נוספים' : 'פתק נוסף'} מהקמ״ט</b><span>${esc(extras[0].reason)}</span><button class="btn pri" data-extra>הזמנה עם הפתק הנוסף</button></div>` : '';
  $('order-area').hidden = !!mine && !extraMode;
  $('oa-h').innerHTML = extraMode ? 'בחר ספק לפתק הנוסף · <button class="lnk" data-noextra>ביטול</button>' : 'בחר ספק';
  if (!mine || extraMode) $('slist').innerHTML = supSorted().map(s =>
    `<div class="suprow ${s.active ? '' : 'closed'}">${MENUS[s.id] ? `<button class="mic" data-menu="${s.id}" aria-label="התפריט של ${esc(s.name)}"><img src="sup${s.id}.webp" alt=""><span>תפריט</span></button>` : `<span class="bdg" style="background:${COLORS[(s.id - 1) % COLORS.length]}">${esc(s.name[0])}</span>`}<button class="sup ${s.active ? '' : 'closed'}" data-i="${s.id}" ${s.active ? '' : 'aria-disabled="true"'}><b>${esc(s.name)}</b>${s.active ? '' : '<span class="soon">בקרוב דיגיטלי</span>'}<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#5B615A" stroke-width="2" aria-hidden="true"><path d="M15 6l-6 6 6 6"/></svg></button></div>`).join('');
  const others = tickets.filter(t => !t.mine || t.extra_reason), p = others.length;
  $('b-tix').hidden = !p;
  $('b-tix').textContent = p > 1 ? 'הצגת ' + p + ' פתקים שאתה אוסף' : others[0] && !others[0].mine ? 'הצגת הפתק של ' + (others[0].eater_name || '').split(/\s+/)[0] + ' בקופה' : 'הצגת הפתק הנוסף בקופה';
  renderCal();
  if (cur !== 'cadet-sel') show('cadet-sel');
}
$('today').addEventListener('click', e => { if (e.target.closest('[data-showtix]')) showTix(); });
$('xbox').addEventListener('click', e => { if (e.target.closest('[data-extra]')) { extraMode = true; $('today').dataset.st = ''; cadetHome().then(() => $('order-area').scrollIntoView({ behavior: 'smooth' })); } });
$('order-area').addEventListener('click', e => { if (e.target.closest('[data-noextra]')) { extraMode = false; cadetHome(); } });
$('b-tix').onclick = () => showTix();
$('b-back-sel').onclick = () => { $('today').dataset.st = ''; cadetHome(); };

/* ---------- תפריט ספק ---------- */
function menuHTML(m) {
  const plus = '<i class="pl" aria-hidden="true">+</i>';
  const row = r => '<div class="grow">' + r.map(x => `<span class="gi">${esc(x)}</span>`).join(plus) + '</div>';
  let h = `<section class="mget"><span class="ml">מה מקבלים${m.one ? ' · אחת מהאפשרויות' : ''}</span>${m.get.map(row).join('<div class="mor">או</div>')}`;
  if (m.also) h += `<div class="mor">וגם</div><div class="grow">${m.also.map(x => `<span class="gi">${esc(x)}</span>`).join('')}</div>`;
  h += '</section>';
  for (const sc of m.sec) {
    h += `<section><h3>${esc(sc.h)}${sc.n ? ` <small>(${esc(sc.n)})</small>` : ''}</h3>`;
    if (sc.grid) h += `<ul class="mgrid">${sc.grid.map(x => `<li>${esc(x)}</li>`).join('')}</ul>`;
    if (sc.chips) h += `<ul class="mchips">${sc.chips.map(x => `<li>${esc(x)}</li>`).join('')}</ul>`;
    if (sc.list) h += `<ul class="mlist">${sc.list.map(([t, d, x]) => `<li${typeof x === 'number' ? ` class="lnk2" data-menu="${x}" role="button" tabindex="0"` : ''}><b>${esc(t)}${typeof x === 'string' ? ` <em>${esc(x)}</em>` : ''}</b>${d ? `<span>${esc(d)}${typeof x === 'number' ? ' · לחצו לפירוט' : ''}</span>` : ''}</li>`).join('')}</ul>`;
    h += '</section>';
  }
  if (m.map) h += `<a class="mmap" href="${m.map}" target="_blank" rel="noopener"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true"><path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/></svg>ניווט למסעדה ב-Google Maps</a>`;
  if (m.loc) h += `<p class="mloc">מיקום: ${esc(m.loc)}</p>`;
  return h;
}
function openMenu(id) {
  const m = MENUS[id]; if (!m) return;
  $('mv-h').style.background = m.c; $('mv-i').src = `sup${id}.webp`; $('mv-t').textContent = m.name;
  $('mv-b').innerHTML = menuHTML(m); $('mv-b').scrollTop = 0;
  document.querySelector('.msheet').style.setProperty('--mc', m.c);
  $('mveil').classList.add('on'); setTimeout(() => $('mv-x').focus(), 50);
}
const closeM = () => $('mveil').classList.remove('on');
$('mv-x').onclick = closeM;
$('mveil').onclick = e => { if (e.target.id === 'mveil') closeM(); };
$('mv-b').onclick = e => { const l = e.target.closest('[data-menu]'); if (l) openMenu(+l.dataset.menu); };
$('mv-b').onkeydown = e => { const l = e.target.closest('[data-menu]'); if (l && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); openMenu(+l.dataset.menu); } };

let pend = null;
$('slist').onclick = async e => {
  const mb = e.target.closest('[data-menu]'); if (mb) { openMenu(+mb.dataset.menu); return; }
  const b = e.target.closest('.sup'); if (!b) return;
  if (b.classList.contains('closed')) { toast('הספק הזה יעבור לפתק דיגיטלי בקרוב'); return; }
  const s = suppliers.find(x => x.id === +b.dataset.i); pend = s.id;
  $('cv-t').textContent = (extraMode ? 'פתק נוסף מ' : 'להזמין מ') + s.name + '?';
  $('cv-sub').textContent = extraMode ? 'זה הפתק הנוסף שקיבלת מהקמ״ט. אחרי האישור לא ניתן לשנות.' : 'זו הארוחה שלך להיום. אחרי האישור לא ניתן לשנות.';
  if (MENUS[s.id]) { $('cv-b').innerHTML = `<img src="sup${s.id}.webp" alt="">`; $('cv-b').style.background = MENUS[s.id].c; }
  else { $('cv-b').textContent = s.name[0]; $('cv-b').style.background = COLORS[(s.id - 1) % COLORS.length]; }
  if (!collectorOpts) { try { collectorOpts = await rpc('collector_options'); } catch (_) { collectorOpts = []; } }
  cvStep(1); $('cveil').classList.add('on'); setTimeout(() => $('cv-self').focus(), 50);
};
let cvPick = null;
function cvStep(n) {
  $('cv-s1').hidden = n !== 1; $('cv-s2').hidden = n !== 2;
  if (n === 2) { cvPick = null; $('cv-q').value = ''; cvList(); cvBtn(); setTimeout(() => $('cv-q').focus(), 50); }
}
function cvList() {
  const q = $('cv-q').value.trim().toLowerCase();
  const r = collectorOpts.filter(p => !q || p.full_name.toLowerCase().includes(q));
  $('cv-list').innerHTML = r.map(p => `<button role="option" aria-selected="${cvPick === p.id}" data-p="${p.id}">${esc(p.full_name)}</button>`).join('') ||
    `<p class="empty">${collectorOpts.length ? 'לא נמצא שם כזה' : 'אין חברים זמינים לבחירה'}</p>`;
}
function cvBtn() {
  const p = collectorOpts.find(x => x.id === cvPick);
  $('cv-yes').disabled = !p; $('cv-yes').textContent = p ? 'אישור – ' + p.full_name + ' יאסוף' : 'בחר חבר מהרשימה';
}
$('cv-fr').onclick = () => cvStep(2);
$('cv-back').onclick = () => cvStep(1);
$('cv-q').oninput = cvList;
$('cv-list').onclick = e => { const b = e.target.closest('[data-p]'); if (!b) return; cvPick = +b.dataset.p; cvList(); cvBtn(); };
async function placeOrder(col, btn) {
  if (pend === null) return;
  btn.disabled = true;
  try {
    await rpc('place_order', { p_supplier: pend, p_collector: col, p_extra: extraMode }); extraMode = false;
    closeCv(); tickets = await rpc('my_tickets'); printNext = true; showTix(); $('today').dataset.st = '';
  } catch (e) { toast(errText(e)); }
  finally { btn.disabled = false; if (btn.id === 'cv-yes') cvBtn(); }
}
$('cv-self').onclick = () => placeOrder(null, $('cv-self'));
const closeCv = () => { $('cveil').classList.remove('on'); pend = null; };
$('cv-no').onclick = closeCv;
$('cveil').onclick = e => { if (e.target.id === 'cveil') closeCv(); };
$('cv-yes').onclick = () => cvPick && placeOrder(cvPick, $('cv-yes'));

const ck = '<svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="#1F6B45" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
function tHTML(t) {
  const extra = t.mine
    ? (t.collector_name ? `<div class="meta" style="grid-template-columns:1fr"><div><span>ייאסף על ידי</span><b>${esc(t.collector_name)}</b></div></div>` : '')
    : `<div class="meta" style="grid-template-columns:1fr"><div><span>נאסף על ידי</span><b>${esc(me.name)}</b></div></div>`;
  const got = !!t.collected_at;
  return `<div class="ticket ${got ? 'done' : ''} ${t.id === stampId ? 'stamped' : ''}" data-o="${t.id}" role="button" tabindex="0" aria-label="פתק ${esc(t.supplier)} עבור ${esc(t.eater_name)}">
  <div class="guil" aria-hidden="true"></div>
  <span class="tag">${t.extra_reason ? 'פתק נוסף · ' + esc(t.extra_reason) : t.mine ? 'הפתק שלך' : 'עבור ' + esc(t.eater_name)}</span>
  <div class="check">${ck}</div><div style="font-weight:800;font-size:25px">${got ? 'ההזמנה נאספה' : 'ההזמנה נרשמה'}</div>
  <div class="tsup">${esc(t.supplier)}</div>
  ${got ? `<div class="stamp">נאסף ✓ ${hm(t.collected_at)}</div>` : `<div class="liveclk"><i class="dot"></i><b data-clock></b></div>`}<div class="perf"></div>
  <div class="meta"><div><span>מס׳ פתק</span><b dir="ltr">#${t.id}</b></div><div><span>תאריך ושעה</span><b>${dmy(today())} · ${hm(t.created_at)}</b></div></div>${extra}</div>`;
}
function showTix() { show('cadet-tix'); renderTix(true); }
async function renderTix(fresh) {
  if (!fresh) { try { tickets = await rpc('my_tickets'); } catch (e) { return; } }
  const t = $('tix'), k = Math.round(Math.abs(t.scrollLeft) / (t.clientWidth || 1));
  t.innerHTML = tickets.map(tHTML).join(''); stampId = null;
  if (printNext && t.firstElementChild) { t.firstElementChild.classList.add('print'); printNext = false; }
  const now = new Date().toLocaleTimeString('he-IL', { hour: '2-digit', minute: '2-digit', second: '2-digit', timeZone: TZ });
  t.querySelectorAll('[data-clock]').forEach(e => e.textContent = now);
  $('c-head').textContent = tickets.length > 1 ? 'הפתקים שלך (' + tickets.length + ')' : 'ההזמנה שלך';
  $('dots').innerHTML = tickets.length > 1 ? tickets.map(() => '<i></i>').join('') : '';
  t.scrollLeft = fresh ? 0 : -k * t.clientWidth; hint(fresh ? 0 : k);
}
function hint(k) {
  const o = tickets[k]; if (!o) { $('c-hint').textContent = ''; return; }
  $('c-hint').textContent = (tickets.length > 1 ? (k + 1) + ' מתוך ' + tickets.length + ' · גלול לצדדים · ' : '') +
    (o.mine && o.collector_name ? o.collector_name + ' יציג את הפתק בקופה' : 'הצג את הפתק בקופה');
  document.querySelectorAll('#dots i').forEach((d, j) => d.classList.toggle('on', j === k));
}
$('tix').addEventListener('scroll', () => { const t = $('tix'); hint(Math.round(Math.abs(t.scrollLeft) / t.clientWidth)); });
let gpend = null;
$('tix').addEventListener('click', e => {
  const el = e.target.closest('.ticket'); if (!el) return;
  const t = tickets.find(x => x.id === +el.dataset.o); if (!t) return;
  if (t.collected_at) { toast('הפתק כבר סומן כנאסף'); return; }
  gpend = t; $('gv-d').textContent = t.supplier + ' · ' + t.eater_name + '. אחרי האישור הפתק יסומן כנאסף גם אצל הספק.';
  $('gveil').classList.add('on');
});
$('tix').addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.classList.contains('ticket')) e.target.click(); });
const closeG = () => { $('gveil').classList.remove('on'); gpend = null; };
$('gv-no').onclick = closeG;
$('gveil').onclick = e => { if (e.target.id === 'gveil') closeG(); };
$('gv-yes').onclick = async () => {
  if (!gpend) return;
  try { const id = gpend.id; await rpc('mark_collected', { p_order: id, p_collected: true }); closeG(); stampId = id; renderTix(); }
  catch (e) { toast(errText(e)); }
};
document.addEventListener('keydown', e => { if (e.key === 'Escape') { closeCv(); closeG(); closeX(); closeO(); } });

/* ================= קמ"ט ================= */
let kview = 'today';
const supName = id => (suppliers.find(s => s.id === id) || {}).name || '';
async function renderToday() {
  $('dlabel').textContent = dow(today()) + ' · ' + dmy(today());
  try {
    const [month, ppl] = await Promise.all([
      rpc('orders_report', { p_from: monthStart(), p_to: today() }),
      sb.from('people').select('id', { count: 'exact', head: true }).eq('active', true).in('role', ['חניך', 'מנהל'])
    ]);
    const t = month.filter(o => o.meal_day === today()), total = ppl.count || 0;
    countUp($('k-ate'), t.length); $('k-of').textContent = total ? 'מתוך ' + total : '';
    const pct = total ? Math.min(100, t.length / total * 100) : 0;
    $('k-ring').style.strokeDasharray = pct + ' ' + (100 - pct);
    $('k-got').innerHTML = t.filter(o => o.collected_at).length + `<small> מתוך ${t.length}</small>`;
    countUp($('k-month'), month.length);
    const act = suppliers.filter(s => s.active || t.some(o => o.supplier_id === s.id));
    const c = act.map(s => t.filter(o => o.supplier_id === s.id).length), mx = Math.max(1, ...c);
    const bx = $('bars'); bx.classList.toggle('still', bx.dataset.n === String(act.length)); bx.dataset.n = act.length;
    bx.innerHTML = act.map((s, i) => `<div class="bar"><b title="${esc(s.name)}">${esc(s.name)}</b><div class="track"><i style="width:${c[i] / mx * 100}%;background:${COLORS[(s.id - 1) % COLORS.length]}"></i></div><em>${c[i]}</em></div>`).join('');
    $('recent').innerHTML = t.slice(0, 10).map(o => `<tr><td>${hm(o.created_at)}</td><td>${esc(o.eater_name)} ${o.extra_reason ? `<span class="pill xt" title="${esc(o.extra_reason)}">פתק נוסף</span>` : ''}${o.collector_name ? `<span class="by">נאסף ע״י ${esc(o.collector_name)}</span>` : ''}</td><td>${esc(o.supplier)}</td></tr>`).join('') || '<tr><td colspan="3" class="empty">עוד אין הזמנות היום</td></tr>';
    renderExtras(); renderSupToggles();
  } catch (e) { toast(errText(e)); }
}
function renderSupToggles() {
  $('suplist').innerHTML = supSorted().map(s => `<tr><td>${esc(s.name)}</td><td>${s.active ? '<span class="pill ok">פתוח להזמנות</span>' : '<span class="pill wait">בקרוב דיגיטלי</span>'}</td><td>${s.active ? `<button class="rm" data-sx="${s.id}">סגירה</button>` : `<button class="got" data-so="${s.id}">פתיחה להזמנות</button>`}</td></tr>`).join('');
}
$('suplist').onclick = async e => {
  const b = e.target.closest('[data-so],[data-sx]'); if (!b) return;
  const open = !!b.dataset.so, id = +(b.dataset.so || b.dataset.sx), s = suppliers.find(x => x.id === id);
  if (!b.dataset.armed) { b.dataset.armed = '1'; const t = b.textContent; b.textContent = 'ללחוץ שוב לאישור'; setTimeout(() => { if (b.isConnected) { delete b.dataset.armed; b.textContent = t; } }, 4000); return; }
  b.disabled = true;
  const { error } = await sb.from('suppliers').update({ active: open }).eq('id', id);
  if (error) { toast(errText(error)); b.disabled = false; return; }
  s.active = open; toast(s.name + (open ? ' פתוח להזמנות' : ' נסגר להזמנות')); renderToday();
};
const supOpts = all => (all ? '<option value="">כל הספקים</option>' : '') + suppliers.map(s => `<option value="${s.id}">${esc(s.name)}</option>`).join('');
let ordersCache = [];
async function renderOrders(refetch = true) {
  const d = $('fd').value || today();
  if (refetch) { try { ordersCache = await rpc('orders_report', { p_from: d, p_to: d, p_cancelled: true }); } catch (e) { toast(errText(e)); return; } }
  const q = $('q').value.trim(), s = $('fs').value;
  const r = ordersCache.filter(o => (s === '' || o.supplier_id == s) && (!q || (o.eater_name + ' ' + (o.collector_name || '')).includes(q)));
  const nc = r.filter(o => o.cancelled_at).length;
  $('ocount').textContent = (r.length - nc) + ' הזמנות' + (nc ? ' · ' + nc + ' בוטלו' : '');
  const st = o => o.cancelled_at ? `<span class="pill cx" title="${esc(o.cancel_reason || '')}">בוטל ${hm(o.cancelled_at)}</span><span class="by">${esc(o.cancelled_by ? 'ע״י ' + o.cancelled_by : '')}${o.cancel_reason ? ' · ' + esc(o.cancel_reason) : ''}</span>`
    : o.collected_at ? '<span class="pill ok">נאסף ' + hm(o.collected_at) + '</span>' : '<span class="pill wait">טרם נאסף</span>';
  $('olist').innerHTML = r.map(o => `<tr class="${o.cancelled_at ? 'cxrow' : ''}"><td>${dmy(o.meal_day)}</td><td>${hm(o.created_at)}</td><td>${esc(o.eater_name)} ${o.extra_reason ? `<span class="pill xt" title="${esc(o.extra_reason)}">פתק נוסף</span>` : ''}${o.collector_name ? `<span class="by">נאסף ע״י ${esc(o.collector_name)}</span>` : ''}</td><td>${esc(o.supplier)}</td><td>${st(o)}</td><td>${o.cancelled_at ? '' : o.collected_at ? `<button class="rm" data-uc="${o.id}">ביטול סימון איסוף</button>` : `<button class="rm" data-cx="${o.id}">ביטול הזמנה</button>`}</td></tr>`).join('') || '<tr><td colspan="6" class="empty">אין הזמנות בתאריך הזה</td></tr>';
}
let cxOrder = null;
const closeO = () => { $('oveil').classList.remove('on'); cxOrder = null; };
$('ov-no').onclick = closeO;
$('oveil').onclick = e => { if (e.target.id === 'oveil') closeO(); };
$('ov-c').onclick = e => { const b = e.target.closest('button'); if (b) { $('ov-r').value = b.textContent; $('ov-r').focus(); } };
$('olist').onclick = async e => {
  const u = e.target.closest('[data-uc]');
  if (u) {
    if (!u.dataset.armed) { u.dataset.armed = '1'; u.textContent = 'ללחוץ שוב לאישור'; setTimeout(() => { if (u.isConnected) { delete u.dataset.armed; u.textContent = 'ביטול סימון איסוף'; } }, 4000); return; }
    u.disabled = true;
    try { await rpc('mark_collected', { p_order: +u.dataset.uc, p_collected: false }); toast('סימון האיסוף בוטל'); renderOrders(true); }
    catch (err) { toast(errText(err)); u.disabled = false; }
    return;
  }
  const b = e.target.closest('[data-cx]'); if (!b) return;
  cxOrder = ordersCache.find(o => o.id === +b.dataset.cx); if (!cxOrder) return;
  $('ov-t').textContent = 'לבטל את ההזמנה של ' + cxOrder.eater_name + '?';
  $('ov-d').textContent = cxOrder.supplier + ' · ' + dmy(cxOrder.meal_day) + ' · ' + hm(cxOrder.created_at) + '. הפתק ייעלם אצל החניך ואצל הספק, וההזמנה לא תיספר. החניך יוכל להזמין שוב.';
  $('ov-r').value = ''; $('oveil').classList.add('on');
};
$('ov-yes').onclick = async () => {
  if (!cxOrder) return; const btn = $('ov-yes'); btn.disabled = true;
  try { await rpc('cancel_order', { p_order: cxOrder.id, p_reason: $('ov-r').value }); toast('ההזמנה של ' + cxOrder.eater_name + ' בוטלה'); closeO(); renderOrders(true); }
  catch (e) { toast(errText(e)); } finally { btn.disabled = false; }
};
$('q').addEventListener('input', () => renderOrders(false));
$('fs').addEventListener('input', () => renderOrders(false));
$('fd').addEventListener('input', () => renderOrders(true));

let sumText = '', sumCsv = '';
async function renderSum() {
  const s = +$('ss').value, f = $('sfrom').value, t = $('sto').value;
  if (!f || !t) return;
  let r = [];
  try { r = await rpc('orders_report', { p_from: f, p_to: t, p_supplier: s }); } catch (e) { toast(errText(e)); return; }
  const by = {}; r.forEach(o => by[o.meal_day] = (by[o.meal_day] || 0) + 1);
  const days = Object.keys(by).sort();
  $('stotal').textContent = r.length;
  $('sdays').innerHTML = days.map(d => `<tr><td>${dow(d)} ${dmy(d)}</td><td class="num">${by[d]}</td></tr>`).join('') || '<tr><td colspan="2" class="empty">אין הזמנות בטווח</td></tr>';
  sumText = `שלום רב,\nלהלן סיכום ההזמנות ב${supName(s)}\nלתקופה ${dmy(f)}\u200F – ${dmy(t)}\u200F:\n\nסה״כ ${r.length} ארוחות\n\n` +
    days.map(d => `${dow(d)} ${dmy(d)}\u200F – ${by[d]} ארוחות`).join('\n') + (r.some(o => o.extra_reason) ? `\n\nמתוכן ${r.filter(o => o.extra_reason).length} פתקים נוספים באישור הקמ״ט` : '') + `\n\nבמקרה של אי־התאמה, נשמח שתעדכנו.\nתודה!`;
  sumCsv = 'תאריך\tארוחות\n' + days.map(d => dmy(d) + '\t' + by[d]).join('\n') + '\nסה״כ\t' + r.length;
  $('stext').textContent = sumText;
}
['ss', 'sfrom', 'sto'].forEach(id => $(id).addEventListener('input', renderSum));
async function cp(t, m) { try { await navigator.clipboard.writeText(t); toast(m); } catch (e) { toast('ההעתקה נחסמה – אפשר לסמן ולהעתיק ידנית'); } }
$('copy').onclick = () => cp(sumText, 'הסיכום הועתק');
$('csv').onclick = () => cp(sumCsv, 'הטבלה הועתקה – אפשר להדביק באקסל');

let people = [], counts = {};
async function renderUsers(refetch = true) {
  if (refetch) {
    const [p, c] = await Promise.all([
      sb.from('people').select('*').eq('active', true).order('full_name'),
      sb.rpc('people_month_counts', { p_from: monthStart() })
    ]);
    if (p.error) { toast(errText(p.error)); return; }
    people = p.data; counts = {}; (c.data || []).forEach(x => counts[x.person_id] = x.meals);
  }
  const q = $('uq').value.trim().toLowerCase();
  const r = people.filter(u => !q || u.full_name.toLowerCase().includes(q) || u.email.includes(q));
  const n = k => people.filter(u => u.role === k).length;
  $('ucount').textContent = people.length + ' מורשים · ' + n('חניך') + ' חניכים · ' + n('ספק') + ' ספקים · ' + n('מנהל') + ' מנהלים';
  const self = u => u.id === me.person_id;
  const roleCell = u => self(u) ? `<span class="pill rl">${esc(u.role)}</span><span class="by">אי אפשר לשנות לעצמך</span>`
    : `<select data-role="${u.id}" aria-label="תפקיד של ${esc(u.full_name)}">${roleOpts(roleVal(u))}</select>`;
  $('ulist').innerHTML = r.map(u => `<tr><td class="u-n">${esc(u.full_name)}</td><td class="u-e" dir="ltr">${esc(u.email)}</td><td class="u-r">${roleCell(u)}</td><td class="num u-c${!ORD(u) ? ' na' : ''}">${!ORD(u) ? '–' : counts[u.id] || 0}</td><td class="acts"><div>${ORD(u) ? `<button class="got" data-xg="${u.id}">פתק נוסף</button>` : ''}${self(u) ? '' : `<button class="rm" data-rm="${u.id}">הסרה</button>`}</div></td></tr>`).join('') ||
    `<tr><td colspan="5" class="empty">${people.length ? 'לא נמצאו מורשים' : 'הרשימה ריקה. אפשר להוסיף אנשים או לייבא מאקסל'}</td></tr>`;
}
$('uq').addEventListener('input', () => renderUsers(false));
function arHint() { const v = parseRole($('ar').value); $('ar-hint').textContent = ROLE_INFO[v.role]; }
$('ar').addEventListener('change', arHint);
$('ulist').addEventListener('change', async e => {
  const el = e.target.closest('[data-role]'); if (!el) return;
  const u = people.find(x => x.id === +el.dataset.role), v = parseRole(el.value);
  const { error } = await sb.from('people').update(v).eq('id', u.id);
  if (error) { toast(errText(error)); renderUsers(); return; }
  Object.assign(u, v); toast(u.full_name + ' הוגדר כ' + (v.role === 'ספק' ? 'ספק – ' + supName(v.supplier_id) : v.role)); renderUsers(false);
});
let xgPerson = null;
const closeX = () => { $('xveil').classList.remove('on'); xgPerson = null; };
$('xv-no').onclick = closeX;
$('xveil').onclick = e => { if (e.target.id === 'xveil') closeX(); };
$('xv-c').onclick = e => { const b = e.target.closest('button'); if (b) { $('xv-r').value = b.textContent; $('xv-r').focus(); } };
$('xv-yes').onclick = async () => {
  if (!xgPerson) return; const btn = $('xv-yes'); btn.disabled = true;
  try { await rpc('grant_extra', { p_person: xgPerson.id, p_reason: $('xv-r').value }); toast(xgPerson.full_name + ' קיבל פתק נוסף להיום'); closeX(); }
  catch (e) { toast(errText(e)); } finally { btn.disabled = false; }
};
async function renderExtras() {
  let x = []; try { x = await rpc('extras_today'); } catch (e) { return; }
  $('xlist').innerHTML = x.map(g => `<tr><td>${esc(g.full_name)}</td><td>${esc(g.reason)}</td><td>${esc(g.granted_by || '')}</td><td>${g.used ? '<span class="pill ok">נוצל</span>' : '<span class="pill wait">טרם נוצל</span>'}</td><td>${g.used ? '' : `<button class="rm" data-xr="${g.id}">ביטול</button>`}</td></tr>`).join('') || '<tr><td colspan="5" class="empty">לא ניתנו פתקים נוספים היום</td></tr>';
}
$('xlist').onclick = async e => {
  const b = e.target.closest('[data-xr]'); if (!b) return;
  try { await rpc('revoke_extra', { p_grant: +b.dataset.xr }); toast('הפתק הנוסף בוטל'); renderExtras(); } catch (err) { toast(errText(err)); }
};
$('ulist').onclick = async e => {
  const xg = e.target.closest('[data-xg]');
  if (xg) { xgPerson = people.find(x => x.id === +xg.dataset.xg); $('xv-t').textContent = 'פתק נוסף ל' + xgPerson.full_name; $('xv-r').value = ''; $('xveil').classList.add('on'); setTimeout(() => $('xv-r').focus(), 50); return; }
  const b = e.target.closest('[data-rm]'); if (!b) return;
  const u = people.find(x => x.id === +b.dataset.rm);
  const { error } = await sb.from('people').update({ active: false }).eq('id', u.id);
  if (error) { toast(errText(error)); return; }
  toast(u.full_name + ' הוסר – לא יוכל להתחבר'); renderUsers();
};
const normRole = r => { r = (r || '').trim(); return r.startsWith('ספק:') ? r : ['מנהל', 'חברה כלכלית'].includes(r) ? r : 'חניך'; };
async function upsertPeople(rows) {
  const clean = rows.map(r => ({ full_name: r.full_name.trim(), email: r.email.trim().toLowerCase(), ...parseRole(normRole(r.role)), active: true }))
    .filter(r => r.full_name && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(r.email));
  if (!clean.length) { toast('לא נמצאו שורות תקינות'); return 0; }
  const { error } = await sb.from('people').upsert(clean, { onConflict: 'email' });
  if (error) { toast(errText(error)); return 0; }
  return clean.length;
}
$('addf').addEventListener('submit', async e => {
  e.preventDefault();
  const n = await upsertPeople([{ full_name: $('an').value, email: $('am').value, role: $('ar').value }]);
  if (n) { toast($('an').value.trim() + ' נוסף לרשימה'); $('an').value = ''; $('am').value = ''; $('uq').value = ''; renderUsers(); }
});
$('imp-t').onclick = () => { $('imp').hidden = !$('imp').hidden; };
$('imp-go').onclick = async () => {
  const rows = $('imp-x').value.split('\n').map(l => l.split(/[,\t;]/)).filter(p => p.length >= 2).map(p => ({ full_name: p[0], email: p[1], role: p[2] }));
  const n = await upsertPeople(rows);
  if (n) { toast(n + ' נוספו לרשימה'); $('imp-x').value = ''; $('imp').hidden = true; $('uq').value = ''; renderUsers(); }
};

const KR = { today: renderToday, orders: () => renderOrders(true), summary: renderSum, users: () => renderUsers(true) };
function kgo(v) {
  kview = v;
  document.querySelectorAll('.tab').forEach(b => b.setAttribute('aria-selected', b.dataset.v === v));
  document.querySelectorAll('[data-view]').forEach(s => s.hidden = s.dataset.view !== v);
  if (!$('fs').options.length) { $('fs').innerHTML = supOpts(true); $('ss').innerHTML = supOpts(false); $('ar').innerHTML = roleOpts('חניך'); arHint(); }
  if (!$('fd').value) $('fd').value = today();
  if (!$('sfrom').value) { $('sfrom').value = monthStart(); $('sto').value = today(); }
  KR[v]();
}
document.querySelectorAll('.tab').forEach(b => b.onclick = () => kgo(b.dataset.v));

/* ================= ספק ================= */
async function renderS() {
  $('sdlabel').textContent = dow(today()) + ' · ' + dmy(today());
  let mine;
  try { mine = await rpc('orders_report', { p_from: monthStart(), p_to: today(), p_supplier: me.is_admin ? +$('s-pick').value : me.supplier_id }); } catch (e) { toast(errText(e)); return; }
  const t = mine.filter(o => o.meal_day === today()).sort((a, b) => a.created_at < b.created_at ? -1 : 1);
  const by = {}; mine.forEach(o => by[o.meal_day] = (by[o.meal_day] || 0) + 1);
  countUp($('s-today'), t.length); countUp($('s-month'), mine.length);
  $('s-got').innerHTML = t.filter(o => o.collected_at).length + `<small style="font-size:18px;color:var(--mut);font-weight:400"> מתוך ${t.length}</small>`;
  $('s-list').innerHTML = t.map(o => `<tr><td>${hm(o.created_at)}</td><td><b dir="ltr">#${o.id}</b> ${o.extra_reason ? `<span class="pill xt" title="${esc(o.extra_reason)}">פתק נוסף</span>` : ''}</td><td>${o.collector_name ? 'חבר' : 'בעצמו'}</td><td>${o.collected_at ? '<span class="pill ok">✓ נאסף ' + hm(o.collected_at) + '</span>' : `<button class="got" data-got="${o.id}">סימון נאסף</button>`}</td></tr>`).join('') || '<tr><td colspan="4" class="empty">עוד אין הזמנות היום</td></tr>';
  const n = +today().slice(8), mx = Math.max(1, ...Object.values(by)), sd = $('s-days');
  sd.classList.toggle('still', sd.dataset.drawn === '1'); sd.dataset.drawn = '1';
  sd.innerHTML = Array.from({ length: n }, (_, k) => {
    const iso = monthStart().slice(0, 8) + String(k + 1).padStart(2, '0'), v = by[iso] || 0;
    return `<div class="vb ${iso === today() ? 'now' : ''}" title="${dow(iso)} ${dmy(iso)}: ${v} ארוחות"><em>${v || ''}</em><i style="height:${Math.max(v ? 6 : 2, v / mx * 100)}%"></i><small>${k + 1}</small></div>`;
  }).join('');
}
/* ---------- איפוס כל ההזמנות ---------- */
const closeR = () => { $('rveil').classList.remove('on'); $('rv-p').value = ''; $('rv-yes').disabled = true; };
$('dz-open').onclick = async () => {
  $('rv-n').textContent = 'כל';
  $('rveil').classList.add('on'); setTimeout(() => $('rv-p').focus(), 50);
  try { const { count } = await sb.from('orders').select('id', { count: 'exact', head: true }); if (count != null) $('rv-n').textContent = count.toLocaleString('he-IL'); } catch (e) {}
};
$('rv-no').onclick = closeR;
$('rveil').onclick = e => { if (e.target.id === 'rveil') closeR(); };
$('rv-p').addEventListener('input', () => { $('rv-yes').disabled = !$('rv-p').value; });
$('rv-p').addEventListener('keydown', e => { if (e.key === 'Enter' && $('rv-p').value) $('rv-yes').click(); });
$('rv-yes').onclick = async () => {
  const btn = $('rv-yes'); btn.disabled = true;
  try { const n = await rpc('reset_all_orders', { p_password: $('rv-p').value }); closeR(); toast('נמחקו ' + n + ' הזמנות. המערכת אופסה'); renderOrders(true); }
  catch (e) { toast(errText(e)); $('rv-p').select(); btn.disabled = false; }
};
$('s-pick').addEventListener('change', () => { $('s-days').dataset.drawn = ''; renderS(); });
$('s-list').onclick = async e => {
  const b = e.target.closest('[data-got]'); if (!b) return;
  try { await rpc('mark_collected', { p_order: +b.dataset.got, p_collected: true }); renderS(); }
  catch (err) { toast(errText(err)); }
};

/* ---------- הפעלה ---------- */
// לא לקרוא ל-Supabase מתוך ה-callback עצמו (נעילה פנימית) – לכן setTimeout
sb.auth.onAuthStateChange((event) => { if (event === 'SIGNED_IN' && cur === 'boot') setTimeout(route, 0); });
route();

/* ---------- ממשק החברה הכלכלית ---------- */
let eRows = [];
const addDays = (s, n) => { const d = new Date(s + 'T12:00:00'); d.setDate(d.getDate() + n); return isoIL(d); };
function ePreset(p) {
  const t = today();
  const r = { today: [t, t], yday: [addDays(t, -1), addDays(t, -1)], week: [addDays(t, -6), t], month: [monthStart(), t] };
  if (p === 'prev') { const f = addDays(monthStart(), -1).slice(0, 8) + '01'; r.prev = [f, addDays(monthStart(), -1)]; }
  [$('e-from').value, $('e-to').value] = r[p];
  document.querySelectorAll('#e-pre [data-p]').forEach(b => b.setAttribute('aria-pressed', b.dataset.p === p));
  renderE();
}
$('e-pre').onclick = e => { const b = e.target.closest('[data-p]'); if (b) ePreset(b.dataset.p); };
['e-from', 'e-to'].forEach(id => $(id).addEventListener('change', () => { document.querySelectorAll('#e-pre [data-p]').forEach(b => b.setAttribute('aria-pressed', 'false')); renderE(); }));
$('e-sup').addEventListener('change', renderE);
$('e-q').addEventListener('input', () => eList());
const eSt = o => o.cancelled_at ? 'cx' : o.collected_at ? 'ok' : 'wait';
async function renderE() {
  let f = $('e-from').value, t = $('e-to').value; if (!f || !t) return;
  if (f > t) { [f, t] = [t, f]; $('e-from').value = f; $('e-to').value = t; }
  const s = $('e-sup').value;
  try { eRows = await rpc('orders_report', { p_from: f, p_to: t, p_supplier: s ? +s : null, p_cancelled: true }); } catch (e) { toast(errText(e)); return; }
  const live = eRows.filter(o => !o.cancelled_at);
  $('e-range').textContent = f === t ? `${dow(f)} ${dmy(f)}` : `${dmy(f)}‏ – ${dmy(t)}‏`;
  countUp($('e-k1'), live.length); countUp($('e-k2'), live.filter(o => o.collected_at).length);
  countUp($('e-k3'), live.filter(o => !o.collected_at).length); countUp($('e-k4'), eRows.length - live.length);
  // לפי ספק
  const sups = supSorted().filter(x => eRows.some(o => o.supplier_id === x.id));
  const cnt = (id, k) => eRows.filter(o => o.supplier_id === id && eSt(o) === k).length;
  const row = (n, a, b, c) => `<td class="num"><b>${a + b}</b></td><td class="num">${a}</td><td class="num">${b}</td><td class="num">${c}</td>`;
  $('e-sups').innerHTML = sups.map(x => `<tr><td>${esc(x.name)}</td>${row(x.name, cnt(x.id, 'ok'), cnt(x.id, 'wait'), cnt(x.id, 'cx'))}</tr>`).join('') +
    (sups.length > 1 ? `<tr class="tot"><td>סה״כ</td>${row('', live.filter(o => o.collected_at).length, live.filter(o => !o.collected_at).length, eRows.length - live.length)}</tr>` : '') ||
    '<tr><td colspan="5" class="empty">אין הזמנות בטווח הזה</td></tr>';
  // לפי יום
  const days = [...new Set(live.map(o => o.meal_day))].sort().reverse();
  const dsups = supSorted().filter(x => live.some(o => o.supplier_id === x.id));
  $('e-dhead').innerHTML = `<th>תאריך</th>${dsups.map(x => `<th class="num">${esc(x.name)}</th>`).join('')}<th class="num">סה״כ</th>`;
  $('e-days').innerHTML = days.map(d => { const r = live.filter(o => o.meal_day === d);
    return `<tr><td>${dow(d)} ${dmy(d)}</td>${dsups.map(x => `<td class="num">${r.filter(o => o.supplier_id === x.id).length || '·'}</td>`).join('')}<td class="num"><b>${r.length}</b></td></tr>`; }).join('') ||
    '<tr><td class="empty">אין ארוחות בטווח הזה</td></tr>';
  eList();
}
function eList() {
  const q = $('e-q').value.trim().toLowerCase();
  const r = eRows.filter(o => !q || String(o.id).includes(q.replace('#', '')) || (o.supplier || '').toLowerCase().includes(q));
  $('e-cnt').textContent = r.length + ' שורות';
  const st = o => o.cancelled_at ? '<span class="pill cx">בוטל</span>' : o.collected_at ? `<span class="pill ok">נאסף ${hm(o.collected_at)}</span>` : '<span class="pill wait">לא נאסף</span>';
  $('e-list').innerHTML = r.slice(0, 400).map(o => `<tr><td>${dmy(o.meal_day)}</td><td>${hm(o.created_at)}</td><td>${esc(o.supplier)}</td><td><b dir="ltr">#${o.id}</b>${o.extra_reason ? ' <span class="pill xt">פתק נוסף</span>' : ''}</td><td>${st(o)}</td></tr>`).join('') +
    (r.length > 400 ? `<tr><td colspan="5" class="empty">מוצגות 400 השורות הראשונות. הקובץ לאקסל כולל את כולן</td></tr>` : '') ||
    '<tr><td colspan="5" class="empty">אין הזמנות</td></tr>';
}
$('e-xl').onclick = () => {
  if (!eRows.length) { toast('אין נתונים לייצוא בטווח הזה'); return; }
  const q = v => '"' + String(v ?? '').replace(/"/g, '""') + '"';
  const lines = [['תאריך', 'שעת הזמנה', 'ספק', 'מס׳ פתק', 'פתק נוסף', 'סטטוס', 'שעת איסוף'].map(q).join(',')]
    .concat([...eRows].reverse().map(o => [dmy(o.meal_day), hm(o.created_at), o.supplier, o.id, o.extra_reason ? 'כן' : '',
      o.cancelled_at ? 'בוטל' : o.collected_at ? 'נאסף' : 'לא נאסף', o.collected_at ? hm(o.collected_at) : ''].map(q).join(',')));
  const blob = new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
  a.download = `הזמנות_${$('e-from').value}_${$('e-to').value}.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};
})();
