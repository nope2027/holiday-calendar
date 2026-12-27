// DART 공시 모으기 (2026-12-27) — GitHub 작업 dart.yml 이 평일 매시간 돌림.
// 결과: data 가지의 dart/*.json (앱 '투자 정보'가 raw 주소로 읽음)
//   corp 상장사 코드·이름 · own 5% 대량보유 보고 · buy 자사주 결정 · ipo 공모주(증권신고서) · div 사업보고서 배당 · meta 마지막 실행
//   fin  새 사업·반기·분기보고서를 낸 회사의 매출·영업이익·순이익·자본 → ../free/fin 조각에 이어 붙임 (보고서가 나온 날 저절로)
//   pre  실적 발표 당일 숫자: 영업(잠정)실적 공시 · 매출/손익 30%(15%) 변동 공시의 원문 → 같은 조각의 p (잠정)
// 열쇠는 저장소 Secrets 의 DART_KEY 로만 받고, 기록·오류 글에는 절대 찍지 않는다.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { createRequire } from 'node:module';

const KEY = (process.env.DART_KEY || '').trim(), OUT = process.argv[2] || 'out';
const API = process.env.DART_API || 'https://opendart.fss.or.kr/api/', GAP = +(process.env.DART_GAP || 90);
if (!KEY) { console.log('DART_KEY 가 없습니다'); process.exit(0); }
fs.mkdirSync(OUT, { recursive: true });

const sleep = ms => new Promise(r => setTimeout(r, ms));
const now = () => new Date(Date.now() + 9 * 36e5);                                   // 한국 시각 (UTC 칸에 담음)
const ymd = d => d.toISOString().slice(0, 10).replace(/-/g, ''), dash = s => String(s || '').replace(/^(\d{4})\D?(\d{2})\D?(\d{2}).*$/, '$1-$2-$3');
const back = n => ymd(new Date(now().getTime() - n * 864e5));
const num = s => { const t = String(s ?? '').replace(/[,\s%주원]/g, ''); return t === '' || t === '-' || !isFinite(+t) ? null : +t; };
const cut = (s, n) => { const t = String(s || '').replace(/\s+/g, ' ').trim(); return t.length > n ? t.slice(0, n - 1) + '…' : t; };
const read = n => { try { return JSON.parse(fs.readFileSync(path.join(OUT, n + '.json'), 'utf8')); } catch { return null; } };
const write = (n, o) => fs.writeFileSync(path.join(OUT, n + '.json'), JSON.stringify(o));
class KeyError extends Error {}
let calls = 0;

async function raw(name, q) {
  const u = new URL(name, API); u.searchParams.set('crtfc_key', KEY); for (const k in q) if (q[k] != null) u.searchParams.set(k, q[k]);
  for (let i = 0; ; i++) {
    try {
      calls++; await sleep(GAP);
      const r = await fetch(u, { signal: AbortSignal.timeout(25000), headers: { 'User-Agent': 'holiday-calendar-dart/1.0' } });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return Buffer.from(await r.arrayBuffer());
    } catch (e) {
      if (i >= 2) throw new Error(name + ' 받지 못함: ' + String(e.cause?.code || e.message).split(KEY).join('***'));   // 주소(열쇠)는 안 남김
      await sleep(1500 * (i + 1));
    }
  }
}
async function api(name, q) {                    // → 응답 객체, 자료 없음(013)이면 null
  const j = JSON.parse((await raw(name + '.json', q)).toString('utf8'));
  if (j.status === '000') return j;
  if (j.status === '013') return null;
  const m = name + ' ' + j.status + ' ' + String(j.message || '').split(KEY).join('***');
  if (['010', '011', '012', '020', '800', '901'].includes(j.status)) throw new KeyError(m);
  throw new Error(m);
}
async function list(q) {                         // 공시검색 — 여러 쪽 모두
  const L = [];
  for (let p = 1; p <= 30; p++) {
    const j = await api('list', { ...q, page_no: p, page_count: 100, sort: 'date', sort_mth: 'desc' }); if (!j) break;
    L.push(...j.list); if (p >= j.total_page) break;
  }
  return L;
}

