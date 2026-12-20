/* The Good Club — a friends wellness app. Plain script, no build step. */
{
// ---------- tiny helpers ----------
const $ = s => document.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const pad = n => String(n).padStart(2, '0');
const dkey = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}`;
const parseD = k => { const [y,m,d] = k.split('-').map(Number); return new Date(y, m-1, d); };
const addDays = (k, n) => { const d = parseD(k); d.setDate(d.getDate()+n); return dkey(d); };
const weekStart = k => { const d = parseD(k); d.setDate(d.getDate()-d.getDay()); return dkey(d); };
const today = () => dkey();
const num = v => { const n = Number(v); return isFinite(n) ? n : 0; };
const fmt = n => Math.round(n).toLocaleString();
const blobUrl = id => window.Backend?.photoUrl(id) || '';
const uidGen = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const ls = { get(k, d) { try { const v = localStorage.getItem('glow:' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
             set(k, v) { try { localStorage.setItem('glow:' + k, JSON.stringify(v)); } catch {} } };
const ago = ms => { const s = (Date.now() - ms) / 1000; if (s < 60) return 'just now'; if (s < 3600) return Math.floor(s/60) + 'm ago'; if (s < 86400) return Math.floor(s/3600) + 'h ago'; const d = Math.floor(s/86400); return d === 1 ? 'yesterday' : d + 'd ago'; };
const niceDate = k => parseD(k).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });

// ---------- app constants ----------
const WTYPES = [
  ['run','Run'],['walk','Walk'],['lift','Lift'],['yoga','Yoga'],['class','Class'],['cycle','Cycle'],['dance','Dance'],['hiit','HIIT'],
  ['stretch','Stretch'],['recovery','Recovery'],['rest','Rest day'],['other','Other']];
const WNAME = Object.fromEntries(WTYPES);
const VERB = { run:'crushed a run', walk:'went for a walk', lift:'lifted heavy things', yoga:'flowed through yoga', class:'smashed a class', cycle:'went for a ride', dance:'danced it out', hiit:'survived HIIT', stretch:'stretched it out', recovery:'took a recovery day', rest:'took a well-earned rest day', other:'got moving' };
const CHILL = ['stretch','recovery','rest'];
const INTENS = [['1','Chill'],['2','Steady'],['3','Spicy']];
const SLOTS = [['breakfast','Breakfast'],['lunch','Lunch'],['dinner','Dinner'],['snack','Snack']];
const GOALS = ['Lose weight','Build strength','Run a 5K','Drink more water','Sleep better','Eat more veggies','Move every day','Feel more confident','Stretch more','Train for a race'];
const REACTS = ['❤️','🔥','💪','👏','😍'];
const MOODS = ['Rough','Meh','Okay','Good','Great'];
const LEVELS = [[0,'Couch Starter'],[100,'Warm-Up Regular'],[250,'Sunday Walker'],[500,'Matcha Mover'],[900,'Club Regular'],[1500,'Club Captain'],[2500,'Beast Mode']];
const PROMPTS = ['Show your post-workout face','Most colorful meal of the day','Your workout shoes','Where you moved today','Your water bottle','A snack you are proud of','Sunset or sunrise from your walk','Your favorite stretch','Today\'s outfit of the day (gym edition)','Your breakfast plate','A healthy swap you made','Your rest-day vibe','A green thing you ate','Mid-workout mirror selfie','Your workout playlist screen','Something that made you smile today','Meal prep flat lay','Your cozy recovery setup','The view from your walk','Your favorite fruit right now','A new recipe you tried','Your sweatiest selfie','A step-count screenshot','The best part of your day','Post-yoga calm','A treat with zero guilt','Your gym bag essentials','Hydration station','Something you are grateful for','Your strongest pose'];
const DEF_REWARDS = [{t:'Loser buys smoothies',cost:150},{t:'Winner picks the movie',cost:250},{t:'Skip one group run',cost:400}];

// ---------- state ----------
const S = {
  tab: 'today', squad: 'friends', feed: 'all', scope: null, board: 'week', steps: 'today', me: null, ready: false, loaded: {}, stale: false,
  profiles: {}, posts: [], mine: [], favs: [], days: {}, weeks: {}, pokes: [], events: [], recipes: [], playlists: [], challenges: [], settings: {},
  canWrite: true, isOwner: false, draft: null,
};
let db = null, user = null, assets = null, sample = null;
const following = () => { const f = me()?.follows || {}; return new Set([S.me, ...Object.keys(f).filter(k => f[k])]); };
const scope = () => S.scope || (following().size > 1 ? 'following' : 'everyone');
const inScope = id => scope() === 'everyone' || following().has(id);
const followers = id => Object.entries(S.profiles).filter(([k, p]) => k !== id && p.follows?.[id]).length;
const scopeSeg = () => `<div class="seg" style="padding-top:10px">${[['following', 'Following'], ['everyone', 'Everyone']].map(([v, l]) => `<button data-act="scope" data-v="${v}" class="${scope() === v ? 'on' : ''}">${l}</button>`).join('')}</div>`;
const followBtn = id => id === S.me ? '' : `<button class="btn sm ${following().has(id) ? 'ghost' : ''}" data-act="follow" data-id="${esc(id)}">${following().has(id) ? 'Following' : 'Follow'}</button>`;
const me = () => S.profiles[S.me] || null;
const nameOf = id => S.profiles[id]?.name || 'A friend';
const bp = () => !!me()?.bp;

// ---------- data derivations ----------
const pub = id => S.posts.filter(p => p.u === id);
const allPosts = id => id === S.me ? [...pub(id), ...S.mine.filter(p => p.k && p.k !== 'favs')] : pub(id);
const dayOf = (id, k) => S.days[`${id}_${k.slice(0,7)}`]?.d?.[k.slice(8)] || {};
const inRange = (k, a, b) => k >= a && k <= b;

function postPts(p) {
  if (p.k === 'workout') return CHILL.includes(p.ty) ? 6 : 10 + (num(p.dur) >= 30 ? 5 : 0) + (p.pr ? 10 : 0);
  if (p.k === 'meal') return 3 + (p.healthy ? 5 : 0);
  if (p.k === 'snap') return 4;
  if (p.k === 'progress') return 5;
  return 0;
}
function dayPts(d) { return Math.min(num(d.w), 8) + (num(d.s) >= 7 ? 5 : 0) + (d.ci ? 2 : 0); }
function points(id, a, b, withPrivate) {
  let p = 0;
  for (const x of (withPrivate ? allPosts(id) : pub(id))) if (inRange(x.d, a, b)) p += postPts(x);
  for (const [key, doc] of Object.entries(S.days)) {
    if (doc.u !== id) continue;
    for (const [dd, d] of Object.entries(doc.d || {})) { const k = doc.m + '-' + dd; if (inRange(k, a, b)) p += dayPts(d); }
  }
  for (const w of Object.values(S.weeks)) if (w.u === id && inRange(w.w, a, b)) p += (w.goals || []).filter(g => g.done).length * 5;
  return p;
}
const lifetime = id => points(id, '0000', '9999', id === S.me);
function level(pts) { let i = 0; LEVELS.forEach(([min], j) => { if (pts >= min) i = j; }); const [min, title] = LEVELS[i]; const next = LEVELS[i+1]; return { i, title, min, next: next ? next[0] : null, nextTitle: next?.[1], pct: next ? Math.min(100, (pts - min) / (next[0] - min) * 100) : 100 }; }
function activeDays(id, withPrivate = id === S.me) { return new Set((withPrivate ? allPosts(id) : pub(id)).filter(p => p.k === 'workout').map(p => p.d)); }
function streak(id) {
  const act = activeDays(id); const used = {}; let k = today(), n = 0;
  if (!act.has(k)) k = addDays(k, -1);
  for (let i = 0; i < 2000; i++) {
    if (act.has(k)) n++;
    else { const w = weekStart(k); if (n > 0 && !used[w] && act.has(addDays(k, -1))) used[w] = true; else break; }
    k = addDays(k, -1);
  }
  return { n, freezeLeft: !used[weekStart(today())] };
}
function longestStreak(id, a = '0000', b = '9999') {
  const ks = [...activeDays(id, false)].filter(k => inRange(k, a, b)).sort(); let best = 0, run = 0, prev = null;
  for (const k of ks) { run = prev && addDays(prev, 1) === k ? run + 1 : 1; best = Math.max(best, run); prev = k; }
  return best;
}
function badgeCtx(id) {
  const ps = allPosts(id), wo = ps.filter(p => p.k === 'workout'), meals = ps.filter(p => p.k === 'meal');
  let maxWater = 0; for (const doc of Object.values(S.days)) if (doc.u === id) for (const d of Object.values(doc.d || {})) maxWater = Math.max(maxWater, num(d.w));
  let given = 0; for (const p of S.posts) { for (const c of Object.values(p.c || {})) if (c && c.u === id) given++; if (p.r?.[id]) given++; }
  return { wo: wo.length, meals: meals.length, healthy: meals.filter(m => m.healthy).length, pr: wo.filter(w => w.pr).length, best: Math.max(longestStreak(id), streak(id).n),
    water: maxWater, early: wo.filter(w => new Date(w.at).getHours() < 8).length, given, snaps: ps.filter(p => p.k === 'snap').length,
    ch: S.challenges.filter(c => c.members?.[id]).length, recipes: S.recipes.filter(r => r.u === id).length, rest: wo.filter(w => CHILL.includes(w.ty)).length,
    pts: lifetime(id) };
}
const BADGES = [
  ['first','First workout','star', c => c.wo >= 1],
  ['s7','7-day streak','flame', c => c.best >= 7],
  ['s30','30-day streak','flame', c => c.best >= 30],
  ['h10','10 healthy meals','heart', c => c.healthy >= 10],
  ['w25','25 workouts','star', c => c.wo >= 25],
  ['w100','100 workouts','crown', c => c.wo >= 100],
  ['pr','First personal record','trophy', c => c.pr >= 1],
  ['water','Hydration hero','drop', c => c.water >= 8],
  ['early','Early bird','sun', c => c.early >= 5],
  ['hype','Biggest cheerleader','heart', c => c.given >= 25],
  ['snap','Prompt pro','camera', c => c.snaps >= 5],
  ['chal','Challenger','trophy', c => c.ch >= 1],
  ['chef','Recipe sharer','heart', c => c.recipes >= 1],
  ['rest','Rest is training','moon', c => c.rest >= 5],
  ['beast','Beast Mode','crown', c => c.pts >= 2500],
];
const ICON = {
  star: '<path d="M20 4l4.7 10 10.8 1.2-8 7.4 2.3 10.7L20 27.8l-9.8 5.5 2.3-10.7-8-7.4L15.3 14z"/>',
  flame: '<path d="M20 4c2 6 9 9 9 18a9 9 0 0 1-18 0c0-5 3-7 4-10 1 3 3 4 3 4 0-5 1-8 2-12z"/>',
  heart: '<path d="M20 34S6 25.5 6 15.5A7.5 7.5 0 0 1 20 11a7.5 7.5 0 0 1 14 4.5C34 25.5 20 34 20 34z"/>',
  trophy: '<path d="M12 6h16v8a8 8 0 0 1-16 0zM12 9H6c0 5 3 7 6 7M28 9h6c0 5-3 7-6 7M20 22v6M14 34h12l-2-6h-8z"/>',
  drop: '<path d="M20 4s11 12 11 20a11 11 0 0 1-22 0C9 16 20 4 20 4z"/>',
  sun: '<circle cx="20" cy="20" r="7"/><path d="M20 4v5M20 31v5M4 20h5M31 20h5M8.7 8.7l3.5 3.5M27.8 27.8l3.5 3.5M8.7 31.3l3.5-3.5M27.8 12.2l3.5-3.5"/>',
  camera: '<path d="M6 13h6l3-4h10l3 4h6v18H6z"/><circle cx="20" cy="21" r="5.5"/>',
  crown: '<path d="M6 30l-1-17 8 7 7-11 7 11 8-7-1 17z"/>',
  moon: '<path d="M27 6a14 14 0 1 0 7 22A12 12 0 0 1 27 6z"/>',
};
const badgeSvg = n => `<svg viewBox="0 0 40 40" fill="var(--primary)" stroke="#302B26" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round">${ICON[n]}</svg>`;
const earned = id => { const c = badgeCtx(id); return BADGES.filter(b => b[3](c)).map(b => b[0]); };

function pairsThisWeek() {
  const ids = Object.keys(S.profiles).sort(); const wk = weekStart(today());
  let h = 2166136261; for (const ch of wk) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  const rnd = () => { h = Math.imul(h ^ (h >>> 15), 2246822507) ^ Math.imul(h ^ (h >>> 13), 3266489909); return ((h ^= h >>> 16) >>> 0) / 4294967296; };
  for (let i = ids.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [ids[i], ids[j]] = [ids[j], ids[i]]; }
  const groups = []; for (let i = 0; i < ids.length; i += 2) groups.push(ids.slice(i, i + 2));
  if (groups.length > 1 && groups.at(-1).length === 1) groups.at(-2).push(groups.pop()[0]);
  return groups;
}
const partnersOf = id => (pairsThisWeek().find(g => g.includes(id)) || []).filter(x => x !== id);
const loggedToday = id => allPosts(id).some(p => p.d === today()) || !!dayOf(id, today()).ci;

