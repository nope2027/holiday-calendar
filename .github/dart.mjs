// DART 공시 모으기 (2026-12-27) — GitHub 작업 dart.yml 이 평일 매시간 돌림.
// 결과: data 가지의 dart/*.json (앱 '투자 정보'가 raw 주소로 읽음)
//   corp 상장사 코드·이름 · own 5% 대량보유 보고 · buy 자사주 결정 · ipo 공모주(증권신고서) · div 사업보고서 배당 · meta 마지막 실행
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
function unzipOne(b) {
  let e = b.length - 22; while (e >= 0 && b.readUInt32LE(e) !== 0x06054b50) e--; if (e < 0) throw new Error('corpCode: zip 아님');
  const c = b.readUInt32LE(e + 16), m = b.readUInt16LE(c + 10), z = b.readUInt32LE(c + 20), o = b.readUInt32LE(c + 42), s = o + 30 + b.readUInt16LE(o + 26) + b.readUInt16LE(o + 28);
  const d = b.subarray(s, s + z); return (m === 8 ? zlib.inflateRawSync(d) : d).toString('utf8');
}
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

const did = {}, bad = [];
try {
  const C = await corp(); did.corp = C.list.length;
  for (const [k, f] of [['own', own], ['buy', buy], ['ipo', ipo], ['div', () => div(C)]]) {
    try { did[k] = await f(); } catch (e) { if (e instanceof KeyError) throw e; bad.push(k + ': ' + e.message); }
  }
} catch (e) { bad.push(String(e.message).split(KEY).join('***')); }
write('meta', { t: Date.now(), did, bad, calls, list: [] });
console.log('모음', JSON.stringify(did), '· 부른 횟수', calls); bad.forEach(b => console.log('::warning::' + b));
if (!Object.keys(did).length) process.exit(1);
