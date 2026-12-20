/* The Good Club backend: Supabase sign-in, a small document store, photo storage
   and the calorie helper. app.js talks only to window.Backend. */
{
const cfg = window.GLOW_CONFIG || {};
const ready = !!(cfg.supabaseUrl && cfg.supabaseAnonKey && window.supabase);
const sb = ready ? window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey, { auth: { persistSession: true, detectSessionInUrl: true } }) : null;
let session = null;

// ---------- document store (paths like "posts/abc"; collections are the path minus the last part) ----------
const cache = new Map();          // path -> data
const loaded = {};                // collection -> Promise
const listeners = new Set();      // { col, run }
const colOf = p => p.split('/').slice(0, -1).join('/');
const isPrivate = p => p.startsWith('data/users/');
const clone = v => v == null ? v : JSON.parse(JSON.stringify(v));
const snapOf = (path, data) => ({ id: path.split('/').pop(), exists: data !== undefined, data: () => clone(data), metadata: { fromCache: false, hasPendingWrites: false } });
const err = (code, message) => ({ code, message });
const wrap = e => err(e?.code === '42501' ? 'invalid_argument' : e?.code === '53100' ? 'quota_exceeded' : 'unavailable', e?.message || 'Request failed');

function emit(col) { for (const l of listeners) if (l.col === col) l.run(); }
function loadCol(col) {
  if (!loaded[col]) loaded[col] = (async () => {
    const { data, error } = await sb.from('docs').select('path,data').eq('col', col).order('updated_at', { ascending: false }).limit(5000);
    if (error) { delete loaded[col]; throw wrap(error); }
    for (const r of data) cache.set(r.path, r.data);
  })();
  return loaded[col];
}
function startRealtime() {
  sb.channel('docs-all').on('postgres_changes', { event: '*', schema: 'public', table: 'docs' }, ({ eventType, new: n, old: o }) => {
    if (eventType === 'DELETE') { if (o?.path) { cache.delete(o.path); emit(colOf(o.path)); } return; }
    if (n?.path) { cache.set(n.path, n.data); emit(n.col || colOf(n.path)); }
  }).subscribe();
}

function query(col, filters = [], ord = null, lim = 0) {
  const run = () => {
    let rows = [];
    for (const [p, d] of cache) if (colOf(p) === col) rows.push([p, d]);
    for (const [f, op, v] of filters) rows = rows.filter(([, d]) => { const x = d?.[f];
      return op === '==' ? x === v : op === '!=' ? x !== v : op === '<' ? x < v : op === '<=' ? x <= v : op === '>' ? x > v : op === '>=' ? x >= v : op === 'in' ? v.includes(x) : op === 'not-in' ? !v.includes(x) : op === 'array-contains' ? Array.isArray(x) && x.includes(v) : true; });
    if (ord) { const [f, dir] = ord, s = dir === 'desc' ? -1 : 1; rows.sort((a, b) => { const x = a[1]?.[f], y = b[1]?.[f]; return x === y ? 0 : x == null ? 1 : y == null ? -1 : (x > y ? 1 : -1) * s; }); }
    else rows.sort((a, b) => a[0] < b[0] ? -1 : 1);
    if (lim) rows = rows.slice(0, lim);
    return rows.map(([p, d]) => snapOf(p, d));
  };
  const toSnap = (docs, prev) => ({ docs, size: docs.length, empty: !docs.length, metadata: { fromCache: false, hasPendingWrites: false },
    docChanges: () => { const was = prev || new Map(); const out = []; docs.forEach((d, i) => { if (!was.has(d.id)) out.push({ type: 'added', doc: d, oldIndex: -1, newIndex: i }); else if (JSON.stringify(was.get(d.id)) !== JSON.stringify(d.data())) out.push({ type: 'modified', doc: d, oldIndex: -1, newIndex: i }); }); return out; } });
  return {
    path: col,
    where: (f, op, v) => query(col, [...filters, [f, op, v]], ord, lim),
    orderBy: (f, dir = 'asc') => query(col, filters, [f, dir], lim),
    limit: n => query(col, filters, ord, n),
    doc: id => docRef(col + '/' + (id || crypto.randomUUID())),
    add: async data => { const r = docRef(col + '/' + crypto.randomUUID()); await r.set(data); return r; },
    get: async () => { await loadCol(col); return toSnap(run()); },
    onSnapshot(next, onErr) {
      let prev = null, alive = true;
      const l = { col, run: () => { if (!alive) return; const docs = run(); const s = toSnap(docs, prev); prev = new Map(docs.map(d => [d.id, d.data()])); next(s); } };
      listeners.add(l);
      loadCol(col).then(() => l.run(), e => { alive = false; listeners.delete(l); onErr && onErr(e); });
      return () => { alive = false; listeners.delete(l); };
    },
  };
}
function docRef(path) {
  const col = colOf(path);
  return {
    id: path.split('/').pop(), path,
    collection: sub => query(path + '/' + sub),
    async get() {
      if (cache.has(path)) return snapOf(path, cache.get(path));
      const { data, error } = await sb.from('docs').select('data').eq('path', path).maybeSingle();
      if (error) throw wrap(error);
      if (data) cache.set(path, data.data);
      return snapOf(path, data ? data.data : undefined);
    },
    async set(data) {
      const body = clone(data);
      const { error } = await sb.from('docs').upsert({ path, col, data: body, private: isPrivate(path) });
      if (error) throw wrap(error);
      cache.set(path, body); emit(col);
    },
    async update(patch) {
      const { data, error } = await sb.rpc('doc_merge', { p_path: path, p_patch: clone(patch) });
      if (error) throw wrap(error);
      cache.set(path, data); emit(col);
    },
    async delete() {
      const { error } = await sb.from('docs').delete().eq('path', path);
      if (error) throw wrap(error);
      cache.delete(path); emit(col);
    },
    onSnapshot(next, onErr) {
      const l = { col, run: () => next(snapOf(path, cache.get(path))) };
      listeners.add(l);
      loadCol(col).then(() => l.run(), e => { listeners.delete(l); onErr && onErr(e); });
      return () => listeners.delete(l);
    },
  };
}
const db = { doc: docRef, collection: p => query(p) };