/* 상장사 코드 ↔ DART 고유번호 (한 주에 한 번) — zip 안의 CORPCODE.xml 하나 */
function unzipRaw(b) {
  let e = b.length - 22; while (e >= 0 && b.readUInt32LE(e) !== 0x06054b50) e--; if (e < 0) throw new Error('corpCode: zip 아님');
  const c = b.readUInt32LE(e + 16), m = b.readUInt16LE(c + 10), z = b.readUInt32LE(c + 20), o = b.readUInt32LE(c + 42), s = o + 30 + b.readUInt16LE(o + 26) + b.readUInt16LE(o + 28);
  const d = b.subarray(s, s + z); return m === 8 ? zlib.inflateRawSync(d) : d;
}
const unzipOne = b => unzipRaw(b).toString('utf8');
async function corp() {
  let c = read('corp'); if (c && Date.now() - c.t < 7 * 864e5) return c;
  const z = await raw('corpCode.xml', {});
  if (z.readUInt16LE(0) !== 0x4b50) {                                                 // zip 이 아니면 오류 글 (XML)
    const t = z.toString('utf8').slice(0, 600), g = k => (t.match(new RegExp(k + '\\W+([^<",}]+)')) || [])[1] || '';
    throw new KeyError('corpCode ' + g('status') + ' ' + g('message').split(KEY).join('***'));
  }
  const x = unzipOne(z), L = [], T = s => s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').trim();
  for (const m of x.matchAll(/<list>([\s\S]*?)<\/list>/g)) {
    const g = k => (m[1].match(new RegExp('<' + k + '>([\\s\\S]*?)</' + k + '>')) || [])[1] || '', s = g('stock_code').trim();
    if (/^[0-9][0-9A-Z]{5}$/.test(s)) L.push([s, T(g('corp_name')), g('corp_code').trim()]);
  }
  if (L.length < 1000 && !process.env.DART_API) throw new Error('corpCode: 상장사 ' + L.length + '곳뿐');
  c = { t: Date.now(), list: L }; write('corp', c); return c;
}

/* 5% 대량보유 보고 */
async function own() {
  const o = read('own') || { list: [] }, have = new Set(o.list.map(x => x.no));
  const F = (await list({ bgn_de: back(o.list.length ? 4 : 10), end_de: back(0), pblntf_detail_ty: 'D001' })).filter(x => x.stock_code?.trim() && !have.has(x.rcept_no));
  const by = new Map(); F.forEach(x => (by.get(x.corp_code) || by.set(x.corp_code, []).get(x.corp_code)).push(x));
  let n = 0;
  for (const [cc, fs_] of by) {
    if (++n > 500) break;
    const j = await api('majorstock', { corp_code: cc }); if (!j) continue;
    for (const f of fs_) {
      const r = j.list.find(x => x.rcept_no === f.rcept_no); if (!r) continue;                  // 아직 정리 전이면 다음 시간에 다시
      const r1 = num(r.stkrt), dr = num(r.stkrt_irds); if (r1 == null) continue;
      o.list.push({ d: dash(r.rcept_dt || f.rcept_dt), c: f.stock_code.trim(), n: f.corp_name.trim(), who: cut(r.repror, 40), r0: dr == null ? null : +(r1 - dr).toFixed(2), r1, dr, dq: num(r.stkqy_irds), why: cut(r.report_resn, 90), no: f.rcept_no });
    }
  }
  const lim = dash(back(45));
  o.list = o.list.filter(x => x.d >= lim).sort((a, b) => (a.d < b.d ? 1 : a.d > b.d ? -1 : a.no < b.no ? 1 : -1)).slice(0, 1500);
  write('own', { t: Date.now(), list: o.list }); return o.list.length;
}

