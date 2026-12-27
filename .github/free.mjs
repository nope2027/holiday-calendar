// 열쇠 없이 모으는 공식 자료 (2026-12-27) — GitHub 작업 dart.yml 이 돌림. 결과: data 가지 free/*.json → 앱 '투자 정보'
//   rate   한국·일본·미국 기준금리 (BIS 정책금리, 매주 수요일쯤 갱신)
//   ipocal 청약 달력 (DART 공모정보 › 청약 달력(지분증권))
//   disc   최근 3주 공시 중 지분 5%·자사주·배당·증자·실적 (DART 최근공시 화면 — 제목·낸 사람·날짜만, 내용은 원문 링크)
//   earn   실적 발표일: 한국 = DART 영업(잠정)실적 공시일, 미국 = SEC 8-K 2.02 항목. 앞으로 것은 '작년 같은 분기 + 52주'로 어림
// 한 곳이 안 되면 그것만 건너뛰고 지난 자료를 그대로 둔다. 요청은 천천히, 하루 몇 번만.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const OUT = process.argv[2] || 'out', FORCE = process.env.FORCE === '1', GAP = +(process.env.GAP || 700);
const BASE = { dart: process.env.DART_WEB || 'https://dart.fss.or.kr', bis: process.env.BIS_WEB || 'https://stats.bis.org', sec: process.env.SEC_WEB || 'https://www.sec.gov', secd: process.env.SECD_WEB || 'https://data.sec.gov' };
const UA = 'holiday-calendar/1.0 (nope2027@users.noreply.github.com)';
fs.mkdirSync(OUT, { recursive: true });
const sleep = ms => new Promise(r => setTimeout(r, ms)), DAY = 864e5;
const NOW = +(process.env.NOW || Date.now()), kst = new Date(NOW + 9 * 36e5), today = kst.toISOString().slice(0, 10);   // 한국 날짜
const add = (k, n) => new Date(Date.parse(k + 'T00:00:00Z') + n * DAY).toISOString().slice(0, 10), diff = (a, b) => Math.round((Date.parse(a) - Date.parse(b)) / DAY);
const wd = k => new Date(k + 'T00:00:00Z').getUTCDay();
const read = n => { try { return JSON.parse(fs.readFileSync(path.join(OUT, n + '.json'), 'utf8')); } catch { return null; } };
const write = (n, o) => fs.writeFileSync(path.join(OUT, n + '.json'), JSON.stringify(o));
const meta = read('meta') || { ok: {}, err: {} }; meta.ok ||= {}; meta.err ||= {}; meta.days ||= {};
let calls = 0;
async function get(u, gap = GAP) {
  for (let i = 0; ; i++) {
    try {
      calls++; await sleep(gap);
      const r = await fetch(u, { signal: AbortSignal.timeout(30000), headers: { 'User-Agent': UA, 'Accept-Encoding': 'gzip, deflate' } });
      if (!r.ok) throw Object.assign(new Error('HTTP ' + r.status), { st: r.status });
      return await r.text();
    } catch (e) {
      if (i >= 2 || (e.st >= 400 && e.st < 500 && e.st !== 429)) throw new Error(new URL(u).host + ' ' + String(e.cause?.code || e.message));
      await sleep(3000 * (i + 1));
    }
  }
}
const text = s => String(s || '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();

/* 1) 기준금리 */
async function rate() {
  const L = (await get(BASE.bis + '/api/v1/data/WS_CBPOL/D.KR+JP+US/all?startPeriod=' + add(today, -800) + '&detail=dataonly&format=csv')).trim().split(/\r?\n/);
  const row = l => [...l.matchAll(/("(?:[^"]|"")*"|[^,]*)(?:,|$)/g)].map(m => m[1].replace(/^"|"$/g, '')), H = row(L[0]), ix = k => H.indexOf(k), o = { t: NOW, last: {}, h: {} };
  const A = ix('REF_AREA'), T = ix('TIME_PERIOD'), V = ix('OBS_VALUE'); if (A < 0 || T < 0 || V < 0) throw new Error('BIS 모양이 다름: ' + H.join(','));
  const R = L.slice(1).map(row).filter(r => /^\d{4}-\d\d-\d\d$/.test(r[T]) && r[V] !== '' && isFinite(+r[V])).sort((a, b) => (a[T] < b[T] ? -1 : 1));
  for (const r of R) { const c = r[A], v = +r[V], h = o.h[c] ||= []; if (!h.length || h[h.length - 1][1] !== v) h.push([r[T], v]); o.last[c] = r[T]; }
  if (!o.h.KR || !o.h.JP) throw new Error('BIS 한국·일본 없음'); write('rate', o); return Object.keys(o.h).map(c => c + ' ' + o.h[c][o.h[c].length - 1][1] + '~' + o.last[c]).join(' ');
}

/* 2) 청약 달력 — 이번 달부터 석 달 */
async function ipocal() {
  const M = new Map(), y0 = kst.getUTCFullYear(), m0 = kst.getUTCMonth(); let cells = 0;
  for (let i = -1; i < 3; i++) {
    const d = new Date(Date.UTC(y0, m0 + i, 1)), y = d.getUTCFullYear(), m = d.getUTCMonth() + 1, h = await get(BASE.dart + '/dsac008/main.do?year=' + y + '&month=' + m);
    for (const c of h.split(/<li class="day/).slice(1)) {
      const n = +((c.match(/class="date">\s*(\d+)/) || [])[1] || 0); if (!n) continue; cells++;
      for (const a of c.matchAll(/<a [\s\S]*?<\/a>/g)) {
        const no = (a[0].match(/r_(\d{14})|rcpNo=(\d{14})/) || []).slice(1).find(Boolean), cc = (a[0].match(/class="gm (\d{8})/) || [])[1] || '', mk = (a[0].match(/>\s*([유코넥기])\s*<\/span>/) || [])[1] || '';
        const t = text(a[0].replace(/<span class="tagCom[\s\S]*?<\/span>/, '')), nm = t.replace(/\s*\[(시작|종료)\]\s*$/, ''), k = /\[시작\]/.test(t) ? 's' : /\[종료\]/.test(t) ? 'e' : '';
        if (!no || !k || !nm) continue; const x = M.get(no) || { n: nm, mk, cc, no, s: '', e: '' }; x[k] = y + '-' + String(m).padStart(2, '0') + '-' + String(n).padStart(2, '0'); M.set(no, x);
      }
    }
  }
  if (cells < 60) throw new Error('청약 달력 모양이 다름 (' + cells + '칸)');
  const L = [...M.values()].filter(x => (x.e || x.s) >= add(today, -14)).sort((a, b) => ((a.s || a.e) < (b.s || b.e) ? -1 : 1));
  write('ipocal', { t: NOW, list: L }); return L.length + '건';
}

/* 3) 최근 공시 */
const KIND = [['own', /^주식등의대량보유상황보고서/], ['buy', /자기주식(취득|처분)결정|자기주식취득신탁계약(체결|해지)결정|주식소각결정/], ['div', /^(현금ㆍ현물배당결정|주식배당결정)/], ['earn', /영업\(잠정\)실적|매출액또는손익구조/],
              ['cap', /(유상증자|무상증자|유무상증자|감자|회사합병|회사분할|회사분할합병|주식교환ㆍ이전|전환사채권발행|신주인수권부사채권발행|교환사채권발행)결정|^주식(분할|병합)결정/]];
async function dayList(k, day) {
  const L = [];
  for (let p = 1, n = 1; p <= n && p <= 12; p++) {
    const h = await get(BASE.dart + '/dsac001/main' + k + '.do?selectDate=' + day.replace(/-/g, '') + '&currentPage=' + p); n = +((h.match(/\[\d+\/(\d+)\]/) || [])[1] || 1);
    if (!/selectDate/.test(h)) throw new Error('최근공시 모양이 다름');
    for (const m of h.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)) {
      const no = (m[1].match(/rcpNo=(\d{14})/) || [])[1]; if (!no) continue;
      const td = [...m[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map(x => x[1]); if (td.length < 5) continue;
      const d = text(td[4]).replace(/\./g, '-'); if (d !== day) continue;                                         // 그날 것만
      L.push({ no, d, tm: text(td[0]), mk: (td[1].match(/>\s*([유코넥기])\s*<\/span>/) || [])[1] || '', cc: (td[1].match(/openCorpInfoNew\('(\d{8})'/) || [])[1] || '', n: text((td[1].match(/<a[\s\S]*?<\/a>/) || [''])[0]).replace(/\s+IR$/, ''), r: text(td[2]), w: text(td[3]) });
    }
  }
  return L;
}
async function disc() {
  const o = read('disc') || { list: [] }, have = new Set(o.list.map(x => x.no)), days = [], now = NOW; let n = 0;
  for (let d = add(today, o.list.length ? -7 : -20); d <= today; d = add(d, 1)) {                                    // 다 받은 지난날은 건너뜀
    const at = meta.days[d] || 0; if (wd(d) % 6 === 0 || at > Date.parse(d + 'T15:00:00Z')) continue; days.push(d);
  }
  for (const d of days) {
    for (const k of ['Y', 'K', 'O']) for (const x of await dayList(k, d)) {
      if (have.has(x.no)) continue; const r = x.r.replace(/\s/g, ''), fix = /^\[[^\]]*정정\]/.test(r), q = r.replace(/^\[[^\]]*\]/, ''), kd = (KIND.find(z => z[1].test(q)) || [])[0];
      if (!kd || (kd !== 'own' && /자회사의주요경영사항|종속회사의주요경영사항/.test(q)) || (k === 'O') !== (kd === 'own')) continue;
      have.add(x.no); n++; o.list.push({ no: x.no, d: x.d, tm: x.tm, mk: x.mk, cc: x.cc, n: x.n, k: kd, r: x.r.replace(/^주요사항보고서\s*\(([^)]+)\)$/, '$1').slice(0, 60), ...(kd === 'own' ? { w: x.w.slice(0, 40) } : {}), ...(fix ? { fx: 1 } : {}) });
    }
    meta.days[d] = now;
  }
  const lim = add(today, -21); for (const k in meta.days) if (k < add(today, -40)) delete meta.days[k];
  o.list = o.list.filter(x => x.d >= lim).sort((a, b) => (a.d !== b.d ? (a.d < b.d ? 1 : -1) : a.tm !== b.tm ? (a.tm < b.tm ? 1 : -1) : a.no < b.no ? 1 : -1)); o.t = NOW; write('disc', o);
  return '새 ' + n + ' · 모두 ' + o.list.length + ' · ' + days.length + '일';
}

/* 4) 실적 발표일 */
const EXP = 364;                                                                                                       // 52주 뒤 = 같은 요일
function events(past, from, to) {                                                                                      // past = [날짜…] → 앞으로 예상 (이미 낸 것과 12일 안이면 뺌)
  const E = []; for (const p of past) { const d = add(p, EXP); if (d >= from && d <= to && !past.some(q => q > p && Math.abs(diff(q, d)) <= 12) && !E.some(q => Math.abs(diff(q, d)) <= 6)) E.push(d); } return E;
}
async function earnKr() {
  let S = read('earnkr');
  if (!S) { S = { list: [] }; for (const l of fs.readFileSync(new URL('./seed/earnkr.txt', import.meta.url), 'utf8').split('\n')) { if (!l || l[0] === '#') continue; const [c, cc, mk, n, a, b] = l.split('|'), P = [...a.split(','), ...b.split(',')].filter(Boolean).map(x => ['2026-' + x.slice(0, 2) + '-' + x.slice(2), '']); S.list.push({ c, cc, mk, n, p: P.sort((x, y) => (x[0] < y[0] ? -1 : 1)) }); } }
  const by = new Map(S.list.map(x => [x.cc, x])); let n = 0;
  for (const x of ((read('disc') || {}).list || []).filter(x => x.k === 'earn' && !x.fx && /영업\(잠정\)실적/.test(x.r)).reverse()) {
    let s = by.get(x.cc); const con = /연결/.test(x.r); if (!s) { if (!con) continue; s = { c: '', cc: x.cc, mk: x.mk, n: x.n, p: [] }; by.set(x.cc, s); S.list.push(s); }
    if (s.p.some(q => q[0] === x.d)) { const q = s.p.find(q => q[0] === x.d); q[1] ||= x.no; continue; }
    if (s.p.length && !s.p.some(q => Math.abs(diff(add(q[0], EXP), x.d)) <= 25) && !con) continue;                       // 다달이 내는 판매 실적은 뺌
    s.p.push([x.d, x.no]); n++;
  }
  for (const s of S.list) s.p = s.p.filter(q => q[0] >= add(today, -420)).sort((x, y) => (x[0] < y[0] ? -1 : 1));
  S.t = NOW; write('earnkr', S);
  const ev = []; for (const s of S.list) { for (const d of events(s.p.map(q => q[0]), add(today, -4), add(today, 100))) ev.push([d, s.c, s.cc, s.n, s.mk, 0, '']); for (const q of s.p) if (q[0] >= add(today, -30)) ev.push([q[0], s.c, s.cc, s.n, s.mk, 1, q[1]]); }
  ev.sort((a, b) => (a[0] < b[0] ? -1 : 1)); return { ev, n };
}
async function earnUs(old) {
  if (old && !FORCE && NOW - (meta.ok.sec || 0) < 20 * 36e5) return old;
  globalThis.window = {}; createRequire(import.meta.url)('../data.js'); const U = globalThis.window.HOLIDAY_DATA.heatmap.us, K = [...new Set((U.list + ' ' + (U.more || '')).split(/\s+/).map(x => x.split(':')[0]).filter(Boolean))];
  const T = {}; for (const x of Object.values(JSON.parse(await get(BASE.sec + '/files/company_tickers.json', 200)))) T[x.ticker.replace('-', '_')] ||= x.cik_str;
  const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }), ev = [], miss = []; let ok = 0;
  for (const k of K) {
    const cik = T[k]; if (!cik) { miss.push(k); continue; }
    let r; try { r = JSON.parse(await get(BASE.secd + '/submissions/CIK' + String(cik).padStart(10, '0') + '.json', 160)).filings.recent; } catch (e) { if (!ok && miss.length > 4) throw e; miss.push(k); continue; }
    ok++; const P = [];
    r.form.forEach((f, i) => { if (f !== '8-K' || !/2\.02/.test(r.items[i] || '')) return; const a = Object.fromEntries(fmt.formatToParts(new Date(r.acceptanceDateTime[i])).map(x => [x.type, x.value])), d = a.year + '-' + a.month + '-' + a.day, h = +a.hour + a.minute / 60; if (d >= add(today, -420) && !P.some(q => Math.abs(diff(q[0], d)) <= 3)) P.push([d, h < 9.5 ? 'am' : h >= 16 ? 'pm' : '', 'https://www.sec.gov/Archives/edgar/data/' + cik + '/' + r.accessionNumber[i].replace(/-/g, '') + '/' + (r.primaryDocument[i] || '')]); });
    P.sort((x, y) => (x[0] < y[0] ? -1 : 1)); const D = P.map(q => q[0]);
    for (const d of events(D, add(today, -4), add(today, 100))) ev.push([d, k, (P.find(q => add(q[0], EXP) === d) || [])[1] || '', 0, '']);
    for (const q of P) if (q[0] >= add(today, -30)) ev.push([q[0], k, q[1], 1, q[2]]);
  }
  if (ok < K.length / 2) throw new Error('SEC ' + ok + '/' + K.length); meta.ok.sec = NOW; ev.sort((a, b) => (a[0] < b[0] ? -1 : 1)); console.log('SEC', ok, '곳 · 못 찾음', miss.join(' ')); return { t: NOW, ev };
}
async function earn() {
  const o = read('earn') || {}, k = await earnKr(); let us = o.us; const e = [];
  try { us = await earnUs(o.us); } catch (x) { e.push(x.message); }
  write('earn', { t: NOW, kr: { t: NOW, ev: k.ev }, us: us || null }); if (e.length) throw new Error(e.join(' · ')); return '한국 ' + k.ev.length + ' (새 ' + k.n + ') · 미국 ' + (us ? us.ev.length : 0);
}

const did = {};
for (const [k, f, h] of [['rate', rate, 20], ['ipocal', ipocal, 5], ['disc', disc, 1.6], ['earn', earn, 1.6]]) {
  if (!FORCE && NOW - (meta.ok[k] || 0) < h * 36e5) { did[k] = '쉼'; continue; }
  try { did[k] = await f(); meta.ok[k] = NOW; delete meta.err[k]; } catch (e) { meta.err[k] = [NOW, String(e.message).slice(0, 160)]; console.log('::warning::' + k + ': ' + String(e.message).slice(0, 200)); }
}
meta.t = NOW; meta.calls = calls; write('meta', meta); console.log('모음', JSON.stringify(did, null, 1), '요청', calls);
