// free.mjs · dart.mjs 가 같이 쓰는 것: 기다리기 · zip 풀기 · 한국 상장사 실적 셈 (분기·연간)
import zlib from 'node:zlib';

export const sleep = ms => new Promise(r => setTimeout(r, ms));
export function unzipAll(b) {                    // zip → [[이름, () => 내용]…] (이름은 UTF-8 표시가 없으면 EUC-KR)
  let e = b.length - 22; while (e >= 0 && b.readUInt32LE(e) !== 0x06054b50) e--; if (e < 0) throw new Error('zip 이 아님');
  const O = []; for (let p = b.readUInt32LE(e + 16), i = b.readUInt16LE(e + 10); i > 0; i--) {
    const nl = b.readUInt16LE(p + 28), o = b.readUInt32LE(p + 42), s = o + 30 + b.readUInt16LE(o + 26) + b.readUInt16LE(o + 28), z = b.subarray(s, s + b.readUInt32LE(p + 20));
    const packed = b.readUInt16LE(p + 10); O.push([new TextDecoder(b.readUInt16LE(p + 8) & 0x800 ? 'utf-8' : 'euc-kr').decode(b.subarray(p + 46, p + 46 + nl)), () => (packed ? zlib.inflateRawSync(z) : z)]);
    p += 46 + nl + b.readUInt16LE(p + 30) + b.readUInt16LE(p + 32);
  }
  return O;
}
export function unzip(b, re) {                   // 이름이 맞는 첫 파일
  const f = unzipAll(b).find(x => re.test(x[0])); if (!f) throw new Error('zip 안에 없음'); return f[1]();
}

/*<fin — seed/collect.js(브라우저)가 이 표시 사이를 그대로 가져다 씀. Node 전용 함수를 쓰지 말 것*/
/* 분기·연간 실적: 보고서마다 '3개월'과 '누적'이 있고(은행·보험·증권 꼴은 누적만), 4분기 = 1년치 − 3분기 누적. 연결 재무제표가 있으면 연결, 없으면 별도 */
const FIN_V = 1, FIN_N = 16, finShard = c => [...c].reduce((s, x) => (s * 31 + x.charCodeAt(0)) % 997, 7) % FIN_N;           // 앱의 ivFinS 와 같은 셈
function finCols(h, q) {                                                                                               // 칸 이름 → [몇 달 전, 'm' 석 달 | 'c' 누적]
  return h.map(x => {
    x = x.trim(); if (q === 4) return x === '당기' ? [0, 'c'] : x === '전기' ? [12, 'c'] : x === '전전기' ? [24, 'c'] : null;
    const m = x.match(/^(당기|전기) \S+\s*(3개월|누적|말)$/) || x.match(/^(당기) \S*(말)$/); return m ? [m[1] === '당기' ? 0 : 12, m[2] === '3개월' ? 'm' : 'c'] : null;
  });
}
const FIN_K = { 'ifrs-full_Revenue': 'r', dart_OperatingIncomeLoss: 'o', 'ifrs-full_ProfitLossFromOperatingActivities': 'o', 'ifrs-full_ProfitLoss': 'n',
  'ifrs-full_ProfitLossAttributableToOwnersOfParent': 'w' },
  FIN_B = { 'ifrs-full_EquityAttributableToOwnersOfParent': 'w', 'ifrs-full_Equity': 'e', 'ifrs-full_Liabilities': 'l' };
const FIN_NM = [[/^(?:[IⅠ1]\s*\.?\s*)?(?:매출액?|영업수익|수익\(매출액\)|매출액\(영업수익\)|영업수익\(매출액\))$/, 'r'],
  [/^(?:[IVXⅠ-Ⅹ\d]+\s*\.?\s*)?영업(?:이익|손실|손익)(?:\(손실\)|\(이익\))?$/, 'o'], [/^(?:[IVXⅠ-Ⅹ\d]+\s*\.?\s*)?(?:연결)?(?:당기|분기|반기)순(?:이익|손실|손익)(?:\(손실\)|\(이익\))?$/, 'n']];