function typicalHour(id) {
  const from = addDays(today(), -30); const hrs = allPosts(id).filter(p => p.k === 'workout' && p.d >= from && !CHILL.includes(p.ty)).map(p => new Date(p.at).getHours()).sort((a, b) => a - b);
  return hrs.length >= 3 ? hrs[Math.floor(hrs.length / 2)] : null;
}
function chProgress(ch, id) {
  const end = addDays(ch.start, num(ch.days) - 1), to = today() < end ? today() : end, a = ch.start;
  const wo = pub(id).filter(p => p.k === 'workout' && inRange(p.d, a, to));
  let v = 0, goal = num(ch.target) || 1;
  if (ch.kind === 'steps') { goal = num(ch.days); for (let k = a; k <= to; k = addDays(k, 1)) if (num(dayOf(id, k).st) >= num(ch.target)) v++; }
  else if (ch.kind === 'workouts') v = wo.filter(w => !CHILL.includes(w.ty)).length;
  else if (ch.kind === 'minutes') v = wo.reduce((s, w) => s + num(w.dur), 0);
  else if (ch.kind === 'miles') v = wo.reduce((s, w) => s + num(w.dist), 0);
  else { goal = num(ch.days); v = Object.keys(ch.checks?.[id] || {}).filter(k => inRange(k, a, to) && ch.checks[id][k]).length; }
  return { v, goal, pct: Math.min(100, v / goal * 100) };
}
const CHKINDS = { steps: ['Steps every day', 'steps a day'], workouts: ['Workout count', 'workouts'], minutes: ['Active minutes', 'minutes'], miles: ['Miles together', 'miles'], checkoff: ['Daily check-off', 'days'] };

