/* 게시판 — worker.js 가 /board 로 온 것을 넘겨줌. 변수 ADMIN(운영자의 '내 번호')을 넣어야 열림 — 치울 사람 없는 게시판이 되지 않게
   읽기는 누구나, 쓰기는 로그인 + 별명. 글·댓글·별명은 모두가 보는 것이라 잠그지 않고 저장 (일정·메모와 다름)
   { do, tok, … } → { me 나, ops 운영자 번호들, … } 또는 { err }.  말머리 c: n 공지(운영자만) · k 국내 · w 해외 · f 선물·옵션 · t 자유.  k: 'p' 글 · 'c' 댓글
   상태 st: 0 보임 · 1 가림(쓴 사람과 운영자만 봄) · 2 운영자가 괜찮다고 함(신고가 쌓여도 안 가림) */
const DAY = 864e5, PAGE = 30, SAYS = 200, HIDE = 3;                                             // 한 번에 보내는 글·댓글 수 · 서로 다른 몇 명이 신고하면 가릴지
export const TABLES = [
  'CREATE TABLE IF NOT EXISTS mem (uid TEXT PRIMARY KEY, u TEXT, nick TEXT COLLATE NOCASE UNIQUE, t INTEGER, nt INTEGER, ban INTEGER DEFAULT 0)',      // 별명 · 처음 정한 때 · 바꾼 때 · 언제까지 못 쓰는지
  'CREATE TABLE IF NOT EXISTS post (id INTEGER PRIMARY KEY AUTOINCREMENT, c TEXT, uid TEXT, title TEXT, body TEXT, t INTEGER, ' +
    'et INTEGER DEFAULT 0, up INTEGER DEFAULT 0, cm INTEGER DEFAULT 0, st INTEGER DEFAULT 0, why TEXT)',
  'CREATE INDEX IF NOT EXISTS post_c ON post (c, id)', 'CREATE INDEX IF NOT EXISTS post_u ON post (uid, t)', 'CREATE INDEX IF NOT EXISTS post_t ON post (t)',
  'CREATE TABLE IF NOT EXISTS cmt (id INTEGER PRIMARY KEY AUTOINCREMENT, pid INTEGER, uid TEXT, body TEXT, t INTEGER, st INTEGER DEFAULT 0, why TEXT)',
  'CREATE INDEX IF NOT EXISTS cmt_p ON cmt (pid, id)', 'CREATE INDEX IF NOT EXISTS cmt_u ON cmt (uid, t)',
  'CREATE TABLE IF NOT EXISTS vote (pid INTEGER, uid TEXT, PRIMARY KEY (pid, uid)) WITHOUT ROWID', 'CREATE INDEX IF NOT EXISTS vote_u ON vote (uid)',
  'CREATE TABLE IF NOT EXISTS rep (k TEXT, uid TEXT, why INTEGER, t INTEGER, PRIMARY KEY (k, uid)) WITHOUT ROWID', 'CREATE INDEX IF NOT EXISTS rep_u ON rep (uid, t)'];

const split = s => String(s || '').split(/[\s,]+/).filter(Boolean);
export const isOpen = env => split(env.ADMIN).length > 0;

/* 글 다듬기 · 막는 글 */
const CTRL = /[\u0000-\u0008\u000b-\u001f\u007f-\u009f\u200b\u200e\u200f\u2028-\u202e\u2060-\u206f\ufeff]/g;      // 안 보이는 글자 · 글 방향을 뒤집는 글자
const line = s => String(s ?? '').normalize('NFC').replace(/\s+/g, ' ').replace(CTRL, '').trim();
const text = s => String(s ?? '').normalize('NFC').replace(/\r\n?/g, '\n').replace(CTRL, '').replace(/[ \t]+\n/g, '\n').replace(/\n{4,}/g, '\n\n\n').trim();
const ROOM = /(?:^|[^\w.-]|www\.)(?:open\.kakao\.com|t\.me|telegram\.(?:me|org)|discord\.gg|discord\.com\/invite|band\.us|chat\.whatsapp\.com|line\.me\/(?:ti|r))/i;      // 단체방 초대
function refuse(x, s) {                                                                         // 못 올리는 까닭 ('' = 괜찮음)
  if (x.adm) return ''; const low = s.toLowerCase();
  return ROOM.test(s) ? 'room' : /https?:\/\/|www\./i.test(s) && x.now - x.m.t < DAY ? 'link' : split(x.env.BLOCK).some(w => low.includes(w.toLowerCase())) ? 'word' : '';
}
const pace = (x, r, gap, most) => (r.d ? 'dup' : x.adm ? '' : x.now - r.t < gap ? 'fast' : r.n >= most ? 'many' : '');      // 도배 막기: r = 하루 동안 쓴 수 n · 마지막 t · 똑같은 글 d