function finRead(buf, bs, C) {
  for (const [name, body] of unzipAll(buf)) {
    const con = /연결/.test(name) ? 1 : 0, L = new TextDecoder('euc-kr').decode(body()).split('\n'), H = L[0].replace(/\r$/, '').split('\t');
    if (H[1] !== '종목코드' || H[7] !== '결산기준일' || H[10] !== '항목코드') throw new Error('재무정보 모양이 다름: ' + H.slice(0, 11).join(',').slice(0, 90));
    const Q = /1분기보고서/.test(name) ? 1 : /반기보고서/.test(name) ? 2 : /3분기보고서/.test(name) ? 3 : /사업보고서/.test(name) ? 4 : 0; if (!Q) throw new Error('보고서 이름: ' + name); const cols = finCols(H.slice(12), Q);
    for (let i = 1; i < L.length; i++) {
      const c = L[i].split('\t'); if (c.length < 13) continue; const cd = c[1].slice(1, -1); if (!/^[0-9][0-9A-Z]{5}$/.test(cd)) continue;
      const nm = c[11].trim(); let k = (bs ? FIN_B : FIN_K)[c[10]], std = 1; if (!k && !bs) { const f = FIN_NM.find(x => x[0].test(nm)); if (!f) continue; k = f[1]; std = 0; } if (!k) continue;
      const p = +c[7].slice(0, 4) * 12 + +c[7].slice(5, 7) - 1, x = C[cd] ||= { f: +c[6] || 12, u: c[9] || 'KRW', s: [{}, {}], b: [null, null] };
      if (bs) { const v = num(c[12]); if (v != null) { const b = x.b[con]; if (!b || b.p < p) x.b[con] = { p, [k]: v }; else if (b.p === p) b[k] ??= v; } continue; }
      cols.forEach((a, j) => {
        if (!a) return; const v = num(c[12 + j]); if (v == null) return;
        const y = p - a[0], r = (x.s[con][y] ||= { q: Q, m: {}, c: {}, z: {} }), id = a[1] + k, sp = (std ? 2 : 0) + (Q === 4 && a[0] === 0 ? 1 : 0);
        if (r[a[1]][k] != null && r.z[id] >= sp) return; r[a[1]][k] = v; r.z[id] = sp;
      });      // 표준 항목 먼저. 분기는 새 보고서가 고쳐 적은 값(회사를 떼어 낸 뒤에도 작년과 같은 기준), 1년치는 그해 사업보고서 값 — 새 파일부터 읽음
    }
  }
}
const num = t => { t = String(t || '').replace(/[,\s]/g, ''); return /^-?\d+(\.\d+)?$/.test(t) ? +t : null; };
const uk = v => { if (v == null) return null; const x = v / 1e8, a = Math.abs(x); return a >= 100 ? Math.round(x) : +x.toFixed(a >= 10 ? 1 : 2); };      // 억 단위
const ym = p => Math.floor(p / 12) + '-' + String(p % 12 + 1).padStart(2, '0');
function finOne(x) {
  const latest = s => Math.max(0, ...Object.keys(s).filter(p => s[p].m.n != null || s[p].c.n != null || s[p].c.o != null).map(Number)), a = latest(x.s[1]),
    con = a && a >= latest(x.s[0]) ? 1 : 0, S = x.s[con], L = con ? a : latest(x.s[0]);
  if (!L) return null;
  const q0 = S[L].q, qv = (i, k) => {
    const p = L - 3 * i, q = ((q0 - 1 - i) % 4 + 4) % 4 + 1, r = S[p]; if (!r) return null; if (r.m[k] != null) return r.m[k]; if (r.c[k] == null) return null;
    if (q === 1) return r.c[k]; const b = S[p - 3]; return b && b.c[k] != null ? r.c[k] - b.c[k] : null;
  };
  const R = k => { const o = []; for (let i = 0; i < 9; i++) o.push(uk(qv(i, k))); while (o.length && o[o.length - 1] == null) o.pop(); return o; };
  const own = i => qv(i, 'w') ?? qv(i, 'n'), t4 = [0, 1, 2, 3].map(own), yd = S[L].c.w ?? S[L].c.n ?? (q0 === 1 ? S[L].m.w ?? S[L].m.n : null),
    Y = Object.keys(S).map(Number).filter(p => S[p].q === 4 && (S[p].c.n != null || S[p].c.o != null)).sort((m, n) => n - m).slice(0,
    4).map(p => [ym(p), uk(S[p].c.r), uk(S[p].c.o), uk(S[p].c.n), uk(S[p].c.w ?? S[p].c.n)]);
  const b = x.b[con] || x.b[con ? 0 : 1], cum = k => uk(S[L].c[k] ?? (q0 === 1 ? S[L].m[k] : null)),
    o = { e: ym(L), q: q0, c: con, r: R('r'), o: R('o'), n: R('n'), y: Y, d: [cum('r'), cum('o'), cum('n'), uk(yd)],
    t: t4.every(v => v != null) ? uk(t4.reduce((m, v) => m + v, 0)) : null, b: b ? [ym(b.p), uk(b.w ?? b.e), uk(b.e), uk(b.l)] : null };
  if (x.u !== 'KRW') o.u = x.u; return o.r.length || o.o.length || o.n.length ? o : null;
}
/*fin>*/
export { FIN_V, FIN_N, FIN_K, FIN_B, FIN_NM, finShard, finRead, finOne, uk, ym };
