// 열쇠 없이 모으는 공식 자료 (2026-12-27) — GitHub 작업 dart.yml 이 돌림. 결과: data 가지 free/*.json → 앱 '투자 정보'
//   rate   한국·일본·미국 기준금리 (BIS 정책금리, 매주 수요일쯤 갱신)
//   ipocal 청약 달력 (DART 공모정보 › 청약 달력(지분증권))
//   disc   최근 3주 공시 중 지분 5%·자사주·배당·증자·실적 (DART 최근공시 화면 — 제목·낸 사람·날짜만, 내용은 원문 링크)
//   earn   실적 발표일: 한국 = DART 영업(잠정)실적 공시일, 미국 = SEC 8-K 2.02 항목. 앞으로 것은 '작년 같은 분기 + 52주'로 어림
//   kr·jp·us 종목 이름표: DART 기업개황 › 엑셀일괄 · EDINET 코드 목록(PDL1.0) · SEC company_tickers — 한 주에 한 번
// 한 곳이 안 되면 그것만 건너뛰고 지난 자료를 그대로 둔다. 요청은 천천히, 하루 몇 번만.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { createRequire } from 'node:module';

const OUT = process.argv[2] || 'out', FORCE = process.env.FORCE === '1', GAP = +(process.env.GAP || 700);
const BASE = { dart: process.env.DART_WEB || 'https://dart.fss.or.kr', bis: process.env.BIS_WEB || 'https://stats.bis.org', sec: process.env.SEC_WEB || 'https://www.sec.gov', secd: process.env.SECD_WEB || 'https://data.sec.gov', edi: process.env.EDI_WEB || 'https://disclosure2dl.edinet-fsa.go.jp' };
const UA = 'holiday-calendar/1.0 (nope2027@users.noreply.github.com)', UA_SEC = 'nope2027 holiday-calendar nope2027@users.noreply.github.com';   // SEC 가 정한 꼴: 이름 + 연락처 메일
fs.mkdirSync(OUT, { recursive: true });
const sleep = ms => new Promise(r => setTimeout(r, ms)), DAY = 864e5;
const NOW = +(process.env.NOW || Date.now()), kst = new Date(NOW + 9 * 36e5), today = kst.toISOString().slice(0, 10);   // 한국 날짜
const add = (k, n) => new Date(Date.parse(k + 'T00:00:00Z') + n * DAY).toISOString().slice(0, 10), diff = (a, b) => Math.round((Date.parse(a) - Date.parse(b)) / DAY);
const wd = k => new Date(k + 'T00:00:00Z').getUTCDay();
const read = n => { try { return JSON.parse(fs.readFileSync(path.join(OUT, n + '.json'), 'utf8')); } catch { return null; } };
const write = (n, o) => fs.writeFileSync(path.join(OUT, n + '.json'), JSON.stringify(o));
const meta = read('meta') || { ok: {}, err: {} }; meta.ok ||= {}; meta.err ||= {}; meta.days ||= {};
let calls = 0;
async function get(u, gap = GAP, raw = false) {
  for (let i = 0; ; i++) {
    try {
      calls++; await sleep(gap);
      const r = await fetch(u, { signal: AbortSignal.timeout(raw ? 240000 : 30000), headers: { 'User-Agent': u.startsWith(BASE.sec) || u.startsWith(BASE.secd) ? UA_SEC : UA, 'Accept-Encoding': 'gzip, deflate' } });
      if (!r.ok) { const b = i ? '' : text(await r.text().catch(() => '')).slice(0, 300); if (b) console.log(new URL(u).host, r.status, b); throw Object.assign(new Error('HTTP ' + r.status), { st: r.status }); }
      return raw ? Buffer.from(await r.arrayBuffer()) : await r.text();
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
  let o = read('disc') || {}; if (o.v !== 2) { o = { v: 2, list: [] }; meta.days = {}; } const C = codes(), have = new Set(o.list.map(x => x.no)), days = [], now = NOW; let n = 0;
  for (let d = add(today, o.list.length ? -7 : -20); d <= today; d = add(d, 1)) {                                    // 다 받은 지난날은 건너뜀
    const at = meta.days[d] || 0; if (wd(d) % 6 === 0 || at > Date.parse(d + 'T15:00:00Z')) continue; days.push(d);
  }
  for (const d of days) {
    for (const k of ['Y', 'K', 'O']) for (const x of await dayList(k, d)) {
      if (have.has(x.no) || /^\[첨부(정정|추가)\]/.test(x.r)) continue; const r = x.r.replace(/\s/g, ''), fix = /^\[[^\]]*정정\]/.test(r), q = r.replace(/^\[[^\]]*\]/, ''), kd = (KIND.find(z => z[1].test(q)) || [])[0];
      if (!kd || (kd !== 'own' && /자회사의주요경영사항|종속회사의주요경영사항/.test(q)) || (k === 'O') !== (kd === 'own')) continue;
      const c = C.get(x.n) || '', t = x.r.replace(/^\[[^\]]*\]\s*/, '').replace(/^주요사항보고서\s*\((.+)\)$/, '$1').replace(/^주식등의대량보유상황보고서\s*\((.+)\)$/, '$1').slice(0, 60);
      have.add(x.no); n++; o.list.push({ no: x.no, d: x.d, tm: x.tm, mk: x.mk, cc: x.cc, ...(c ? { c } : {}), n: x.n, k: kd, r: t, ...(kd === 'own' ? { w: x.w.slice(0, 40) } : {}), ...(fix ? { fx: 1 } : {}) });
    }
    meta.days[d] = now;
  }
  for (const x of o.list) if (!x.c && C.get(x.n)) x.c = C.get(x.n);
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
  const C = codes(); for (const s of S.list) s.c ||= C.get(s.n) || '';
  S.t = NOW; write('earnkr', S);
  const ev = []; for (const s of S.list) { for (const d of events(s.p.map(q => q[0]), add(today, -4), add(today, 100))) ev.push([d, s.c, s.cc, s.n, s.mk, 0, '']); for (const q of s.p) if (q[0] >= add(today, -30)) ev.push([q[0], s.c, s.cc, s.n, s.mk, 1, q[1]]); }
  ev.sort((a, b) => (a[0] < b[0] ? -1 : 1)); return { ev, n };
}
// 미국 종목 → SEC 회사 번호(CIK) · 2026-12-27 sec.gov/files/company_tickers.json. 목록에 없는 종목만 그 파일을 다시 받음. 쉼표 뒤 = 지주회사로 바뀌기 전 번호
const US_CIK = 'AAPL:320193 MSFT:789019 NVDA:1045810 GOOGL:1652044 AMZN:1018724 SPCX:1181412 META:1326801 TSLA:1318605 AVGO:1730168 LLY:59478 BRK_B:1067983 ANT:2130357 WMT:104169 JPM:19617 MU:723125 V:1403161 AMD:2488 JNJ:200406 XOM:2115436,34088 MA:1141391 ABBV:1551152 COST:909832 KO:21344 CVX:93410 PG:80424 PLTR:1321655 CSCO:858877 HD:354950 MRK:310158 BAC:70858 GE:40545 ORCL:1341439 UNH:731766 PANW:1327567 INTC:50863 PM:1413329 RTX:101829 MS:895421 TMO:97745 AMGN:318154 CAT:18230 AMAT:6951 TXN:97476 NFLX:1065280 WFC:72971 LIN:1707925 LRCX:707549 GS:886982 IBM:51143 GILD:882095 CRWD:1535527 DIS:1744489 AXP:4962 ANET:1596532 MCD:63908 PEP:77476 VZ:732712 GEV:1996810 DELL:1571996 C:831001 ABT:1800 WELL:766704 QCOM:804328 APH:820313 NEE:753308 UNP:100885 BLK:2012383 TMUS:1283699 KLAC:319201 DE:315189 ARM:1973239 SHOP:1594805 WMB:107263 CRM:1108524 PFE:78003 ISRG:1035267 SPGI:64040 BKNG:1075531 LOW:60667 HON:773840 BA:12927 SCHW:316709 ETN:1551182 BSX:885725 SYK:310764 VRTX:875320 PGR:80661 COP:1163165 LMT:936468 UBER:1543151 ADI:6281 SBUX:829224 PLD:1045609 BMY:14272 CMCSA:1166691 T:732717 SO:92122 DUK:1326160 MO:764180 CB:896159 ADBE:796343 NOW:1373715 INTU:896878 APP:1751008 MRVL:1835632 HOOD:1783879 COIN:1679788 MSTR:1050446 CEG:1868275 VST:1692819 NEM:1164727 FCX:831259 KKR:1404912 APO:1858681 COF:927628 ICE:1571949 CME:1156375 MCK:927653 HCA:860730 CVS:64803 ELV:1156039 CI:1739940 TJX:109198 ABNB:1559720 DASH:1792789 SNPS:883241 CDNS:813672 ADP:8670 PH:76334 GD:40533 NOC:1133421 HWM:4281 TT:1466258 MMM:66740 FDX:1048911 UPS:1090727 WM:823768 ECL:31462 SHW:89800 EOG:821189 SLB:87347 KMI:1506307 OKE:1039684 AMT:1053507 EQIX:1101239 SPG:1063761 O:726728 PNC:713676 USB:36104 MRSH:62709 AON:315293 MDT:1613103 ZTS:1555280 REGN:872589 PYPL:1633917 NKE:320187 SPOT:1639920 MELI:1099590 NU:1691493 CRH:849395 RDDT:1713445 SNOW:1640147 NET:1477333 DDOG:1561550 CRWV:1769628 VRT:1674101 SMCI:1375365 WDC:106040 SNDK:2023554';
async function earnUs(old) {
  if (old && !FORCE && NOW - (meta.ok.sec || 0) < 20 * 36e5) return old;
  globalThis.window = {}; createRequire(import.meta.url)('../data.js'); const U = globalThis.window.HOLIDAY_DATA.heatmap.us, K = [...new Set((U.list + ' ' + (U.more || '')).split(/\s+/).map(x => x.split(':')[0]).filter(Boolean))];
  const T = {}; for (const m of US_CIK.matchAll(/(?:^|\s)([A-Z][A-Z_]*):([\d,]+)/g)) T[m[1]] = m[2].split(',');
  if (K.some(k => !T[k])) try { for (const x of Object.values(JSON.parse(await get(BASE.sec + '/files/company_tickers.json', 200)))) T[x.ticker.replace('-', '_')] ||= [x.cik_str]; } catch (e) { console.log(e.message); }
  const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }), ev = [], miss = []; let ok = 0;
  for (const k of K) {
    const cik = T[k]; if (!cik) { miss.push(k); continue; }
    const R = []; try { for (const c of cik) R.push([c, JSON.parse(await get(BASE.secd + '/submissions/CIK' + String(c).padStart(10, '0') + '.json', 160)).filings.recent]); } catch (e) { if (!R.length) { if (!ok && miss.length > 4) throw e; miss.push(k); continue; } }
    ok++; const P = [];
    for (const [c, r] of R) r.form.forEach((f, i) => { if (f !== '8-K' || !/2\.02/.test(r.items[i] || '')) return; const a = Object.fromEntries(fmt.formatToParts(new Date(r.acceptanceDateTime[i])).map(x => [x.type, x.value])), d = a.year + '-' + a.month + '-' + a.day, h = +a.hour + a.minute / 60; if (d >= add(today, -420) && !P.some(q => Math.abs(diff(q[0], d)) <= 3)) P.push([d, h < 9.5 ? 'am' : h >= 16 ? 'pm' : '', 'https://www.sec.gov/Archives/edgar/data/' + c + '/' + r.accessionNumber[i].replace(/-/g, '') + '/' + (r.primaryDocument[i] || '')]); });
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

/* 5) 종목 이름표 */
function unzip(b, re) {                                                                                                // 압축 파일에서 이름이 맞는 첫 파일
  let e = b.length - 22; while (e >= 0 && b.readUInt32LE(e) !== 0x06054b50) e--; if (e < 0) throw new Error('zip 이 아님');
  for (let p = b.readUInt32LE(e + 16), i = b.readUInt16LE(e + 10); i > 0; i--) {
    const nl = b.readUInt16LE(p + 28), o = b.readUInt32LE(p + 42);
    if (re.test(b.toString('latin1', p + 46, p + 46 + nl))) { const s = o + 30 + b.readUInt16LE(o + 26) + b.readUInt16LE(o + 28), z = b.subarray(s, s + b.readUInt32LE(p + 20)); return b.readUInt16LE(p + 10) ? zlib.inflateRawSync(z) : z; }
    p += 46 + nl + b.readUInt16LE(p + 30) + b.readUInt16LE(p + 32);
  }
  throw new Error('zip 안에 없음');
}
let codeMap = null;
function codes() { return codeMap ||= new Map(((read('kr') || {}).list || []).map(x => [x[1], x[0]])); }                // 공시회사명 → 종목 코드
const idx = L => { const m = {}; return v => (v in m ? m[v] : (m[v] = L.push(v) - 1)); };
async function kr() {                                                                                                  // [코드, 이름, 유|코|넥, 업종 번호, 결산월, 영문]
  const x = unzip(await get(BASE.dart + '/dsae001/downloadExcel.do', GAP, true), /sheet1\.xml$/), L = [], ind = [], ix = idx(ind); let head = null;
  const dec = t => t.replace(/&#(\d+);/g, (m, c) => String.fromCodePoint(+c)).replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&').trim();
  for (let a = x.indexOf('<row '), b; a >= 0 && (b = x.indexOf('</row>', a)) > 0; a = x.indexOf('<row ', b)) {
    const c = {}; for (const m of x.toString('utf8', a, b).matchAll(/<c r="([A-Z])\d+"[^>]*><is><t[^>]*>([\s\S]*?)<\/t>/g)) c[m[1]] = dec(m[2]);
    if (!head) { head = c; if (c.C !== '공시회사명' || c.D !== '종목코드' || c.F !== '법인구분' || c.N !== '업종명') throw new Error('기업개황 모양이 다름: ' + Object.values(c).join(',').slice(0, 80)); continue; }
    const mk = { 유가증권시장: '유', 코스닥시장: '코', 코넥스시장: '넥' }[c.F]; if (!mk || !/^[0-9][0-9A-Z]{5}$/.test(c.D || '') || !c.C) continue;
    L.push([c.D, c.C, mk, ix(c.N || ''), +c.P || 0, (c.B || '').replace(/[\s,.]*\b(co|corp|corporation|inc|ltd|limited|company)\b[\s,.]*/gi, ' ').replace(/[\s,.]+$/, '').trim().slice(0, 40)]);
  }
  if (L.length < +(process.env.KR_MIN || 2000)) throw new Error('기업개황 상장사 ' + L.length); L.sort((a, b) => (a[0] < b[0] ? -1 : 1)); write('kr', { t: NOW, ind, list: L }); codeMap = null; return L.length + '곳';
}
// 가나 → 소리 열쇠(영문 소문자): 앱에서 한글로 쳐도 찾게. 탁음·반탁음·긴소리를 뭉갬 (トヨタ·도요타·토요타 → toyota)
const KANA = {}; for (const [k, r] of [['アイウエオ', ''], ['カキクケコ', 'k'], ['ガギグゲゴ', 'k'], ['サシスセソ', 's'], ['ザジズゼゾ', 's'], ['ナニヌネノ', 'n'], ['ハヒフヘホ', 'h'], ['バビブベボ', 'p'], ['パピプペポ', 'p'], ['マミムメモ', 'm'], ['ラリルレロ', 'r']]) [...k].forEach((c, i) => { KANA[c] = r + 'aiueo'[i]; });
Object.assign(KANA, { タ: 'ta', チ: 'si', ツ: 'su', テ: 'te', ト: 'to', ダ: 'ta', ヂ: 'si', ヅ: 'su', デ: 'te', ド: 'to', ヤ: 'ya', ユ: 'yu', ヨ: 'yo', ワ: 'wa', ヲ: 'o', ン: 'n', ヴ: 'pu', ヰ: 'i', ヱ: 'e' });
function kanaKey(t) {
  let o = ''; for (const c of t.normalize('NFKC')) {
    const y = { ャ: 'a', ュ: 'u', ョ: 'o' }[c], v = { ァ: 'a', ィ: 'i', ゥ: 'u', ェ: 'e', ォ: 'o' }[c];
    if (y) o = /si$/.test(o) ? o.slice(0, -1) + y : o.replace(/[ie]$/, '') + 'y' + y; else if (v) o = /hu$/.test(o) ? o.slice(0, -2) + 'p' + v : /(^|[aeiou])u$/.test(o) ? o.slice(0, -1) + 'w' + v : o.replace(/[aiueo]$/, '') + v;
    else if (KANA[c]) o += KANA[c]; else if (/[0-9A-Za-z]/.test(c)) o += c.toLowerCase();
  }
  return o.replace(/ou/g, 'o').replace(/([aiueo])\1+/g, '$1');
}
async function jp() {                                                                                                  // [코드, 이름, 영문, 소리 열쇠, 업종 번호, 결산월]
  const T = new TextDecoder('shift_jis').decode(unzip(await get(BASE.edi + '/searchdocument/codelist/Edinetcode.zip', GAP, true), /\.csv$/i)).split(/\r?\n/), row = l => [...l.matchAll(/(?:^|,)(?:"((?:[^"]|"")*)"|([^,]*))/g)].map(m => (m[1] ?? m[2] ?? '').replace(/""/g, '"').trim());
  const H = row(T[1]), at = re => H.findIndex(h => re.test(h)), I = { li: at(/^上場区分/), n: at(/^提出者名$/), e: at(/^提出者名（英字）/), y: at(/^提出者名（ヨミ）/), g: at(/^提出者業種/), c: at(/^証券コード/), m: at(/^決算日/) }; if (Object.values(I).some(v => v < 0)) throw new Error('EDINET 모양이 다름: ' + H.join(',').slice(0, 100));
  const L = [], ind = [], ix = idx(ind), seen = new Set();
  for (const r of T.slice(2).map(row)) {
    if (r[I.li] !== '上場') continue; const c = (r[I.c] || '').match(/^([0-9][0-9A-Z]{3})0$/); if (!c || seen.has(c[1])) continue; seen.add(c[1]);
    const n = r[I.n].normalize('NFKC').replace(/株式会社|（株）|\(株\)/g, '').replace(/\s+/g, ' ').trim(), e = r[I.e].normalize('NFKC').replace(/[\s,.]*\b(co|corp|corporation|inc|ltd|limited|company|kabushiki kaisha|k\.k)\b[\s,.]*/gi, ' ').replace(/[\s,.]+$/, '').trim();
    L.push([c[1], n, e.slice(0, 44), kanaKey(r[I.y].normalize('NFKC').replace(/カブシキ[ガカ]イシャ/g, '')).slice(0, 26), ix(r[I.g]), +(r[I.m].match(/^(\d+)月/) || [])[1] || 0]);
  }
  if (L.length < +(process.env.JP_MIN || 3000)) throw new Error('EDINET 상장사 ' + L.length); L.sort((a, b) => (a[0] < b[0] ? -1 : 1)); write('jp', { t: NOW, ind, list: L }); return L.length + '곳';
}
async function us() {                                                                                                  // [종목, 이름] 큰 회사부터 5,000곳
  const L = [], seen = new Set(); for (const x of Object.values(JSON.parse(await get(BASE.sec + '/files/company_tickers.json', 300)))) { if (L.length >= 5000 || seen.has(x.cik_str) || !/^[A-Z][A-Z.-]{0,5}$/.test(x.ticker)) continue; seen.add(x.cik_str); L.push([x.ticker.replace('-', '_'), x.title.slice(0, 40)]); }
  if (L.length < +(process.env.US_MIN || 3000)) throw new Error('SEC 이름표 ' + L.length); write('us', { t: NOW, list: L }); return L.length + '곳';
}

const did = {};
for (const [k, f, h] of [['kr', kr, 166], ['jp', jp, 166], ['us', us, 166], ['rate', rate, 20], ['ipocal', ipocal, 5], ['disc', disc, 1.6], ['earn', earn, 1.6]]) {
  if (!FORCE && NOW - (meta.ok[k] || 0) < h * 36e5) { did[k] = '쉼'; continue; }
  try { did[k] = await f(); meta.ok[k] = NOW; delete meta.err[k]; } catch (e) { meta.err[k] = [NOW, String(e.message).slice(0, 160)]; console.log('::warning::' + k + ': ' + String(e.message).slice(0, 200)); }
}
meta.t = NOW; meta.calls = calls; write('meta', meta); console.log('모음', JSON.stringify(did, null, 1), '요청', calls);