/* 자사주 취득·처분·신탁 결정 */
const BUY = [[/자기주식취득신탁계약체결/, 'tsstkAqTrctrCnsDecsn', '신탁 계약', 'ctr_pp', null, 'ctr_prc', 'ctr_pd_bgd', 'ctr_pd_edd'], [/자기주식취득신탁계약해지/, 'tsstkAqTrctrCcDecsn', '신탁 해지', 'cc_pp', null, 'ctr_prc_bfcc', null, null],
             [/자기주식취득결정/, 'tsstkAqDecsn', '취득 결정', 'aq_pp', 'aqpln_stk_ostk', 'aqpln_prc_ostk', 'aqexpd_bgd', 'aqexpd_edd'], [/자기주식처분결정/, 'tsstkDpDecsn', '처분 결정', 'dp_pp', 'dppln_stk_ostk', 'dppln_prc_ostk', 'dpprpd_bgd', 'dpprpd_edd']];
async function buy() {
  const o = read('buy') || { list: [] }, have = new Set(o.list.map(x => x.no));
  const F = (await list({ bgn_de: back(o.list.length ? 4 : 30), end_de: back(0), pblntf_detail_ty: 'B001' })).filter(x => x.stock_code?.trim() && /자기주식/.test(x.report_nm) && !have.has(x.rcept_no));
  for (const f of F.slice(0, 300)) {
    const B = BUY.find(b => b[0].test(f.report_nm.replace(/\s/g, ''))); if (!B) continue;
    const j = await api(B[1], { corp_code: f.corp_code, bgn_de: back(60), end_de: back(0) }), r = j && j.list.find(x => x.rcept_no === f.rcept_no); if (!r) continue;
    const per = B[6] && r[B[6]] ? cut(r[B[6]], 16) + ' ~ ' + cut(r[B[7]], 16) : '';
    o.list.push({ d: dash(f.rcept_dt), c: f.stock_code.trim(), n: f.corp_name.trim(), k: (/정정/.test(f.report_nm) ? '(정정) ' : '') + B[2], q: B[4] ? num(r[B[4]]) : null, a: num(r[B[5]]), w: cut(r[B[3]], 60), p: per, no: f.rcept_no });
  }
  const lim = dash(back(90));
  o.list = o.list.filter(x => x.d >= lim).sort((a, b) => (a.d < b.d ? 1 : a.d > b.d ? -1 : a.no < b.no ? 1 : -1)).slice(0, 500);
  write('buy', { t: Date.now(), list: o.list }); return o.list.length;
}

/* 공모주 — 아직 상장하지 않은 회사(법인구분 E)의 증권신고서(지분증권) */
const dates = s => [...String(s || '').matchAll(/(20\d\d)\s*[년.\-/]\s*(\d{1,2})\s*[월.\-/]\s*(\d{1,2})/g)].map(m => m[1] + '-' + m[2].padStart(2, '0') + '-' + m[3].padStart(2, '0'));
async function ipo() {
  const F = (await list({ bgn_de: back(88), end_de: back(0), pblntf_detail_ty: 'C001' })).filter(x => x.corp_cls === 'E' || !x.stock_code?.trim()), seen = new Set(), L = [], today = dash(back(0));
  for (const f of F) {
    if (seen.has(f.corp_code) || seen.size > 80) continue; seen.add(f.corp_code);
    const j = await api('estkRs', { corp_code: f.corp_code, bgn_de: back(200), end_de: back(0) }); if (!j) continue;
    const g = t => (j.group.find(x => x.title === t) || {}).list || [], last = a => a.slice().sort((x, y) => (x.rcept_no < y.rcept_no ? 1 : -1))[0];
    const a = last(g('일반사항')); if (!a) continue;
    const d = dates(a.sbd); if (!d.length || d[d.length - 1] < dash(back(10))) continue;
    const later = await api('list', { corp_code: f.corp_code, bgn_de: a.rcept_no.slice(0, 8), end_de: back(0), page_count: 100 });
    if (later && later.list.some(x => /철회신고서/.test(x.report_nm) && x.rcept_no > a.rcept_no)) continue;
    const s = last(g('증권의종류').filter(x => x.rcept_no === a.rcept_no)) || {}, u = [...new Set(g('인수인정보').filter(x => x.rcept_no === a.rcept_no).map(x => String(x.actnmn || '').replace(/\(주\)|㈜|주식회사/g, '').trim().replace(/증권$/, '')).filter(Boolean))];
    const nm = f.corp_name.trim(), pr = num(s.slprc);
    L.push({ n: nm.replace(/\(주\)|㈜|주식회사/g, '').trim(), m: '', k: /스팩|기업인수목적/.test(nm) ? '스팩' : '', s: d[0], e: d[d.length - 1], r: dates(a.pymd)[0] || '', p: pr ? [pr, pr] : null, fp: true, u: u.join(' · '), no: a.rcept_no });
  }
  L.sort((a, b) => (a.s < b.s ? -1 : 1)); write('ipo', { t: Date.now(), list: L, day: today }); return L.length;
}

