/* Glow Club backend: Supabase sign-in, a small document store, photo storage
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
  me: async () => ({ name: (session?.user?.email || '').split('@')[0] }),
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
// Default Supabase emails contain a sign-in link. If you later set up custom SMTP and add
// {{ .Token }} to the Magic Link template, the "I have a code" option works too.
function loginScreen(msg) {
  const v = document.getElementById('view');
  v.innerHTML = `<div class="hero"><h1>Glow Club</h1><p class="sub">Our little corner for workouts, snacks and hype.</p></div>
  <form id="login" class="card"><h3>Sign in or join</h3><p class="muted">Enter your email and we'll send you a sign-in link. No password needed.</p>
  <label class="f" for="lgEmail">Email</label><input type="email" autocomplete="email" id="lgEmail" required placeholder="you@example.com">
  <div id="codeRow" hidden><label class="f" for="lgCode">Code from the email</label><input type="text" inputmode="numeric" autocomplete="one-time-code" id="lgCode" maxlength="10" placeholder="123456"></div>
  <button class="btn wide" style="margin-top:16px" id="lgBtn">Email me a sign-in link</button>
  <p class="note" id="lgMsg" aria-live="polite">${msg || ''}</p>
  <p class="note"><button type="button" class="btn ghost sm" id="lgCodeToggle">I have a code instead</button></p></form>`;
  const f = document.getElementById('login'), m = document.getElementById('lgMsg'), b = document.getElementById('lgBtn');
  let mode = 'link';
  document.getElementById('lgCodeToggle').addEventListener('click', () => {
    mode = 'code'; document.getElementById('codeRow').hidden = false; b.textContent = 'Sign in with code'; f.lgCode.focus();
  });
  f.addEventListener('submit', async e => {
    e.preventDefault(); const email = f.lgEmail.value.trim(); if (!email) return; b.disabled = true;
    try {
      if (mode === 'link') {
        const { error } = await sb.auth.signInWithOtp({ email, options: { emailRedirectTo: location.origin + location.pathname, shouldCreateUser: cfg.allowSignups !== false } });
        if (error) { m.textContent = /signups? not allowed/i.test(error.message) ? 'This email isn\'t on the invite list yet. Ask the club owner to add you.' : /rate limit/i.test(error.message) ? 'Too many emails were sent just now. Wait a few minutes and try again.' : error.message; return; }
        m.textContent = `Sent! Open the email on this phone or computer and tap "Log In". It may take a minute, so check spam too.`;
        b.textContent = 'Send it again';
      } else {
        const { error } = await sb.auth.verifyOtp({ email, token: f.lgCode.value.trim(), type: 'email' });
        if (error) m.textContent = 'That code didn\'t work. Check it or request a new one.';
      }
    } finally { b.disabled = false; }
  });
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
  email: () => session?.user?.email || '',
};
if (ready) {
  sb.auth.getSession().then(({ data }) => {
    session = data.session;
    if (session) { startRealtime(); readyResolve(); }
    else { const h = new URLSearchParams(location.hash.slice(1)); loginScreen(h.get('error_description') ? 'That sign-in link expired or was already used. Send yourself a new one.' : ''); if (h.get('error')) history.replaceState(null, '', location.pathname); }
  });
  sb.auth.onAuthStateChange((evt, s) => {
    if (evt === 'SIGNED_IN' && !session) { session = s; document.getElementById('view').innerHTML = ''; startRealtime(); readyResolve(); }
    else if (s) session = s;
  });
}
}
