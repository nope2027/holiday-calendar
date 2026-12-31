/* 「도박장은 24시간 열려있다」 저장 서버 — Cloudflare Workers + D1 (무료 한도로 충분). 만드는 순서는 README.md · 게시판은 board.js
   카카오·네이버·구글로 로그인하면 일정·메모·관심 기업을 계정에 저장해 여러 기기에서 같이 씀 (앱: index.html '로그인 · 저장')
   비밀값: KEY (긴 무작위 글자 — 한 번 정하면 바꾸지 말 것. 바꾸면 지난 자료를 못 엶) · 쓸 곳만 KAKAO_ID/KAKAO_SECRET · NAVER_ID/NAVER_SECRET · GOOGLE_ID/GOOGLE_SECRET
   저장하는 것: 회원번호를 KEY 로 되돌릴 수 없게 바꾼 글자 + 일정·메모(AES-GCM 으로 잠금). 이메일·이름·프로필은 받지도 저장하지도 않음

   로그인: 앱이 비밀 글자 s 를 만들고 그 해시 d 와 확인 번호 n 만 주소에 붙여 브라우저로 엶 → 로그인 → 앱이 s 로 이용권(tok)을 받아 감
           (다른 사람이 보낸 로그인 주소에 속지 않게: 확인 번호를 보여 주고, 시작한 그 브라우저에서만 끝낼 수 있게 쿠키로 묶음)
   맞추기: 자료 하나 = [이름표 k, 고친 시각 t, 내용 v(지웠으면 null)]. 같은 이름표는 나중에 고친 것이 남음. r = 사용자마다 1씩 느는 번호 → '지난번 뒤로 바뀐 것'만 보냄 */
import { TABLES, board, isOpen, wipe } from './board.js';
const DAY = 864e5, PEND = 10 * 6e4, IDLE = 400 * DAY, MAX = 4000, PAGE = 200;
const NAME = { kakao: '카카오', naver: '네이버', google: '구글' }, APP = 'https://nope2027.github.io/holiday-calendar/';

const enc = new TextEncoder(), dec = new TextDecoder();
const b64 = b => btoa(String.fromCharCode(...new Uint8Array(b))), unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
const b64u = b => b64(b).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const rand = n => b64u(crypto.getRandomValues(new Uint8Array(n)));
const sha = async s => b64u(await crypto.subtle.digest('SHA-256', enc.encode(s))), short = async uid => (await sha(uid)).slice(0, 10);      // short = 겉으로 보이는 '내 번호'
const esc = s => String(s).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');

/* 잠그기 · 회원번호 바꾸기 */
let keyOf = '', keys = null;
async function lockKeys(env) {
  if (keyOf !== env.KEY) {
    keys = { mac: await crypto.subtle.importKey('raw', enc.encode('uid:' + env.KEY), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']),
             aes: await crypto.subtle.importKey('raw', await crypto.subtle.digest('SHA-256', enc.encode('aes:' + env.KEY)), 'AES-GCM', false, ['encrypt', 'decrypt']) };
    keyOf = env.KEY;
  }
  return keys;
}
const userId = async (env, p, id) => b64u(await crypto.subtle.sign('HMAC', (await lockKeys(env)).mac, enc.encode(p + ':' + id)));
async function lock(env, tag, text) {
  const iv = crypto.getRandomValues(new Uint8Array(12)), c = await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData: enc.encode(tag) }, (await lockKeys(env)).aes, enc.encode(text));
  return b64(iv) + b64(c);
}
async function unlock(env, tag, s) {
  try { return dec.decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(s.slice(0, 16)), additionalData: enc.encode(tag) }, (await lockKeys(env)).aes, unb64(s.slice(16)))); }
  catch { return null; }
}