/* 배당 — 사업보고서 '배당에 관한 사항' (한 달에 한 번) */
const DIV_MORE = '005940 016360 003540 001450 005830 088350 030000 021240 036460 078930 001120 003490 004370 271560 090430 051900 161390 011780 004020 000080 139480 029780 138930 139130 175330 097950 035250 114090 034230 069960 004170 282330 007070 012750 017800 030190'.split(' ');
async function div(C) {
  const D = (() => { const g = globalThis; g.window = {}; createRequire(import.meta.url)('../data.js'); return g.window.HOLIDAY_DATA; })();
  const m = now().getUTCMonth() + 1, y = now().getUTCFullYear() - (m >= 4 ? 1 : 2), codes = [...new Set([...D.heatmap.kr.map(x => x[0]), ...D.invest.perkKr.map(x => x.c), ...DIV_MORE])];
  const o = read('div'); if (o && o.y === y && o.n === codes.length && Date.now() - o.made < 30 * 864e5) { write('div', { ...o, t: Date.now() }); return o.list.length; }
  const M = new Map(C.list.map(x => [x[0], x])), L = [];
  for (const c of codes) {
    const x = M.get(c); if (!x) continue;
    const j = await api('alotMatter', { corp_code: x[2], bsns_year: y, reprt_code: '11011' }); if (!j) continue;
    const row = re => j.list.filter(r => re.test(String(r.se).replace(/\s/g, ''))), com = R => R.find(r => /보통/.test(r.stock_knd || '')) || R.find(r => !/우선|종류/.test(r.stock_knd || '')) || null;
    const a = com(row(/^주당현금배당금/)), b = com(row(/현금배당수익률/)), q = row(/현금배당성향/)[0], dps = a && num(a.thstrm);
    if (dps > 0) L.push({ c, n: x[1], dps, dp1: num(a.frmtrm), y: b ? num(b.thstrm) : null, po: q ? num(q.thstrm) : null });
  }
  L.sort((a, b) => (b.y || 0) - (a.y || 0)); write('div', { t: Date.now(), made: Date.now(), y, n: codes.length, list: L }); return L.length;
}

