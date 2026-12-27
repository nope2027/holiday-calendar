# .github/seed — 씨앗 자료

GitHub 작업(`dart.yml`)이 스스로 받지 못하는 자료를 여기에 올려 두면, 작업이 `data` 가지의 `free/` 로 옮겨 앱 「투자 정보」가 읽습니다. (SEC 전체와 DART 재무정보 내려받기는 GitHub 서버에서 막혀 있음)

| 파일 | 내용 | 받는 곳 |
|---|---|---|
| `fin-0~15.json` `fin-meta.json` | 한국 상장사 분기·연간 실적 (억 원) | OpenDART › 공시정보 활용마당 › 재무정보 일괄다운로드 |
| `finus-0~15.json` `finus-meta.json` `us.json` | 미국 큰 회사 실적 (억 달러) · 이름표 | SEC XBRL frames · companyconcept |
| `cnstat.json` | 중국 PMI·물가·생산·소매·실업·M2·수출 (GitHub 이 날마다 스스로 받음 — 막혔을 때만 여기 것) | 중국 국가통계국 国家数据 |
| `econ.json` (있으면) | 새로 나온 경제 지표 발표일 | 각 나라 통계 기관 일정표 |
| `earnkr.txt` `earnus.txt` | 작년 실적 발표일 | DART · SEC |

## 새로 받는 순서 (브라우저, 로그인은 GitHub 만)

아래 화면에서 자바스크립트로 `collect.js` 를 읽어 돌립니다. 한 번에 45초를 넘기면 끊기므로 `HC.run(…)` 으로 시작하고 몇십 초마다 `HC.st` 를 봅니다. (`'끝'` 이면 `HC.out` 에 결과, `'실패: …'` 면 그 까닭)

```js
(0, eval)(await (await fetch('https://raw.githubusercontent.com/nope2027/holiday-calendar/main/.github/seed/collect.js', { cache: 'no-store' })).text()); typeof HC.run
```

1. **한국** — `https://opendart.fss.or.kr/disclosureinfo/fnltt/dwld/main.do` 에서 읽은 뒤 `(await HC.krList()).map(x => x.f)` 를 `fin-meta.json` 의 `src` 와 견줍니다. 같으면 새 자료가 없는 것이니 건너뜁니다. 다르면 `HC.run(HC.kr)` (2~4분).
2. **미국** — ① `https://www.sec.gov/files/company_tickers.json` 에서 읽고 `window.name = JSON.stringify(HC.names())` ② `https://data.sec.gov/api/xbrl/frames/us-gaap/ProfitLoss/USD/CY2026Q3.json` 으로 옮겨 다시 읽고 `HC.run(HC.us, JSON.parse(window.name))` (8~10분, 기다리는 동안 `await new Promise(z => setTimeout(z, 42000)); HC.st` 를 되풀이). 끝나면 `HC.info` 를 봅니다: `n` 1,500 이상, `left`(그래도 빈 분기가 남은 회사 — 새로 상장했거나 SEC 자료에 보고서가 빠진 곳)가 120 이하여야 정상. 2026-12-27 에는 1,681곳·58곳, 텐센트 PER 과 92% 가 ±12% 안.
3. **중국 (보통은 안 해도 됨)** — `https://raw.githubusercontent.com/nope2027/holiday-calendar/data/free/cnstat.json` 의 `e` 가 두 달 넘게 묵었을 때만. `https://data.stats.gov.cn/dg/website/page.html#/pc/national/home` 에서 읽고 `HC.run(HC.cn)` (10초).

## 올리기

결과가 있는 그 탭에서 `window.name = JSON.stringify(HC.out)` → `https://github.com/nope2027/holiday-calendar/upload/main/.github/seed` 로 이동 →

```js
const L = JSON.parse(window.name), dt = new DataTransfer(); for (const [n, t] of L) dt.items.add(new File([t], n, { type: 'application/json' }));
const i = document.querySelector('#upload-manifest-files-input'); i.files = dt.files; i.dispatchEvent(new Event('change', { bubbles: true })); window.name = '';
const s = document.querySelector('#commit-summary-input'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(s, '실적 자료 새로 (날짜)'); s.dispatchEvent(new Event('input', { bubbles: true })); L.length
```

파일 이름이 모두 보이고 `Uploading 3 of 18 files` 같은 진행 글이 없어지면(맨 위 제목 `Uploading files to …` 는 늘 있음, 15초쯤) `Commit changes` 단추를 누릅니다. 올리면 `dart.yml` 이 저절로 돌아 2~3분 뒤 앱에 반영됩니다. 다른 사이트에서 넘어온 뒤 첫 자바스크립트가 거절되면 같은 것을 한 번 더 보냅니다.

- 회사 수가 지난번(`*-meta.json` 의 `n`)보다 10% 넘게 줄었거나 `실패` 가 두 번 나오면 올리지 말고 까닭만 알립니다.
- 여기 파일 말고 다른 파일(`index.html` · `data.js` · `sw.js` …)은 이 순서로 고치지 않습니다.
- `econ.json` 은 `{ "t": 지금 시각(밀리초), "econ": { "CN": { "at": "09:30", "cpi": "2027-01-09 …" } } }` 꼴로 `data.js` 의 `econ` 과 같은 이름(cpi·jobs·pce·gdp·pmi·act·tr·lpr)을 씁니다. 공식 일정표에서 확인한 날짜만 적습니다.