// ---------- db plumbing ----------
const chains = {};
function queue(path, fn) { const p = (chains[path] || Promise.resolve()).then(fn); chains[path] = p.catch(() => {}); return p; }
function fail(e) { console.error(e); const c = e?.code; toast(c === 'quota_exceeded' ? 'The club storage is full. Ask the owner to clear old photos.' : c === 'invalid_argument' ? 'You don\'t have permission to change that.' : 'That didn\'t save. Check your connection and try again.'); }
async function save(path, data) { try { await queue(path, () => db.doc(path).set(data)); return true; } catch (e) { fail(e); return false; } }
async function patch(path, data) { try { await queue(path, () => db.doc(path).update(data)); return true; } catch (e) { fail(e); return false; } }
async function remove(path) { try { await queue(path, () => db.doc(path).delete()); return true; } catch (e) { fail(e); return false; } }
async function saveDay(k, vals) {
  const id = `${S.me}_${k.slice(0,7)}`, path = 'days/' + id, dd = k.slice(8);
  const local = S.days[id] || { u: S.me, m: k.slice(0,7), d: {} };
  S.days[id] = { ...local, d: { ...local.d, [dd]: { ...(local.d?.[dd] || {}), ...vals } } };
  try {
    await queue(path, async () => { const s = await db.doc(path).get(); if (s.exists) await db.doc(path).update({ d: { [dd]: vals } }); else await db.doc(path).set({ u: S.me, m: k.slice(0,7), d: { [dd]: vals } }); });
    return true;
  } catch (e) { fail(e); return false; }
}
async function shrink(file, max) {
  try {
    const bmp = await createImageBitmap(file); const sc = Math.min(1, max / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas'); c.width = Math.round(bmp.width * sc); c.height = Math.round(bmp.height * sc);
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    return await new Promise(r => c.toBlob(b => r(b || file), 'image/jpeg', 0.82));
  } catch { return file; }
}
async function upload(blob) {
  if (!assets) { toast('Photo uploads are not available right now.'); return null; }
  try { const r = await assets.upload(blob); return r.id; }
  catch (e) { toast(e?.message || 'The photo didn\'t upload. Try again.'); return null; }
}

// ---------- UI primitives ----------
function toast(msg, ms = 3200) { const t = document.createElement('div'); t.className = 'toast'; t.textContent = msg; $('#toasts').append(t); setTimeout(() => t.remove(), ms); }
function avatar(id, cls = '') {
  const p = S.profiles[id] || {}; const url = blobUrl(p.photo); const ini = esc((p.name || '?').trim().slice(0, 1).toUpperCase());
  return `<button class="av ${cls}" data-act="friend" data-id="${esc(id)}" aria-label="${esc(p.name || 'Friend')}'s profile">${url ? `<img src="${url}" alt="" loading="lazy">` : ini}</button>`;
}
function bar(pct, cls = '') { return `<div class="bar ${cls}"><i style="width:${Math.max(0, Math.min(100, pct)).toFixed(1)}%"></i></div>`; }
function ring(pct, label, color = 'var(--primary)') {
  const r = 40, c = 2 * Math.PI * r, p = Math.max(0, Math.min(100, pct));
  return `<div class="ring"><svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="${r}" fill="none" stroke="var(--line)" stroke-width="12"/><circle cx="50" cy="50" r="${r}" fill="none" stroke="${color}" stroke-width="12" stroke-linecap="round" stroke-dasharray="${(c*p/100).toFixed(1)} ${c.toFixed(1)}" transform="rotate(-90 50 50)"/></svg><b>${esc(label)}</b></div>`;
}
const chips = (name, opts, val, multi) => `<div class="chips" data-chips="${name}"${multi ? ' data-multi="1"' : ''}>${opts.map(([v, l]) => `<button type="button" class="chip${(multi ? (val || []).includes(v) : String(val) === String(v)) ? ' on' : ''}" data-v="${esc(v)}">${esc(l)}</button>`).join('')}</div>`;
const chipVal = (root, name) => { const el = root.querySelector(`[data-chips="${name}"]`); if (!el) return null; const on = [...el.querySelectorAll('.chip.on')].map(b => b.dataset.v); return el.dataset.multi ? on : on[0] ?? null; };

// confetti
function confetti() {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const cv = $('#confetti'), ctx = cv.getContext('2d'); cv.width = innerWidth; cv.height = innerHeight;
  const cols = ['#354B38', '#B9C7A5', '#F2E4A5', '#F5F3EB', '#302B26', '#DCE3D0'];
  const bits = Array.from({ length: 160 }, () => ({ x: innerWidth / 2 + (Math.random() - .5) * 80, y: innerHeight * .55, vx: (Math.random() - .5) * 16, vy: -Math.random() * 18 - 6, r: Math.random() * 6 + 4, c: cols[Math.floor(Math.random() * cols.length)], a: Math.random() * 6, s: Math.random() < .3 }));
  let f = 0;
  const tick = () => {
    ctx.clearRect(0, 0, cv.width, cv.height);
    for (const b of bits) { b.vy += .45; b.vx *= .99; b.x += b.vx; b.y += b.vy; b.a += .2; ctx.save(); ctx.translate(b.x, b.y); ctx.rotate(b.a); ctx.fillStyle = b.c;
      if (b.s) { ctx.beginPath(); ctx.moveTo(0, b.r * .3); ctx.bezierCurveTo(-b.r, -b.r * .6, -b.r * .3, -b.r * 1.2, 0, -b.r * .4); ctx.bezierCurveTo(b.r * .3, -b.r * 1.2, b.r, -b.r * .6, 0, b.r * .3); ctx.fill(); }
      else ctx.fillRect(-b.r / 2, -b.r / 4, b.r, b.r / 2); ctx.restore(); }
    if (++f < 150) requestAnimationFrame(tick); else ctx.clearRect(0, 0, cv.width, cv.height);
  };
  tick();
}

// ---------- sheet ----------
let sheetOnClose = null;
function openSheet(html, onClose) {
  $('#sheet').innerHTML = `<div class="grab"></div><button class="close" data-act="closeSheet" aria-label="Close">×</button>${html}`;
  $('#sheetWrap').hidden = false; document.body.style.overflow = 'hidden'; sheetOnClose = onClose || null; $('#sheet').scrollTop = 0;
}
function closeSheet() { $('#sheetWrap').hidden = true; document.body.style.overflow = ''; $('#sheet').innerHTML = ''; const f = sheetOnClose; sheetOnClose = null; f && f(); S.draft = null; renderSoon(); }

// ---------- render ----------
let pending = false;
function render() {
  const a = document.activeElement;
  if (a && $('#view').contains(a) && /INPUT|TEXTAREA|SELECT/.test(a.tagName)) { pending = true; return; }
  pending = false;
  document.querySelectorAll('#tabs [data-tab]').forEach(b => b.classList.toggle('on', b.dataset.tab === S.tab));
  if (!S.ready) return;
  if (!S.me) { $('#view').innerHTML = `<div class="card pop" style="margin-top:24px"><h3>Almost there</h3><p>The Good Club isn't connected to its database yet. Fill in config.js (see the README).</p></div>`; return; }
  if (!me()) { if (S.loaded.profiles) renderOnboard(); else if (S.stale) $('#view').innerHTML = `<div class="card pop" style="margin-top:24px"><h3>Can't reach the club yet</h3><p>Check your connection. The Good Club will load as soon as it can.</p></div>`; return; }
  const v = { today: viewToday, feed: viewFeed, squad: viewSquad, me: viewMe }[S.tab]();
  $('#view').innerHTML = (S.stale ? `<p class="note">Having trouble reaching the club. What you see may be out of date.</p>` : '') + v;
}
let rs = 0; function renderSoon() { cancelAnimationFrame(rs); rs = requestAnimationFrame(render); }
document.addEventListener('focusout', () => setTimeout(() => { if (pending) render(); }, 50));

function renderOnboard() {
  if ($('#onboard')) return;
  const p = { name: S.suggestName || '', bio: '', goals: [] };
  $('#view').innerHTML = `<div class="hero"><svg class="blob" viewBox="0 0 200 200" aria-hidden="true"><path fill="var(--butter)" d="M45 30c30-25 90-25 120 5s30 90 0 120-95 35-125 5S15 55 45 30z"/><path d="M100 50l9 25 26 3-20 17 6 26-21-14-21 14 6-26-20-17 26-3z" fill="var(--accent)"/></svg>
    <h1>Welcome to<br>the club!</h1><p class="sub">Make your profile so your friends know it's you.</p></div>
    <form id="onboard" class="card">${profileFields(p)}<button class="btn wide" style="margin-top:18px">Join the club</button></form><p class="note" style="text-align:center;margin-top:14px"><button type="button" class="btn ghost sm" data-act="signOut">Use a different account</button></p>`;
}
function profileFields(p) {
  const t = p.targets || {};
  return `<div class="row"><label class="photoPick av lg" style="border-radius:50%;min-height:0" aria-label="Profile photo">${p.photo ? `<img src="${blobUrl(p.photo)}" alt="">` : '<span>Add photo</span>'}<input type="file" accept="image/*" id="pfPhoto"></label>
    <div class="grow" style="flex:1"><label class="f" for="pfName">Display name</label><input type="text" id="pfName" maxlength="30" required value="${esc(p.name)}" placeholder="What friends call you"></div></div>
    <label class="f" for="pfBio">Short bio</label><input type="text" id="pfBio" maxlength="120" value="${esc(p.bio)}" placeholder="Pilates girlie, iced coffee lover">
    <label class="f">My goals</label>${chips('goals', GOALS.map(g => [g, g]), p.goals, true)}
    <label class="f">Daily targets (optional)</label>
    <div class="grid2"><div><label class="muted" for="pfCal">Calories</label><input type="number" id="pfCal" inputmode="numeric" value="${esc(t.cal || '')}" placeholder="2000"></div>
    <div><label class="muted" for="pfSteps">Steps</label><input type="number" id="pfSteps" inputmode="numeric" value="${esc(t.steps || '')}" placeholder="10000"></div>
    <div><label class="muted" for="pfWater">Water (glasses)</label><input type="number" id="pfWater" inputmode="numeric" value="${esc(t.water || '')}" placeholder="8"></div></div>
    <label class="toggle">Body-positive mode: hide calories, focus on habits and how I feel<input type="checkbox" id="pfBp"${p.bp ? ' checked' : ''}></label>`;
}
async function readProfileForm(root, base) {
  const name = root.querySelector('#pfName').value.trim(); if (!name) { toast('Add a display name first.'); return null; }
  const p = { ...base, name, bio: root.querySelector('#pfBio').value.trim(), goals: chipVal(root, 'goals') || [],
    targets: { cal: num(root.querySelector('#pfCal').value) || null, steps: num(root.querySelector('#pfSteps').value) || null, water: num(root.querySelector('#pfWater').value) || null },
    bp: root.querySelector('#pfBp').checked };
  const f = root.querySelector('#pfPhoto').files[0];
  if (f) { toast('Uploading your photo…'); const id = await upload(await shrink(f, 400)); if (id) p.photo = id; }
  return p;
}

// ---------- TODAY ----------
function viewToday() {
  const p = me(), k = today(), st = streak(S.me), lt = lifetime(S.me), lv = level(lt);
  const hour = new Date().getHours(), hi = hour < 12 ? 'Good morning' : hour < 17 ? 'Hi' : 'Good evening';
  const mine = allPosts(S.me).filter(x => x.d === k), wos = mine.filter(x => x.k === 'workout'), meals = mine.filter(x => x.k === 'meal');
  const day = dayOf(S.me, k), t = p.targets || {}, wT = num(t.water) || 8, steps = stepsOn(S.me, k), sT = num(t.steps) || 10000;
  const done = [wos.length > 0, meals.length > 0, steps > 0, !!day.ci].filter(Boolean).length;
  // 1. Your day at a glance
  let h = `<div class="hero"><h1>${hi}, ${esc(p.name.split(' ')[0])}</h1><p class="sub">${done === 4 ? 'You did everything today. Amazing!' : `${done} of 4 things done today`}</p>
    <div class="stats"><div class="stat"><b>${st.n}</b><span>day streak</span></div><div class="stat"><b>${steps >= 1000 ? (steps / 1000).toFixed(1) + 'k' : fmt(steps)}</b><span>steps</span></div><div class="stat"><b>${fmt(lt)}</b><span>points</span></div></div>
    <div class="lvl"><div class="row sp"><span>Level: ${esc(lv.title)}</span><span>${lv.next ? `${fmt(lv.next - lt)} pts to go` : 'Top level!'}</span></div>${bar(lv.pct)}</div></div>`;
  // pokes only (the important alert)
  for (const pk of S.pokes.filter(x => !x.seen)) h += `<div class="card pop row sp"><b>${esc(nameOf(pk.from))} says get moving!</b><button class="btn sm" data-act="pokeSeen" data-id="${esc(pk.id)}">On it</button></div>`;
  // 2. Today's checklist: one row per thing, one button each
  const row = (ok, title, sub, act, kind, label) => `<div class="li todo${ok ? ' ok' : ''}"><span class="tick" aria-hidden="true">${ok ? '✓' : ''}</span><div class="grow"><b>${title}</b><p class="muted">${sub}</p></div><button class="btn sm${ok ? ' ghost' : ''}" data-act="${act}"${kind ? ` data-kind="${kind}"` : ''}>${label}</button></div>`;
  h += `<h2>Today</h2><div class="card">`
    + row(wos.length, 'Move your body', wos.length ? wos.map(w => esc(WNAME[w.ty] || 'Workout') + (w.dur ? ` ${esc(w.dur)} min` : '')).join(', ') : 'Any workout, walk, stretch or rest day', 'log', 'workout', wos.length ? 'Add' : 'Log it')
    + row(meals.length, 'Log your food', meals.length ? `${meals.length} logged${bp() ? '' : ` · ${fmt(meals.reduce((s, m) => s + num(m.cal), 0))} cal`}` : 'Snap a photo of a meal or snack', 'log', 'meal', meals.length ? 'Add' : 'Log it')
    + row(steps > 0, 'Add your steps', steps ? `${fmt(steps)} of ${fmt(sT)}` : 'Copy them from your phone or watch', 'log', 'steps', steps ? 'Update' : 'Add')
    + row(!!day.ci, 'Check in', day.ci ? `Slept ${day.s} hrs · feeling ${MOODS[(day.mo || 3) - 1].toLowerCase()}` : 'How you slept and how you feel', 'checkinSheet', '', day.ci ? 'Edit' : 'Check in')
    + `</div>`;
  // 3. Water
  h += `<div class="card"><div class="row sp"><h3 style="margin:0">Water</h3><span class="muted">${num(day.w)} of ${wT} glasses</span></div><p class="muted">Tap a glass each time you drink one.</p><div class="water">${Array.from({ length: Math.max(wT, num(day.w)) }, (_, i) => `<button data-act="water" data-n="${i + 1}" class="${i < num(day.w) ? 'on' : ''}" aria-label="${i + 1} glasses"></button>`).join('')}</div></div>`;
  // 4. Friends
  const parts = partnersOf(S.me);
  if (parts.length) h += `<div class="card lil"><h3>Your buddy this week</h3>${parts.map(id => `<div class="li">${avatar(id)}<div class="grow"><b>${esc(nameOf(id))}</b><p class="muted">${loggedToday(id) ? 'Already active today' : 'Not active yet today'}</p></div>${loggedToday(id) ? '' : `<button class="btn sm alt" data-act="poke" data-id="${esc(id)}">Nudge</button>`}</div>`).join('')}</div>`;
  // 5. Weekly goals (small)
  const wkey = `${S.me}_${weekStart(k)}`, wg = S.weeks[wkey];
  h += `<div class="card"><h3>This week's goals</h3>`;
  h += wg?.goals?.length ? wg.goals.map((g, i) => `<label class="goal${g.done ? ' done' : ''}"><input type="checkbox" data-act="goal" data-i="${i}"${g.done ? ' checked' : ''}><span>${esc(g.t)}</span></label>`).join('') : `<p class="muted">Pick up to 3 small goals for the week.</p><button class="btn sm alt" style="margin-top:10px" data-act="goalsSheet">Set goals</button>`;
  h += `</div>`;
  // 6. Photo prompt (one line)
  const pr = PROMPTS[Math.floor(parseD(k).getTime() / 864e5) % PROMPTS.length];
  h += `<div class="card pop row sp"><div><p class="muted">Photo of the day</p><b>${esc(pr)}</b></div><button class="btn sm" data-act="log" data-kind="snap">Post</button></div>`;
  return h;
}
function checkinSheet() {
  const day = dayOf(S.me, today());
  openSheet(`<h2>Check in</h2><p class="muted">Takes 10 seconds. Over time you'll see how sleep and mood connect.</p>
    <label class="f" for="ciSleep">Hours of sleep: <span id="ciSleepV">${day.s ?? 7}</span></label><input type="range" id="ciSleep" min="0" max="12" step="0.5" value="${day.s ?? 7}">
    <label class="f" for="ciMood">Mood: <span id="ciMoodV">${MOODS[(day.mo ?? 3) - 1]}</span></label><input type="range" id="ciMood" min="1" max="5" value="${day.mo ?? 3}">
    <label class="f" for="ciEnergy">Energy: <span id="ciEnergyV">${MOODS[(day.e ?? 3) - 1]}</span></label><input type="range" id="ciEnergy" min="1" max="5" value="${day.e ?? 3}">
    <div class="card lil">${patterns() || '<p class="muted">Your last 7 days will show here after a few check-ins.</p>'}</div>
    <div class="actions"><button type="button" class="btn ghost" data-act="closeSheet">Cancel</button><button class="btn" data-act="checkin">Save</button></div>`);
}
function goalsSheet() {
  openSheet(`<h2>This week's goals</h2><p class="muted">Small and doable works best. Each one you finish is 5 points.</p>${[0, 1, 2].map(i => `<input type="text" id="wg${i}" maxlength="80" style="margin-top:10px" placeholder="${['Drink 8 glasses three days', 'Walk after dinner twice', 'Try one new recipe'][i]}">`).join('')}
    <div class="actions"><button type="button" class="btn ghost" data-act="closeSheet">Cancel</button><button class="btn" data-act="saveGoals">Save goals</button></div>`);
}
function fmtHour(h) { const d = new Date(); d.setHours(h, 0); return d.toLocaleTimeString(undefined, { hour: 'numeric' }); }
function patterns() {
  const days = Array.from({ length: 7 }, (_, i) => addDays(today(), i - 6)); const rows = [['Sleep', 's', 12], ['Mood', 'mo', 5], ['Energy', 'e', 5]];
  if (!days.some(k => dayOf(S.me, k).ci)) return '';
  return `<p class="f" style="font-weight:800;margin-top:16px">Your last 7 days</p>` + rows.map(([l, f, max]) => `<div class="row" style="gap:8px;margin-top:6px"><span style="width:56px;font-size:13px;font-weight:700">${l}</span><div class="row grow" style="flex:1;gap:4px;align-items:end;height:34px">${days.map(k => { const v = num(dayOf(S.me, k)[f]); return `<div title="${esc(niceDate(k))}: ${v}" style="flex:1;height:${Math.max(6, v / max * 100)}%;background:${v ? 'var(--on-light)' : '#302B2626'};border-radius:6px"></div>`; }).join('')}</div></div>`).join('');
}
function dueReminders() {
  const rem = me()?.rem || {}, now = new Date(), hm = `${pad(now.getHours())}:${pad(now.getMinutes())}`, k = today(), out = [];
  const mine = allPosts(S.me).filter(x => x.d === k);
  if (rem.move && hm >= rem.move && !mine.some(x => x.k === 'workout')) out.push(`Your ${rem.move} move reminder: time to get your body moving.`);
  if (rem.meal && hm >= rem.meal && !mine.some(x => x.k === 'meal')) out.push('Meal reminder: snap what you ate so far today.');
  if (rem.water && num(dayOf(S.me, k).w) < Math.floor((now.getHours() - 8) / 2) && now.getHours() >= 10) out.push('Water check: you are a little behind on glasses today.');
  return out;
}

// ---------- FEED ----------
function canSeeCal(id) { return !bp() && (id === S.me || !!S.profiles[id]?.priv?.cal); }
function postCard(p) {
  const mineP = p.u === S.me, photo = blobUrl(p.photo) && (mineP || p.k !== 'meal' || S.profiles[p.u]?.priv?.photos !== false) ? blobUrl(p.photo) : '';
  let title = '', body = '', tags = '';
  if (p.k === 'workout') {
    title = WNAME[p.ty] || 'Workout';
    const bits = [p.dur && `${p.dur} min`, p.dist && `${p.dist} mi`, p.steps && `${fmt(p.steps)} steps`, p.int && INTENS[p.int - 1]?.[1]].filter(Boolean);
    body = bits.join(' · '); if (p.pr) tags += `<span class="tag pr">${esc(p.prLabel || 'Personal record')}</span> `;
  } else if (p.k === 'meal') {
    title = p.name || 'Something tasty'; body = [SLOTS.find(s => s[0] === p.slot)?.[1], canSeeCal(p.u) && p.cal ? `${fmt(p.cal)} cal` : ''].filter(Boolean).join(' · ');
    if (p.healthy) tags += '<span class="tag healthy">healthy</span> '; if (p.cheat) tags += '<span class="tag cheat">treat day, no guilt</span> ';
  } else if (p.k === 'snap') { title = p.prompt || 'Photo prompt'; tags += '<span class="tag">photo prompt</span> '; }
  else if (p.k === 'progress') { title = 'Progress check'; tags += '<span class="tag">progress</span> '; }
  if (p.priv) tags += '<span class="tag">only you</span> ';
  const counts = {}; for (const e of Object.values(p.r || {})) if (e) counts[e] = (counts[e] || 0) + 1;
  const comments = Object.entries(p.c || {}).filter(([, c]) => c).sort((a, b) => a[1].at - b[1].at);
  return `<article class="post" data-post="${esc(p.id)}"><div class="hd">${avatar(p.u)}<div class="who"><b>${esc(nameOf(p.u))}</b><span class="muted">${esc(ago(p.at))}</span></div>${mineP ? `<button class="btn ghost sm" data-act="delPost" data-id="${esc(p.id)}" data-priv="${p.priv ? 1 : ''}" aria-label="Delete post">Delete</button>` : ''}</div>
    <div class="body"><p class="big">${esc(title)}</p>${body ? `<p class="muted">${esc(body)}</p>` : ''}${tags ? `<p style="margin-top:6px">${tags}</p>` : ''}${p.notes ? `<p style="margin-top:6px">${esc(p.notes)}</p>` : ''}</div>
    ${photo ? `<img class="pic" src="${photo}" alt="" loading="lazy">` : ''}
    ${p.priv ? '' : `<div class="ft"><div class="rx">${REACTS.map(e => `<button data-act="react" data-id="${esc(p.id)}" data-e="${e}" class="${p.r?.[S.me] === e ? 'on' : ''}" aria-label="React ${e}">${e}${counts[e] ? `<small>${counts[e]}</small>` : ''}</button>`).join('')}</div>
    ${comments.map(([, c]) => `<p class="cm"><b>${esc(nameOf(c.u))}</b>${esc(c.t)}</p>`).join('')}
    <form class="cmf" data-act="comment" data-id="${esc(p.id)}"><input type="text" maxlength="280" placeholder="Cheer them on…" aria-label="Comment"><button class="btn sm">Send</button></form></div>`}</article>`;
}
function viewFeed() {
  const f = 'all', list = [...S.posts, ...S.mine.filter(p => p.k && p.k !== 'favs' && p.k !== 'progress')].sort((a, b) => b.at - a.at)
    .filter(p => ['workout', 'meal', 'snap', 'progress'].includes(p.k) && (f === 'all' || p.k === f) && inScope(p.u));
  ls.set('seen', Date.now());
  return `<h2 style="margin-bottom:4px">What friends are up to</h2><p class="muted">Tap an emoji to cheer someone on.</p>` + scopeSeg()
    + (list.length ? list.slice(0, 80).map(postCard).join('') : `<div class="empty"><h2>So quiet in here</h2><p>${scope() === 'following' ? 'Follow more friends from Squad, then People, or switch to Everyone.' : 'Be the first to post a workout or a meal.'}</p><button class="btn" style="margin-top:14px" data-act="log" data-kind="workout">Log something</button></div>`);
}

// ---------- SQUAD ----------
function viewSquad() {
  const t = S.squad;
  const seg = `<div class="seg fit">${[['friends', 'Steps'], ['board', 'Points'], ['chal', 'Challenges'], ['more', 'More']].map(([v, l]) => `<button data-act="squadT" data-v="${v}" class="${t === v ? 'on' : ''}">${l}</button>`).join('')}</div>`;
  const inMore = ['people', 'plans', 'recipes', 'music', 'recap'].includes(t);
  return (inMore ? seg.replace(`data-v="more" class=""`, `data-v="more" class="on"`) + backBtn() : seg) + { friends: squadFriends, board: squadBoard, people: squadPeople, more: squadMore, chal: squadChal, plans: squadPlans, recipes: squadRecipes, music: squadMusic, recap: squadRecap }[t]();
}
const inviteUrl = () => location.origin + location.pathname + '?from=' + encodeURIComponent(S.me);
function stepsOn(id, k) { const d = num(dayOf(id, k).st), w = pub(id).filter(p => p.k === 'workout' && p.d === k).reduce((s, p) => s + num(p.steps), 0); return Math.max(d, w); }
function stepsBetween(id, a, b) { let t = 0; for (let k = a; k <= b; k = addDays(k, 1)) t += stepsOn(id, k); return t; }
function qrSvg(text) { try { const q = qrcode(0, 'M'); q.addData(text); q.make(); return q.createSvgTag({ cellSize: 4, margin: 2, scalable: true }); } catch { return ''; } }
function squadMore() {
  const items = [['people', 'Find friends', 'Follow people to see them in your feed'], ['plans', 'Workout plans', 'Post "Gym at 6, who\'s in?"'], ['recipes', 'Recipes', 'Healthy meals the group loves'], ['music', 'Playlists', 'Songs that get us moving'], ['recap', 'Recaps and awards', 'This week, this month and Wrapped']];
  return `<div class="card" style="padding:4px 16px">${items.map(([v, t, d]) => `<button class="li menu" data-act="squadT" data-v="${v}"><div class="grow"><b>${t}</b><p class="muted">${d}</p></div><span aria-hidden="true" class="chev">›</span></button>`).join('')}</div>`;
}
function backBtn() { return `<button class="btn ghost sm" style="margin-top:14px" data-act="squadT" data-v="more">‹ Back</button>`; }
function squadFriends() {
  const k = today(), per = { today: [k, 'Today'], week: [weekStart(k), 'This week'], month: [k.slice(0, 8) + '01', 'This month'] }[S.steps];
  const ids = Object.keys(S.profiles).filter(inScope);
  const rows = ids.map(id => ({ id, s: stepsBetween(id, per[0], k) })).sort((a, b) => b.s - a.s);
  const max = Math.max(1, ...rows.map(r => r.s)), mine = stepsOn(S.me, k), target = num(me().targets?.steps) || 10000, n = Object.keys(S.profiles).length;
  const invite = `<div class="card pop"><div class="row sp" style="align-items:flex-start"><div><h3>Invite your friends</h3><p class="muted">${n} ${n === 1 ? 'member' : 'members'} so far. Anyone who joins with your link follows you automatically.</p></div></div>
    <div class="row" style="gap:14px;margin-top:10px;align-items:center"><div style="width:120px;flex:none;background:#fff;border-radius:14px;padding:6px;border:2px solid var(--on-light)" aria-label="QR code to join">${qrSvg(inviteUrl())}</div>
    <div style="display:grid;gap:8px;flex:1"><button class="btn" data-act="shareInvite">Share invite</button><button class="btn ghost" data-act="copyInvite">Copy link</button></div></div>
    <p class="note">Friends can scan the code from your screen, or you can text them the link.</p></div>`;
  let h = `<div class="card mint"><h3>Your steps today</h3><div class="row" style="gap:12px;margin-top:6px"><div style="width:96px">${ring(mine / target * 100, mine >= 1000 ? (mine / 1000).toFixed(1) + 'k' : String(mine))}</div>
    <div style="flex:1"><p><b>${fmt(mine)}</b> of ${fmt(target)}</p><div class="row" style="gap:8px;margin-top:8px"><input type="number" id="stepsIn" inputmode="numeric" placeholder="Today's total" aria-label="Today's total steps"><button class="btn sm" data-act="saveSteps">Save</button></div></div></div>
    <p class="note">Copy the number from your phone's Health app or your watch. Steps you enter earn you a spot on the board.</p></div>`;
  h += scopeSeg() + `<div class="seg" style="padding-top:0">${[['today', 'Today'], ['week', 'This week'], ['month', 'This month']].map(([v, l]) => `<button data-act="stepsT" data-v="${v}" class="${S.steps === v ? 'on' : ''}">${l}</button>`).join('')}</div>`;
  h += `<div class="card lil" style="margin-top:6px"><h3>Steps leaderboard · ${per[1].toLowerCase()}</h3>`;
  h += rows.length ? rows.map((r, i) => `<div class="li"><span class="rank">${i + 1}</span>${avatar(r.id, 'sm')}<div class="grow"><div class="row sp"><b>${esc(nameOf(r.id))}${r.id === S.me ? ' (you)' : ''}</b><b>${fmt(r.s)}</b></div>${bar(r.s / max * 100, 'dark')}</div></div>`).join('') : '<p class="muted">Follow friends or switch to Everyone to see the board.</p>';
  if (rows.length > 1 && rows[0].s > 0) h += `<p class="note">${esc(nameOf(rows[0].id))} is leading${rows[0].id === S.me ? '. Keep it up!' : '. Time for a walk?'}</p>`;
  return h + `</div>` + invite;
}
function squadBoard() {
  const k = today(), per = { week: [weekStart(k), 'This week', 'Sunday to Saturday.'], month: [k.slice(0, 8) + '01', 'This month', 'Since the 1st.'], all: ['0000', 'All time', 'Every point ever earned.'] }[S.board], ids = Object.keys(S.profiles).filter(inScope);
  const rows = ids.map(id => ({ id, p: points(id, per[0], k, false), st: streak(id).n, lv: level(lifetime(id)).title })).sort((x, y) => y.p - x.p);
  const max = Math.max(1, ...rows.map(r => r.p)); const rewards = S.settings.rewards || DEF_REWARDS;
  let h = scopeSeg() + `<div class="seg" style="padding-top:0">${[['week', 'This week'], ['month', 'This month'], ['all', 'All time']].map(([v, l]) => `<button data-act="board" data-v="${v}" class="${S.board === v ? 'on' : ''}">${l}</button>`).join('')}</div>`;
  h += `<div class="card pop" style="margin-top:6px"><h3>${per[1]} · ${scope() === 'following' ? 'people you follow' : 'everyone'}</h3><p class="muted">${per[2]} Points for workouts, healthy meals, water, sleep and check-ins.</p>`;
  h += rows.map((r, i) => `<div class="li">${`<span class="rank">${i + 1}</span>`}${avatar(r.id, 'sm')}<div class="grow"><div class="row sp"><b>${esc(nameOf(r.id))}</b><b>${fmt(r.p)}</b></div>${bar(r.p / max * 100, 'dark')}<p class="muted" style="margin-top:4px">${esc(r.lv)} · ${r.st} day streak</p></div></div>`).join('') + `</div>`;
  h += `<div class="card"><div class="row sp"><h3>Rewards we agreed on</h3><button class="btn sm alt" data-act="addReward">Add</button></div><p class="muted">Spend your points on these from your Me tab.</p>${rewards.map((r, i) => `<div class="li"><div class="grow"><b>${esc(r.t)}</b></div><span class="tag">${fmt(r.cost)} pts</span><button class="btn ghost sm" data-act="delReward" data-i="${i}" aria-label="Remove reward">×</button></div>`).join('')}</div>`;
  const levels = LEVELS.map(([min, t]) => `<div class="li"><b class="grow">${esc(t)}</b><span class="muted">${fmt(min)}+ pts</span></div>`).join('');
  return h + `<div class="card lil"><h3>Levels</h3>${levels}</div>`;
}
function squadPeople() {
  const ids = Object.keys(S.profiles).filter(id => id !== S.me).sort((a, b) => nameOf(a).localeCompare(nameOf(b)));
  let h = `<h2>People</h2><p class="muted">Follow friends to fill your feed and your leaderboard. ${following().size - 1} following · ${followers(S.me)} follower${followers(S.me) === 1 ? '' : 's'}</p>`;
  h += `<input type="text" id="peopleQ" placeholder="Search by name" style="margin-top:12px" autocomplete="off"><div id="peopleList">`;
  h += ids.length ? ids.map(id => { const p = S.profiles[id]; return `<div class="li" data-name="${esc((p.name || '').toLowerCase())}">${avatar(id)}<div class="grow"><b>${esc(p.name)}</b><p class="muted">${esc(p.bio || level(lifetime(id)).title)} · ${followers(id)} follower${followers(id) === 1 ? '' : 's'}</p></div>${followBtn(id)}</div>`; }).join('') : '<div class="empty">Nobody else has joined yet. Share your invite from the Friends tab.</div>';
  return h + '</div>';
}
function squadChal() {
  const g = S.settings.goal || null; let h = '';
  if (g) {
    const miles = S.posts.filter(p => p.k === 'workout' && p.d >= g.start).reduce((s, p) => s + num(p.dist), 0), pct = miles / num(g.miles) * 100;
    h += `<div class="card mint"><div class="row sp"><h3>Group goal</h3><button class="btn ghost sm" data-act="editGoal">Edit</button></div><h2 style="margin:4px 0 10px">${esc(g.name)}</h2>${bar(pct, 'lil')}<p style="margin-top:8px"><b>${miles.toFixed(1)}</b> of ${fmt(g.miles)} miles together · ${pct.toFixed(0)}%</p><p class="muted">Every run, walk and ride with miles counts.</p></div>`;
  } else h += `<div class="card mint row sp"><div><h3>Group goal meter</h3><p class="muted">Add everyone's miles toward one big target.</p></div><button class="btn sm" data-act="editGoal">Set one</button></div>`;
  h += `<div class="row sp" style="margin-top:22px"><h2 style="margin:0">Challenges</h2><button class="btn sm" data-act="newChal">New</button></div>`;
  const list = [...S.challenges].sort((a, b) => (b.start || '').localeCompare(a.start || ''));
  if (!list.length) h += `<div class="empty">No challenges yet. Try "30 days of 10,000 steps" or "No soda week".</div>`;
  for (const ch of list) {
    const end = addDays(ch.start, num(ch.days) - 1), live = today() <= end, mem = Object.keys(ch.members || {}).filter(id => ch.members[id]).sort(), inIt = mem.includes(S.me);
    h += `<div class="card"><div class="row sp"><div><h3 style="margin:0">${esc(ch.title)}</h3><p class="muted">${esc(CHKINDS[ch.kind]?.[0] || '')} · ${esc(niceDate(ch.start))} to ${esc(niceDate(end))}${ch.teams ? ' · team battle' : ''}</p></div>${live ? (inIt ? (ch.kind === 'checkoff' ? `<button class="btn sm alt" data-act="chCheck" data-id="${esc(ch.id)}">${ch.checks?.[S.me]?.[today()] ? 'Done today' : 'Check off today'}</button>` : '<span class="tag healthy">joined</span>') : `<button class="btn sm" data-act="chJoin" data-id="${esc(ch.id)}">Join</button>`) : '<span class="tag">finished</span>'}</div>`;
    if (ch.kind !== 'checkoff' && ch.kind !== 'steps') h += `<p class="note">Goal: ${fmt(ch.target)} ${esc(CHKINDS[ch.kind]?.[1] || '')} each.</p>`; else if (ch.kind === 'steps') h += `<p class="note">Goal: ${fmt(ch.target)} steps a day. Log steps in your daily check-in.</p>`;
    const prog = mem.map(id => ({ id, ...chProgress(ch, id) }));
    if (ch.teams && mem.length > 1) {
      const teams = [['Team Pink', prog.filter((_, i) => i % 2 === 0)], ['Team Lilac', prog.filter((_, i) => i % 2 === 1)]];
      const score = ts => ts.length ? ts.reduce((s, x) => s + x.pct, 0) / ts.length : 0; const [A, B] = teams.map(([, ts]) => score(ts));
      h += teams.map(([n, ts], i) => `<p class="f" style="font-weight:800;margin-top:12px">${n} · ${(i ? B : A).toFixed(0)}%</p>${bar(i ? B : A, i ? 'lil' : 'dark')}${ts.map(x => `<div class="li">${avatar(x.id, 'sm')}<div class="grow"><b>${esc(nameOf(x.id))}</b>${bar(x.pct, 'dark')}</div><span class="muted">${fmt(x.v)}/${fmt(x.goal)}</span></div>`).join('')}`).join('');
      h += `<p class="note">${A === B ? 'Neck and neck!' : `${A > B ? 'Team Pink' : 'Team Lilac'} is ahead.`} The losing team picks the next group activity.</p>`;
    } else h += prog.length ? prog.sort((a, b) => b.pct - a.pct).map(x => `<div class="li">${avatar(x.id, 'sm')}<div class="grow"><b>${esc(nameOf(x.id))}</b>${bar(x.pct, 'dark')}</div><span class="muted">${fmt(x.v)}/${fmt(x.goal)}</span></div>`).join('') : '<p class="muted" style="margin-top:8px">Nobody has joined yet.</p>';
    if (ch.u === S.me) h += `<button class="btn ghost sm" style="margin-top:10px" data-act="delChal" data-id="${esc(ch.id)}">Delete challenge</button>`;
    h += `</div>`;
  }
  return h;
}
function squadPlans() {
  const k = today(), up = S.events.filter(e => e.date >= k).sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
  let h = `<div class="row sp" style="margin-top:10px"><h2 style="margin:0">Workout plans</h2><button class="btn sm" data-act="newEvent">Post a plan</button></div><p class="muted">Post "Gym at 6, who's in?" and friends can join.</p>`;
  if (!up.length) return h + `<div class="empty">Nothing planned yet.</div>`;
  let last = '';
  for (const e of up) {
    if (e.date !== last) { h += `<h3 style="margin:20px 0 0">${e.date === k ? 'Today' : esc(niceDate(e.date))}</h3>`; last = e.date; }
    const going = Object.keys(e.going || {}).filter(id => e.going[id]), inIt = going.includes(S.me);
    h += `<div class="card"><div class="row sp"><div><b style="font-size:18px">${esc(e.title)}</b><p class="muted">${esc(e.time ? fmtTime(e.time) : 'Any time')}${e.place ? ' · ' + esc(e.place) : ''} · posted by ${esc(nameOf(e.u))}</p></div><button class="btn sm ${inIt ? 'alt' : ''}" data-act="rsvp" data-id="${esc(e.id)}">${inIt ? 'I\'m in!' : 'Join'}</button></div>
      <div class="row wrap" style="margin-top:8px;gap:6px">${going.map(id => avatar(id, 'sm')).join('')}${going.length ? `<span class="muted">${going.length} going</span>` : ''}</div>${e.u === S.me ? `<button class="btn ghost sm" style="margin-top:10px" data-act="delEvent" data-id="${esc(e.id)}">Cancel plan</button>` : ''}</div>`;
  }
  return h;
}
function fmtTime(t) { const [hh, mm] = t.split(':').map(Number); const d = new Date(); d.setHours(hh, mm); return d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' }); }
function squadRecipes() {
  let h = `<div class="row sp" style="margin-top:10px"><h2 style="margin:0">Recipe board</h2><button class="btn sm" data-act="newRecipe">Share one</button></div><p class="muted">Go-to healthy meals and snacks from the group.</p>`;
  if (!S.recipes.length) return h + `<div class="empty">No recipes yet. Share your favorite smoothie.</div>`;
  for (const r of [...S.recipes].sort((a, b) => b.at - a.at)) {
    const likes = Object.values(r.r || {}).filter(Boolean).length;
    h += `<article class="post"><div class="hd">${avatar(r.u)}<div class="who"><b>${esc(nameOf(r.u))}</b><span class="muted">${esc(r.tag || '')}</span></div>${r.u === S.me ? `<button class="btn ghost sm" data-act="delRecipe" data-id="${esc(r.id)}">Delete</button>` : ''}</div>
      ${blobUrl(r.photo) ? `<img class="pic" src="${blobUrl(r.photo)}" alt="" loading="lazy">` : ''}<div class="body" style="padding-top:12px"><p class="big">${esc(r.title)}</p><p style="white-space:pre-wrap;margin-top:6px">${esc(r.body)}</p></div>
      <div class="ft"><div class="rx"><button data-act="likeRecipe" data-id="${esc(r.id)}" class="${r.r?.[S.me] ? 'on' : ''}" aria-label="Save recipe">😍<small>${likes || ''}</small></button></div></div></article>`;
  }
  return h;
}
function squadMusic() {
  let h = `<div class="row sp" style="margin-top:10px"><h2 style="margin:0">Workout playlists</h2><button class="btn sm" data-act="newMusic">Share one</button></div><p class="muted">The songs that get us moving.</p>`;
  if (!S.playlists.length) return h + `<div class="empty">No playlists yet.</div>`;
  return h + [...S.playlists].sort((a, b) => b.at - a.at).map(m => {
    const ok = /^https:\/\//i.test(m.url || ''); const likes = Object.values(m.r || {}).filter(Boolean).length;
    return `<div class="card"><div class="row sp">${avatar(m.u, 'sm')}<div class="grow" style="flex:1"><b style="font-size:18px">${esc(m.title)}</b><p class="muted">${esc(m.vibe || '')} · from ${esc(nameOf(m.u))}</p></div><div class="rx"><button data-act="likeMusic" data-id="${esc(m.id)}" class="${m.r?.[S.me] ? 'on' : ''}" aria-label="Love this playlist">🔥<small>${likes || ''}</small></button></div></div>
      ${ok ? `<a class="btn alt sm" style="display:inline-flex;align-items:center;margin-top:10px;text-decoration:none" href="${esc(m.url)}" target="_blank" rel="noopener noreferrer">Open playlist</a>` : ''}${m.u === S.me ? ` <button class="btn ghost sm" style="margin-top:10px" data-act="delMusic" data-id="${esc(m.id)}">Delete</button>` : ''}</div>`;
  }).join('');
}
function periodStats(id, a, b) {
  const ps = pub(id).filter(p => inRange(p.d, a, b)), wo = ps.filter(p => p.k === 'workout'), meals = ps.filter(p => p.k === 'meal');
  let water = 0, sleep = 0, sn = 0, st = 0;
  for (const doc of Object.values(S.days)) if (doc.u === id) for (const [dd, d] of Object.entries(doc.d || {})) if (inRange(doc.m + '-' + dd, a, b)) { water += num(d.w); st += num(d.st); if (d.s != null && d.ci) { sleep += num(d.s); sn++; } }
  const types = {}; wo.forEach(w => types[w.ty] = (types[w.ty] || 0) + 1);
  const top = Object.entries(types).sort((x, y) => y[1] - x[1])[0]?.[0];
  const loved = [...ps].sort((x, y) => Object.values(y.r || {}).filter(Boolean).length - Object.values(x.r || {}).filter(Boolean).length)[0];
  const given = S.posts.filter(p => inRange(p.d, a, b)).reduce((s, p) => s + (p.r?.[id] ? 1 : 0) + Object.values(p.c || {}).filter(c => c?.u === id).length, 0);
  return { wo: wo.filter(w => !CHILL.includes(w.ty)).length, rest: wo.filter(w => CHILL.includes(w.ty)).length, min: wo.reduce((s, w) => s + num(w.dur), 0), miles: wo.reduce((s, w) => s + num(w.dist), 0),
    meals: meals.length, healthy: meals.filter(m => m.healthy).length, snacks: meals.filter(m => m.slot === 'snack').length, water, steps: st, sleep: sn ? sleep / sn : null,
    early: wo.filter(w => new Date(w.at).getHours() < 8).length, top, pr: wo.filter(w => w.pr), loved: loved && Object.values(loved.r || {}).filter(Boolean).length ? loved : null, given, pts: points(id, a, b, false) };
}
function squadRecap() {
  const k = today(), wa = weekStart(k), ids = Object.keys(S.profiles);
  let h = `<div class="card pop row sp"><div><h3>Wrapped ${parseD(k).getFullYear()}</h3><p class="muted">Everyone's fitness year in stories.</p></div><button class="btn sm" data-act="wrapped">Play</button></div>`;
  // monthly awards
  const ma = k.slice(0, 8) + '01', lmEnd = addDays(ma, -1), lma = lmEnd.slice(0, 8) + '01';
  const st = Object.fromEntries(ids.map(id => [id, periodStats(id, ma, k)])), last = Object.fromEntries(ids.map(id => [id, points(id, lma, lmEnd, false)]));
  const pick = (f, min = 1) => { let best = null, bv = min - 1e-9; for (const id of ids) { const v = f(id); if (v > bv) { bv = v; best = id; } } return best ? { id: best, v: bv } : null; };
  const awards = [['Most Improved', pick(id => st[id].pts - last[id]), v => `+${fmt(v)} points vs last month`], ['Biggest Cheerleader of the Month', pick(id => st[id].given), v => `${fmt(v)} reactions and comments`], ['Snack of the Month', pick(id => st[id].snacks), v => `${fmt(v)} snacks logged`],
    ['Hydration Hero', pick(id => st[id].water), v => `${fmt(v)} glasses of water`], ['Early Bird', pick(id => st[id].early), v => `${fmt(v)} workouts before 8 AM`], ['Beast of the Month', pick(id => st[id].min), v => `${fmt(v)} active minutes`]];
  h += `<h2>${esc(parseD(k).toLocaleDateString(undefined, { month: 'long' }))} awards so far</h2><div class="grid2">${awards.map(([t, w, d]) => `<div class="card ${w ? 'lil' : ''}" style="margin:0"><p class="muted">${esc(t)}</p>${w ? `<div class="row" style="margin-top:8px">${avatar(w.id, 'sm')}<b>${esc(nameOf(w.id))}</b></div><p class="note">${esc(d(w.v))}</p>` : '<p style="margin-top:8px">Up for grabs</p>'}</div>`).join('')}</div>`;
  // weekly recap
  h += `<h2>This week's recap</h2>`;
  for (const id of ids) {
    const s = periodStats(id, wa, k); const best = s.pr[0] ? (s.pr[0].prLabel || 'A new personal record') : s.loved ? `Most loved: ${s.loved.k === 'meal' ? (s.loved.name || 'a meal') : (s.loved.k === 'workout' ? WNAME[s.loved.ty] : 'a photo')}` : null;
    h += `<div class="card"><div class="row">${avatar(id, 'sm')}<b style="flex:1">${esc(nameOf(id))}</b><span class="tag">${fmt(s.pts)} pts</span></div><div class="grid2" style="margin-top:10px">
      <div><b>${s.wo}</b> workouts${s.rest ? `, ${s.rest} rest` : ''}</div><div><b>${fmt(s.min)}</b> active min</div><div><b>${s.meals}</b> meals, ${s.healthy} healthy</div><div><b>${s.sleep != null ? s.sleep.toFixed(1) : '–'}</b> hrs avg sleep</div></div>${best ? `<p class="note">Best moment: ${esc(best)}</p>` : ''}</div>`;
  }
  return h;
}
function wrappedSheet() {
  const y = String(parseD(today()).getFullYear()), a = y + '-01-01', b = y + '-12-31', ids = Object.keys(S.profiles);
  const all = ids.map(id => ({ id, ...periodStats(id, a, b), longest: longestStreak(id, a, b) }));
  const sum = f => all.reduce((s, x) => s + x[f], 0);
  const slides = [`<div><p><b>The Good Club Wrapped</b></p><p class="huge">${y}</p></div><p>Together we logged <b>${fmt(sum('wo'))}</b> workouts and <b>${fmt(sum('min'))}</b> active minutes.</p>`,
    `<div><p><b>Miles as a crew</b></p><p class="huge">${sum('miles').toFixed(0)}</p></div><p>Plus <b>${fmt(sum('water'))}</b> glasses of water and <b>${fmt(sum('healthy'))}</b> healthy meals.</p>`];
  for (const s of all) slides.push(`<div><p><b>${esc(nameOf(s.id))}</b></p><p class="huge">${fmt(s.pts)}</p><p>points this year</p></div><div><p><b>${s.wo}</b> workouts · <b>${fmt(s.min)}</b> minutes</p><p>Favorite move: <b>${esc(WNAME[s.top] || 'still deciding')}</b></p><p>Longest streak: <b>${s.longest}</b> days</p><p>Personal records: <b>${s.pr.length}</b></p></div>`);
  openSheet(`<h2>Wrapped ${esc(y)}</h2><div class="stories" id="stories" tabindex="0">${slides.map(s => `<div class="story">${s}</div>`).join('')}</div><div class="actions"><button class="btn ghost" data-act="story" data-d="-1">Previous</button><button class="btn" data-act="story" data-d="1">Next</button></div>`);
}

// ---------- ME ----------
function viewMe() {
  const p = me(), lt = lifetime(S.me), lv = level(lt), bal = lt - num(p.spent), got = new Set(earned(S.me)), st = streak(S.me), c = badgeCtx(S.me);
  let h = `<div class="hero" style="text-align:center"><div style="display:grid;justify-items:center;gap:8px;position:relative">${avatar(S.me, 'lg')}<h1 style="font-size:34px">${esc(p.name)}</h1>${p.bio ? `<p class="sub">${esc(p.bio)}</p>` : ''}
    <div class="chips" style="justify-content:center">${(p.goals || []).map(g => `<span class="chip on" style="min-height:0;padding:4px 12px;font-size:13px">${esc(g)}</span>`).join('')}</div></div>
    <div class="stats"><div class="stat"><b>${st.n}</b><span>day streak</span></div><div class="stat"><b>${followers(S.me)}</b><span>followers</span></div><div class="stat"><b>${following().size - 1}</b><span>following</span></div></div>
    <div class="lvl"><div class="row sp"><span>Level: ${esc(lv.title)}</span><span>${fmt(lt)} pts</span></div>${bar(lv.pct)}</div></div>
    <div class="row" style="margin-top:14px"><button class="btn wide" data-act="editProfile">Edit profile and settings</button></div>`;
  const gotB = BADGES.filter(b => got.has(b[0])), lockB = BADGES.filter(b => !got.has(b[0]));
  h += `<h2>Your badges</h2>${gotB.length ? `<div class="badges">${gotB.map(([, n, ic]) => `<div class="badge got">${badgeSvg(ic)}${esc(n)}</div>`).join('')}</div>` : '<p class="muted">Log your first workout to earn your first badge.</p>'}
    ${lockB.length ? `<details class="more"><summary>${lockB.length} more to unlock</summary><div class="badges" style="margin-top:10px">${lockB.map(([, n, ic]) => `<div class="badge">${badgeSvg(ic)}${esc(n)}</div>`).join('')}</div></details>` : ''}`;
  const rewards = S.settings.rewards || DEF_REWARDS;
  h += `<div class="card pop"><div class="row sp"><h3>Spend your points</h3><b>${fmt(bal)} pts</b></div>${rewards.map((r, i) => `<div class="li"><b class="grow">${esc(r.t)}</b><button class="btn sm" data-act="redeem" data-i="${i}"${bal < r.cost ? ' disabled' : ''}>${fmt(r.cost)}</button></div>`).join('')}
    ${(p.redeemed || []).length ? `<p class="note">Redeemed: ${(p.redeemed || []).slice(-5).map(r => esc(r.t)).join(', ')}</p>` : ''}</div>`;
  // progress timeline
  const prog = [...S.mine.filter(x => x.k === 'progress'), ...pub(S.me).filter(x => x.k === 'progress')].sort((a, b) => a.at - b.at);
  h += `<div class="row sp" style="margin-top:28px"><h2 style="margin:0">Progress timeline</h2><button class="btn sm" data-act="newProgress">Add</button></div><p class="muted">Before-and-after photos and notes. Keep them just for you or share them.</p><div class="timeline" style="margin-top:12px">`;
  h += prog.length ? prog.map(x => `<div class="tl">${blobUrl(x.photo) ? `<img src="${blobUrl(x.photo)}" alt="Progress photo" loading="lazy">` : '<div class="card" style="margin:0;aspect-ratio:3/4"></div>'}<div><b>${esc(niceDate(x.d))}</b> <span class="tag">${x.priv ? 'just me' : 'shared'}</span><p style="margin-top:6px">${esc(x.notes || '')}</p><button class="btn ghost sm" style="margin-top:8px" data-act="delPost" data-id="${esc(x.id)}" data-priv="${x.priv ? 1 : ''}">Delete</button></div></div>`).join('') : `<div class="empty">Your first check-in photo goes here. Future you will thank you.</div>`;
  h += `</div>`;
  if (S.favs.length) h += `<div class="card"><h3>Favorite workouts</h3>${S.favs.map((f, i) => `<div class="li"><b class="grow">${esc(f.label)}</b><button class="btn ghost sm" data-act="delFav" data-i="${i}">Remove</button></div>`).join('')}</div>`;
  h += `<div class="card"><h3>Invite friends</h3><p class="muted">Send them this link. They pick a username and password, then make a profile.</p><div class="row" style="gap:8px;margin-top:10px"><button class="btn sm" data-act="shareInvite">Share invite</button><button class="btn alt sm" data-act="copyInvite">Copy link</button></div><p class="note">Add The Good Club to your home screen: on iPhone tap Share, then Add to Home Screen. On Android tap the menu, then Install app.</p></div>
    <p class="note" style="text-align:center;margin-top:18px">Signed in as ${esc(window.Backend?.email() || '')} · <button class="btn ghost sm" data-act="signOut">Sign out</button></p>`;
  return h;
}
function editProfileSheet() {
  const p = me(), r = p.rem || {}, pv = p.priv || {};
  openSheet(`<h2>Your profile</h2><form id="pf">${profileFields(p)}
    <label class="f">Privacy</label>
    <label class="toggle">Show my calories to friends<input type="checkbox" id="pvCal"${pv.cal ? ' checked' : ''}></label>
    <label class="toggle">Show my meal photos in the feed<input type="checkbox" id="pvPh"${pv.photos !== false ? ' checked' : ''}></label>
    <label class="toggle">New logs are "just me" by default<input type="checkbox" id="pvDef"${pv.def ? ' checked' : ''}></label>
    <label class="f">Reminders</label><p class="muted">Shown as nudges when you open The Good Club after these times.</p>
    <div class="grid2"><div><label class="muted" for="rmMove">Workout</label><input type="time" id="rmMove" value="${esc(r.move || '')}"></div><div><label class="muted" for="rmMeal">Log meals</label><input type="time" id="rmMeal" value="${esc(r.meal || '')}"></div></div>
    <label class="toggle">Water nudges through the day<input type="checkbox" id="rmWater"${r.water ? ' checked' : ''}></label>
    <div class="actions"><button type="button" class="btn ghost" data-act="closeSheet">Cancel</button><button class="btn">Save</button></div></form>`);
}

// ---------- LOG SHEET ----------
function logSheet(kind = 'workout', preset = {}) {
  const def = !!me()?.priv?.def; S.draft = { kind };
  const tabs = `<div class="seg">${[['workout', 'Workout'], ['meal', 'Food'], ['steps', 'Steps'], ['snap', 'Photo']].map(([v, l]) => `<button type="button" data-act="logKind" data-v="${v}" class="${kind === v ? 'on' : ''}">${l}</button>`).join('')}</div>`;
  const photo = lbl => `<label class="photoPick" id="phBox"><span>${lbl}</span><input type="file" accept="image/*" id="lgPhoto"></label>`;
  const vis = `<label class="toggle">Only me (don't share with friends)<input type="checkbox" id="lgPriv"${def ? ' checked' : ''}></label>`;
  const more = inner => `<details class="more"><summary>More details (optional)</summary>${inner}</details>`;
  let f = '', title = 'Log a workout';
  if (kind === 'workout') {
    f = `${S.favs.length ? `<label class="f">Your favorites</label><div class="chips">${S.favs.map((x, i) => `<button type="button" class="chip" data-act="favFill" data-i="${i}">${esc(x.label)}</button>`).join('')}</div>` : ''}
      <label class="f">What did you do?</label>${chips('ty', WTYPES, preset.ty || 'walk')}
      <label class="f">For how long?</label>${chips('durQ', [['10', '10 min'], ['20', '20 min'], ['30', '30 min'], ['45', '45 min'], ['60', '1 hour'], ['90', '90 min']], preset.dur || '30')}
      ${more(`<label class="f" for="lgDur">Exact minutes</label><input type="number" id="lgDur" inputmode="numeric" placeholder="Minutes" value="${esc(preset.dur || '')}">
      <label class="f">How hard?</label>${chips('int', INTENS, preset.int || '2')}
      <div class="grid2"><div><label class="f" for="lgDist">Miles</label><input type="number" id="lgDist" inputmode="decimal" step="0.01" value="${esc(preset.dist || '')}"></div><div><label class="f" for="lgSteps">Steps</label><input type="number" id="lgSteps" inputmode="numeric"></div></div>
      <label class="f" for="lgNotes">Notes</label><textarea id="lgNotes" maxlength="400" placeholder="Felt strong today">${esc(preset.notes || '')}</textarea>
      <label class="f">Photo</label>${photo('Gym selfie or watch screenshot')}
      <label class="toggle">Save as a favorite<input type="checkbox" id="lgFav"></label>${vis}`)}`;
  } else if (kind === 'meal') {
    title = 'Log food';
    f = `${photo('Tap to add a photo')}
      <label class="f" for="lgName">What is it?</label><input type="text" id="lgName" maxlength="80" placeholder="Yogurt bowl with berries">
      ${window.Backend?.hasFoodAI ? `<div class="ai" style="margin-top:10px"><button type="button" class="btn alt sm" data-act="aiCal" id="aiBtn">Guess ${bp() ? 'it' : 'calories'} for me</button><span class="muted" id="aiOut"></span></div>` : ''}
      ${bp() ? '<input type="hidden" id="lgCal">' : `<label class="f" for="lgCal">Calories (optional)</label><input type="number" id="lgCal" inputmode="numeric">`}
      <label class="toggle">This was a healthy choice<input type="checkbox" id="lgHealthy"></label>
      ${more(`<label class="f">Which meal?</label>${chips('slot', SLOTS, guessSlot())}
      <label class="toggle">Treat day (no guilt!)<input type="checkbox" id="lgCheat"></label>
      <label class="f" for="lgNotes">Notes</label><textarea id="lgNotes" maxlength="400"></textarea>${vis}`)}`;
  } else if (kind === 'steps') {
    title = 'Add your steps';
    const cur = stepsOn(S.me, today());
    f = `<p class="muted">Open your phone's Health app or your watch and type today's total.</p><label class="f" for="lgStepsTotal">Steps today</label><input type="number" id="lgStepsTotal" inputmode="numeric" value="${cur || ''}" placeholder="e.g. 8500" style="font-size:24px">`;
  } else {
    title = 'Photo of the day';
    const pr = PROMPTS[Math.floor(parseD(today()).getTime() / 864e5) % PROMPTS.length];
    f = `<div class="card pop"><b style="font-size:20px">${esc(pr)}</b></div><label class="f">Your photo</label>${photo('Tap to add your photo')}<label class="f" for="lgNotes">Caption (optional)</label><input type="text" id="lgNotes" maxlength="200"><input type="hidden" id="lgPrompt" value="${esc(pr)}">`;
  }
  openSheet(`<h2>${title}</h2>${tabs}<form id="logForm">${f}<div class="actions"><button type="button" class="btn ghost" data-act="closeSheet">Cancel</button><button class="btn" id="logSave">Save</button></div></form>`);
}
function guessSlot() { const h = new Date().getHours(); return h < 11 ? 'breakfast' : h < 15 ? 'lunch' : h < 17 ? 'snack' : h < 21 ? 'dinner' : 'snack'; }
let photoBlob = null;

async function submitLog(form) {
  const kind = S.draft?.kind || 'workout', q = s => form.querySelector(s), k = today(), now = Date.now();
  const priv = !!q('#lgPriv')?.checked, btn = q('#logSave'); btn.disabled = true; btn.textContent = 'Saving…';
  if (kind === 'steps') { const v = Math.round(num(q('#lgStepsTotal').value)); btn.disabled = false; btn.textContent = 'Save'; if (!v || v > 150000) return toast('Type today\'s total steps.'); if (await saveDay(k, { st: v })) { closeSheet(); const t = num(me().targets?.steps) || 10000; if (v >= t) { confetti(); toast('Step goal reached. Nice work.'); } else toast(`${fmt(v)} steps saved!`); } return; }
  const before = new Set(earned(S.me));
  try {
    const p = { u: S.me, k: kind, at: now, d: k, notes: q('#lgNotes')?.value.trim() || '' };
    if (kind === 'workout') {
      Object.assign(p, { ty: chipVal(form, 'ty') || 'other', dur: num(q('#lgDur')?.value) || num(chipVal(form, 'durQ')) || null, int: num(chipVal(form, 'int')) || 2, dist: num(q('#lgDist').value) || null, steps: num(q('#lgSteps').value) || null });
      const prev = allPosts(S.me).filter(x => x.k === 'workout' && x.ty === p.ty);
      if (prev.length && !CHILL.includes(p.ty)) {
        const md = Math.max(0, ...prev.map(x => num(x.dur))), mx = Math.max(0, ...prev.map(x => num(x.dist)));
        if (p.dist && p.dist > mx && mx > 0) { p.pr = true; p.prLabel = `Farthest ${WNAME[p.ty].toLowerCase()} yet: ${p.dist} mi`; }
        else if (p.dur && p.dur > md && md > 0) { p.pr = true; p.prLabel = `Longest ${WNAME[p.ty].toLowerCase()} yet: ${p.dur} min`; }
      }
      if (q('#lgFav')?.checked) { const label = `${WNAME[p.ty]}${p.dur ? ' ' + p.dur + 'm' : ''}`; S.favs = [{ label, ty: p.ty, dur: p.dur, int: p.int, dist: p.dist, notes: p.notes }, ...S.favs.filter(f => f.label !== label)].slice(0, 12); await save(`data/users/${S.me}/favs`, { k: 'favs', list: S.favs }); }
    } else if (kind === 'meal') {
      Object.assign(p, { name: q('#lgName').value.trim(), slot: chipVal(form, 'slot') || guessSlot(), cal: num(q('#lgCal')?.value) || null, healthy: !!q('#lgHealthy')?.checked, cheat: !!q('#lgCheat')?.checked });
    } else { p.prompt = q('#lgPrompt').value; if (!photoBlob) { toast('Add a photo for the prompt.'); return; } }
    if (photoBlob) { btn.textContent = 'Uploading photo…'; const id = await upload(photoBlob); if (id) p.photo = id; }
    const id = uidGen();
    if (priv) { p.priv = true; if (!await save(`data/users/${S.me}/${id}`, p)) return; S.mine = [...S.mine, { ...p, id }]; }
    else { p.r = {}; p.c = {}; if (!await save(`posts/${id}`, p)) return; if (!S.posts.some(x => x.id === id)) S.posts = [{ ...p, id }, ...S.posts]; }
    closeSheet();
    const after = earned(S.me).filter(b => !before.has(b));
    if (p.pr) { confetti(); toast(`New personal record! ${p.prLabel}`); }
    else if (after.length) { confetti(); toast(`Badge unlocked: ${BADGES.find(b => b[0] === after[0])[1]}`); }
    else toast(kind === 'workout' ? `Logged! +${postPts(p)} points` : kind === 'meal' ? 'Yum, logged!' : 'Posted to the feed!');
  } finally { btn.disabled = false; btn.textContent = 'Save'; }
}

async function aiCalories() {
  const name = $('#lgName')?.value.trim(), out = $('#aiOut'), btn = $('#aiBtn');
  if (!name && !photoBlob) { out.textContent = 'Add a photo or say what it is first.'; return; }
  btn.disabled = true; out.textContent = 'Thinking…';
  try {
    const r = await window.Backend.foodAI({ name: name.slice(0, 120), image: photoBlob });
    if (!name && r.name) $('#lgName').value = String(r.name).slice(0, 80);
    if (!bp() && r.calories) $('#lgCal').value = Math.round(num(r.calories));
    if (r.healthy) $('#lgHealthy').checked = true;
    out.textContent = (bp() ? '' : `About ${fmt(num(r.calories))} cal. `) + String(r.tip || '').slice(0, 140);
  } catch (e) { out.textContent = e?.code === 'rate_limited' ? 'Claude needs a short break. Enter it by hand for now.' : 'Couldn\'t guess this one. Enter it by hand.'; }
  finally { btn.disabled = false; }
}

// ---------- other sheets ----------
function simpleSheet(title, fields, onSave) {
  openSheet(`<h2>${esc(title)}</h2><form id="simple">${fields}<div class="actions"><button type="button" class="btn ghost" data-act="closeSheet">Cancel</button><button class="btn">Save</button></div></form>`);
  $('#simple').addEventListener('submit', async e => { e.preventDefault(); const b = e.target.querySelector('.btn:not(.ghost)'); b.disabled = true; try { if (await onSave(e.target) !== false) closeSheet(); } finally { b.disabled = false; } });
}
function friendSheet(id) {
  const p = S.profiles[id]; if (!p) return; const lt = lifetime(id), lv = level(lt), got = new Set(earned(id)), st = streak(id);
  const recent = pub(id).slice(0, 5);
  openSheet(`<div style="display:grid;justify-items:center;gap:8px;text-align:center">${avatar(id, 'lg')}<h2>${esc(p.name)}</h2>${p.bio ? `<p>${esc(p.bio)}</p>` : ''}<div class="chips" style="justify-content:center">${(p.goals || []).map(g => `<span class="chip on" style="min-height:0;padding:4px 12px;font-size:13px">${esc(g)}</span>`).join('')}</div></div>
    <div class="stats" style="margin-top:16px"><div class="stat"><b>${st.n}</b><span>day streak</span></div><div class="stat"><b>${fmt(lt)}</b><span>points</span></div><div class="stat"><b>${got.size}</b><span>badges</span></div></div>
    <p style="margin-top:12px;font-weight:800">${esc(lv.title)}</p>${bar(lv.pct, 'dark')}
    <p class="muted" style="text-align:center;margin-top:8px">${followers(id)} followers · ${Object.values(p.follows || {}).filter(Boolean).length} following</p>
    ${id !== S.me ? `<div class="row" style="margin-top:16px"><span style="flex:1;display:grid">${followBtn(id).replace('btn sm', 'btn')}</span><button class="btn alt" style="flex:1" data-act="poke" data-id="${esc(id)}">Poke</button></div>` : ''}
    <h2>Badges</h2><div class="badges">${BADGES.filter(b => got.has(b[0])).map(([, n, ic]) => `<div class="badge got">${badgeSvg(ic)}${esc(n)}</div>`).join('') || '<p class="muted">No badges yet.</p>'}</div>
    <h2>Recent</h2>${recent.map(postCard).join('') || '<p class="muted">Nothing posted yet.</p>'}`);
}

// ---------- events ----------
document.addEventListener('click', async e => {
  const chip = e.target.closest('[data-chips] .chip');
  if (chip) { const g = chip.parentElement; if (g.dataset.multi) chip.classList.toggle('on'); else { g.querySelectorAll('.chip').forEach(c => c.classList.remove('on')); chip.classList.add('on'); }
    if (g.dataset.chips === 'durQ') { const d = $('#lgDur'); if (d) d.value = chip.dataset.v; } return; }
  if (e.target.id === 'scrim') return closeSheet();
  const t = e.target.closest('[data-act]'); if (!t || t.tagName === 'FORM') return;
  const act = t.dataset.act, id = t.dataset.id;
  if (act !== 'goal') e.preventDefault();
  const A = ACTIONS[act]; if (A) { try { await A(t, id); } catch (err) { console.error(err); } }
});
document.addEventListener('submit', async e => {
  const f = e.target; e.preventDefault();
  if (f.id === 'onboard' || f.id === 'pf') {
    const b = f.querySelector('.btn:not(.ghost)'); b.disabled = true;
    try {
      const inv = (() => { try { return localStorage.getItem('glow:from'); } catch { return null; } })();
      const base = f.id === 'pf' ? { ...me() } : { joined: Date.now(), spent: 0, redeemed: [], priv: { photos: true }, follows: inv && inv !== S.me && /^[0-9a-f-]{36}$/.test(inv) ? { [inv]: true } : {}, ...(inv ? { invitedBy: inv } : {}) };
      const p = await readProfileForm(f, base); if (!p) return;
      if (f.id === 'pf') { p.priv = { cal: f.querySelector('#pvCal').checked, photos: f.querySelector('#pvPh').checked, def: f.querySelector('#pvDef').checked }; p.rem = { move: f.querySelector('#rmMove').value || null, meal: f.querySelector('#rmMeal').value || null, water: f.querySelector('#rmWater').checked }; }
      if (await save('profiles/' + S.me, p)) { S.profiles[S.me] = p; if (f.id === 'pf') closeSheet(); else { confetti(); toast('Welcome to The Good Club!'); $('#view').innerHTML = ''; } render(); }
    } finally { b.disabled = false; }
  } else if (f.id === 'logForm') submitLog(f);
  else if (f.dataset.act === 'comment') {
    const inp = f.querySelector('input'), txt = inp.value.trim(); if (!txt) return; const pid = f.dataset.id; inp.value = ''; inp.blur();
    await patch('posts/' + pid, { c: { [uidGen()]: { u: S.me, t: txt.slice(0, 280), at: Date.now() } } });
  }
});
document.addEventListener('change', async e => {
  const el = e.target;
  if (el.id === 'lgPhoto' || el.id === 'pfPhoto') {
    const f = el.files[0]; if (!f) return; const box = el.closest('label');
    const url = URL.createObjectURL(f); box.querySelector('img')?.remove(); const img = document.createElement('img'); img.src = url; img.alt = ''; box.prepend(img);
    if (el.id === 'lgPhoto') photoBlob = await shrink(f, 1280);
  }
  if (el.dataset.act === 'goal') {
    const key = `${S.me}_${weekStart(today())}`, w = S.weeks[key]; if (!w) return;
    const goals = w.goals.map((g, i) => i === num(el.dataset.i) ? { ...g, done: el.checked } : g);
    S.weeks[key] = { ...w, goals }; if (el.checked) { toast('Goal done. +5'); if (goals.every(g => g.done)) confetti(); }
    el.blur(); await patch('weeks/' + key, { goals }); render();
  }
});
document.addEventListener('input', e => {
  if (e.target.id === 'peopleQ') { const q = e.target.value.trim().toLowerCase(); document.querySelectorAll('#peopleList .li').forEach(r => r.hidden = !!q && !r.dataset.name.includes(q)); return; }
  const el = e.target, lab = { ciSleep: v => v, ciMood: v => MOODS[v - 1], ciEnergy: v => MOODS[v - 1] }[el.id];
  if (lab) $('#' + el.id + 'V').textContent = lab(num(el.value));
});
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && !$('#sheetWrap').hidden) closeSheet();
  if ($('#stories') && (e.key === 'ArrowRight' || e.key === 'ArrowLeft')) storyGo(e.key === 'ArrowRight' ? 1 : -1);
});
function storyGo(d) { const s = $('#stories'); if (s) s.scrollBy({ left: d * s.clientWidth * .88, behavior: 'smooth' }); }
document.querySelectorAll('#tabs [data-tab]').forEach(b => b.addEventListener('click', () => { S.tab = b.dataset.tab; scrollTo(0, 0); render(); }));
$('#plus').addEventListener('click', () => S.me && me() && (photoBlob = null, logSheet('workout')));