/* 로그인 회사 — 회원번호만 물어봄 */
const at = (env, u) => (env.TEST_BASE ? env.TEST_BASE + new URL(u).pathname : u);                 // 시험할 때만 가짜 서버로
async function ask(url, o = {}) {
  const r = await fetch(url, { ...o, signal: AbortSignal.timeout(10000) }), t = await r.text(); let j = {}; try { j = JSON.parse(t); } catch { /* 글이 아닌 답 */ }
  if (!r.ok || j.error) throw new Error(new URL(url).host + ' ' + r.status + ' ' + String(j.error_code || j.error || j.msg || '').slice(0, 60));
  return j;
}
const form = o => ({ method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=utf-8' }, body: new URLSearchParams(o).toString() });
const bearer = t => ({ headers: { Authorization: 'Bearer ' + t } });
const P = {
  kakao: { auth: 'https://kauth.kakao.com/oauth/authorize', token: 'https://kauth.kakao.com/oauth/token',
    id: async (env, k) => (await ask(at(env, 'https://kapi.kakao.com/v2/user/me'), bearer(k.access_token))).id,
    bye: (env, k) => ask(at(env, 'https://kapi.kakao.com/v1/user/unlink'), { method: 'POST', ...bearer(k.access_token) }) },
  naver: { auth: 'https://nid.naver.com/oauth2.0/authorize', token: 'https://nid.naver.com/oauth2.0/token',
    id: async (env, k) => ((await ask(at(env, 'https://openapi.naver.com/v1/nid/me'), bearer(k.access_token))).response || {}).id,
    bye: (env, k) => ask(at(env, 'https://nid.naver.com/oauth2.0/token'),
      form({ grant_type: 'delete', client_id: env.NAVER_ID, client_secret: env.NAVER_SECRET, access_token: k.access_token, service_provider: 'NAVER' })) },
  google: { auth: 'https://accounts.google.com/o/oauth2/v2/auth', token: 'https://oauth2.googleapis.com/token', scope: 'openid',
    id: async (env, k) => JSON.parse(dec.decode(unb64(String(k.id_token).split('.')[1].replace(/-/g, '+').replace(/_/g, '/')))).sub,      // 구글 서버에서 바로 받은 것이라 그대로 믿음
    bye: (env, k) => ask(at(env, 'https://oauth2.googleapis.com/revoke'), form({ token: k.access_token })) }
};
const conf = (env, p) => {                                                                      // 준비된 곳이면 [ID, SECRET]
  const n = String(p).toUpperCase(); return P[p] && env.DB && String(env.KEY || '').length >= 16 && env[n + '_ID'] && env[n + '_SECRET'] ? [env[n + '_ID'], env[n + '_SECRET']] : null;
};
const ready = env => Object.keys(P).filter(p => conf(env, p));

/* 저장소 (표는 처음 한 번 저절로 만듦) */
let made = null;
const db = env => (made ||= env.DB.batch([
  'CREATE TABLE IF NOT EXISTS pend (s TEXT PRIMARY KEY, d TEXT, p TEXT, del INTEGER, uid TEXT, t INTEGER)',      // 로그인 하는 중 (10분)
  'CREATE INDEX IF NOT EXISTS pend_d ON pend (d)',
  'CREATE TABLE IF NOT EXISTS sess (h TEXT PRIMARY KEY, uid TEXT, p TEXT, t INTEGER)',                           // 이용권(해시만) · 마지막에 쓴 날
  'CREATE TABLE IF NOT EXISTS usr (uid TEXT PRIMARY KEY, r INTEGER)',
  'CREATE TABLE IF NOT EXISTS rec (uid TEXT, k TEXT, t INTEGER, r INTEGER, v TEXT, PRIMARY KEY (uid, k)) WITHOUT ROWID',
  'CREATE INDEX IF NOT EXISTS rec_r ON rec (uid, r)', ...TABLES].map(q => env.DB.prepare(q))).catch(e => { made = null; throw e; })).then(() => env.DB);

/* 화면 */
const HEAD = { 'Cache-Control': 'no-store', 'Referrer-Policy': 'same-origin', 'X-Content-Type-Options': 'nosniff' };
function page(env, title, body, status = 200, more = {}) {
  const csp = "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'; form-action 'self' " +
    Object.values(P).map(x => new URL(x.auth).origin).join(' ') + (env.TEST_BASE ? ' ' + env.TEST_BASE : '');
  return new Response(`<!doctype html><html lang="ko"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${esc(title)}</title>
<style>:root{color-scheme:light dark}body{margin:0;min-height:100vh;display:grid;place-items:center;font:17px/1.6 system-ui,"Malgun Gothic",sans-serif;background:Canvas;color:CanvasText}main{width:min(400px,calc(100vw - 48px));padding:24px 0}h1{font-size:22px;margin:0 0 10px}p{margin:8px 0}.n{font-size:46px;font-weight:800;letter-spacing:.12em;margin:14px 0}button{width:100%;height:54px;margin-top:14px;border:0;border-radius:12px;background:#2d6fd6;color:#fff;font:inherit;font-weight:700;cursor:pointer}button.red{background:#c62f37}small{display:block;margin-top:18px;opacity:.72;font-size:14px}</style><main>${body}</main></html>`,
  { status, headers: { ...HEAD, 'Content-Type': 'text/html; charset=utf-8', 'Content-Security-Policy': csp, ...more } });
}
const oops = (env, t, status = 400) => page(env, '로그인', `<h1>로그인하지 못했습니다</h1><p>${esc(t)}</p><p>이 창을 닫고 앱에서 다시 눌러 주세요.</p>`, status);

function login(env, q) {                                                                        // ① 확인 번호 보여 주기
  const p = q.get('p'), d = q.get('d') || '', n = q.get('n') || '', del = q.get('del') === '1';
  if (!conf(env, p) || !/^[\w-]{43}$/.test(d) || !/^\d{4}$/.test(n)) return oops(env, '주소가 맞지 않습니다.');
  return page(env, NAME[p] + '로 로그인', `<h1>${NAME[p]}로 ${del ? '확인하고 모두 지우기' : '로그인'}</h1><p>앱에 보이는 번호와 같은지 확인하세요.</p><div class="n">${n}</div>
<form method="post" action="/go"><input type="hidden" name="p" value="${p}"><input type="hidden" name="d" value="${d}">${del ? '<input type="hidden" name="del" value="1">' : ''}<button${del ? ' class="red"' : ''}>${del ? '번호가 같습니다 — 모두 지우기' : '번호가 같습니다 — 계속'}</button></form>
<small><b>내가 방금 앱에서 누른 것이 아니면 이 창을 닫으세요.</b> 다른 사람이 보낸 주소일 수 있습니다.<br>이메일·이름은 받지 않습니다. 만 14세 이상만 쓸 수 있습니다. <a href="${APP}privacy.html">개인정보 안내</a></small>`);
}
async function go(req, env, url) {                                                              // ② 로그인 회사로 보내기
  const f = new URLSearchParams(await req.text()), p = f.get('p'), d = f.get('d') || '', c = conf(env, p);
  if (!c || !/^[\w-]{43}$/.test(d) || (req.headers.get('Origin') || url.origin) !== url.origin) return oops(env, '주소가 맞지 않습니다.');
  const s = rand(24), now = Date.now(), DB = await db(env);
  await DB.batch([DB.prepare('DELETE FROM pend WHERE t < ?').bind(now - PEND), DB.prepare('INSERT INTO pend (s, d, p, del, t) VALUES (?, ?, ?, ?, ?)').bind(s, d, p, f.get('del') === '1' ? 1 : 0, now)]);
  const u = new URL(at(env, P[p].auth)), q = { response_type: 'code', client_id: c[0], redirect_uri: url.origin + '/cb/' + p, state: s, scope: P[p].scope };
  for (const k in q) if (q[k]) u.searchParams.set(k, q[k]);
  return new Response(null, { status: 303, headers: { ...HEAD, Location: u.href, 'Set-Cookie': `hc=${s}; Path=/cb; Max-Age=600; HttpOnly; SameSite=Lax${url.protocol === 'https:' ? '; Secure' : ''}` } });
}
async function back(req, env, url, p) {                                                         // ③ 돌아옴: 회원번호 → 내 계정
  const c = conf(env, p), s = url.searchParams.get('state') || '', code = url.searchParams.get('code') || '', mine = (req.headers.get('Cookie') || '').split(/;\s*/).includes('hc=' + s);
  if (!c) return oops(env, '주소가 맞지 않습니다.');
  if (url.searchParams.get('error') || !code) return oops(env, '로그인을 취소했습니다.');
  const DB = await db(env), w = s && mine && await DB.prepare('SELECT * FROM pend WHERE s = ? AND p = ? AND uid IS NULL AND t > ?').bind(s, p, Date.now() - PEND).first();
  if (!w) return oops(env, '시간이 지났거나, 로그인을 시작한 브라우저가 아닙니다.');
  let k, id;
  try {
    k = await ask(at(env, P[p].token), form({ grant_type: 'authorization_code', client_id: c[0], client_secret: c[1], redirect_uri: url.origin + '/cb/' + p, code, state: s }));
    id = await P[p].id(env, k); if (!id) throw new Error('회원번호 없음');
  } catch (e) { console.log('로그인', p, e.message); return oops(env, NAME[p] + '에서 확인하지 못했습니다. (' + e.message + ')', 502); }
  const uid = await userId(env, p, id);
  if (w.del) {
    await DB.batch([...['rec', 'usr', 'sess'].map(t => DB.prepare('DELETE FROM ' + t + ' WHERE uid = ?').bind(uid)), ...wipe(DB, uid)]);
    await P[p].bye(env, k).catch(e => console.log('연결 끊기', p, e.message));
  }
  await DB.prepare('UPDATE pend SET uid = ? WHERE s = ?').bind(uid, s).run();
  return page(env, '끝', w.del ? '<h1>모두 지웠습니다</h1><p>서버에 저장된 일정·메모·게시판 글을 지우고 연결도 끊었습니다. 이 창을 닫으세요.</p>' : '<h1>로그인됐습니다</h1><p>이 창을 닫고 앱으로 돌아가세요. 몇 초 안에 맞춰집니다.</p>', 200, { 'Set-Cookie': 'hc=; Path=/cb; Max-Age=0' });
}

/* 앱이 부르는 곳 — 글(JSON)로 보내고 받음 */
async function token(env, b) {                                                                  // 로그인이 끝났나 → 이용권
  if (typeof b.s !== 'string' || b.s.length < 32 || b.s.length > 100) return { err: 'bad' };
  const DB = await db(env), w = await DB.prepare('SELECT * FROM pend WHERE d = ? AND uid IS NOT NULL AND t > ?').bind(await sha(b.s), Date.now() - 2 * PEND).first(); if (!w) return { wait: 1 };
  if (w.del) { await DB.prepare('DELETE FROM pend WHERE s = ?').bind(w.s).run(); return { del: 1 }; }
  const tok = rand(32), now = Date.now();
  await DB.batch([DB.prepare('DELETE FROM pend WHERE s = ?').bind(w.s), DB.prepare('DELETE FROM sess WHERE t < ?').bind(now - IDLE),
    DB.prepare('INSERT INTO sess (h, uid, p, t) VALUES (?, ?, ?, ?)').bind(await sha(tok), w.uid, w.p, now)]);
  return { tok, p: w.p, u: await short(w.uid) };
}
async function sync(env, b, S, h) {
  const now = Date.now(), DB = await db(env), put = [], mine = {}, since = b.since > 0 ? Math.floor(b.since) : 0;
  for (const x of (Array.isArray(b.put) ? b.put : []).slice(0, PAGE)) {
    const [k, t, v] = Array.isArray(x) ? x : [];
    if (typeof k !== 'string' || !/^[a-z]:\S{1,90}$/.test(k) || !(t > 0) || !(v === null || (typeof v === 'string' && v.length <= 12000))) continue;
    mine[k] = Math.min(Math.floor(t), now + 6e4); put.push([k, mine[k], v === null ? null : await lock(env, S.uid + '|' + k, v)]);      // 시계가 앞선 기기가 늘 이기지 않게 1분까지만
  }
  const J = JSON.stringify(put), Q = []; if (enc.encode(J).length > 1.9e6) return { err: 'big' };
  if (now - S.t > DAY) Q.push(DB.prepare('UPDATE sess SET t = ? WHERE h = ?').bind(now, h));
  if (put.length) {
    if (((await DB.prepare('SELECT COUNT(*) n FROM rec WHERE uid = ?').bind(S.uid).first()) || {}).n + put.length > MAX) {
      await DB.prepare('DELETE FROM rec WHERE uid = ? AND v IS NULL AND t < ?').bind(S.uid, now - 90 * DAY).run();                    // 지운 표시는 90일 지나면 치움
      if ((await DB.prepare('SELECT COUNT(*) n FROM rec WHERE uid = ?').bind(S.uid).first()).n + put.length > MAX) return { err: 'full' };
    }
    Q.push(DB.prepare('INSERT INTO usr (uid, r) VALUES (?1, ?2) ON CONFLICT (uid) DO UPDATE SET r = r + ?2').bind(S.uid, put.length),
      DB.prepare('INSERT INTO rec (uid, k, t, r, v) SELECT ?1, value->>0, value->>1, (SELECT r FROM usr WHERE uid = ?1) - ?2 + key + 1, value->>2 FROM json_each(?3) WHERE true ' +
        'ON CONFLICT (uid, k) DO UPDATE SET t = excluded.t, r = excluded.r, v = excluded.v WHERE excluded.t > rec.t').bind(S.uid, put.length, J));
  }
  // 지난번 뒤로 바뀐 것 + 이번에 보냈지만 서버 것이 더 새것이라 안 받아들인 것
  const out = await DB.batch([...Q, DB.prepare('SELECT r FROM usr WHERE uid = ?').bind(S.uid),
    DB.prepare('SELECT k, t, r, v FROM rec WHERE uid = ?1 AND (r > CASE WHEN ?2 > IFNULL((SELECT r FROM usr WHERE uid = ?1), 0) THEN 0 ELSE ?2 END OR k IN (SELECT value->>0 FROM json_each(?3))) ORDER BY r LIMIT ' + (PAGE + 1))
      .bind(S.uid, since, J)]);
  const L = out.at(-1).results, more = L.length > PAGE, get = []; if (more) L.length = PAGE;
  for (const x of L) {
    if (mine[x.k] === x.t) continue; const v = x.v === null ? null : await unlock(env, S.uid + '|' + x.k, x.v);
    if (v === null && x.v !== null) return { err: 'key' };                                      // KEY 가 바뀌어 못 엶 — '지움'으로 잘못 알리지 않게 멈춤
    get.push([x.k, x.t, v]);
  }
  return { now, rev: more ? L[PAGE - 1].r : (out.at(-2).results[0] || { r: 0 }).r, more, get };
}
const hits = new Map(); let minute = 0;
function tooFast(who, most) {                                                                   // 한 곳(인터넷 주소·이용권)에서 1분에 most 번 넘게 부르면 (서버 한 대 안에서만 셈)
  const t = Math.floor(Date.now() / 6e4), n = (t === minute && hits.get(who)) || 0; if (t !== minute) { hits.clear(); minute = t; } hits.set(who, n + 1); return n >= most;
}
async function api(req, env, name) {
  let b = {}; if (req.method === 'POST') { const t = await req.text(); if (t.length > 3e6) return [{ err: 'big' }, 413]; try { b = JSON.parse(t) || {}; } catch { return [{ err: 'bad' }, 400]; } }
  if (name === 'info') return [{ v: 1, login: ready(env), board: isOpen(env) ? 1 : 0 }, 200];
  if (!ready(env).length) return [{ err: 'setup' }, 503];
  const h = await sha(String(b.tok || ''));
  if (tooFast('ip ' + req.headers.get('CF-Connecting-IP'), env.RATE || 300) || (b.tok && tooFast(h, env.RATE || 120))) return [{ err: 'fast' }, 429];
  if (name === 'token') return [await token(env, b), 200];
  const DB = await db(env), S = b.tok && await DB.prepare('SELECT uid, p, t FROM sess WHERE h = ?').bind(h).first();
  if (name === 'board') return [isOpen(env) ? await board(env, DB, S ? { uid: S.uid, u: await short(S.uid) } : null, b) : { err: 'off' }, 200];
  if (!S) return [{ err: 'login' }, 401];
  if (name === 'logout') { await DB.prepare('DELETE FROM sess WHERE h = ?').bind(h).run(); return [{ ok: 1 }, 200]; }
  const o = await sync(env, b, S, h); return [o, !o.err ? 200 : o.err === 'key' ? 500 : 413];
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url), path = url.pathname, from = req.headers.get('Origin'), m = path.match(/^\/(info|token|sync|logout|board)$/);
    try {
      if (m) {
        const ok = !from || String(env.ORIGINS || '').split(/[\s,]+/).includes(from), cors = { ...HEAD, Vary: 'Origin', 'Access-Control-Allow-Origin': ok && from ? from : 'null' };
        if (!ok) return new Response('{"err":"origin"}', { status: 403, headers: cors });
        if (req.method !== (m[1] === 'info' ? 'GET' : 'POST')) return new Response('{"err":"method"}', { status: 405, headers: cors });
        const [o, status] = await api(req, env, m[1]); return new Response(JSON.stringify(o), { status, headers: { ...cors, 'Content-Type': 'application/json; charset=utf-8' } });
      }
      if (path === '/login' && req.method === 'GET') return login(env, url.searchParams);
      if (path === '/go' && req.method === 'POST') return await go(req, env, url);
      const c = path.match(/^\/cb\/(kakao|naver|google)$/); if (c && req.method === 'GET') return await back(req, env, url, c[1]);
      if (path === '/') {
        const links = `<a href="${APP}">앱 열기</a> · <a href="${APP}privacy.html">개인정보 안내</a>`;
        return page(env, '저장 서버', `<h1>도박장은 24시간 열려있다</h1><p>일정·메모를 계정에 저장하는 서버입니다. ${links}</p>${ready(env).length ? '' : '<p>아직 준비 중입니다.</p>'}`);
      }
      return page(env, '없음', '<h1>없는 주소입니다</h1>', 404);
    } catch (e) {
      console.log(path, e.stack || e); return m ? new Response('{"err":"server"}', { status: 500, headers: { ...HEAD, 'Access-Control-Allow-Origin': from || 'null' } }) : oops(env, '서버에 문제가 생겼습니다. 잠시 뒤 다시 해 보세요.', 500);
    }
  }
};