const ROW = 'SELECT p.id, p.c, p.title, p.t, p.up, p.cm, p.st, m.nick, m.u FROM post p JOIN mem m ON m.uid = p.uid WHERE ';
const COUNT = 'UPDATE post SET cm = (SELECT COUNT(*) FROM cmt WHERE pid = ?1 AND st <> 1), up = (SELECT COUNT(*) FROM vote WHERE pid = ?1) WHERE id = ?1';
async function find(x) {                                                                        // b.k 가 가리키는 글이나 댓글
  const c = x.b.k === 'c', T = c ? 'cmt' : 'post', r = await x.one('SELECT uid, st, ' + (c ? 'pid' : 'id pid') + ' FROM ' + T + ' WHERE id = ?', x.id); return r && { ...r, c, T, key: (c ? 'c' : 'p') + x.id };
}

const DO = {
  async list({ b, S, all, now }) {
    const c = /^[kwftn]$/.test(b.c) ? b.c : '', at = b.at > 0 ? Math.floor(b.at) : 1e15;
    const L = b.mine ? (S ? await all(ROW + 'p.uid = ? AND p.id < ? ORDER BY p.id DESC LIMIT ?', S.uid, at, PAGE + 1) : [])
      : b.hot ? await all(ROW + "p.t > ?1 AND p.st <> 1 AND p.c <> 'n' AND (?2 = '' OR p.c = ?2) ORDER BY p.up * 3 + p.cm DESC, p.id DESC LIMIT ?3", now - 7 * DAY, c, PAGE)
        : await all(ROW + (c ? 'p.c = ?2' : "?2 = '' AND p.c <> 'n'") + ' AND p.id < ?1 AND p.st <> 1 ORDER BY p.id DESC LIMIT ?3', at, c, PAGE + 1);
    const pin = b.mine || b.at > 0 || c === 'n' ? [] : await all(ROW + "p.c = 'n' AND p.st <> 1 ORDER BY p.id DESC LIMIT 3"), more = L.length > PAGE;
    return { L: L.slice(0, PAGE), pin, more };
  },
  async read({ b, S, id, adm, one, all }) {
    const p = await one('SELECT p.*, m.nick, m.u FROM post p JOIN mem m ON m.uid = p.uid WHERE p.id = ?', id), uid = S ? S.uid : '', see = r => r.st !== 1 || adm || r.uid === uid;
    if (!p) return { err: 'gone' }; if (!see(p)) return { err: 'hid' };
    const C = await all('SELECT c.*, m.nick, m.u FROM cmt c JOIN mem m ON m.uid = c.uid WHERE c.pid = ? AND c.id > ? ORDER BY c.id LIMIT ?', id, b.at > 0 ? Math.floor(b.at) : 0, SAYS + 1);
    const out = r => ({ ...r, uid: undefined, pid: undefined, why: see(r) ? r.why : undefined, body: see(r) ? r.body : '' });      // 회원번호는 어떤 꼴로도 내보내지 않음
    return { p: { ...out(p), mine: S && await one('SELECT 1 y FROM vote WHERE pid = ? AND uid = ?', id, uid) ? 1 : 0 }, C: C.slice(0, SAYS).map(out), more: C.length > SAYS };
  },
  async nick({ b, S, m, me, now, adm, q }) {
    const k = line(b.nick); if (!/^[가-힣A-Za-z0-9_]{2,12}$/.test(k)) return { err: 'name' };
    if (!adm && /운영|관리자|공지|도박장|admin/i.test(k)) return { err: 'taken' };
    if (!m && b.ok !== 1) return { err: 'rule' }; if (m && m.nick && m.nick !== k && now - m.nt < DAY) return { err: 'soon' };
    try { await q('INSERT INTO mem (uid, u, nick, t, nt) VALUES (?1, ?2, ?3, ?4, ?4) ON CONFLICT (uid) DO UPDATE SET nt = IIF(nick = ?3, nt, ?4), nick = ?3', S.uid, S.u, k, now).run(); }
    catch (e) { if (/UNIQUE/.test(e.message)) return { err: 'taken' }; throw e; }
    return { me: { ...me, nick: k } };
  },
  async write(x) {                                                                              // 새 글 · 고치기(id)
    const { b, S, id, now, one } = x, c = /^[kwft]$/.test(b.c) || (b.c === 'n' && x.adm) ? b.c : '', title = line(b.title), body = text(b.body);
    if (!c || title.length < 2 || title.length > 80 || !body || body.length > 5000) return { err: 'len' };
    let no = refuse(x, title + '\n' + body); if (no) return { err: no };
    if (id) return await one('UPDATE post SET c = ?, title = ?, body = ?, et = ? WHERE id = ? AND uid = ? RETURNING id', c, title, body, now, id, S.uid) || { err: 'gone' };
    no = pace(x, await one('SELECT COUNT(*) n, MAX(t) t, MAX(title = ?3 AND body = ?4) d FROM post WHERE uid = ?1 AND t > ?2', S.uid, now - DAY, title, body), 3e4, 20);
    return no ? { err: no } : one('INSERT INTO post (c, uid, title, body, t) VALUES (?, ?, ?, ?, ?) RETURNING id', c, S.uid, title, body, now);
  },
  async say(x) {                                                                                // 댓글
    const { b, S, id, now, q, one } = x, body = text(b.body); if (!body || body.length > 1000) return { err: 'len' };
    const p = await one('SELECT st FROM post WHERE id = ?', id); if (!p || (p.st === 1 && !x.adm)) return { err: 'gone' };
    const no = refuse(x, body) || pace(x, await one('SELECT COUNT(*) n, MAX(t) t, MAX(pid = ?3 AND body = ?4) d FROM cmt WHERE uid = ?1 AND t > ?2', S.uid, now - DAY, id, body), 4000, 200);
    if (no) return { err: no }; await x.DB.batch([q('INSERT INTO cmt (pid, uid, body, t) VALUES (?, ?, ?, ?)', id, S.uid, body, now), q(COUNT, id)]); return { ok: 1 };
  },
  async up({ S, id, q, one }) {                                                                 // 추천 · 다시 누르면 취소
    const p = await one('SELECT uid, st FROM post WHERE id = ?', id); if (!p || p.st === 1) return { err: 'gone' }; if (p.uid === S.uid) return { err: 'own' };
    const on = await one('INSERT OR IGNORE INTO vote (pid, uid) VALUES (?, ?) RETURNING 1 y', id, S.uid); if (!on) await q('DELETE FROM vote WHERE pid = ? AND uid = ?', id, S.uid).run();
    return { mine: on ? 1 : 0, ...await one(COUNT + ' RETURNING up', id) };
  },
  async del(x) {                                                                                // 내 것(운영자는 아무것이나) 지우기 — 글을 지우면 댓글도
    const { id, q } = x, r = await find(x); if (!r || (r.uid !== x.S.uid && !x.adm)) return { err: 'gone' };
    await x.DB.batch(r.c ? [q('DELETE FROM cmt WHERE id = ?', id), q('DELETE FROM rep WHERE k = ?', r.key), q(COUNT, r.pid)]
      : [q("DELETE FROM rep WHERE k = ? OR k IN (SELECT 'c' || id FROM cmt WHERE pid = ?)", r.key, id),
        q('DELETE FROM cmt WHERE pid = ?', id), q('DELETE FROM vote WHERE pid = ?', id), q('DELETE FROM post WHERE id = ?', id)]);
    return { ok: 1 };
  },
  async rep(x) {                                                                                // 신고
    const { b, S, id, now, q, one } = x, r = await find(x); if (!r) return { err: 'gone' }; if (r.uid === S.uid) return { err: 'own' };
    if ((await one('SELECT COUNT(*) n FROM rep WHERE uid = ? AND t > ?', S.uid, now - DAY)).n >= 30) return { err: 'many' };
    await q('INSERT OR IGNORE INTO rep (k, uid, why, t) VALUES (?, ?, ?, ?)', r.key, S.uid, b.why >= 0 && b.why < 5 ? Math.floor(b.why) : 4, now).run();
    if (r.st === 0 && (await one('SELECT COUNT(*) n FROM rep WHERE k = ?', r.key)).n >= HIDE) await x.DB.batch([q('UPDATE ' + r.T + " SET st = 1, why = '신고가 쌓임' WHERE id = ?", id), q(COUNT, r.pid)]);
    return { ok: 1 };
  },
  /* 운영자 */
  async mod(x) {                                                                                // hide 가리기 · show 보이기(신고 지움) · ban 그 사람 n일 못 쓰게(0 = 풀기)
    const { b, id, now, q } = x, r = await find(x); if (!r) return { err: 'gone' };
    if (b.act === 'ban') await q('UPDATE mem SET ban = ? WHERE uid = ?', b.days > 0 ? now + b.days * DAY : 0, r.uid).run();
    else await x.DB.batch([q('UPDATE ' + r.T + ' SET st = ?, why = ? WHERE id = ?', b.act === 'show' ? 2 : 1, b.act === 'show' ? '' : line(b.why).slice(0, 100), id), q(COUNT, r.pid),
      ...(b.act === 'show' ? [q('DELETE FROM rep WHERE k = ?', r.key)] : [])]);
    return { ok: 1 };
  },
  reps: async ({ all }) => ({                                                                   // 신고 모음
    R: await all(`SELECT substr(r.k, 1, 1) k, IFNULL(c.id, p.id) id, p.id pid, IFNULL(c.body, p.title) txt, IFNULL(c.st, p.st) st, m.nick, m.u, IFNULL(m.ban, 0) ban, r.n, r.t, r.w
      FROM (SELECT k, COUNT(*) n, MAX(t) t, GROUP_CONCAT(why) w FROM rep GROUP BY k ORDER BY MAX(t) DESC LIMIT 60) r
      LEFT JOIN cmt c ON r.k LIKE 'c%' AND c.id = CAST(substr(r.k, 2) AS INTEGER) JOIN post p ON p.id = IFNULL(c.pid, CASE WHEN r.k LIKE 'p%' THEN CAST(substr(r.k, 2) AS INTEGER) END)
      JOIN mem m ON m.uid = IFNULL(c.uid, p.uid) ORDER BY r.t DESC`) })
};