// ---------- who is signed in ----------
const user = {
  id: async () => session?.user?.id ?? null,
  me: async () => ({ name: (session?.user?.email || '').split('@')[0].replace(/[._-]+/g, ' ').replace(/\b\w/g, c => c.toUpperCase()) }),
  isOwner: async () => false,
  can: async () => true,
  canEdit: async () => true,
};

// ---------- photos (Supabase Storage bucket "photos", public read) ----------
const assets = {
  async upload(blob) {
    const ext = (blob.type || '').includes('png') ? 'png' : 'jpg';
    const path = `${session.user.id}/${crypto.randomUUID()}.${ext}`;
    const { error } = await sb.storage.from('photos').upload(path, blob, { contentType: blob.type || 'image/jpeg', cacheControl: '31536000' });
    if (error) throw { message: 'The photo didn\'t upload. Try a smaller one.' };
    return { id: path };
  },
};
function photoUrl(id) {
  if (!sb || typeof id !== 'string' || !/^[\w-]+\/[\w-]+\.(jpg|png)$/.test(id)) return '';
  return sb.storage.from('photos').getPublicUrl(id).data.publicUrl;
}

// ---------- calorie helper (Supabase Edge Function "food-ai") ----------
const toB64 = blob => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1]); r.onerror = rej; r.readAsDataURL(blob); });
async function foodAI({ name, image }) {
  const body = { name: name || '' };
  if (image) { body.image = await toB64(image); body.mediaType = image.type || 'image/jpeg'; }
  const { data, error } = await sb.functions.invoke('food-ai', { body });
  if (error || !data || data.error) throw { code: data?.error || 'failed' };
  return data;
}

