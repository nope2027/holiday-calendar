// 브라우저에서 돌리는 모으기 — GitHub 작업에서는 SEC 전부와 DART 재무정보 내려받기가 막혀 있어서, 사용자 PC 의 브라우저(로그인 없는 공개 화면)로 받아 이 폴더에 올린다. 쓰는 순서는 README.md
// HC.kr() 한국 분기·연간 실적 · HC.us(이름표) 미국 실적 · HC.cn() 중국 통계 → [[파일 이름, 글]…] 그대로 .github/seed 에 올리면 됨. 오래 걸리니 HC.run(HC.us, …) 로 돌리고 HC.st 를 본다
(() => {
const HC = window.HC = window.HC || {}, RAW = 'https://raw.githubusercontent.com/nope2027/holiday-calendar/main/.github/', DAY = 864e5, T = s => Date.parse(s), nap = ms => new Promise(r => { if (ms < 1000 && document.hidden) { const c = new MessageChannel(); c.port1.onmessage = () => r(); c.port2.postMessage(0); } else setTimeout(r, ms); });      // 화면이 가려져 있으면 브라우저가 짧은 쉼을 1초로 늘려서, 그때는 바로 다음으로 (받는 시간만으로 초당 3~6번)
const ym = p => Math.floor(p / 12) + '-' + String(p % 12 + 1).padStart(2, '0'), uk = v => { if (v == null) return null; const x = v / 1e8, a = Math.abs(x); return a >= 100 ? Math.round(x) : +x.toFixed(a >= 10 ? 1 : 2); }, shard = c => [...c].reduce((s, x) => (s * 31 + x.charCodeAt(0)) % 997, 7) % 16;
HC.run = (f, ...a) => { HC.out = null; HC.st = '시작'; f(...a).then(o => { HC.out = o; HC.st = '끝'; }, e => { HC.st = '실패: ' + (e && e.message || e); }); return '돌리는 중 — HC.st 를 보세요'; };
HC.sha = async () => { const h = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(JSON.stringify(HC.out))); return [...new Uint8Array(h)].map(b => b.toString(16).padStart(2, '0')).join(''); };
const pack = (pre, M, more) => { const O = Array.from({ length: 16 }, () => ({})), t = Date.now(), K = Object.keys(M).sort(); K.forEach(c => { O[shard(c)][c] = M[c]; }); return [...O.map((m, i) => [pre + '-' + i + '.json', JSON.stringify({ t, m })]), [pre + '-meta.json', JSON.stringify({ t, v: 1, n: K.length, e: K.reduce((m, c) => (M[c].e > m ? M[c].e : m), ''), ...more })]]; };
const core = async (file, tag, args, out, vals) => { const s = await (await fetch(RAW + file, { cache: 'no-store' })).text(), a = s.indexOf('/*<' + tag), b = s.indexOf('/*' + tag + '>*/'); if (a < 0 || b < 0) throw new Error(file + ' 표시 없음 ' + tag); return new Function(...args, s.slice(a, b) + '\nreturn {' + out + '};')(...vals); };

/* ── 한국: https://opendart.fss.or.kr/disclosureinfo/fnltt/dwld/main.do 화면에서 ── */
async function unz(buf) {                        // zip → [[이름, () => 바이트]…]
  const d = new DataView(buf), u = new Uint8Array(buf); let e = u.length - 22; while (e >= 0 && d.getUint32(e, true) !== 0x06054b50) e--; if (e < 0) throw new Error('zip 이 아님 ' + u.length);
  const O = []; for (let p = d.getUint32(e + 16, true), i = d.getUint16(e + 10, true); i > 0; i--) {
    const nl = d.getUint16(p + 28, true), o = d.getUint32(p + 42, true), s = o + 30 + d.getUint16(o + 26, true) + d.getUint16(o + 28, true), z = u.subarray(s, s + d.getUint32(p + 20, true)), nm = new TextDecoder(d.getUint16(p + 8, true) & 0x800 ? 'utf-8' : 'euc-kr').decode(u.subarray(p + 46, p + 46 + nl));
    const b = d.getUint16(p + 10, true) ? new Uint8Array(await new Response(new Blob([z]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer()) : z; O.push([nm, () => b]); p += 46 + nl + d.getUint16(p + 30, true) + d.getUint16(p + 32, true);
  }
  return O;
}
HC.krList = async () => {                        // 지금 올라온 파일 (새것부터 손익 8개 + 재무상태 2개)
  const h = await (await fetch('/disclosureinfo/fnltt/dwld/list.do')).text(), Q = { FQ: 1, HY: 2, TQ: 3, FY: 4 }, F = [...h.matchAll(/download_ext002\('(\d{4})',\s*'(FQ|HY|TQ|FY)',\s*'(BS|PL)',\s*'(\d{4}_[1-4]Q_(?:BS|PL)_\d{14}\.zip)'\)/g)].map(m => ({ n: +m[1] * 4 + Q[m[2]], k: m[3], f: m[4] })).sort((a, b) => b.n - a.n);
  return [...F.filter(x => x.k === 'PL').slice(0, 8), ...F.filter(x => x.k === 'BS').slice(0, 2)];
};
HC.kr = async () => {
  const L = await HC.krList(); if (L.length !== 10) throw new Error('목록 ' + L.length); let now = []; const K = await core('common.mjs', 'fin', ['unzipAll'], 'finRead, finOne', [() => now]), C = {}, M = {};
  for (const x of L) { HC.st = '한국 ' + x.f; now = await unz(await (await fetch('/cmm/downloadFnlttZip.do?fl_nm=' + x.f)).arrayBuffer()); K.finRead(null, x.k === 'BS', C); await nap(1500); }
  for (const c of Object.keys(C)) { const r = K.finOne(C[c]); if (r) M[c] = r; } if (Object.keys(M).length < 2000) throw new Error('회사 ' + Object.keys(M).length);
  return pack('fin', M, { src: L.map(x => x.f) });
};

/* ── 미국: ① https://www.sec.gov/files/company_tickers.json 화면에서 HC.names() → window.name ② https://data.sec.gov/api/xbrl/frames/… 화면에서 HC.us(이름표) ── */
HC.names = () => { const J = JSON.parse(document.body.innerText), L = [], seen = new Set(); for (const x of Object.values(J)) { if (L.length >= 5000 || seen.has(x.cik_str) || !/^[A-Z][A-Z.-]{0,5}$/.test(x.ticker)) continue; seen.add(x.cik_str); L.push([x.ticker.replace('-', '_'), x.title.slice(0, 44), x.cik_str]); } return L; };
const REV = ['RevenuesNetOfInterestExpense', 'Revenues', 'RevenueFromContractWithCustomerExcludingAssessedTax', 'RevenueFromContractWithCustomerIncludingAssessedTax'], INC = ['NetIncomeLoss', 'NetIncomeLossAvailableToCommonStockholdersBasic', 'ProfitLoss'], OP = 'OperatingIncomeLoss', OLD = { XOM: 34088 };      // OLD = 법인을 옮겨 번호가 바뀐 회사의 옛 번호
const sec = async p => { for (let i = 0; ; i++) { try { const r = await fetch('https://data.sec.gov/api/xbrl/' + p); if (r.status === 404) return null; if (r.ok) return await r.json(); throw new Error(r.status); } catch (e) { if (i >= 3) throw new Error('SEC ' + p + ' ' + e.message); await nap(2500 * (i + 1)); } } };
const ymOf = s => { let [y, m, d] = s.split('-').map(Number); if (d <= 7) { m--; if (!m) { m = 12; y--; } } return y * 12 + m - 1; };           // 분기 끝 달 (다음 달 첫 주에 끝나는 회사는 앞 달로)
function span(L, rev) {                          // [[시작, 끝, 값]…] → 분기 q · 1년 y. 분기는 75~125일(12~17주 분기까지), 없는 분기는 누적끼리 빼서
  const q = {}, y = {}, U = {}, G = {}, bad = new Set(); for (const x of L || []) U[x[0] + x[1]] = x; const A = Object.values(U).map(([s, e, v]) => ({ s, e, v, d: (T(e) - T(s)) / DAY })).filter(x => x.d > 75 && x.d < 385);
  for (const x of A) if (x.d < 125) q[ymOf(x.e)] = x; else if (x.d > 340) y[ymOf(x.e)] = x;
  for (const p in y) {
    const Y = y[p], o = Object.values(q).filter(x => x !== q[p] && T(x.s) >= T(Y.s) - 4 * DAY && T(x.e) <= T(Y.e) + 4 * DAY), t = o.reduce((m, x) => m + x.v, 0);
    if (q[p] && o.length && Math.abs(q[p].v - Y.v) <= Math.abs(Y.v) * 0.02 && Math.abs(t) > Math.abs(Y.v) * 0.2) delete q[p];           // 사업보고서의 4분기 칸에 1년치를 잘못 단 회사
    if (rev && o.length > 1 && o.every(x => x.v > 0) && t > Y.v * 1.01) { bad.add(Y); delete y[p]; }                                  // 1년 매출이 분기 합보다 작으면 딴 항목
  }
  for (const x of A) if (!bad.has(x)) (G[Math.round(T(x.s) / DAY / 9)] ||= []).push(x);
  for (const g of Object.values(G)) { g.sort((a, b) => T(a.e) - T(b.e)); for (let i = 1; i < g.length; i++) { const d = (T(g[i].e) - T(g[i - 1].e)) / DAY, p = ymOf(g[i].e); if (d > 75 && d < 125 && !q[p]) q[p] = { s: new Date(T(g[i - 1].e) + DAY).toISOString().slice(0, 10), e: g[i].e, v: g[i].v - g[i - 1].v }; } }
  for (const x of A.filter(x => x.d >= 160 && !bad.has(x)).sort((a, b) => T(a.e) - T(b.e))) {                                         // 반년·9달·1년 누적에서 한 분기만 비면 나머지를 빼서 채움
    const k = Math.round(x.d / 91.3), I = Object.values(q).filter(z => z.s && T(z.s) >= T(x.s) - 9 * DAY && T(z.e) <= T(x.e) + 4 * DAY); if (I.length !== k - 1) continue;
    const p0 = ymOf(x.e), p = Array.from({ length: k }, (_, i) => p0 - 3 * i).find(p => !I.some(z => Math.abs(ymOf(z.e) - p) <= 1)); if (p != null && !q[p]) q[p] = { s: '', e: ym(p) + '-28', v: x.v - I.reduce((m, z) => m + z.v, 0) };
  }
  return { q, y };
}
const own = F => { const P = {}; for (const x of F) if (!(P[x.accn] >= x.end)) P[x.accn] = x.end; return F.filter(x => { const g = (T(P[x.accn]) - T(x.end)) / DAY; return g < 6 || Math.abs(g - 365) < 12 || (/^(10-K|20-F|40-F)/.test(x.form) && (T(x.end) - T(x.start)) / DAY > 340); }); };      // 보고서마다 '이번 기간'과 '작년 같은 기간'만 믿음 (다른 기간이 적혀 있으면 잘못 단 것)
const near = (m, p) => m[p] || m[p - 1] || m[p + 1];
function usOne(V, eq) {                          // V = { 개념: [[시작, 끝, 값]…] }, eq = [끝, 자본]
  const S = {}; for (const k in V) S[k] = span(V[k], REV.includes(k)); const Lq = Math.max(0, ...INC.flatMap(k => Object.keys((S[k] || { q: {} }).q).map(Number))); if (!Lq || ym(Lq) < ym(new Date().getUTCFullYear() * 12 + new Date().getUTCMonth() - 9)) return null;
  const none = { q: {}, y: {} }, sc = X => [0, 1, 2, 3, 4].filter(i => near(X.q, Lq - 3 * i)).length;
  const fill = (X, L) => { for (const k of L) { const Z = S[k], c = Z && Z !== X ? Object.keys(Z.q).filter(p => X.q[p]) : []; if (c.length && c.every(p => Math.abs(Z.q[p].v - X.q[p].v) <= Math.abs(X.q[p].v) * 0.01)) X = { q: { ...Z.q, ...X.q }, y: { ...Z.y, ...X.y } }; } return X; };      // 항목 이름을 바꾼 회사: 겹치는 분기가 모두 같을 때만 이어 붙임
  const close = (X, rev) => { const q = { ...X.q }; for (const p0 in X.y) { const p = +p0, a = [3, 6, 9].map(k => near(q, p - k)); if (near(q, p) || !a.every(Boolean)) continue; const v = X.y[p0].v - a.reduce((m, x) => m + x.v, 0); if (!rev || v > 0) q[p] = { s: '', e: X.y[p0].e, v }; } return { q, y: X.y }; };      // 이어 붙인 뒤 4분기가 비면 1년치에서 뺌
  const pick = L => { let b = none, m = 0; for (const k of L) { if (!S[k]) continue; const X = close(fill(S[k], L), L === REV), n = sc(X); if (n > m) { m = n; b = X; } } return b; }, R = pick(REV), O = pick([OP]), N = pick(INC);                              // 빈 분기가 적은 것, 같으면 앞의 것 (순이익은 지배주주 몫 먼저)
  const mid = X => { const a = [0, 1, 2, 3, 4].map(i => near(X.q, Lq - 3 * i)).filter(Boolean).map(x => x.v).sort((a, b) => a - b); return a.length ? a[a.length >> 1] : null; }, mr = mid(R), mn = mid(N); if (mr != null && ((mn > 0 && mr < mn * 0.5) || (sc(R) <= 1 && sc(N) >= 4))) { R.q = {}; R.y = {}; }      // 은행처럼 매출 항목이 따로 없는 회사의 엉뚱한 작은 값은 버림
  const row = X => { const a = []; for (let i = 0; i < 9; i++) { const x = near(X.q, Lq - 3 * i); a.push(x ? uk(x.v) : null); } while (a.length && a[a.length - 1] == null) a.pop(); return a; };
  const Y = Object.keys(N.y).map(Number).sort((a, b) => b - a).slice(0, 4), fy = Y[0] ?? null, g = fy == null ? 0 : ((Lq - fy) % 12 + 12) % 12, q0 = fy == null ? 4 : g === 0 ? 4 : Math.round(g / 3) || 4, sum = (X, n) => { let t = 0; for (let i = 0; i < n; i++) { const x = near(X.q, Lq - 3 * i); if (!x) return null; t += x.v; } return uk(t); };
  const v = (X, p) => { const x = near(X.y, p); return x ? uk(x.v) : null; }, d = [sum(R, q0), sum(O, q0), sum(N, q0)];
  const dup = X => { const v = [...Object.values(X.q), ...Object.values(X.y)].filter(x => x.s && x.v).map(x => x.v); return new Set(v).size < v.length; };      // 다른 기간인데 값이 똑같음 = 회사가 기간을 잘못 단 것일 수 있음 (H&R 블록·컴포트시스템스)
  const out = { e: ym(Lq), q: q0, c: 1, u: 'USD', r: row(R), o: row(O), n: row(N), y: Y.map(p => [ym(p), v(R, p), v(O, p), v(N, p), v(N, p)]), d: [...d, d[2]], t: sum(N, 4), b: eq ? [ym(ymOf(eq[0])), uk(eq[1]), uk(eq[1]), null] : null }; if (dup(N) || dup(R) || dup(O)) Object.defineProperty(out, 'dup', { value: true }); return out;
}
const hole = r => { const h = a => a.length && [0, 1, 2, 3, 4].some(i => a[i] == null); return h(r.n) || !r.n.length || h(r.r) || r.t == null; };
function odd(r) {                                // 회사별 자료로 다시 볼 곳: 빈 분기 · 1년치가 분기 합과 자릿수가 다름(주총 자료 DEF 14A 에 단위를 잘못 단 값이 섞임)
  if (!r) return false; if (r.dup || hole(r) || (r.o.length && [0, 1, 2, 3, 4].some(i => r.o[i] == null)) || r.r.some(v => v < 0)) return true;
  const pm = e => +e.slice(0, 4) * 12 + +e.slice(5) - 1, ny = r.y.map(y => Math.abs(y[3] ?? NaN)).filter(v => v >= 0).sort((a, b) => a - b), my = ny[ny.length >> 1] || 0;
  return r.y.some(y => {
    if (y[3] != null && my > 0.05 && Math.abs(y[3]) < my * 0.002) return true; const i = Math.round((pm(r.e) - pm(y[0])) / 3), s3 = a => [1, 2, 3].map(j => a[i + j]).reduce((m, v) => (m == null || v == null ? null : m + v), 0), a = s3(r.r), b = s3(r.n);
    return (a > 0.05 && y[1] != null && (y[1] < a * 0.8 || y[1] > a * 2.6)) || (b != null && Math.abs(b) > 0.05 && y[3] != null && (Math.abs(y[3]) < Math.abs(b) * 0.02 || Math.abs(y[3]) > Math.abs(b) * 40)) ||
      [r.r, r.n].some((X, j) => { const v = X[i], o = [1, 2, 3].map(j => X[i + j]).filter(v => v != null).map(Math.abs).sort((a, b) => a - b), m = o[o.length >> 1]; return v != null && m > 0.1 && Math.abs(v) > m * (j ? 3 : 2); });          // 4분기만 유난히 큼
  });
}
HC.us = async names => {
  const id = new Map(names.slice(0, 2200).map(x => [x[2], x[0]])), D = {}, E = {}, yr = new Date().getUTCFullYear(), P = []; for (let y = yr - 2; y <= yr; y++) for (let q = 1; q <= 4; q++) P.push('CY' + y + 'Q' + q); for (let y = yr - 3; y <= yr; y++) P.push('CY' + y);
  for (const k of [...REV, OP, ...INC]) for (const p of P) { HC.st = k + ' ' + p; const j = await sec('frames/us-gaap/' + k + '/USD/' + p + '.json'); for (const x of (j && j.data) || []) if (id.has(x.cik)) ((D[x.cik] ||= {})[k] ||= []).push([x.start, x.end, x.val]); await nap(130); }
  const mq = Math.floor(new Date().getUTCMonth() / 3) + 1, I = [0, 1, 2].map(i => { const n = yr * 4 + mq - 1 - i; return 'CY' + Math.floor(n / 4) + 'Q' + (n % 4 + 1) + 'I'; });
  for (const k of ['StockholdersEquity', 'StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest']) for (const p of I) { HC.st = k + ' ' + p; const j = await sec('frames/us-gaap/' + k + '/USD/' + p + '.json'); for (const x of (j && j.data) || []) if (id.has(x.cik) && !(E[x.cik] && E[x.cik][2] !== k) && !(E[x.cik] && E[x.cik][0] >= x.end)) E[x.cik] = [x.end, x.val, k]; await nap(130); }
  HC.raw = { D, E }; const M = {}, bad = [], from = ym((yr - 4) * 12); for (const [c, tk] of id) { const r = D[c] && usOne(D[c], E[c]); if (r) M[tk] = r; if (odd(r) || (!r && OLD[tk])) bad.push([c, tk]); }
  let fx = 0, at = 0; const one = async () => { while (at < bad.length) {                                                       // 이상한 회사만 회사별 자료로 다시 — 정기보고서(10-K·10-Q)에 적힌 값만. 두 줄로 나눠 받음 (SEC 한도 초당 10번)
    const [c, tk] = bad[at++], V = {}; for (const k of [...REV.filter(k => (D[c] || {})[k]), OP, ...INC]) for (const cc of [OLD[tk], c].filter(Boolean)) {
      if ((k === OP || k === INC[1]) && !(D[c] || {})[k]) continue; HC.st = '다시 ' + at + '/' + bad.length + ' ' + tk; const j = await sec('companyconcept/CIK' + String(cc).padStart(10, '0') + '/us-gaap/' + k + '.json'); await nap(110);
      for (const x of own(((j && j.units && j.units.USD) || []).filter(x => x.start && /^(10-|20-F|40-F)/.test(x.form)))) if (x.end >= from) (V[k] ||= []).push([x.start, x.end, x.val, x.filed]);
    }
    for (const k in V) V[k].sort((a, b) => (a[3] < b[3] ? -1 : 1)); const r = usOne(V, E[c]), w = x => (x ? [x.r, x.o, x.n].reduce((m, a) => m + a.slice(0, 5).filter(v => v != null).length, 0) + (x.t != null ? 1 : 0) : 0); if (r && (!M[tk] || (w(r) >= w(M[tk]) && r.e >= M[tk].e))) { M[tk] = r; fx++; }
  } }; await Promise.all([one(), one()]);
  HC.info = { n: Object.keys(M).length, bad: bad.length, fx, left: Object.keys(M).filter(k => hole(M[k])) }; if (HC.info.n < 1000) throw new Error('회사 ' + HC.info.n);
  return [...pack('finus', M), ['us.json', JSON.stringify({ t: Date.now(), list: names.map(x => [x[0], x[1].slice(0, 40)]) })]];
};

/* ── 중국: https://data.stats.gov.cn/dg/website/page.html#/pc/national/home 화면에서 ── */
HC.cn = async () => {
  const K = await core('free.mjs', 'cn', [], 'CN_Q, cnBuild', []), d = new Date(Date.now() + 9 * 36e5), n = d.getUTCFullYear() * 12 + d.getUTCMonth(), m = p => ym(p).replace('-', '') + 'MM', R = [];
  for (const [cid, I] of K.CN_Q) { HC.st = '중국 ' + Object.values(I)[0]; const j = await (await fetch('/dg/website/publicrelease/web/external/stream/esData', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ cid, indicatorIds: Object.keys(I), daCatalogId: '', das: [{ text: '全国', value: '000000000000' }], showType: '1', dts: [m(n - 26) + '-' + m(n)], rootId: 'fc982599aa684be7969d7b90b1bd0e84' }) })).json(); for (const x of j.data || []) for (const v of x.values || []) if (I[v._id] && v.value !== '' && v.value != null && isFinite(+v.value)) R.push([I[v._id], x.code.slice(0, 4) + '-' + x.code.slice(4, 6), +v.value]); await nap(400); }
  return [['cnstat.json', JSON.stringify(K.cnBuild(R, Date.now()))]];
};
Object.assign(HC, { span, usOne, odd, hole, unz, core, pack, own });
})();
