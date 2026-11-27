export interface Env { DB: D1Database; }
type User = { id: number; email: string; role: string; nickname?: string; avatar_url?: string };
const enc = new TextEncoder();
const b64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const fromB64 = (s: string) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
const hash = async (value: string) => b64(new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(value))));
const json = (data: unknown, status = 200, headers: Record<string,string> = {}) => Response.json(data, { status, headers: { 'Cache-Control': 'no-store', ...headers } });

export async function ensureSchema(db: D1Database): Promise<void> {
  await db.prepare(`CREATE TABLE IF NOT EXISTS users (id INTEGER PRIMARY KEY AUTOINCREMENT, email TEXT NOT NULL UNIQUE, password_salt TEXT NOT NULL, password_hash TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'member', nickname TEXT NOT NULL DEFAULT '', avatar_url TEXT NOT NULL DEFAULT '', created_at TEXT NOT NULL DEFAULT (datetime('now')) )`).run();
  try { await db.prepare("ALTER TABLE users ADD COLUMN nickname TEXT NOT NULL DEFAULT ''").run(); } catch { /* already present */ }
  try { await db.prepare("ALTER TABLE users ADD COLUMN avatar_url TEXT NOT NULL DEFAULT ''").run(); } catch { /* already present */ }
  await db.prepare(`CREATE TABLE IF NOT EXISTS sessions (token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires_at INTEGER NOT NULL)`).run();
  await db.prepare(`CREATE TABLE IF NOT EXISTS invites (code TEXT PRIMARY KEY, created_by INTEGER NOT NULL, expires_at INTEGER NOT NULL, used_at INTEGER)`).run();
  await db.prepare(`CREATE TABLE IF NOT EXISTS login_limits (email TEXT PRIMARY KEY, failures INTEGER NOT NULL DEFAULT 0, locked_until INTEGER NOT NULL DEFAULT 0)`).run();
  await db.prepare(`CREATE TABLE IF NOT EXISTS user_state (user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE, data TEXT NOT NULL DEFAULT '{}', updated_at TEXT NOT NULL DEFAULT (datetime('now')) )`).run();
}

async function currentUser(request: Request, env: Env): Promise<User | null> {
  const raw = request.headers.get('Cookie')?.match(/(?:^|;\s*)nav_session=([^;]+)/)?.[1];
  if (!raw) return null;
  const row = await env.DB.prepare(`SELECT users.id, users.email, users.role, users.nickname, users.avatar_url FROM sessions JOIN users ON users.id=sessions.user_id WHERE sessions.token_hash=? AND sessions.expires_at>?`).bind(await hash(decodeURIComponent(raw)), Date.now()).first<User>();
  return row || null;
}
async function passwordHash(password: string, salt: Uint8Array): Promise<string> {
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  const saltBuffer = new Uint8Array(salt).buffer;
  // Cloudflare Workers Web Crypto currently caps PBKDF2 at 100,000 iterations.
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: saltBuffer, iterations: 100000, hash: 'SHA-256' }, key, 256);
  return b64(new Uint8Array(bits));
}
function sameOrigin(request: Request): boolean {
  const origin = request.headers.get('Origin');
  return !!origin && new URL(origin).host === new URL(request.url).host;
}
async function createSession(db: D1Database, user: User): Promise<Response> {
  const token = b64(crypto.getRandomValues(new Uint8Array(32)));
  const expires = Date.now() + 30 * 86400000;
  await db.prepare('INSERT INTO sessions (token_hash,user_id,expires_at) VALUES (?,?,?)').bind(await hash(token), user.id, expires).run();
  return json({ user }, 200, { 'Set-Cookie': `nav_session=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=2592000` });
}

