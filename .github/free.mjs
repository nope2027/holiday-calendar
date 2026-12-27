// 열쇠 없이 모으는 공식 자료 (2026-12-27) — GitHub 작업 dart.yml 이 돌림. 결과: data 가지 free/*.json → 앱 '투자 정보'
//   rate   한국·일본·미국 기준금리와 중국 LPR 1년 (BIS 정책금리 묶음 파일, 매주 수요일쯤 갱신. 안 되면 통계 API)
//   cnstat 중국 물가·PMI·생산·소매·실업·수출·M2 (중국 국가통계국 数据发布库 — 출처와 주소를 밝히고 인용. GitHub 에서 막히면 seed/cnstat.json)
//   yld    미국·일본 국채 금리 2·10·30년, 날마다 (미 재무부 · 일본 재무성 PDL1.0)
//   ipocal 청약 달력 (DART 공모정보 › 청약 달력(지분증권))
//   disc   최근 3주 공시 중 지분 5%·자사주·배당·증자·실적 (DART 최근공시 화면 — 제목·낸 사람·날짜만, 내용은 원문 링크)
//   earn   실적 발표일: 한국 = DART 영업(잠정)실적 공시일, 미국 = SEC 8-K 2.02 항목(GitHub 에서 막히면 seed/earnus.txt). 앞으로 것은 '작년 같은 분기 + 52주'로 어림
//   fin    한국 상장사 분기·연간 실적(매출·영업이익·순이익)과 자본 (OpenDART › 공시정보 활용마당 › 재무정보 일괄다운로드, 열쇠 없음) — 새 파일이 올라왔을 때만 다시 받음
//   finus  미국 회사 분기·연간 실적 (SEC XBRL frames — GitHub 에서는 막혀 seed/finus-*.json 을 옮김) · 미국 이름표도 seed/us.json
//   kr·jp·us 종목 이름표: DART 기업개황 › 엑셀일괄 · EDINET 코드 목록(PDL1.0) · SEC company_tickers — 한 주에 한 번
// 한 곳이 안 되면 그것만 건너뛰고 지난 자료를 그대로 둔다. 요청은 천천히, 하루 몇 번만.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { createRequire } from 'node:module';

const OUT = process.argv[2] || 'out', FORCE = process.env.FORCE === '1', GAP = +(process.env.GAP || 700);
const BASE = { dart: process.env.DART_WEB || 'https://dart.fss.or.kr', odart: process.env.ODART_WEB || 'https://opendart.fss.or.kr', bis: process.env.BIS_WEB || 'https://stats.bis.org', bisb: process.env.BISB_WEB || 'https://data.bis.org', sec: process.env.SEC_WEB || 'https://www.sec.gov', secd: process.env.SECD_WEB || 'https://data.sec.gov', edi: process.env.EDI_WEB || 'https://disclosure2dl.edinet-fsa.go.jp',
  ust: process.env.UST_WEB || 'https://home.treasury.gov', mof: process.env.MOF_WEB || 'https://www.mof.go.jp', nbs: process.env.NBS_WEB || 'https://data.stats.gov.cn' };
const UA = 'Mozilla/5.0 (compatible; holiday-calendar/1.0; +https://github.com/nope2027/holiday-calendar)', UA_SEC = 'nope2027 holiday-calendar nope2027@users.noreply.github.com';   // SEC 가 정한 꼴: 이름 + 연락처 메일
fs.mkdirSync(OUT, { recursive: true });
const sleep = ms => new Promise(r => setTimeout(r, ms)), DAY = 864e5;
const NOW = +(process.env.NOW || Date.now()), kst = new Date(NOW + 9 * 36e5), today = kst.toISOString().slice(0, 10);   // 한국 날짜
const add = (k, n) => new Date(Date.parse(k + 'T00:00:00Z') + n * DAY).toISOString().slice(0, 10), diff = (a, b) => Math.round((Date.parse(a) - Date.parse(b)) / DAY);
const wd = k => new Date(k + 'T00:00:00Z').getUTCDay();
const read = n => { try { return JSON.parse(fs.readFileSync(path.join(OUT, n + '.json'), 'utf8')); } catch { return null; } };
const write = (n, o) => fs.writeFileSync(path.join(OUT, n + '.json'), JSON.stringify(o));
const meta = read('meta') || { ok: {}, err: {} }; meta.ok ||= {}; meta.err ||= {}; meta.days ||= {};
let calls = 0;
async function get(u, gap = GAP, raw = false, body = null) {
  for (let i = 0; ; i++) {
    try {
      calls++; await sleep(gap);
      const r = await fetch(u, { ...(body ? { method: 'POST', body } : {}), signal: AbortSignal.timeout(raw ? 240000 : 30000), headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), 'User-Agent': u.startsWith(BASE.sec) || u.startsWith(BASE.secd) ? UA_SEC : UA, 'Accept-Encoding': 'gzip, deflate', 'Accept-Language': 'ko-KR,ko;q=0.9', ...(u.includes('/downloadFnlttZip.do') ? { Referer: BASE.odart + '/disclosureinfo/fnltt/dwld/main.do' } : {}) } });
      if (!r.ok) { const b = i ? '' : text(await r.text().catch(() => '')).slice(0, 300); if (b) console.log(new URL(u).host, r.status, b); throw Object.assign(new Error('HTTP ' + r.status), { st: r.status }); }
      return raw ? Buffer.from(await r.arrayBuffer()) : await r.text();
    } catch (e) {
      if (i >= 2 || (e.st >= 400 && e.st < 500 && e.st !== 429)) throw Object.assign(new Error(new URL(u).host + ' ' + String(e.cause?.code || e.message)), { st: e.st });
      await sleep(3000 * (i + 1));
    }
  }
}
const text = s => String(s || '').replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();