// ---------- sign-in screen ----------
// Friends join with a username and password; no email needed. Supabase wants an email
// behind the scenes, so the username becomes "<username>@glowclub.app". No mail is ever sent
// (turn off "Confirm email" in Supabase, see README).
const USER_DOMAIN = 'glowclub.app';
const cleanUser = u => u.trim().toLowerCase().replace(/^@/, '');
function loginScreen(msg) {
  const v = document.getElementById('view');
  let mode = localStorage.getItem('glow:hasAccount') ? 'in' : 'join';
  const draw = () => {
    v.innerHTML = `<div class="hero"><h1>The Good Club</h1><p class="sub">Healthy living is better together. Show up for yourself and each other.</p></div>
    <div class="seg" style="padding-top:16px">${[['join', 'I\'m new'], ['in', 'I have an account']].map(([k, l]) => `<button type="button" data-mode="${k}" class="${mode === k ? 'on' : ''}">${l}</button>`).join('')}</div>
    <form id="login" class="card" style="margin-top:8px"><h3>${mode === 'join' ? 'Make your account' : 'Welcome back'}</h3>
    <p class="muted">${mode === 'join' ? 'Pick a username and password. You\'ll set up your profile next.' : 'Sign in with your username and password.'}</p>
    <label class="f" for="lgUser">Username</label><input type="text" id="lgUser" autocomplete="username" autocapitalize="none" autocorrect="off" spellcheck="false" maxlength="20" required placeholder="e.g. erin_walks">
    <label class="f" for="lgPass">Password</label><input type="password" id="lgPass" autocomplete="${mode === 'join' ? 'new-password' : 'current-password'}" minlength="6" required placeholder="At least 6 characters">
    <button class="btn wide" style="margin-top:16px" id="lgBtn">${mode === 'join' ? 'Join the club' : 'Sign in'}</button>
    <p class="note" id="lgMsg" aria-live="polite">${msg || ''}</p>
    ${mode === 'in' ? '<p class="note">Forgot your password? Ask the club owner to reset it for you.</p>' : ''}</form>`;
    v.querySelectorAll('[data-mode]').forEach(x => x.addEventListener('click', () => { mode = x.dataset.mode; msg = ''; draw(); }));
    const f = document.getElementById('login'), m = document.getElementById('lgMsg'), b = document.getElementById('lgBtn');
    f.addEventListener('submit', async e => {
      e.preventDefault();
      const u = cleanUser(f.lgUser.value), pw = f.lgPass.value;
      if (!/^[a-z0-9._-]{3,20}$/.test(u)) { m.textContent = 'Usernames are 3 to 20 letters, numbers, dots, dashes or underscores.'; return; }
      if (pw.length < 6) { m.textContent = 'Passwords need at least 6 characters.'; return; }
      b.disabled = true; m.textContent = '';
      try {
        const email = `${u}@${USER_DOMAIN}`;
        if (mode === 'join') {
          if (cfg.allowSignups === false) { m.textContent = 'The Good Club isn\'t taking new members right now. Ask the club owner.'; return; }
          const { data, error } = await sb.auth.signUp({ email, password: pw });
          if (error) { m.textContent = /already registered|already exists/i.test(error.message) ? 'That username is taken. Try another one, or sign in.' : error.message; return; }
          if (!data.session) { m.textContent = 'Your account was made, but the club owner needs to turn off "Confirm email" in Supabase first.'; return; }
        } else {
          const { error } = await sb.auth.signInWithPassword({ email, password: pw });
          if (error) { m.textContent = 'That username and password don\'t match. Check them and try again.'; return; }
        }
        localStorage.setItem('glow:hasAccount', '1');
      } catch { m.textContent = 'Couldn\'t reach The Good Club. Check your connection.'; }
      finally { b.disabled = false; }
    });
  };
  draw();
}

// ---------- the interface app.js uses ----------
let readyResolve; const signedIn = new Promise(r => readyResolve = r);
const caps = { db, user, assets };
window.Backend = {
  configured: ready,
  use: async name => { await signedIn; return caps[name] || null; },
  photoUrl, foodAI,
  hasFoodAI: cfg.foodAI !== false,
  signOut: async () => { await sb.auth.signOut(); location.reload(); },
  email: () => '@' + (session?.user?.email || '').split('@')[0],
};
if (ready) {
  sb.auth.getSession().then(({ data }) => {
    session = data.session;
    if (!session) return loginScreen();
    startRealtime(); readyResolve();
    // If the account was deleted in Supabase, sign out so the person lands back on the join screen.
    sb.auth.getUser().then(({ data: u, error }) => { if (error && !u?.user && error.status >= 400 && error.status < 500) sb.auth.signOut().finally(() => location.reload()); });
  });
  sb.auth.onAuthStateChange((evt, s) => {
    if (evt === 'SIGNED_IN' && !session) { session = s; document.getElementById('view').innerHTML = ''; startRealtime(); readyResolve(); }
    else if (s) session = s;
    if (evt === 'SIGNED_OUT' && session) location.reload();
  });
}
}