/* 분기·연간 실적 — 새 정기보고서를 낸 회사만 그때그때 (단일회사 전체 재무제표). 조각 모양은 free.mjs 의 finOne 과 같음 */
const FREE = path.join(OUT, '..', 'free'), finShard = c => [...c].reduce((s, x) => (s * 31 + x.charCodeAt(0)) % 997, 7) % 16;
const FK = { 'ifrs-full_Revenue': 'r', dart_OperatingIncomeLoss: 'o', 'ifrs-full_ProfitLossFromOperatingActivities': 'o', 'ifrs-full_ProfitLoss': 'n', 'ifrs-full_ProfitLossAttributableToOwnersOfParent': 'w' }, FB = { 'ifrs-full_EquityAttributableToOwnersOfParent': 'w', 'ifrs-full_Equity': 'e', 'ifrs-full_Liabilities': 'l' };
const FN = [[/^(?:[IⅠ1]\s*\.?\s*)?(?:매출액?|영업수익|수익\(매출액\)|매출액\(영업수익\)|영업수익\(매출액\))$/, 'r'], [/^(?:[IVXⅠ-Ⅹ\d]+\s*\.?\s*)?영업(?:이익|손실|손익)(?:\(손실\)|\(이익\))?$/, 'o'], [/^(?:[IVXⅠ-Ⅹ\d]+\s*\.?\s*)?(?:연결)?(?:당기|분기|반기)순(?:이익|손실|손익)(?:\(손실\)|\(이익\))?$/, 'n']];
const uk = v => { if (v == null) return null; const x = v / 1e8, a = Math.abs(x); return a >= 100 ? Math.round(x) : +x.toFixed(a >= 10 ? 1 : 2); }, ym = p => Math.floor(p / 12) + '-' + String(p % 12 + 1).padStart(2, '0'), pm = e => +e.slice(0, 4) * 12 + +e.slice(5) - 1;
function finParse(L) {                           // 응답 → { m 석 달(사업보고서는 1년), c 누적, pw 작년 같은 때까지 누적(지배), b 자본·부채 }
  const v = { m: {}, c: {}, z: {}, b: {}, pw: null, u: '' };
  for (const x of L) {
    v.u ||= x.currency || ''; if (x.sj_div === 'BS') { const k = FB[x.account_id]; if (k) v.b[k] ??= num(x.thstrm_amount); continue; } if (x.sj_div !== 'IS' && x.sj_div !== 'CIS') continue;
    let k = FK[x.account_id], s = 2; if (!k) { const f = FN.find(f => f[0].test(String(x.account_nm || '').trim())); if (!f) continue; k = f[1]; s = 1; }
    const a = num(x.thstrm_amount), c = num(x.thstrm_add_amount); if ((a == null && c == null) || (v.z[k] || 0) >= s) continue; v.z[k] = s; v.m[k] = a; v.c[k] = c; if (k === 'w') v.pw = num(x.frmtrm_add_amount) ?? num(x.frmtrm_q_amount);
  }
  return v;
}
function finApply(o, p, q, v, con) {             // 이어 붙이기: 4분기 = 1년치 − 3분기 누적
  if (o && pm(o.e) > p) return o; if (o && o.c !== con) o = null;                                          // 옛 보고서 정정은 둠 · 연결↔별도가 바뀌면 새로
  const K = ['r', 'o', 'n', 'w'], bank = v.m.r == null && v.c.r == null, cum = k => v.c[k] ?? (q === 1 || q === 4 || bank ? v.m[k] : null), e0 = o ? pm(o.e) : 0, same = o && e0 === p, prev = o && e0 === p - 3 && o.q === q - 1 ? o.d : null;
  const one = (k, i) => { if (q < 4 && !bank && v.m[k] != null) return uk(v.m[k]); const c = cum(k); if (c == null) return null; if (q === 1) return uk(c); return prev && prev[i] != null ? uk(c - prev[i] * 1e8) : same && o[k] ? o[k][0] ?? null : null; };
  const n = o || { r: [], o: [], n: [], y: [] }, gap = o && !same ? Math.max(0, (p - e0) / 3 - 1) : 0, R = k => { const i = K.indexOf(k), x = one(k, i), a = [x, ...Array(gap).fill(null), ...(same ? n[k].slice(1) : n[k])].slice(0, 9); while (a.length && a[a.length - 1] == null) a.pop(); return a; };
  const d = K.map(k => uk(cum(k) ?? (k === 'w' ? cum('n') : null))), y = q === 4 ? [[ym(p), d[0], d[1], d[2], d[3]], ...n.y.filter(a => a[0] !== ym(p))].slice(0, 4) : n.y, fy = y.find(a => pm(a[0]) === p - q * 3), r = { e: ym(p), q, c: con, r: R('r'), o: R('o'), n: R('n'), y, d };
  r.t = q === 4 ? d[3] : fy && d[3] != null && v.pw != null ? uk((fy[4] + d[3]) * 1e8 - v.pw) : [0, 1, 2, 3].every(i => r.n[i] != null) ? uk((r.n[0] + r.n[1] + r.n[2] + r.n[3]) * 1e8) : null;
  r.b = v.b.e != null || v.b.w != null ? [ym(p), uk(v.b.w ?? v.b.e), uk(v.b.e ?? v.b.w), uk(v.b.l)] : n.b || null; if (v.u && v.u !== 'KRW') r.u = v.u; if (o && o.p && pm(o.p.e) > p) r.p = o.p; return r.n.length || r.o.length ? r : o;
}
async function fin(C) {
  const J = n => { try { return JSON.parse(fs.readFileSync(path.join(FREE, n + '.json'), 'utf8')); } catch { return null; } }, KR = J('kr'), mt = J('fin/meta'); if (!KR || !mt) return '조각 없음';
  const st = read('finq') || { seen: [], todo: [] }, seen = new Set(st.seen), fm = new Map(KR.list.map(x => [x[0], x[4] || 12])), S = {};
  for (const f of (await list({ bgn_de: back(st.t ? 5 : 45), end_de: back(0), pblntf_ty: 'A' })).reverse()) {
    const m = f.report_nm.match(/(?:사업|반기|분기)보고서\s*\((\d{4})\.(\d\d)\)/), c = f.stock_code?.trim(); if (!c || !m || seen.has(f.rcept_no) || !fm.has(c)) continue; seen.add(f.rcept_no); st.todo.push([f.rcept_no, c, f.corp_code, +m[1], +m[2], 0]);
  }
  let n = 0, no = 0; const lim = +(process.env.FIN_LIM || 600);
  while (st.todo.length && n + no < lim) {
    const T = st.todo.shift(), [, c, cc, y, m] = T, q = 4 - ((fm.get(c) - m + 12) % 12) / 3, p = y * 12 + m - 1; if (![1, 2, 3, 4].includes(q)) { no++; continue; }
    const Q = { corp_code: cc, bsns_year: Math.floor((p - (3 * q - 1)) / 12), reprt_code: ['', '11013', '11012', '11014', '11011'][q] }; let L = null, con = 1;
    try { L = await api('fnlttSinglAcntAll', { ...Q, fs_div: 'CFS' }); if (!L) { con = 0; L = await api('fnlttSinglAcntAll', { ...Q, fs_div: 'OFS' }); } } catch (e) { if (e instanceof KeyError) { st.todo.unshift(T); break; } no++; if (++T[5] < 4) st.todo.push(T); continue; }
    if (!L) { no++; if (++T[5] < 30) st.todo.push(T); if (st.todo.every(x => x[5])) break; continue; }                 // 아직 정리 전(보통 몇 시간) — 다음 시간에 다시
    const i = finShard(c), s = S[i] ||= J('fin/' + i) || { m: {} }, r = finApply(s.m[c], p, q, finParse(L.list), con); if (r) { s.m[c] = r; if (r.e > mt.e) mt.e = r.e; n++; }
  }
  for (const i in S) fs.writeFileSync(path.join(FREE, 'fin', i + '.json'), JSON.stringify({ t: Date.now(), m: S[i].m }));
  if (n) fs.writeFileSync(path.join(FREE, 'fin', 'meta.json'), JSON.stringify({ ...mt, t: Date.now(), api: Date.now() }));
  write('finq', { t: Date.now(), seen: [...seen].slice(-6000), todo: st.todo, list: [] }); return n + '곳 (남은 것 ' + st.todo.length + ')';
}