export async function board(env, DB, S, b) {                                                    // S = { uid, u } (로그인 안 했으면 null)
  const f = Object.hasOwn(DO, b.do) && DO[b.do], q = (s, ...a) => DB.prepare(s).bind(...a), one = (...a) => q(...a).first(), now = Date.now(); if (!f) return { err: 'bad' };
  const adm = !!S && split(env.ADMIN).includes(S.u), m = S && await one('SELECT * FROM mem WHERE uid = ?', S.uid), me = S && { u: S.u, nick: (m && m.nick) || '', adm: adm ? 1 : 0, ban: m && m.ban > now ? m.ban : 0 };
  if (!/^(list|read)$/.test(b.do)) {
    if (!S) return { me, err: 'login' }; if (/^(mod|reps)$/.test(b.do) && !adm) return { me, err: 'bad' };
    if (me.ban && /^(write|say|up|rep|nick)$/.test(b.do)) return { me, err: 'ban' }; if (!me.nick && /^(write|say)$/.test(b.do)) return { me, err: 'nick' };
  }
  return { me, ops: split(env.ADMIN), ...await f({ env, DB, S, b, m, me, adm, now, q, one, all: async (...a) => (await q(...a).all()).results, id: b.id > 0 ? Math.floor(b.id) : 0 }) };
}
export const wipe = (DB, uid) => [                                                              // '계정에서 모두 지우기' — 못 쓰게 막힌 동안이면 그 기록만 남김(다시 들어와 피하지 못하게)
  'UPDATE post SET up = (SELECT COUNT(*) FROM vote v WHERE v.pid = post.id AND v.uid <> ?1), cm = (SELECT COUNT(*) FROM cmt c WHERE c.pid = post.id AND c.st <> 1 AND c.uid <> ?1) ' +
    'WHERE id IN (SELECT pid FROM vote WHERE uid = ?1 UNION SELECT pid FROM cmt WHERE uid = ?1)',
  "DELETE FROM rep WHERE uid = ?1 OR k IN (SELECT 'p' || id FROM post WHERE uid = ?1 UNION SELECT 'c' || id FROM cmt WHERE uid = ?1 OR pid IN (SELECT id FROM post WHERE uid = ?1))",
  'DELETE FROM vote WHERE uid = ?1 OR pid IN (SELECT id FROM post WHERE uid = ?1)', 'DELETE FROM cmt WHERE uid = ?1 OR pid IN (SELECT id FROM post WHERE uid = ?1)',
  'DELETE FROM post WHERE uid = ?1', "DELETE FROM mem WHERE uid = ?1 AND ban < unixepoch() * 1000", 'UPDATE mem SET nick = NULL WHERE uid = ?1'].map(s => DB.prepare(s).bind(uid));