export async function handleAuth(request: Request, env: Env): Promise<Response> {
  await ensureSchema(env.DB);
  const url = new URL(request.url);
  const user = await currentUser(request, env);
  if (request.method === 'GET' && url.pathname.endsWith('/status')) {
    const count = await env.DB.prepare('SELECT COUNT(*) AS count FROM users').first<{count:number}>();
    return json({ initialized: (count?.count || 0) > 0, user });
  }
  if (request.method === 'GET' && url.pathname.endsWith('/me')) return user ? json({ user }) : json({ error: '未登录' }, 401);
  if (request.method === 'POST' && !sameOrigin(request)) return json({ error: '跨域请求被拒绝' }, 403);
  if (request.method === 'POST' && url.pathname.endsWith('/profile')) {
    if (!user) return json({ error: '请先登录' }, 401);
    const { nickname, avatar_url } = await request.json() as any;
    if (typeof nickname !== 'string' || nickname.trim().length > 32 || typeof avatar_url !== 'string' || avatar_url.length > 140_000 || (avatar_url && !avatar_url.startsWith('data:image/webp;base64,'))) return json({ error: '头像或昵称格式无效' }, 400);
    await env.DB.prepare('UPDATE users SET nickname=?,avatar_url=? WHERE id=?').bind(nickname.trim(), avatar_url, user.id).run();
    return json({ user: { ...user, nickname: nickname.trim(), avatar_url } });
  }
  if (request.method === 'POST' && url.pathname.endsWith('/password')) {
    if (!user) return json({ error: '请先登录' }, 401);
    const { oldPassword, newPassword } = await request.json() as any;
    if (typeof oldPassword !== 'string' || typeof newPassword !== 'string' || newPassword.length < 12) return json({ error: '新密码至少需要 12 位' }, 400);
    const account = await env.DB.prepare('SELECT password_salt,password_hash FROM users WHERE id=?').bind(user.id).first<{password_salt:string;password_hash:string}>();
    if (!account || await passwordHash(oldPassword, fromB64(account.password_salt)) !== account.password_hash) return json({ error: '当前密码不正确' }, 401);
    const salt = crypto.getRandomValues(new Uint8Array(16));
    await env.DB.prepare('UPDATE users SET password_salt=?,password_hash=? WHERE id=?').bind(b64(salt), await passwordHash(newPassword, salt), user.id).run();
    return json({ ok: true });
  }
  if (request.method === 'POST' && url.pathname.endsWith('/setup')) {
    const { email, password } = await request.json() as any;
    if (typeof email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || typeof password !== 'string' || password.length < 12) return json({ error: '请输入有效邮箱和至少 12 位密码' }, 400);
    const count = await env.DB.prepare('SELECT COUNT(*) AS count FROM users').first<{count:number}>();
    if (count?.count) return json({ error: '管理员已初始化，请使用邀请码注册' }, 409);
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const inserted = await env.DB.prepare('INSERT INTO users(email,password_salt,password_hash,role) VALUES(?,?,?,\'admin\') RETURNING id,email,role,nickname,avatar_url').bind(email.trim().toLowerCase(), b64(salt), await passwordHash(password, salt)).first<User>();
    return inserted ? createSession(env.DB, inserted) : json({ error: '无法创建账号' }, 500);
  }
  if (request.method === 'POST' && url.pathname.endsWith('/register')) {
    const { email, password, invite } = await request.json() as any;
    if (typeof email !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || typeof password !== 'string' || password.length < 12 || typeof invite !== 'string') return json({ error: '请检查邮箱、邀请码和至少 12 位密码' }, 400);
    const count = await env.DB.prepare('SELECT COUNT(*) AS count FROM users').first<{count:number}>();
    if ((count?.count || 0) >= 10) return json({ error: '账号名额已满（最多 10 人）' }, 403);
    const code = await env.DB.prepare('UPDATE invites SET used_at=? WHERE code=? AND used_at IS NULL AND expires_at>? RETURNING created_by').bind(Date.now(), invite.trim(), Date.now()).first<{created_by:number}>();
    if (!code) return json({ error: '邀请码无效、已使用或已过期' }, 400);
    const salt = crypto.getRandomValues(new Uint8Array(16));
    try {
      const created = await env.DB.prepare('INSERT INTO users(email,password_salt,password_hash) VALUES(?,?,?) RETURNING id,email,role,nickname,avatar_url').bind(email.trim().toLowerCase(), b64(salt), await passwordHash(password, salt)).first<User>();
      return created ? createSession(env.DB, created) : json({ error: '无法创建账号' }, 500);
    } catch { return json({ error: '该邮箱已经注册' }, 409); }
  }
  if (request.method === 'POST' && url.pathname.endsWith('/login')) {
    const { email, password } = await request.json() as any;
    if (typeof email !== 'string' || typeof password !== 'string') return json({ error: '请输入邮箱和密码' }, 400);
    const normalized = email.trim().toLowerCase();
    const limit = await env.DB.prepare('SELECT failures,locked_until FROM login_limits WHERE email=?').bind(normalized).first<{failures:number;locked_until:number}>();
    if ((limit?.locked_until || 0) > Date.now()) return json({ error: '尝试次数过多，请稍后再试' }, 429);
    const row = await env.DB.prepare('SELECT id,email,role,nickname,avatar_url,password_salt,password_hash FROM users WHERE email=?').bind(normalized).first<User & {password_salt:string;password_hash:string}>();
    if (!row || await passwordHash(password, fromB64(row.password_salt)) !== row.password_hash) {
      const failures = (limit?.failures || 0) + 1;
      const lockedUntil = failures >= 8 ? Date.now() + 15 * 60000 : 0;
      await env.DB.prepare(`INSERT INTO login_limits(email,failures,locked_until) VALUES(?,?,?) ON CONFLICT(email) DO UPDATE SET failures=excluded.failures,locked_until=excluded.locked_until`).bind(normalized, failures >= 8 ? 0 : failures, lockedUntil).run();
      return json({ error: '邮箱或密码不正确' }, 401);
    }
    await env.DB.prepare('DELETE FROM login_limits WHERE email=?').bind(normalized).run();
    return createSession(env.DB, row);
  }
  if (request.method === 'POST' && url.pathname.endsWith('/logout')) {
    const raw = request.headers.get('Cookie')?.match(/(?:^|;\s*)nav_session=([^;]+)/)?.[1];
    if (raw) await env.DB.prepare('DELETE FROM sessions WHERE token_hash=?').bind(await hash(decodeURIComponent(raw))).run();
    return json({ ok: true }, 200, { 'Set-Cookie': 'nav_session=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0' });
  }
  if (request.method === 'POST' && url.pathname.endsWith('/invites')) {
    if (!user || user.role !== 'admin') return json({ error: '仅管理员可创建邀请码' }, 403);
    const capacity = await env.DB.prepare(`SELECT (SELECT COUNT(*) FROM users) AS users, (SELECT COUNT(*) FROM invites WHERE used_at IS NULL AND expires_at>?) AS invites`).bind(Date.now()).first<{users:number;invites:number}>();
    if ((capacity?.users || 0) + (capacity?.invites || 0) >= 10) return json({ error: '账号名额或未使用邀请码已满' }, 403);
    const code = b64(crypto.getRandomValues(new Uint8Array(9)));
    await env.DB.prepare('INSERT INTO invites(code,created_by,expires_at) VALUES(?,?,?)').bind(code, user.id, Date.now() + 72 * 3600000).run();
    return json({ code, expiresInHours: 72 });
  }
  return json({ error: 'Not found' }, 404);
}