/* 발표 당일 숫자 — ① 영업(잠정)실적(공정공시) = 이번 석 달 ② 매출액또는손익구조30%(대규모법인은15%)이상변동 = 1년치 (4분기 = 1년 − 3분기 누적)
   거래소 서식은 칸 차례가 늘 같아서(삼성전자·아모레퍼시픽·유비온 원문으로 확인, 2026-12-27) 칸 글자만 읽음. 정기보고서가 나오면 위 fin 이 확정 숫자로 바꿈 */
const cellT = h => h.replace(/<[^>]+>/g, ' ').replace(/&nbsp;|&#160;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
const UNIT = { 조: 1e12, 억: 1e8, 백만: 1e6, 천: 1e3, '': 1 }, DAYK = /^\d{4}-\d\d-\d\d$/, nv = s => num(String(s ?? '').replace(/^\s*[△▲]\s*/, '-').replace(/^\((.+)\)$/, '-$1')), days = (a, b) => (Date.parse(b) - Date.parse(a)) / 864e5;
function preParse(x) {                           // → { e '2026-12', k 'q' 석 달 | 'y' 1년, con 연결 1·별도 0 (모르면 null), r, o, n 원 }
  const C = [...x.matchAll(/<(TD|TH|TE|TU)\b[^>]*>([\s\S]*?)<\/\1>/gi)].map(m => cellT(m[2])), unit = i => { const m = (C.slice(i).find(c => /단위\s*[:：]/.test(c)) || '').match(/단위\s*[:：]\s*(조|억|백만|천)?\s*원/); return m ? UNIT[m[1] || ''] : null; };
  const y0 = C.findIndex(c => /^3\.\s*매출액\s*또는\s*손익구조\s*변동\s*내용/.test(c)), out = (e, k, con, u, f) => { const v = { e, k, con }; for (const [n, r] of [['r', /^-?\s*매출액(\s*\(.*\))?$/], ['o', /^-?\s*영업이익$/], ['n', /^-?\s*당기순이익$/]]) { const a = f(r); v[n] = a == null ? null : a * u; } return v.r != null || v.o != null || v.n != null ? v : null; };
  if (y0 >= 0) {
    const g = r => { const i = C.findLastIndex((c, i) => i < y0 && r.test(c)); return i < 0 ? '' : C[i + 1]; }, a = g(/^-?\s*시작일$/), b = g(/^-?\s*종료일$/), t = g(/재무제표의\s*종류/), u = unit(y0); if (!DAYK.test(a) || !DAYK.test(b) || days(a, b) < 350 || days(a, b) > 380 || !u) return null;
    return out(b.slice(0, 7), 'y', /연결/.test(t) ? 1 : 0, u, r => { const i = C.findIndex((c, i) => i > y0 && r.test(c)); return i < 0 ? null : nv(C[i + 1]); });
  }
  const i = C.findIndex((c, i) => c === '당기실적' && DAYK.test(C[i + 1] || '') && DAYK.test(C[i + 3] || '')); if (i < 0) return null;
  const a = C[i + 1], b = C[i + 3], u = unit(i); if (days(a, b) < 85 || days(a, b) > 95 || !u) return null;                                       // 한 달치·반년치만 낸 것은 뺌
  return out(b.slice(0, 7), 'q', null, u, r => { const j = C.findIndex((c, j) => j > i && r.test(c) && C[j + 1] === '당해실적'); return j < 0 ? null : nv(C[j + 2]); });
}
function preApply(o, v, f) {                     // 확정 분기 바로 다음 분기만, 연결은 연결끼리
  if (!o || pm(v.e) !== pm(o.e) + 3 || v.con !== o.c || (v.k === 'y' && o.q !== 3)) return false;
  const P = o.p && o.p.e === v.e ? o.p : {}, p = { e: v.e, d: dash(f.rcept_dt), no: f.rcept_no };
  for (const [k, i] of [['r', 0], ['o', 1], ['n', 2]]) { const x = v[k] == null ? null : v.k === 'q' ? uk(v[k]) : o.d[i] == null ? null : uk(v[k] - o.d[i] * 1e8); p[k] = x ?? P[k] ?? null; }
  const y = v.k === 'y' ? [uk(v.r), uk(v.o), uk(v.n)] : null; if (y || P.y) p.y = y || P.y; o.p = p; return true;
}
async function pre(C) {
  const J = n => { try { return JSON.parse(fs.readFileSync(path.join(FREE, n + '.json'), 'utf8')); } catch { return null; } }, mt = J('fin/meta'); if (!mt) return '조각 없음';
  const st = read('preq') || { seen: [], todo: [] }, seen = new Set(st.seen), b = back(st.t ? 3 : 10), e = back(0), S = {}, F = [];
  for (const t of ['I002', 'I001']) F.push(...await list({ bgn_de: b, end_de: e, pblntf_ty: 'I', pblntf_detail_ty: t }));
  for (const f of F.sort((x, y) => (x.rcept_no < y.rcept_no ? -1 : 1))) {
    const r = f.report_nm.replace(/\s/g, ''), c = f.stock_code?.trim(); if (!c || seen.has(f.rcept_no) || /자회사/.test(r) || !/영업\(잠정\)실적|매출액또는손익구조/.test(r)) continue;
    seen.add(f.rcept_no); st.todo.push([{ rcept_no: f.rcept_no, rcept_dt: f.rcept_dt }, c, /영업\(잠정\)실적/.test(r) ? (/연결/.test(r) ? 1 : 0) : null, 0]);
  }
  let n = 0, no = 0; const L = st.todo; st.todo = [];
  for (const T of L) {
    const [f, c, con] = T; if (n + no >= +(process.env.PRE_LIM || 500)) { st.todo.push(T); continue; }
    try {
      const z = await raw('document.xml', { rcept_no: f.rcept_no }); if (z.length < 100 || z.readUInt16LE(0) !== 0x4b50) { const m = z.toString('utf8', 0, 600).match(/status\W+(\d{3})/); if (m && ['010', '011', '012', '020', '800', '901'].includes(m[1])) throw new KeyError('document ' + m[1]); throw new Error('원문 없음'); }
      const d = unzipRaw(z), x = /euc-kr|ks_c_5601/i.test(d.toString('latin1', 0, 1500)) || d.toString('utf8').includes('\ufffd') ? new TextDecoder('euc-kr').decode(d) : d.toString('utf8'), v = preParse(x); if (!v) { no++; continue; } if (con != null) v.con = con;
      const i = finShard(c), s = S[i] ||= J('fin/' + i) || { m: {} }; if (preApply(s.m[c], v, f)) n++; else { no++; if (!n) delete S[i]; }
    } catch (e) { if (e instanceof KeyError) { st.todo.push(T); break; } no++; if (++T[3] < 6) st.todo.push(T); }                                      // 원문이 아직 안 올라왔으면 다음 시간에
  }
  if (n) { for (const i in S) fs.writeFileSync(path.join(FREE, 'fin', i + '.json'), JSON.stringify({ t: Date.now(), m: S[i].m })); fs.writeFileSync(path.join(FREE, 'fin', 'meta.json'), JSON.stringify({ ...mt, t: Date.now(), api: Date.now() })); }
  write('preq', { t: Date.now(), seen: [...seen].slice(-6000), todo: st.todo, list: [] }); return n + '곳 (안 쓴 것 ' + no + ', 남은 것 ' + st.todo.length + ')';
}

const did = {}, bad = [];
try {
  const C = await corp(); did.corp = C.list.length;
  for (const [k, f] of [['own', own], ['buy', buy], ['ipo', ipo], ['div', () => div(C)], ['fin', () => fin(C)], ['pre', () => pre(C)]]) {
    try { did[k] = await f(); } catch (e) { if (e instanceof KeyError) throw e; bad.push(k + ': ' + e.message); }
  }
} catch (e) { bad.push(String(e.message).split(KEY).join('***')); }
write('meta', { t: Date.now(), did, bad, calls, list: [] });
console.log('모음', JSON.stringify(did), '· 부른 횟수', calls); bad.forEach(b => console.log('::warning::' + b));
if (!Object.keys(did).length) process.exit(1);
