# server — 로그인 · 저장 서버

일정·메모·관심 기업을 계정에 저장해 여러 기기에서 같이 쓰게 하는 작은 서버입니다. Cloudflare Workers(서버) + D1(저장소), 파일은 `worker.js` 하나. 이 서버가 없어도 앱은 그대로 돌아가고, 로그인 칸만 안 보입니다.

- **무료 한도** [공식]: 하루 요청 10만 번 · 저장소 읽기 500만 줄 · 쓰기 10만 줄. 넘으면 그날만 저장이 멈추고 요금은 나오지 않습니다(무료 요금제일 때).
- **저장하는 것**: 회원번호를 `KEY` 로 되돌릴 수 없게 바꾼 글자, 잠근(AES-GCM) 일정·메모. 이메일·이름은 받지 않습니다.
- 비밀값(`KEY`, `…_SECRET`)은 **Cloudflare 화면에만** 넣습니다. 이 저장소·채팅·메일에 적지 않습니다.

## 만드는 순서 (한 번)

### 1. Cloudflare 에 서버 만들기 [공식]

1. [Cloudflare](https://dash.cloudflare.com/) 무료 가입 → 왼쪽 **Workers & Pages** → **Create application** → **GitHub** → 저장소 `holiday-calendar` 고르기
2. **Root directory** 에 `server` → **Save and Deploy**. 저장소(D1) `hc-sync` 도 이때 저절로 생깁니다.
3. 나온 주소(`https://hc-sync.○○○.workers.dev`)를 열어 「아직 준비 중입니다」가 보이면 성공.

### 2. 카카오 앱 등록 [공식]

1. [Kakao Developers](https://developers.kakao.com/) 로그인 → 앱 만들기 (개인 계정으로 됨)
2. **[카카오 로그인] › [일반]** 사용 설정 켜기
3. **[앱] › [플랫폼 키] › [REST API 키]** 에서 리다이렉트 URI 에 `https://hc-sync.○○○.workers.dev/cb/kakao` 넣기. 같은 곳에 REST API 키와 클라이언트 시크릿이 있습니다. 동의항목은 아무것도 켜지 않아도 됩니다.

### 3. 비밀값 넣기 [공식]

Cloudflare **Workers & Pages › hc-sync › Settings › Variables and Secrets › Add** → 종류 **Secret** → **Deploy**

| 이름 | 값 |
|---|---|
| `KEY` | 아무 글자나 32자 이상 (비밀번호 앱의 '비밀번호 만들기'가 편함). **한 번 정하면 바꾸지 않습니다** — 바꾸면 저장된 것을 못 엽니다 |
| `KAKAO_ID` | REST API 키 |
| `KAKAO_SECRET` | 클라이언트 시크릿 |

### 4. 앱에 주소 알려 주기

저장소 맨 위 `sources.json` 의 `"sync": ""` 에 서버 주소를 넣고 저장. 모든 앱이 6시간 안에(다시 켜면 바로) 로그인 칸을 보여 줍니다.

## 네이버 · 구글 (원하면 나중에)

| | 등록하는 곳 | 돌아오는 주소 | 비밀값 이름 |
|---|---|---|---|
| 네이버 | [네이버 개발자센터](https://developers.naver.com/) › Application › 애플리케이션 등록 (사용 API: 네이버 로그인) | `…/cb/naver` | `NAVER_ID` `NAVER_SECRET` |
| 구글 | [Google Cloud 콘솔](https://console.cloud.google.com/) › OAuth 클라이언트 (웹 애플리케이션) | `…/cb/google` | `GOOGLE_ID` `GOOGLE_SECRET` |

네이버는 검수를 받기 전에는 등록해 둔 아이디로만 로그인됩니다 [카페24 도움말 기준]. 넣은 곳의 단추만 앱에 보입니다.

## 고칠 때

`server/` 를 고쳐 올리면 Cloudflare 가 저절로 새로 올립니다. 비밀값과 저장된 자료는 그대로입니다. 규칙(이름표·시각·번호)은 `worker.js` 맨 위 설명에 있습니다.