export async function handleUserData(request: Request, env: Env): Promise<Response> {
  await ensureSchema(env.DB);
  const user = await currentUser(request, env);
  if (!user) return json({ error: '请先登录' }, 401);
  if (request.method === 'GET') {
    const row = await env.DB.prepare('SELECT data FROM user_state WHERE user_id=?').bind(user.id).first<{data:string}>();
    return json({ exists: !!row, data: row ? JSON.parse(row.data) : {} });
  }
  if (request.method === 'PUT') {
    const raw = await request.text();
    if (raw.length > 1_000_000) return json({ error: '数据超过 1 MB 限制' }, 413);
    let data: unknown; try { data = JSON.parse(raw); } catch { return json({ error: '无效 JSON' }, 400); }
    await env.DB.prepare(`INSERT INTO user_state(user_id,data,updated_at) VALUES(?,?,datetime('now')) ON CONFLICT(user_id) DO UPDATE SET data=excluded.data,updated_at=excluded.updated_at`).bind(user.id, JSON.stringify(data)).run();
    return json({ ok: true });
  }
  if (request.method === 'DELETE') { await env.DB.prepare('DELETE FROM user_state WHERE user_id=?').bind(user.id).run(); return json({ ok: true }); }
  return json({ error: 'Method not allowed' }, 405);
}