/* 1) 기준금리 */
async function rate() {
  const row = l => [...l.matchAll(/("(?:[^"]|"")*"|[^,]*)(?:,|$)/g)].map(m => m[1].replace(/^"|"$/g, '')), from = add(today, -800), W = ['KR', 'JP', 'US', 'CN'], o = { t: NOW, last: {}, h: {} }, day = /^\d{4}-\d\d-\d\d$/, num = v => v !== '' && v != null && isFinite(+v); let R = [];
  try {                                                                                                                // 묶음 파일: 나라마다 한 줄, 날짜마다 한 칸
    const T = unzip(await get(BASE.bisb + '/static/bulk/WS_CBPOL_csv_col.zip', GAP, true), /\.csv$/i).toString('utf8').split(/\r?\n/), H = row(T[0]), F = H.indexOf('FREQ'), A = H.indexOf('REF_AREA'); if (F < 0 || A < 0) throw new Error('BIS 묶음 모양이 다름');
    for (const l of T.slice(1)) { if (!/^"?D"?,/.test(l)) continue; const r = row(l); if (r[F] === 'D' && W.includes(r[A])) H.forEach((h, i) => { if (h >= from && day.test(h) && num(r[i])) R.push([r[A], h, +r[i]]); }); }
    if (!W.slice(0, 3).every(c => R.some(r => r[0] === c))) throw new Error('BIS 묶음에 나라가 빠짐');
  } catch (e) {
    console.log(e.message); const L = (await get(BASE.bis + '/api/v1/data/WS_CBPOL/D.KR+JP+US+CN/all?startPeriod=' + from + '&detail=dataonly&format=csv')).trim().split(/\r?\n/), H = row(L[0]), [A, T, V] = ['REF_AREA', 'TIME_PERIOD', 'OBS_VALUE'].map(k => H.indexOf(k)); if (A < 0 || T < 0 || V < 0) throw new Error('BIS 모양이 다름: ' + H.join(','));
    R = L.slice(1).map(row).filter(r => day.test(r[T]) && num(r[V])).map(r => [r[A], r[T], +r[V]]);
  }
  R.sort((a, b) => (a[1] < b[1] ? -1 : 1)); for (const [c, d, v] of R) { const h = o.h[c] ||= []; if (!h.length || h[h.length - 1][1] !== v) h.push([d, v]); o.last[c] = d; }
  if (!o.h.KR || !o.h.JP) throw new Error('BIS 한국·일본 없음'); write('rate', o); return Object.keys(o.h).map(c => c + ' ' + o.h[c][o.h[c].length - 1][1] + '~' + o.last[c]).join(' ');
}

/* 1-3) 중국 — 국가통계국 월별 표 (열쇠 없음, 하루 한 번). 표 번호 → { 지표 번호: 이름 }. 물가는 '작년 같은 달 = 100', 산업생산·소매판매는 1월을 따로 안 내서 2월 칸에 1~2월 합계 */
/*<cn — seed/collect.js 가 가져다 씀*/
const CN_Q = [['5c7452825c7c4dcba391db5ca7f335c5', { '53180dfb9c14411ba4b762307c85920c': 'cpi', '71be3d43d2fb44188199840272463ae0': 'core' }], ['809d2522b0fe4be89142650341b19083', { '4ae9047687934a6390984c21d6ddab96': 'cpi', c2050e97c49a4763a6d0f0f38bf0b4ed: 'core' }],
  ['60e8b361f11c4a878c652a6487a25561', { '150633e52b9a470a9a9fd1b296dd6c5b': 'ppi' }], ['93ffbb1aa85740d3aa2618371508b606', { a09aa989bdcf4cffa2021795722eb916: 'pmi' }], ['7a64a6e25aec4a8e9dde044ecd9e2cce', { '88a150208f6e4a1db8babe41ae700f66': 'npmi' }],
  ['ee3b7046b390415b9b7745e3d16f6052', { '3888eac6062945a79c8a27e5f13d4953': 'un' }], ['3f2e14f0542348ed9fe02476eca3450b', { ef1b1765960d45a29b4d7c4ca91be916: 'ip', '21e7072e9f384209aedb56e69a18216e': 'ip2' }],
  ['d0cb882c7f27443ab6b3ef9421901961', { aaac57d54d2e465d91bc9f3ea1a8618e: 'rt', e3ca151b53d347b78d1e179e5ebf1d33: 'rt2' }], ['82130c6621a745cda3d64b090e733383', { e03f2232631f41cd9d754a7d7feb4a81: 'm2' }], ['7e11b47c828d4e4e925f1c5a98305558', { '788f44b0f310403fbd308b77d6f83890': 'ex' }]];
function cnBuild(R, t) {                                                                                               // R = [[지표 이름, '2026-11', 값]…]
  const M = {}; for (const [k, p, v] of R) (M[k] ||= {})[p] = /^(cpi|core|ppi)$/.test(k) ? Math.round((v - 100) * 10) / 10 : v;
  for (const k of ['ip', 'rt']) for (const p in M[k + '2'] || {}) if (p.endsWith('-02') && M[k] && !(p in M[k])) M[k][p] = M[k + '2'][p];
  const s = {}; for (const k of ['cpi', 'core', 'ppi', 'pmi', 'npmi', 'un', 'ip', 'rt', 'm2', 'ex']) s[k] = Object.keys(M[k] || {}).sort().map(p => [p, M[k][p]]);
  if (!['cpi', 'ppi', 'pmi'].every(k => s[k].length >= 12)) throw new Error('국가통계국 자료가 모자람 ' + Object.entries(s).map(([k, v]) => k + v.length)); return { t, e: s.pmi[s.pmi.length - 1][0], s };
}
/*cn>*/
async function cnstat() {
  const J = seedJ('cnstat.json'), old = read('cnstat'), sd = why => { if (J && !(old && (old.t >= J.t || old.e > J.e))) { write('cnstat', J); return '씨앗 ' + J.e + ' (' + why + ')'; } if (!old) throw new Error(why); return '그대로 ' + old.e + ' (' + why + ')'; };
  if (NOW - (meta.cnNo || 0) < 7 * DAY) return sd('국가통계국 쉬는 중');
  const m0 = add(today, -790).slice(0, 7).replace('-', ''), m1 = today.slice(0, 7).replace('-', ''), R = [];
  try {
    for (const [cid, I] of CN_Q) {
      const j = JSON.parse(await get(BASE.nbs + '/dg/website/publicrelease/web/external/stream/esData', GAP * 2, false, JSON.stringify({ cid, indicatorIds: Object.keys(I), daCatalogId: '', das: [{ text: '全国', value: '000000000000' }], showType: '1', dts: [m0 + 'MM-' + m1 + 'MM'], rootId: 'fc982599aa684be7969d7b90b1bd0e84' })));
      for (const d of j.data || []) for (const v of d.values || []) if (I[v._id] && v.value !== '' && v.value != null && isFinite(+v.value)) R.push([I[v._id], d.code.slice(0, 4) + '-' + d.code.slice(4, 6), +v.value]);
    }
    const o = cnBuild(R, NOW); write('cnstat', o); return o.e + '까지 ' + R.length + '칸';
  } catch (e) { meta.cnNo = NOW; console.log('국가통계국: ' + String(e.message).slice(0, 120)); return sd('GitHub 에서 받지 못함'); }
}

/* 1-2) 국채 금리 — 최근 45일은 날마다, 그 앞은 한 주에 하나 */
async function yld() {
  const old = read('yld') || {}, from = add(today, -740), W = ['y2', 'y10', 'y30'], o = { t: NOW }, e = [], csv = t => t.split(/\r?\n/).map(l => l.split(',').map(x => x.replace(/"/g, '').trim()));
  const put = (M, T, cols, dt) => { const h = T.findIndex(r => r[0] === 'Date'), ix = cols.map(c => (T[h] || []).indexOf(c)); if (h < 0 || ix.some(i => i < 0)) throw new Error('국채 금리 모양이 다름'); for (const r of T.slice(h + 1)) { const d = dt(r[0]); if (d && d >= from) M.set(d, ix.map(i => (r[i] && isFinite(+r[i]) ? +r[i] : null))); } };
  const thin = M => { const D = [...M.keys()].sort(), K = D.filter((d, i) => d >= add(today, -45) || !D[i + 1] || wd(D[i + 1]) <= wd(d) || diff(D[i + 1], d) > 6), z = {}; W.forEach((k, j) => { z[k] = K.filter(d => M.get(d)[j] != null).map(d => [d, M.get(d)[j]]); }); return z; };
  const back = c => { const M = new Map(); W.forEach((k, j) => ((old[c] || {})[k] || []).forEach(([d, v]) => { const r = M.get(d) || [null, null, null]; r[j] = v; if (d >= from) M.set(d, r); })); return M; };
  try { const M = new Map(); for (let y = +from.slice(0, 4); y <= kst.getUTCFullYear(); y++) put(M, csv(await get(BASE.ust + '/resource-center/data-chart-center/interest-rates/daily-treasury-rates.csv/' + y + '/all?type=daily_treasury_yield_curve&field_tdr_date_value=' + y + '&page&_format=csv')), ['2 Yr', '10 Yr', '30 Yr'], v => { const m = v.match(/^(\d\d)\/(\d\d)\/(\d{4})$/); return m && m[3] + '-' + m[1] + '-' + m[2]; }); if (M.size < 200) throw new Error('미국 국채 ' + M.size + '일'); o.US = thin(M); } catch (x) { e.push(x.message); if (old.US) o.US = old.US; }
  try {
    const D = v => { const m = (v || '').match(/^(\d{4})\/(\d+)\/(\d+)$/); return m && m[1] + '-' + m[2].padStart(2, '0') + '-' + m[3].padStart(2, '0'); }, U = BASE.mof + '/english/policy/jgbs/reference/interest_rate/', c = ['2Y', '10Y', '30Y'], cur = csv(await get(U + 'jgbcme.csv')), first = cur.map(r => D(r[0])).find(Boolean) || today; let M = back('JP'); const last = [...M.keys()].sort().pop();
    if (!last || last < add(first, -8)) { M = new Map(); put(M, csv(await get(U + 'historical/jgbcme_all.csv')), c, D); } put(M, cur, c, D); if (M.size < 60) throw new Error('일본 국채 ' + M.size + '일'); o.JP = thin(M);
  } catch (x) { e.push(x.message); if (old.JP) o.JP = old.JP; }
  if (!o.US && !o.JP) throw new Error(e.join(' · ')); write('yld', o); if (e.length) throw new Error(e.join(' · ')); return ['US', 'JP'].map(c => c + ' ' + o[c].y10.length + '개 ~' + o[c].y10[o[c].y10.length - 1]).join(' · ');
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
  const C = codes(), AL = { '00105855': '010120', '00106368': '011780', '00937324': '161390', '00878696': '326030', '00261443': '036570' };      // 이름표와 이름이 다른 곳: LS일렉트릭·금호석유·한국타이어·SK바이오팜·NC
  for (const s of S.list) s.c ||= C.get(s.n) || AL[s.cc] || '';
  S.t = NOW; write('earnkr', S);
  const ev = []; for (const s of S.list) { if (s.mk === '기') continue; for (const d of events(s.p.map(q => q[0]), add(today, -4), add(today, 100))) ev.push([d, s.c, s.cc, s.n, s.mk, 0, '']); for (const q of s.p) if (q[0] >= add(today, -30)) ev.push([q[0], s.c, s.cc, s.n, s.mk, 1, q[1]]); }
  ev.sort((a, b) => (a[0] < b[0] ? -1 : 1)); return { ev, n };
}
// 미국 종목 → SEC 회사 번호(CIK) · 2026-12-27 sec.gov/files/company_tickers.json. 목록에 없는 종목만 그 파일을 다시 받음. 쉼표 뒤 = 지주회사로 바뀌기 전 번호
const US_CIK = 'AAPL:320193 MSFT:789019 NVDA:1045810 GOOGL:1652044 AMZN:1018724 SPCX:1181412 META:1326801 TSLA:1318605 AVGO:1730168 LLY:59478 BRK_B:1067983 ANT:2130357 WMT:104169 JPM:19617 MU:723125 V:1403161 AMD:2488 JNJ:200406 XOM:2115436,34088 MA:1141391 ABBV:1551152 COST:909832 KO:21344 CVX:93410 PG:80424 PLTR:1321655 CSCO:858877 HD:354950 MRK:310158 BAC:70858 GE:40545 ORCL:1341439 UNH:731766 PANW:1327567 INTC:50863 PM:1413329 RTX:101829 MS:895421 TMO:97745 AMGN:318154 CAT:18230 AMAT:6951 TXN:97476 NFLX:1065280 WFC:72971 LIN:1707925 LRCX:707549 GS:886982 IBM:51143 GILD:882095 CRWD:1535527 DIS:1744489 AXP:4962 ANET:1596532 MCD:63908 PEP:77476 VZ:732712 GEV:1996810 DELL:1571996 C:831001 ABT:1800 WELL:766704 QCOM:804328 APH:820313 NEE:753308 UNP:100885 BLK:2012383 TMUS:1283699 KLAC:319201 DE:315189 ARM:1973239 SHOP:1594805 WMB:107263 CRM:1108524 PFE:78003 ISRG:1035267 SPGI:64040 BKNG:1075531 LOW:60667 HON:773840 BA:12927 SCHW:316709 ETN:1551182 BSX:885725 SYK:310764 VRTX:875320 PGR:80661 COP:1163165 LMT:936468 UBER:1543151 ADI:6281 SBUX:829224 PLD:1045609 BMY:14272 CMCSA:1166691 T:732717 SO:92122 DUK:1326160 MO:764180 CB:896159 ADBE:796343 NOW:1373715 INTU:896878 APP:1751008 MRVL:1835632 HOOD:1783879 COIN:1679788 MSTR:1050446 CEG:1868275 VST:1692819 NEM:1164727 FCX:831259 KKR:1404912 APO:1858681 COF:927628 ICE:1571949 CME:1156375 MCK:927653 HCA:860730 CVS:64803 ELV:1156039 CI:1739940 TJX:109198 ABNB:1559720 DASH:1792789 SNPS:883241 CDNS:813672 ADP:8670 PH:76334 GD:40533 NOC:1133421 HWM:4281 TT:1466258 MMM:66740 FDX:1048911 UPS:1090727 WM:823768 ECL:31462 SHW:89800 EOG:821189 SLB:87347 KMI:1506307 OKE:1039684 AMT:1053507 EQIX:1101239 SPG:1063761 O:726728 PNC:713676 USB:36104 MRSH:62709 AON:315293 MDT:1613103 ZTS:1555280 REGN:872589 PYPL:1633917 NKE:320187 SPOT:1639920 MELI:1099590 NU:1691493 CRH:849395 RDDT:1713445 SNOW:1640147 NET:1477333 DDOG:1561550 CRWV:1769628 VRT:1674101 SMCI:1375365 WDC:106040 SNDK:2023554';
function quarterly(P) { const K = []; for (const q of [...P].reverse()) if (!K.length || diff(K[0][0], q[0]) > 45) K.unshift(q); return K; }      // 분기 실적만: 45일 안에 뒤따르는 것이 있으면 앞의 것(인도량·잠정치·재작성)은 뺌
const secWait = () => NOW - (meta.secNo || 0) < 20 * 36e5;                                                             // SEC 가 막은 날은 하루 쉬었다가 다시
function earnUsSeed() {                                                                                                // 브라우저로 한 번에 모아 둔 발표일에서 다음 날짜만 어림
  const T = fs.readFileSync(new URL('./seed/earnus.txt', import.meta.url), 'utf8'), ev = [], at = (T.match(/(\d{4}-\d\d-\d\d) 확인/) || [])[1] || '';
  for (const l of T.split('\n')) {
    const m = l.match(/^([A-Z][A-Z_]*):(.+)$/); if (!m) continue; const P = quarterly(m[2].split(',').map(x => ['20' + x.slice(0, 2) + '-' + x.slice(2, 4) + '-' + x.slice(4, 6), { a: 'am', p: 'pm' }[x[6]] || ''])), D = P.map(q => q[0]);
    for (const d of events(D, add(today, -4), add(today, 100))) ev.push([d, m[1], (P.find(q => add(q[0], EXP) === d) || [])[1] || '', 0, '']);
  }
  ev.sort((a, b) => (a[0] < b[0] ? -1 : 1)); return { t: NOW, seed: at, ev };
}
async function earnUs(old) {
  if (old && !old.seed && !FORCE && NOW - (meta.ok.sec || 0) < 20 * 36e5) return old;
  if (secWait()) throw new Error('SEC 쉬는 중');
  globalThis.window = {}; createRequire(import.meta.url)('../data.js'); const U = globalThis.window.HOLIDAY_DATA.heatmap.us, K = [...new Set((U.list + ' ' + (U.more || '')).split(/\s+/).map(x => x.split(':')[0]).filter(Boolean))];
  const T = {}; for (const m of US_CIK.matchAll(/(?:^|\s)([A-Z][A-Z_]*):([\d,]+)/g)) T[m[1]] = m[2].split(',');
  if (K.some(k => !T[k]) && meta.ok.us === NOW) try { for (const x of Object.values(JSON.parse(await get(BASE.sec + '/files/company_tickers.json', 200)))) T[x.ticker.replace('-', '_')] ||= [x.cik_str]; } catch (e) { console.log(e.message); }
  const fmt = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }), ev = [], miss = []; let ok = 0;
  for (const k of K) {
    const cik = T[k]; if (!cik) { miss.push(k); continue; }
    const R = []; try { for (const c of cik) R.push([c, JSON.parse(await get(BASE.secd + '/submissions/CIK' + String(c).padStart(10, '0') + '.json', 160)).filings.recent]); } catch (e) { if (!R.length) { if (!ok && (e.st === 403 || miss.length > 4)) { meta.secNo = NOW; throw e; } miss.push(k); continue; } }
    ok++; const P = [];
    for (const [c, r] of R) r.form.forEach((f, i) => { if (f !== '8-K' || !/2\.02/.test(r.items[i] || '')) return; const a = Object.fromEntries(fmt.formatToParts(new Date(r.acceptanceDateTime[i])).map(x => [x.type, x.value])), d = a.year + '-' + a.month + '-' + a.day, h = +a.hour + a.minute / 60; if (d >= add(today, -420) && !P.some(q => Math.abs(diff(q[0], d)) <= 3)) P.push([d, h < 9.5 ? 'am' : h >= 16 ? 'pm' : '', 'https://www.sec.gov/Archives/edgar/data/' + c + '/' + r.accessionNumber[i].replace(/-/g, '') + '/' + (r.primaryDocument[i] || '')]); });
    P.sort((x, y) => (x[0] < y[0] ? -1 : 1)); const Q = quarterly(P), D = Q.map(q => q[0]);
    for (const d of events(D, add(today, -4), add(today, 100))) ev.push([d, k, (P.find(q => add(q[0], EXP) === d) || [])[1] || '', 0, '']);
    for (const q of Q) if (q[0] >= add(today, -30)) ev.push([q[0], k, q[1], 1, q[2]]);
  }
  if (ok < K.length / 2) throw new Error('SEC ' + ok + '/' + K.length); meta.ok.sec = NOW; ev.sort((a, b) => (a[0] < b[0] ? -1 : 1)); console.log('SEC', ok, '곳 · 못 찾음', miss.join(' ')); return { t: NOW, ev };
}
async function earn() {
  const o = read('earn') || {}, k = await earnKr(); let us = o.us;
  try { us = await earnUs(o.us); } catch (x) { console.log('미국은 씨앗으로 —', x.message); if (!us || us.seed || NOW - (meta.ok.sec || 0) > 9 * DAY) us = earnUsSeed(); }
  write('earn', { t: NOW, kr: { t: NOW, ev: k.ev }, us: us || null }); return '한국 ' + k.ev.length + ' (새 ' + k.n + ') · 미국 ' + (us ? us.ev.length : 0);
}

/* 5) 종목 이름표 */
function unzipAll(b) {                                                                                                 // [이름, 내용] 전부 (이름은 UTF-8 표시가 없으면 EUC-KR)
  let e = b.length - 22; while (e >= 0 && b.readUInt32LE(e) !== 0x06054b50) e--; if (e < 0) throw new Error('zip 이 아님');
  const O = []; for (let p = b.readUInt32LE(e + 16), i = b.readUInt16LE(e + 10); i > 0; i--) {
    const nl = b.readUInt16LE(p + 28), o = b.readUInt32LE(p + 42), s = o + 30 + b.readUInt16LE(o + 26) + b.readUInt16LE(o + 28), z = b.subarray(s, s + b.readUInt32LE(p + 20));
    O.push([new TextDecoder(b.readUInt16LE(p + 8) & 0x800 ? 'utf-8' : 'euc-kr').decode(b.subarray(p + 46, p + 46 + nl)), () => (b.readUInt16LE(p + 10) ? zlib.inflateRawSync(z) : z), b.readUInt16LE(p + 10)]);
    p += 46 + nl + b.readUInt16LE(p + 30) + b.readUInt16LE(p + 32);
  }
  return O;
}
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
/*<fin — seed/collect.js(브라우저)가 이 표시 사이를 그대로 가져다 씀. Node 전용 함수를 쓰지 말 것*/
/* 분기·연간 실적: 보고서마다 '3개월'과 '누적'이 있고(은행·보험·증권 꼴은 누적만), 4분기 = 1년치 − 3분기 누적. 연결 재무제표가 있으면 연결, 없으면 별도 */
const FIN_V = 1, FIN_N = 16, finShard = c => [...c].reduce((s, x) => (s * 31 + x.charCodeAt(0)) % 997, 7) % FIN_N;           // 앱의 ivFinS 와 같은 셈
function finCols(h, q) {                                                                                               // 칸 이름 → [몇 달 전, 'm' 석 달 | 'c' 누적]
  return h.map(x => { x = x.trim(); if (q === 4) return x === '당기' ? [0, 'c'] : x === '전기' ? [12, 'c'] : x === '전전기' ? [24, 'c'] : null; const m = x.match(/^(당기|전기) \S+\s*(3개월|누적|말)$/) || x.match(/^(당기) \S*(말)$/); return m ? [m[1] === '당기' ? 0 : 12, m[2] === '3개월' ? 'm' : 'c'] : null; });
}
const FIN_K = { 'ifrs-full_Revenue': 'r', dart_OperatingIncomeLoss: 'o', 'ifrs-full_ProfitLossFromOperatingActivities': 'o', 'ifrs-full_ProfitLoss': 'n', 'ifrs-full_ProfitLossAttributableToOwnersOfParent': 'w' }, FIN_B = { 'ifrs-full_EquityAttributableToOwnersOfParent': 'w', 'ifrs-full_Equity': 'e', 'ifrs-full_Liabilities': 'l' };
const FIN_NM = [[/^(?:[IⅠ1]\s*\.?\s*)?(?:매출액?|영업수익|수익\(매출액\)|매출액\(영업수익\)|영업수익\(매출액\))$/, 'r'], [/^(?:[IVXⅠ-Ⅹ\d]+\s*\.?\s*)?영업(?:이익|손실|손익)(?:\(손실\)|\(이익\))?$/, 'o'], [/^(?:[IVXⅠ-Ⅹ\d]+\s*\.?\s*)?(?:연결)?(?:당기|분기|반기)순(?:이익|손실|손익)(?:\(손실\)|\(이익\))?$/, 'n']];
function finRead(buf, bs, C) {
  for (const [name, body] of unzipAll(buf)) {
    const con = /연결/.test(name) ? 1 : 0, L = new TextDecoder('euc-kr').decode(body()).split('\n'), H = L[0].replace(/\r$/, '').split('\t'); if (H[1] !== '종목코드' || H[7] !== '결산기준일' || H[10] !== '항목코드') throw new Error('재무정보 모양이 다름: ' + H.slice(0, 11).join(',').slice(0, 90));
    const Q = /1분기보고서/.test(name) ? 1 : /반기보고서/.test(name) ? 2 : /3분기보고서/.test(name) ? 3 : /사업보고서/.test(name) ? 4 : 0; if (!Q) throw new Error('보고서 이름: ' + name); const cols = finCols(H.slice(12), Q);
    for (let i = 1; i < L.length; i++) {
      const c = L[i].split('\t'); if (c.length < 13) continue; const cd = c[1].slice(1, -1); if (!/^[0-9][0-9A-Z]{5}$/.test(cd)) continue;
      const nm = c[11].trim(); let k = (bs ? FIN_B : FIN_K)[c[10]], std = 1; if (!k && !bs) { const f = FIN_NM.find(x => x[0].test(nm)); if (!f) continue; k = f[1]; std = 0; } if (!k) continue;
      const p = +c[7].slice(0, 4) * 12 + +c[7].slice(5, 7) - 1, x = C[cd] ||= { f: +c[6] || 12, u: c[9] || 'KRW', s: [{}, {}], b: [null, null] };
      if (bs) { const v = num(c[12]); if (v != null) { const b = x.b[con]; if (!b || b.p < p) x.b[con] = { p, [k]: v }; else if (b.p === p) b[k] ??= v; } continue; }
      cols.forEach((a, j) => { if (!a) return; const v = num(c[12 + j]); if (v == null) return; const y = p - a[0], r = (x.s[con][y] ||= { q: Q, m: {}, c: {}, z: {} }), id = a[1] + k, sp = (std ? 2 : 0) + (Q === 4 && a[0] === 0 ? 1 : 0); if (r[a[1]][k] != null && r.z[id] >= sp) return; r[a[1]][k] = v; r.z[id] = sp; });      // 표준 항목 먼저. 분기는 새 보고서가 고쳐 적은 값(회사를 떼어 낸 뒤에도 작년과 같은 기준), 1년치는 그해 사업보고서 값 — 새 파일부터 읽음
    }
  }
}
const num = t => { t = String(t || '').replace(/[,\s]/g, ''); return /^-?\d+(\.\d+)?$/.test(t) ? +t : null; };
const uk = v => { if (v == null) return null; const x = v / 1e8, a = Math.abs(x); return a >= 100 ? Math.round(x) : +x.toFixed(a >= 10 ? 1 : 2); };      // 억 단위
const ym = p => Math.floor(p / 12) + '-' + String(p % 12 + 1).padStart(2, '0');
function finOne(x) {
  const latest = s => Math.max(0, ...Object.keys(s).filter(p => s[p].m.n != null || s[p].c.n != null || s[p].c.o != null).map(Number)), a = latest(x.s[1]), con = a && a >= latest(x.s[0]) ? 1 : 0, S = x.s[con], L = con ? a : latest(x.s[0]); if (!L) return null;
  const q0 = S[L].q, qv = (i, k) => { const p = L - 3 * i, q = ((q0 - 1 - i) % 4 + 4) % 4 + 1, r = S[p]; if (!r) return null; if (r.m[k] != null) return r.m[k]; if (r.c[k] == null) return null; if (q === 1) return r.c[k]; const b = S[p - 3]; return b && b.c[k] != null ? r.c[k] - b.c[k] : null; };
  const R = k => { const o = []; for (let i = 0; i < 9; i++) o.push(uk(qv(i, k))); while (o.length && o[o.length - 1] == null) o.pop(); return o; };
  const own = i => qv(i, 'w') ?? qv(i, 'n'), t4 = [0, 1, 2, 3].map(own), yd = S[L].c.w ?? S[L].c.n ?? (q0 === 1 ? S[L].m.w ?? S[L].m.n : null), Y = Object.keys(S).map(Number).filter(p => S[p].q === 4 && (S[p].c.n != null || S[p].c.o != null)).sort((m, n) => n - m).slice(0, 4).map(p => [ym(p), uk(S[p].c.r), uk(S[p].c.o), uk(S[p].c.n), uk(S[p].c.w ?? S[p].c.n)]);
  const b = x.b[con] || x.b[con ? 0 : 1], cum = k => uk(S[L].c[k] ?? (q0 === 1 ? S[L].m[k] : null)), o = { e: ym(L), q: q0, c: con, r: R('r'), o: R('o'), n: R('n'), y: Y, d: [cum('r'), cum('o'), cum('n'), uk(yd)], t: t4.every(v => v != null) ? uk(t4.reduce((m, v) => m + v, 0)) : null, b: b ? [ym(b.p), uk(b.w ?? b.e), uk(b.e), uk(b.l)] : null };
  if (x.u !== 'KRW') o.u = x.u; return o.r.length || o.o.length || o.n.length ? o : null;
}
/*fin>*/
const SEED = new URL('./seed/', import.meta.url), seedJ = f => { try { return JSON.parse(fs.readFileSync(new URL(f, SEED), 'utf8')); } catch { return null; } };
function seedFin(pre, dir) {                                                                                           // 사용자 PC 브라우저로 모아 둔 조각(seed/<pre>-0~15.json)이 data 가지 것보다 새로우면 옮김
  const m = seedJ(pre + '-meta.json'), old = read(dir + '/meta'); if (!m) return null; if (old && (old.sd || old.t) >= m.t) return '그대로 ' + old.n + '곳';
  fs.mkdirSync(path.join(OUT, dir), { recursive: true }); for (const f of fs.readdirSync(SEED)) { const k = f.match(new RegExp('^' + pre + '-(\\d+|meta)\\.json$')); if (!k) continue; const j = seedJ(f); if (k[1] === 'meta') { j.sd = j.t; if (old && old.e > j.e) j.e = old.e; } else finKeep(j.m, read(dir + '/' + k[1])); write(dir + '/' + k[1], j); } return '씨앗 ' + m.n + '곳 · ' + m.e + '까지';
}
function finKeep(m, o) {                                                                                                // DART 열쇠로 먼저 들어온 것(더 새 분기·잠정 실적)은 지킴
  for (const c in (o && o.m) || {}) if (!m[c] || o.m[c].e > m[c].e) m[c] = o.m[c]; else if (o.m[c].p && o.m[c].p.e > m[c].e) m[c].p = o.m[c].p;
}
function finSeed(why) { const r = seedFin('fin', 'fin'); if (!r) throw new Error(why); return r + ' (' + why + ')'; }
function usFin() {                                                                                                     // 미국: SEC XBRL frames 를 브라우저로 모아 둔 것 (GitHub 에서는 SEC 가 막음)
  const r = seedFin('finus', 'finus'), n = seedJ('us.json'), o = read('us'); if (n && !(o && o.t >= n.t)) write('us', n); if (!r) throw new Error('씨앗 없음'); return r;
}
async function fin() {
  if (NOW - (meta.finNo || 0) < 7 * DAY) return finSeed('내려받기 쉬는 중');
  const h = await get(BASE.odart + '/disclosureinfo/fnltt/dwld/list.do'), Q = { FQ: 1, HY: 2, TQ: 3, FY: 4 }, F = [...h.matchAll(/download_ext002\('(\d{4})',\s*'(FQ|HY|TQ|FY)',\s*'(BS|PL)',\s*'(\d{4}_[1-4]Q_(?:BS|PL)_\d{14}\.zip)'\)/g)].map(m => ({ n: +m[1] * 4 + Q[m[2]], k: m[3], f: m[4] })).sort((a, b) => b.n - a.n);
  const PL = F.filter(x => x.k === 'PL').slice(0, 8), BS = F.filter(x => x.k === 'BS').slice(0, 2), src = [...PL, ...BS].map(x => x.f); if (PL.length < 8 || BS.length < 2) throw new Error('재무정보 목록이 비었음 ' + PL.length + '·' + BS.length);
  const old = read('fin/meta'); if (old && old.v === FIN_V && String(old.src) === String(src)) return '그대로 ' + old.n + '곳';
  const C = {}; for (const x of [...PL, ...BS]) {
    const z = await get(BASE.odart + '/cmm/downloadFnlttZip.do?fl_nm=' + x.f, GAP * 2, true); if (z.length < 100 || z.readUInt32LE(0) !== 0x04034b50) { meta.finNo = NOW; console.log('재무정보 ' + x.f + ' 이 zip 이 아님 ' + z.length + ': ' + text(z.toString('utf8', 0, 3000)).slice(0, 110)); return finSeed('GitHub 에서는 내려받기가 안 됨'); }
    finRead(z, x.k === 'BS', C);
  }
  const O = Array.from({ length: FIN_N }, () => ({})); let n = 0, e = ''; for (const c of Object.keys(C).sort()) { const r = finOne(C[c]); if (r) { O[finShard(c)][c] = r; n++; if (r.e > e) e = r.e; } }
  if (n < +(process.env.FIN_MIN || 2000)) throw new Error('재무정보 회사 ' + n); fs.mkdirSync(path.join(OUT, 'fin'), { recursive: true }); O.forEach((m, i) => { finKeep(m, read('fin/' + i)); write('fin/' + i, { t: NOW, m }); }); write('fin/meta', { t: NOW, v: FIN_V, n, e, src }); return n + '곳 · ' + e + '까지';
}
function econ() { const n = seedJ('econ.json'), o = read('econ'); if (n && !(o && o.t >= n.t)) write('econ', n); return n ? '발표일 ' + n.t : '없음'; }                      // 새로 나온 경제 지표 발표일 (예약 작업이 seed/econ.json 에 적음)
async function us() {                                                                                                  // [종목, 이름] 큰 회사부터 5,000곳
  if (secWait()) return 'SEC 쉬는 중'; let J; try { J = await get(BASE.sec + '/files/company_tickers.json', 300); } catch (e) { meta.secNo = NOW; throw e; }
  const L = [], seen = new Set(); for (const x of Object.values(JSON.parse(J))) { if (L.length >= 5000 || seen.has(x.cik_str) || !/^[A-Z][A-Z.-]{0,5}$/.test(x.ticker)) continue; seen.add(x.cik_str); L.push([x.ticker.replace('-', '_'), x.title.slice(0, 40)]); }
  if (L.length < +(process.env.US_MIN || 3000)) throw new Error('SEC 이름표 ' + L.length); write('us', { t: NOW, list: L }); return L.length + '곳';
}

const did = {};
for (const [k, f, h] of [['kr', kr, 166], ['jp', jp, 166], ['rate', rate, 20], ['cnstat', cnstat, 20], ['yld', yld, 5], ['ipocal', ipocal, 5], ['disc', disc, 1.6], ['fin', fin, 20], ['finus', usFin, 1], ['us', us, 166], ['econ', econ, 1], ['earn', earn, 1.6]]) {
  if (!FORCE && NOW - (meta.ok[k] || 0) < h * 36e5) { did[k] = '쉼'; continue; }
  try { did[k] = await f(); if (!/^SEC 쉬는 중/.test(did[k])) meta.ok[k] = NOW; delete meta.err[k]; } catch (e) { meta.err[k] = [NOW, String(e.message).slice(0, 160)]; console.log('::warning::' + k + ': ' + String(e.message).slice(0, 200)); }
}
meta.t = NOW; meta.calls = calls; write('meta', meta); console.log('모음', JSON.stringify(did, null, 1), '요청', calls);