const ACTIONS = {
  closeSheet: () => closeSheet(),
  checkinSheet: () => checkinSheet(),
  goalsSheet: () => goalsSheet(),
  scope: t => { S.scope = t.dataset.v; render(); },
  board: t => { S.board = t.dataset.v; render(); },
  follow: async (t, id) => { const v = !following().has(id); const p = me(); S.profiles[S.me] = { ...p, follows: { ...(p.follows || {}), [id]: v } }; if (v) S.scope = S.scope || 'following'; render(); if ($('#sheetWrap').hidden === false) friendSheet(id); if (await patch('profiles/' + S.me, { follows: { [id]: v } }) && v) toast(`Following ${nameOf(id)}!`); },
  stepsT: t => { S.steps = t.dataset.v; render(); },
  saveSteps: async () => { const el = $('#stepsIn'), v = Math.round(num(el.value)); if (!el.value || v < 0 || v > 150000) return toast('Type today\'s total steps.'); el.blur(); el.value = ''; if (await saveDay(today(), { st: v })) { const t = num(me().targets?.steps) || 10000; if (v >= t) { confetti(); toast('Step goal reached. Nice work.'); } else toast(`${fmt(v)} steps saved. ${fmt(t - v)} to go!`); } render(); },
  shareInvite: async () => { const url = inviteUrl(), text = `Join me at The Good Club. We move, eat well and show up for each other.`; if (navigator.share) { try { await navigator.share({ title: 'The Good Club', text, url }); return; } catch (e) { if (e?.name === 'AbortError') return; } } try { await navigator.clipboard.writeText(`${text} ${url}`); toast('Invite copied. Paste it in the group chat!'); } catch { toast('Copy the link from Copy link instead.'); } },
  copyInvite: async () => { try { await navigator.clipboard.writeText(inviteUrl()); toast('Link copied!'); } catch { toast('Couldn\'t copy. Try Share invite.'); } },
  copyLink: async () => { try { await navigator.clipboard.writeText(location.origin + location.pathname); toast('Link copied. Send it to the group chat!'); } catch { toast('Copy the link above by hand.'); } },
  signOut: () => window.Backend.signOut(),
  tab: t => { S.tab = t.dataset.tab; scrollTo(0, 0); render(); },
  feedF: t => { S.feed = t.dataset.v; render(); },
  squadT: t => { S.squad = t.dataset.v; render(); },
  log: t => { photoBlob = null; logSheet(t.dataset.kind); },
  logKind: t => { photoBlob = null; logSheet(t.dataset.v); },
  fav: t => { const f = S.favs[num(t.dataset.i)]; if (f) { photoBlob = null; logSheet('workout', f); } },
  favFill: t => { const f = S.favs[num(t.dataset.i)]; if (f) logSheet('workout', f); },
  delFav: async t => { S.favs = S.favs.filter((_, i) => i !== num(t.dataset.i)); await save(`data/users/${S.me}/favs`, { k: 'favs', list: S.favs }); render(); },
  aiCal: () => aiCalories(),
  friend: (t, id) => friendSheet(id),
  editProfile: () => editProfileSheet(),
  wrapped: () => wrappedSheet(),
  story: t => storyGo(num(t.dataset.d)),
  water: async t => { const n = num(t.dataset.n), cur = num(dayOf(S.me, today()).w), v = n === cur ? n - 1 : n; await saveDay(today(), { w: v }); if (v >= (num(me().targets?.water) || 8) && cur < v) { confetti(); toast('Hydration goal hit!'); } render(); },
  checkin: async () => { const v = { s: num($('#ciSleep').value), mo: num($('#ciMood').value), e: num($('#ciEnergy').value), ci: true }; if (await saveDay(today(), v)) { closeSheet(); toast('Checked in. +2 points'); } },
  saveGoals: async () => { const goals = [0, 1, 2].map(i => $('#wg' + i).value.trim()).filter(Boolean).map(t => ({ t, done: false })); if (!goals.length) return toast('Write at least one goal.'); const key = `${S.me}_${weekStart(today())}`, d = { u: S.me, w: weekStart(today()), goals }; S.weeks[key] = d; if (await save('weeks/' + key, d)) closeSheet(); },
  pokeSeen: async (t, id) => { const pk = S.pokes.find(p => p.id === id); if (pk) pk.seen = true; render(); await patch('pokes/' + id, { seen: true }); },
  poke: async (t, id) => { const key = 'poke:' + id + ':' + today(); if (ls.get(key)) return toast('You already poked them today.'); if (await save('pokes/' + uidGen(), { from: S.me, to: id, at: Date.now(), seen: false })) { ls.set(key, 1); toast(`Poke sent to ${nameOf(id)}!`); } },
  react: async (t, id) => { const p = S.posts.find(x => x.id === id); if (!p) return; const e = t.dataset.e, cur = p.r?.[S.me], v = cur === e ? null : e; const i = S.posts.indexOf(p); S.posts[i] = { ...p, r: { ...(p.r || {}), [S.me]: v } }; render(); await patch('posts/' + id, { r: { [S.me]: v } }); },
  delPost: async (t, id) => { if (t.dataset.confirm !== '1') { t.dataset.confirm = '1'; t.textContent = 'Tap again to delete'; return; } const priv = t.dataset.priv === '1'; if (await remove(priv ? `data/users/${S.me}/${id}` : 'posts/' + id)) { if (priv) S.mine = S.mine.filter(x => x.id !== id); else S.posts = S.posts.filter(x => x.id !== id); toast('Deleted.'); render(); } },
  redeem: async t => { const r = (S.settings.rewards || DEF_REWARDS)[num(t.dataset.i)], p = me(); if (!r) return; if (t.dataset.confirm !== '1') { t.dataset.confirm = '1'; t.textContent = 'Tap to confirm'; return; } const np = { ...p, spent: num(p.spent) + num(r.cost), redeemed: [...(p.redeemed || []), { t: r.t, cost: r.cost, at: Date.now() }] }; if (await save('profiles/' + S.me, np)) { S.profiles[S.me] = np; confetti(); toast(`Redeemed: ${r.t}. Tell the group!`); render(); } },
  addReward: () => simpleSheet('Add a reward', `<label class="f" for="rwT">Reward the group agreed on</label><input type="text" id="rwT" maxlength="80" required placeholder="Winner picks brunch spot"><label class="f" for="rwC">Cost in points</label><input type="number" id="rwC" inputmode="numeric" value="200" required>`, async f => {
    const s = await db.doc('group/settings').get(); const cur = s.exists ? { ...s.data() } : {}; const rewards = [...(cur.rewards || DEF_REWARDS), { t: f.querySelector('#rwT').value.trim(), cost: Math.max(1, num(f.querySelector('#rwC').value)) }];
    return save('group/settings', { ...cur, rewards }); }),
  delReward: async t => { if (t.dataset.confirm !== '1') { t.dataset.confirm = '1'; t.textContent = 'Sure?'; return; } const s = await db.doc('group/settings').get(); const cur = s.exists ? { ...s.data() } : {}; const rewards = (cur.rewards || DEF_REWARDS).filter((_, i) => i !== num(t.dataset.i)); await save('group/settings', { ...cur, rewards }); },
  editGoal: () => { const g = S.settings.goal || {}; simpleSheet('Group goal meter', `<label class="f" for="ggN">Goal name</label><input type="text" id="ggN" maxlength="80" required value="${esc(g.name || 'Walk the distance to Disney World')}"><label class="f" for="ggM">Total miles</label><input type="number" id="ggM" inputmode="numeric" required value="${esc(g.miles || 1000)}"><label class="f" for="ggS">Counting from</label><input type="date" id="ggS" required value="${esc(g.start || today())}">`, async f => {
    const s = await db.doc('group/settings').get(); const cur = s.exists ? { ...s.data() } : {}; return save('group/settings', { ...cur, goal: { name: f.querySelector('#ggN').value.trim(), miles: Math.max(1, num(f.querySelector('#ggM').value)), start: f.querySelector('#ggS').value } }); }); },
  newChal: () => simpleSheet('New challenge', `<label class="f" for="chT">Name</label><input type="text" id="chT" maxlength="80" required placeholder="30 days of 10,000 steps">
    <label class="f">Type</label>${chips('kind', Object.entries(CHKINDS).map(([k, v]) => [k, v[0]]), 'steps')}
    <label class="f" for="chG">Target</label><input type="number" id="chG" inputmode="numeric" value="10000"><p class="note">Steps a day, total workouts, total minutes or total miles each. Ignored for daily check-off challenges like "No soda week".</p>
    <label class="f">How long?</label>${chips('days', [['7', '1 week'], ['14', '2 weeks'], ['30', '30 days']], '30')}
    <label class="f" for="chS">Starts</label><input type="date" id="chS" value="${today()}">
    <label class="toggle">Team battle (we split into two teams)<input type="checkbox" id="chTeam"></label>`, async f => {
    const c = { u: S.me, title: f.querySelector('#chT').value.trim(), kind: chipVal(f, 'kind') || 'checkoff', target: num(f.querySelector('#chG').value) || 1, days: num(chipVal(f, 'days')) || 7, start: f.querySelector('#chS').value || today(), teams: f.querySelector('#chTeam').checked, members: { [S.me]: true }, checks: {}, at: Date.now() };
    return save('challenges/' + uidGen(), c); }),
  chJoin: async (t, id) => { if (await patch('challenges/' + id, { members: { [S.me]: true } })) toast('You\'re in! Let\'s go.'); },
  chCheck: async (t, id) => { const ch = S.challenges.find(c => c.id === id); const v = !ch?.checks?.[S.me]?.[today()]; await patch('challenges/' + id, { checks: { [S.me]: { [today()]: v } } }); if (v) toast('Checked off! Proud of you.'); },
  delChal: async (t, id) => { if (t.dataset.confirm !== '1') { t.dataset.confirm = '1'; t.textContent = 'Tap again to delete'; return; } await remove('challenges/' + id); },
  newEvent: () => simpleSheet('Post a plan', `<label class="f" for="evT">What's the plan?</label><input type="text" id="evT" maxlength="80" required placeholder="Gym at 6, who's in?"><div class="grid2"><div><label class="f" for="evD">Day</label><input type="date" id="evD" required value="${today()}"></div><div><label class="f" for="evH">Time</label><input type="time" id="evH" value="18:00"></div></div><label class="f" for="evP">Where</label><input type="text" id="evP" maxlength="80" placeholder="Planet Fitness on Main">`, f =>
    save('events/' + uidGen(), { u: S.me, title: f.querySelector('#evT').value.trim(), date: f.querySelector('#evD').value, time: f.querySelector('#evH').value, place: f.querySelector('#evP').value.trim(), going: { [S.me]: true }, at: Date.now() })),
  rsvp: async (t, id) => { const e = S.events.find(x => x.id === id); const v = !e?.going?.[S.me]; await patch('events/' + id, { going: { [S.me]: v } }); if (v) toast('See you there!'); },
  delEvent: async (t, id) => { if (t.dataset.confirm !== '1') { t.dataset.confirm = '1'; t.textContent = 'Tap again to cancel'; return; } await remove('events/' + id); },
  newRecipe: () => { photoBlob = null; simpleSheet('Share a recipe', `<label class="f">Photo</label><label class="photoPick"><span>Tap to add a photo</span><input type="file" accept="image/*" id="lgPhoto"></label><label class="f" for="rcT">Name</label><input type="text" id="rcT" maxlength="80" required placeholder="Protein overnight oats"><label class="f">Kind</label>${chips('tag', [['Breakfast', 'Breakfast'], ['Lunch', 'Lunch'], ['Dinner', 'Dinner'], ['Snack', 'Snack'], ['Smoothie', 'Smoothie']], 'Snack')}<label class="f" for="rcB">Ingredients and steps</label><textarea id="rcB" maxlength="3000" required style="min-height:150px"></textarea>`, async f => {
    const r = { u: S.me, title: f.querySelector('#rcT').value.trim(), tag: chipVal(f, 'tag'), body: f.querySelector('#rcB').value.trim(), r: {}, at: Date.now() };
    if (photoBlob) { const pid = await upload(photoBlob); if (pid) r.photo = pid; } return save('recipes/' + uidGen(), r); }); },
  likeRecipe: async (t, id) => { const r = S.recipes.find(x => x.id === id); await patch('recipes/' + id, { r: { [S.me]: !r?.r?.[S.me] } }); },
  delRecipe: async (t, id) => { if (t.dataset.confirm !== '1') { t.dataset.confirm = '1'; t.textContent = 'Tap again to delete'; return; } await remove('recipes/' + id); },
  newMusic: () => simpleSheet('Share a playlist', `<label class="f" for="mT">Playlist name</label><input type="text" id="mT" maxlength="80" required placeholder="Leg day bangers"><label class="f" for="mU">Link (Spotify, Apple Music, YouTube)</label><input type="url" id="mU" maxlength="500" placeholder="https://"><label class="f" for="mV">Vibe</label><input type="text" id="mV" maxlength="60" placeholder="Pop girlie cardio">`, f => {
    const url = f.querySelector('#mU').value.trim(); if (url && !/^https:\/\//i.test(url)) { toast('Use a link that starts with https://'); return false; }
    return save('playlists/' + uidGen(), { u: S.me, title: f.querySelector('#mT').value.trim(), url, vibe: f.querySelector('#mV').value.trim(), r: {}, at: Date.now() }); }),
  likeMusic: async (t, id) => { const m = S.playlists.find(x => x.id === id); await patch('playlists/' + id, { r: { [S.me]: !m?.r?.[S.me] } }); },
  delMusic: async (t, id) => { if (t.dataset.confirm !== '1') { t.dataset.confirm = '1'; t.textContent = 'Tap again to delete'; return; } await remove('playlists/' + id); },
  newProgress: () => { photoBlob = null; simpleSheet('Progress check-in', `<label class="f">Photo</label><label class="photoPick"><span>Tap to add a photo</span><input type="file" accept="image/*" id="lgPhoto"></label><label class="f" for="pgN">How are you feeling?</label><textarea id="pgN" maxlength="400" placeholder="Stronger, sleeping better, jeans fit different"></textarea><label class="toggle">Share with friends<input type="checkbox" id="pgS"></label>`, async f => {
    const p = { u: S.me, k: 'progress', at: Date.now(), d: today(), notes: f.querySelector('#pgN').value.trim() };
    if (photoBlob) { const pid = await upload(photoBlob); if (pid) p.photo = pid; }
    const id = uidGen(); if (f.querySelector('#pgS').checked) { p.r = {}; p.c = {}; return save('posts/' + id, p); }
    p.priv = true; const ok = await save(`data/users/${S.me}/${id}`, p); if (ok) S.mine = [...S.mine, { ...p, id }]; return ok; }); },
};

// ---------- reminders while open ----------
setInterval(() => {
  if (!S.me || !me()) return; const k = today();
  for (const r of dueReminders()) { const key = 'rem:' + k + ':' + r.slice(0, 12); if (!ls.get(key)) { ls.set(key, 1); toast(r, 6000); } }
  if (S.tab === 'today' && $('#sheetWrap').hidden) render();
}, 60000);

// ---------- boot ----------
async function boot() {
  try { [user, db] = await Promise.all([Backend.use('user'), Backend.use('db')]); } catch {}
  const timer = setTimeout(() => { S.stale = true; S.ready = true; render(); }, 10000);
  if (!db) { clearTimeout(timer); S.ready = true; S.me = null; render(); return; }
  S.me = await user?.id?.().catch(() => null) ?? null;
  if (!S.me) { clearTimeout(timer); S.ready = true; render(); return; }
  user.isOwner?.().then(v => S.isOwner = !!v).catch(() => {});
  user.can?.('data.write').then(v => { if (v === false) { S.canWrite = false; renderSoon(); } }).catch(() => {});
  user.me?.().then(m => { S.suggestName = (m?.name || '').split(' ')[0]; }).catch(() => {});
  Backend.use('assets').then(a => assets = a).catch(() => {});

  const firstFresh = name => snap => { if (!snap.metadata?.fromCache) { S.loaded[name] = true; if (name === 'profiles') { clearTimeout(timer); S.stale = false; } } S.ready = S.ready || S.loaded.profiles; renderSoon(); };
  const toList = snap => snap.docs.map(d => ({ ...d.data(), id: d.id }));
  const err = e => { console.error(e); S.stale = true; S.ready = true; renderSoon(); };
  const sub = (q, name, apply) => q.onSnapshot(snap => { apply(snap); firstFresh(name)(snap); }, err);

  sub(db.collection('profiles'), 'profiles', s => { S.profiles = Object.fromEntries(s.docs.map(d => [d.id, d.data()])); });
  let firstPosts = true;
  sub(db.collection('posts').orderBy('at', 'desc').limit(1000), 'posts', s => {
    if (!firstPosts && !s.metadata.fromCache) for (const ch of s.docChanges()) { const p = ch.doc.data(); if (ch.type === 'added' && p.u !== S.me && following().has(p.u) && p.at > Date.now() - 600000) toast(p.k === 'workout' ? `${nameOf(p.u)} just ${VERB[p.ty] || 'got moving'}. Your turn!` : `${nameOf(p.u)} just posted. Go cheer them on!`); }
    if (!s.metadata.fromCache) firstPosts = false; S.posts = toList(s);
  });
  sub(db.collection('data/users/' + S.me), 'mine', s => { const all = toList(s); S.mine = all.filter(x => x.id !== 'favs'); S.favs = all.find(x => x.id === 'favs')?.list || []; });
  sub(db.collection('days'), 'days', s => { S.days = Object.fromEntries(s.docs.map(d => [d.id, d.data()])); });
  sub(db.collection('weeks'), 'weeks', s => { S.weeks = Object.fromEntries(s.docs.map(d => [d.id, d.data()])); });
  sub(db.collection('pokes').where('to', '==', S.me), 'pokes', s => { const prev = new Set(S.pokes.map(p => p.id)); S.pokes = toList(s).sort((a, b) => b.at - a.at); if (S.loaded.pokes) for (const p of S.pokes) if (!prev.has(p.id) && !p.seen) toast(`${nameOf(p.from)} says get moving!`); });
  sub(db.collection('events').orderBy('date', 'desc').limit(300), 'events', s => { S.events = toList(s); });
  sub(db.collection('recipes'), 'recipes', s => { S.recipes = toList(s); });
  sub(db.collection('playlists'), 'playlists', s => { S.playlists = toList(s); });
  sub(db.collection('challenges'), 'challenges', s => { S.challenges = toList(s); });
  db.doc('group/settings').onSnapshot(s => { S.settings = s.exists ? s.data() : {}; renderSoon(); }, err);
}
try { const fr = new URLSearchParams(location.search).get('from'); if (fr) { localStorage.setItem('glow:from', fr); history.replaceState(null, '', location.pathname); } } catch {}
if (!window.Backend?.configured) { S.ready = true; render(); }
else boot();
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
}
