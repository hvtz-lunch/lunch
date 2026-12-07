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
const COLORS = ['#2E7D5B', '#1F4E79', '#3B6EA5', '#B4532A', '#7A4E2D', '#5B615A'];
function toast(t) { const e = $('toast'); e.textContent = t; e.classList.add('on'); clearTimeout(e._t); e._t = setTimeout(() => e.classList.remove('on'), 2200); }
function showErr(id, msg) { const e = $(id); e.textContent = msg; e.hidden = !msg; }
function errText(error) {
  const m = error?.message || String(error || '');
  if (/Invalid login credentials/i.test(m)) return 'שם משתמש או סיסמה שגויים';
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
  if (me.can_order) d.push({ k: 'cadet', t: 'הזמנת ארוחה', s: 'הזמנה והצגת פתק בקופה' });
  if (me.is_admin) d.push({ k: 'admin', t: 'ממשק קמ״ט', s: 'בקרה, הרשאות וסיכום לספקים' });
  if (me.supplier_id) d.push({ k: 'supplier', t: 'ממשק ספק – ' + (me.supplier_name || ''), s: 'ניטור ההזמנות אצל הספק' });
  return d;
}
function showPick() {
  sessionStorage.removeItem('door');
  $('pick-hello').textContent = 'שלום ' + (me.name || '').split(/\s+/)[0];
  $('pick-list').innerHTML = myDoors().map(d => `<button class="door" data-door="${d.k}"><b>${esc(d.t)}</b><span>${esc(d.s)}</span></button>`).join('');
  show('pick');
}
$('pick-list').onclick = e => { const b = e.target.closest('[data-door]'); if (b) enter(b.dataset.door); };
function enter(k) {
  sessionStorage.setItem('door', k);
  if (k === 'admin') { show('kam'); startLive(); kgo('today'); }
  else if (k === 'supplier') { $('sname').textContent = me.supplier_name || ''; show('supv'); startLive(); renderS(); }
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

let tickets = [], collectorOpts = null;
async function cadetHome() {
  try { tickets = await rpc('my_tickets'); } catch (e) { toast(errText(e)); return; }
  if (tickets.some(t => t.mine)) { if (cur !== 'cadet-tix') showTix(); else renderTix(); return; }
  const h = +new Intl.DateTimeFormat('en-GB', { hour: 'numeric', hour12: false, timeZone: TZ }).format(new Date());
  $('hello').textContent = (h < 12 ? 'בוקר טוב' : h < 17 ? 'צהריים טובים' : 'ערב טוב') + ', ' + (me.name || '').split(/\s+/)[0];
  $('slist').innerHTML = suppliers.filter(s => s.active).map((s, i) =>
    `<button class="sup" data-i="${s.id}"><span class="bdg" style="background:${COLORS[(s.id - 1) % COLORS.length]}">${esc(s.name[0])}</span><b>${esc(s.name)}</b><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#5B615A" stroke-width="2" aria-hidden="true"><path d="M15 6l-6 6 6 6"/></svg></button>`).join('');
  const p = tickets.filter(t => !t.mine).length;
  $('b-tix').hidden = !p;
  $('b-tix').textContent = 'יש לך ' + (p > 1 ? p + ' פתקים' : 'פתק') + ' לאיסוף עבור חבר';
  show('cadet-sel');
}
$('b-tix').onclick = () => showTix();
$('b-back-sel').onclick = () => cadetHome();

let pend = null;
$('slist').onclick = async e => {
  const b = e.target.closest('.sup'); if (!b) return;
  const s = suppliers.find(x => x.id === +b.dataset.i); pend = s.id;
  $('cv-t').textContent = 'להזמין מ' + s.name + '?';
  $('cv-b').textContent = s.name[0]; $('cv-b').style.background = COLORS[(s.id - 1) % COLORS.length];
  if (!collectorOpts) { try { collectorOpts = await rpc('collector_options'); } catch (_) { collectorOpts = []; } }
  $('cv-col').innerHTML = '<option value="">אני אוסף בעצמי</option>' + collectorOpts.map(p => `<option value="${p.id}">${esc(p.full_name)}</option>`).join('');
  $('cveil').classList.add('on'); setTimeout(() => $('cv-yes').focus(), 50);
};
const closeCv = () => { $('cveil').classList.remove('on'); pend = null; };
$('cv-no').onclick = closeCv;
$('cveil').onclick = e => { if (e.target.id === 'cveil') closeCv(); };
$('cv-yes').onclick = async () => {
  if (pend === null) return;
  const btn = $('cv-yes'); btn.disabled = true;
  const col = $('cv-col').value;
  try {
    await rpc('place_order', { p_supplier: pend, p_collector: col === '' ? null : +col });
    closeCv(); toast('ההזמנה נרשמה'); tickets = await rpc('my_tickets'); showTix();
  } catch (e) { toast(errText(e)); }
  finally { btn.disabled = false; }
};

const ck = '<svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="#1F6B45" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
function tHTML(t) {
  const extra = t.mine
    ? (t.collector_name ? `<div class="meta" style="grid-template-columns:1fr"><div><span>ייאסף על ידי</span><b>${esc(t.collector_name)}</b></div></div>` : '')
    : `<div class="meta" style="grid-template-columns:1fr"><div><span>נאסף על ידי</span><b>${esc(me.name)}</b></div></div>`;
  const got = !!t.collected_at;
  return `<div class="ticket ${got ? 'done' : ''}" data-o="${t.id}" role="button" tabindex="0" aria-label="פתק ${esc(t.supplier)} עבור ${esc(t.eater_name)}">
  <span class="tag">${t.mine ? 'הפתק שלך' : 'עבור ' + esc(t.eater_name)}</span>
  <div class="check">${ck}</div><div style="font-weight:800;font-size:25px">${got ? 'ההזמנה נאספה' : 'ההזמנה נרשמה'}</div>
  <div class="tsup">${esc(t.supplier)}</div>
  ${got ? `<div class="stamp">נאסף ✓ ${hm(t.collected_at)}</div>` : ''}<div class="perf"></div>
  <div class="meta"><div><span>שם</span><b>${esc(t.eater_name)}</b></div><div><span>תאריך ושעה</span><b>${dmy(today())} · ${hm(t.created_at)}</b></div></div>${extra}</div>`;
}
function showTix() { show('cadet-tix'); renderTix(true); }
async function renderTix(fresh) {
  if (!fresh) { try { tickets = await rpc('my_tickets'); } catch (e) { return; } }
  const t = $('tix'), k = Math.round(Math.abs(t.scrollLeft) / (t.clientWidth || 1));
  t.innerHTML = tickets.map(tHTML).join('');
  $('c-head').textContent = tickets.length > 1 ? 'הפתקים שלך (' + tickets.length + ')' : 'ההזמנה שלך';
  $('dots').innerHTML = tickets.length > 1 ? tickets.map(() => '<i></i>').join('') : '';
  $('b-back-sel').hidden = tickets.some(x => x.mine);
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
  try { await rpc('mark_collected', { p_order: gpend.id, p_collected: true }); closeG(); toast('סומן כנאסף'); renderTix(); }
  catch (e) { toast(errText(e)); }
};
document.addEventListener('keydown', e => { if (e.key === 'Escape') { closeCv(); closeG(); } });

/* ================= קמ"ט ================= */
let kview = 'today';
const supName = id => (suppliers.find(s => s.id === id) || {}).name || '';
async function renderToday() {
  $('dlabel').textContent = dow(today()) + ' · ' + dmy(today());
  try {
    const [month, ppl] = await Promise.all([
      rpc('orders_report', { p_from: monthStart(), p_to: today() }),
      sb.from('people').select('id', { count: 'exact', head: true }).eq('active', true).in('role', ['חניך', 'סגל'])
    ]);
    const t = month.filter(o => o.meal_day === today()), total = ppl.count || 0;
    $('k-ate').textContent = t.length; $('k-of').textContent = total ? '/ ' + total : '';
    $('k-m').style.width = total ? Math.min(100, t.length / total * 100) + '%' : '0';
    $('k-got').textContent = t.filter(o => o.collected_at).length + ' / ' + t.length;
    $('k-month').textContent = month.length.toLocaleString('he-IL');
    const c = suppliers.map(s => t.filter(o => o.supplier_id === s.id).length), mx = Math.max(1, ...c);
    $('bars').innerHTML = suppliers.map((s, i) => `<div class="bar"><b title="${esc(s.name)}">${esc(s.name)}</b><div class="track"><i style="width:${c[i] / mx * 100}%"></i></div><em>${c[i]}</em></div>`).join('');
    $('recent').innerHTML = t.slice(0, 10).map(o => `<tr><td>${hm(o.created_at)}</td><td>${esc(o.eater_name)}${o.collector_name ? `<span class="by">נאסף ע״י ${esc(o.collector_name)}</span>` : ''}</td><td>${esc(o.supplier)}</td></tr>`).join('') || '<tr><td colspan="3" class="empty">עוד אין הזמנות היום</td></tr>';
  } catch (e) { toast(errText(e)); }
}
const supOpts = all => (all ? '<option value="">כל הספקים</option>' : '') + suppliers.map(s => `<option value="${s.id}">${esc(s.name)}</option>`).join('');
let ordersCache = [];
async function renderOrders(refetch = true) {
  const d = $('fd').value || today();
  if (refetch) { try { ordersCache = await rpc('orders_report', { p_from: d, p_to: d }); } catch (e) { toast(errText(e)); return; } }
  const q = $('q').value.trim(), s = $('fs').value;
  const r = ordersCache.filter(o => (s === '' || o.supplier_id == s) && (!q || (o.eater_name + ' ' + (o.collector_name || '')).includes(q)));
  $('ocount').textContent = r.length + ' הזמנות';
  $('olist').innerHTML = r.map(o => `<tr><td>${dmy(o.meal_day)}</td><td>${hm(o.created_at)}</td><td>${esc(o.eater_name)}${o.collector_name ? `<span class="by">נאסף ע״י ${esc(o.collector_name)}</span>` : ''}</td><td>${esc(o.supplier)}</td><td>${o.collected_at ? '<span class="pill ok">נאסף ' + hm(o.collected_at) + '</span>' : '<span class="pill wait">טרם נאסף</span>'}</td></tr>`).join('') || '<tr><td colspan="5" class="empty">אין הזמנות בתאריך הזה</td></tr>';
}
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
  sumText = `שלום רב,\nלהלן סיכום הזמנות חניכי חבצלות ב${supName(s)}\nלתקופה ${dmy(f)}\u200F – ${dmy(t)}\u200F:\n\nסה״כ ${r.length} ארוחות\n\n` +
    days.map(d => `${dow(d)} ${dmy(d)}\u200F – ${by[d]} ארוחות`).join('\n') + `\n\nבמקרה של אי־התאמה, נשמח שתעדכנו.\nתודה!`;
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
  $('ucount').textContent = people.length + ' מורשים · ' + people.filter(u => u.role === 'סגל').length + ' סגל · ' +
    people.filter(u => u.is_admin).length + ' קמ״ט · ' + people.filter(u => u.supplier_id).length + ' ספקים';
  const self = u => u.id === me.person_id;
  const roleSel = u => `<select data-f="role" data-u="${u.id}" aria-label="תפקיד">${['חניך', 'סגל', 'אחר'].map(o => `<option ${o === u.role ? 'selected' : ''}>${o}</option>`).join('')}</select>`;
  const supSel = u => `<select data-f="supplier_id" data-u="${u.id}" aria-label="ספק"><option value="">—</option>${suppliers.map(x => `<option value="${x.id}" ${x.id === u.supplier_id ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}</select>`;
  $('ulist').innerHTML = r.map(u => `<tr><td>${esc(u.full_name)}</td><td dir="ltr" style="text-align:right">${esc(u.email)}</td><td>${roleSel(u)}</td><td><input type="checkbox" data-f="is_admin" data-u="${u.id}" ${u.is_admin ? 'checked' : ''} ${self(u) ? 'disabled title="אי אפשר להסיר את עצמך"' : ''} aria-label="קמ״ט"></td><td>${supSel(u)}</td><td class="num">${counts[u.id] || 0}</td><td>${self(u) ? '' : `<button class="rm" data-rm="${u.id}">הסרה</button>`}</td></tr>`).join('') ||
    `<tr><td colspan="7" class="empty">${people.length ? 'לא נמצאו מורשים' : 'הרשימה ריקה. אפשר להוסיף אנשים או לייבא מאקסל'}</td></tr>`;
}
$('uq').addEventListener('input', () => renderUsers(false));
$('ulist').addEventListener('change', async e => {
  const el = e.target.closest('[data-f]'); if (!el) return;
  const u = people.find(x => x.id === +el.dataset.u), f = el.dataset.f;
  const v = f === 'is_admin' ? el.checked : f === 'supplier_id' ? (el.value ? +el.value : null) : el.value;
  const { error } = await sb.from('people').update({ [f]: v }).eq('id', u.id);
  if (error) { toast(errText(error)); renderUsers(); return; }
  u[f] = v; toast('ההרשאות של ' + u.full_name + ' עודכנו'); renderUsers(false);
});
$('ulist').onclick = async e => {
  const b = e.target.closest('[data-rm]'); if (!b) return;
  const u = people.find(x => x.id === +b.dataset.rm);
  const { error } = await sb.from('people').update({ active: false }).eq('id', u.id);
  if (error) { toast(errText(error)); return; }
  toast(u.full_name + ' הוסר – לא יוכל להתחבר'); renderUsers();
};
const normRole = r => { r = (r || '').trim(); return r === 'סגל' || r === 'אחר' ? r : 'חניך'; };
async function upsertPeople(rows) {
  const clean = rows.map(r => ({ full_name: r.full_name.trim(), email: r.email.trim().toLowerCase(), role: normRole(r.role), active: true }))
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
  if (!$('fs').options.length) { $('fs').innerHTML = supOpts(true); $('ss').innerHTML = supOpts(false); }
  if (!$('fd').value) $('fd').value = today();
  if (!$('sfrom').value) { $('sfrom').value = monthStart(); $('sto').value = today(); }
  KR[v]();
}
document.querySelectorAll('.tab').forEach(b => b.onclick = () => kgo(b.dataset.v));

/* ================= ספק ================= */
async function renderS() {
  $('sdlabel').textContent = dow(today()) + ' · ' + dmy(today());
  let mine;
  try { mine = await rpc('orders_report', { p_from: monthStart(), p_to: today() }); } catch (e) { toast(errText(e)); return; }
  const t = mine.filter(o => o.meal_day === today()).sort((a, b) => a.created_at < b.created_at ? -1 : 1);
  const by = {}; mine.forEach(o => by[o.meal_day] = (by[o.meal_day] || 0) + 1);
  $('s-today').textContent = t.length; $('s-month').textContent = mine.length.toLocaleString('he-IL');
  $('s-got').textContent = t.filter(o => o.collected_at).length + ' / ' + t.length;
  $('s-list').innerHTML = t.map(o => `<tr><td>${hm(o.created_at)}</td><td>${esc(o.eater_name)}</td><td>${o.collector_name ? esc(o.collector_name) : 'בעצמו'}</td><td><button class="got ${o.collected_at ? 'on' : ''}" data-got="${o.id}" data-on="${o.collected_at ? 1 : 0}">${o.collected_at ? '✓ נאסף ' + hm(o.collected_at) : 'סימון נאסף'}</button></td></tr>`).join('') || '<tr><td colspan="4" class="empty">עוד אין הזמנות היום</td></tr>';
  $('s-days').innerHTML = Object.keys(by).sort().map(d => `<div class="day" style="${d === today() ? 'background:var(--sup);color:#fff' : ''}"><small style="${d === today() ? 'color:#F3E9E1' : ''}">${dow(d).replace('יום ', '')} ${+d.slice(8)}.${+d.slice(5, 7)}</small><b>${by[d]}</b></div>`).join('') || '<p class="mut">עוד אין הזמנות החודש</p>';
}
$('s-list').onclick = async e => {
  const b = e.target.closest('[data-got]'); if (!b) return;
  try { await rpc('mark_collected', { p_order: +b.dataset.got, p_collected: b.dataset.on !== '1' }); renderS(); }
  catch (err) { toast(errText(err)); }
};

/* ---------- הפעלה ---------- */
// לא לקרוא ל-Supabase מתוך ה-callback עצמו (נעילה פנימית) – לכן setTimeout
sb.auth.onAuthStateChange((event) => { if (event === 'SIGNED_IN' && cur === 'boot') setTimeout(route, 0); });
route();
})();
