# AntiLuaVoid 무료 구성: Workers + D1 + Firebase Auth

기존 GitHub Pages 주소는 유지합니다. Lua 난독화는 브라우저에서 실행하며, Workers는 로그인 세션과 24시간 키만 검사합니다. **코드 및 로컬 런타임 검증은 준비되어 있지만 원격 배포는 아직 하지 않았습니다.** Cloudflare와 Firebase 계정 연결이 필요합니다. Render 유료 서버는 생성하지 않습니다.

## 비밀번호 인증을 따로 처리하는 이유

Workers Free의 요청당 CPU 한도는 10ms입니다. 비밀번호 해싱을 이 예산에 맞추려고 검증 강도를 낮추지 않고 Firebase Authentication의 이메일/비밀번호 인증 API를 사용합니다. 사용자가 입력한 이메일과 비밀번호는 HTTPS로 Workers에 전송되고 Firebase 공식 API에 전달됩니다. 비밀번호와 Firebase ID/리프레시 토큰은 D1에 저장하거나 로그로 남기지 않습니다. D1에는 Firebase가 반환한 UID·이메일, 우리 사이트 전용 세션과 로그인 키의 해시, 광고 요청 및 완료 이벤트를 저장합니다. 별도 유료 Cloud Functions는 사용하지 않습니다.

Firebase Spark와 Workers Free의 한도 내에서 사용합니다. 요금제를 Paid/Blaze로 전환하거나 결제 계정을 연결하지 마세요. 한도 도달 시 서비스가 제한될 수 있습니다. Cloudflare 원격에서 실제 CPU 시간과 인증 지연도 확인해야 하며 로컬 검사만으로 운영 무료 한도를 보장하지 않습니다.

## 1. Firebase 무료 인증 준비

1. Firebase 계정에 로그인하고 이 서비스용 **Spark** 프로젝트를 선택하거나 만듭니다.
2. Authentication > Sign-in method에서 **이메일/비밀번호**만 켭니다. SMS 인증이나 유료 기능은 필요하지 않습니다. 콘솔에서 켜거나, 해당 프로젝트를 선택한 상태에서 이 폴더의 `firebase.json`으로 `firebase deploy --only auth --project YOUR_PROJECT_ID`를 실행합니다.
3. 웹 앱을 등록하고 `apiKey`를 확인합니다. Firebase 웹 API 키는 관리자 비밀키가 아닌 공개 식별자입니다. 서비스 계정 키는 필요하지 않습니다. Authentication 설정에서 이메일 열거 방지와 비밀번호 정책도 확인합니다.
4. 이 키를 `wrangler.jsonc`의 `FIREBASE_API_KEY` 값에 설정합니다. HTTP Referer를 요구하는 브라우저 전용 제한은 서버의 REST 호출을 막을 수 있으므로 Firebase 인증 REST API에 맞는 제한을 사용하세요.

이 무료 구성은 이메일 로그인을 사용합니다. 이전 Node/SQLite 데모 계정은 자동 이전하지 않습니다. Firebase에서 비밀번호를 바꾸거나 계정을 비활성화해도 이미 발급한 이 사이트 세션은 최대 24시간 남습니다. 즉시 강제 로그아웃이 필요하면 해당 UID의 D1 세션을 운영자가 제거해야 합니다. 계정 삭제 요청은 Firebase 계정과 D1의 사용자 관련 데이터를 함께 처리해야 합니다. 관리자/삭제 UI는 포함하지 않았습니다.

## 2. Cloudflare 로그인 및 무료 D1 생성

### OAuth에서 CSRF 오류가 반복될 때

공식 대시보드의 [사용자 API 토큰](https://dash.cloudflare.com/profile/api-tokens)에서 전용 토큰을 만듭니다. 사용자 토큰의 Custom Token으로 대상 계정 하나에 **Workers Scripts Edit, D1 Edit, Account Settings Read** 및 **User Details Read, User Memberships Read**를 부여합니다. workers.dev 배포이므로 Zone/DNS/Routes 권한과 Billing 권한은 필요하지 않습니다. 계정별 UI가 Workers 역할 이름을 표시한다면 공식 [권한 안내](https://developers.cloudflare.com/workers/authorization/workers/)에 따라 생성/배포 가능한 역할로 제한하세요. Global API Key는 사용하지 않습니다. 배포 완료 후 불필요한 권한은 회수할 수 있습니다.

이 폴더의 `connect-cloudflare.cmd`를 직접 실행해서 토큰을 숨김 입력창에 붙여넣습니다. 토큰은 Windows DPAPI로 현재 사용자에게 암호화된 `.cloudflare-auth.xml`에 저장되며 Git에서 제외합니다. 토큰 원문을 채팅, 소스, 커밋 또는 명령 인자로 넘기지 마세요. 파일을 다른 PC/Windows 사용자에게 복사해도 복호화되지 않습니다. 복사한 클립보드 값도 입력 후 정리하세요. 이 프로그램은 토큰을 저장할 뿐 유효성을 확인하거나 배포하지 않습니다.

저장 후에는 다음과 같이 인증 내용을 출력하지 않고 Wrangler를 실행할 수 있습니다:

```powershell
node with-cloudflare-token.mjs whoami
node with-cloudflare-token.mjs d1 create antiluavoid-access --location apac
node with-cloudflare-token.mjs d1 migrations apply DB --remote
node with-cloudflare-token.mjs deploy
```

`whoami`에서 실제 계정과 필요한 권한을 확인한 뒤에만 생성·배포합니다. 토큰 인증도 서버 배포 권한을 부여하므로 화면에서 권한·대상 계정을 직접 검토해야 합니다. 유료 요금제 변경은 필요하지 않습니다. 아래 OAuth 절차는 정상 작동하는 환경에서만 사용하세요.

이 `cloudflare` 폴더에서 Node 24로 실행합니다:

```powershell
npm ci --ignore-scripts
npm run login
npm run whoami
npx wrangler d1 create antiluavoid-access --location apac
```

여러 계정이 표시되면 사용할 계정을 선택하고, 발급된 DB ID를 `wrangler.jsonc`의 `database_id` 자리에 넣습니다. 현재 0으로 채운 값은 미연결 자리표시자입니다. 연결된 계정이 실제 Free인지 Cloudflare 대시보드에서 확인하세요.

```powershell
npx wrangler d1 migrations apply DB --remote
```

기존 DB를 삭제하거나 덮어쓰는 명령은 필요하지 않습니다. `0001_access.sql`은 새 전용 DB의 테이블·인덱스·트리거를 생성합니다. D1의 원자적 INSERT와 UNIQUE 제약으로 동시 수령을 처리하며, 이벤트 INSERT 트리거와 batch를 사용하므로 중복 이벤트가 다른 요청을 완료시키지 않습니다.

## 3. LootLabs 연결 및 배포

LootLabs 광고의 목적지 URL:

`https://koyo141013.github.io/LuaVoid/?key=return`

광고 링크를 만든 뒤 `wrangler.jsonc`의 `LOOTLABS_LINK`에 넣습니다. 아직 링크가 없어도 계정 서버를 먼저 배포할 수 있으며, 키 발급은 연결 준비 중으로 거부합니다.

```powershell
npx wrangler secret put LOOTLABS_POSTBACK_SECRET
```

비밀값 입력 프롬프트에 별도로 생성한 256비트 랜덤 문자열(43~128자 영문·숫자·밑줄·하이픈)을 넣습니다. 예: 비밀값 생성은 `node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"`로 로컬에서 수행할 수 있습니다. 실제 값은 채팅이나 GitHub에 올리지 마세요.

```powershell
npm run build
npm run deploy
```

Wrangler가 반환한 실제 `https://...workers.dev` 주소를 기록하고 `/health`가 `ok:true`인지 확인합니다. `authConfigured` 및 `lootlabsConfigured`는 설정 존재 여부이며 실제 서비스 간 연동 성공을 뜻하지 않습니다. 루트 `access-config.js`의 `apiBase`에 실제 주소를 입력하고 `loginMode: 'email'`을 유지한 뒤 GitHub Pages를 배포합니다. 계정이 없거나 설정이 비어 있으면 도구를 열지 않습니다.

LootLabs Advanced의 Postback URL:

`https://YOUR-WORKER.workers.dev/api/lootlabs/YOUR_PRIVATE_SECRET?click_id={CLICK_ID}&ip={IP}&unique_id={UNIQUE_ID}`

비밀 Postback 경로는 서버와 LootLabs에만 둡니다. Workers 관측 로그는 기본 비활성화했습니다. 따로 로깅을 켜거나 외부 프록시를 연결할 경우 URL·비밀번호·Authorization 헤더가 기록되지 않게 하세요. 공식 문서에 서명 방식이 명시되어 있지 않아 비공개 랜덤 경로를 공유 비밀로 사용합니다. 비밀값 유출 시 즉시 교체해야 합니다. 단순 복귀 URL 방문이나 대기 시간만으로 키를 발급하지 않습니다. 원본 IP는 D1에 저장하지 않으며 요청 제한 버킷에는 IP의 SHA-256 값을 사용합니다.

## 확인할 항목

- `npm test`: Cloudflare workerd와 로컬 D1에서 검사합니다. Firebase 외부 응답만 합성 응답으로 대체하며 실제 계정을 만들거나 실제 광고를 실행하지 않습니다.
- 가입/로그인, 잘못된 인증, 서버 설정 누락, CORS, 큰 요청, 요청 제한, 키의 계정 귀속·만료, 로그아웃, 광고 완료 대기, 이벤트 재사용 거부를 확인합니다.
- 동시에 8번 키 수령 시 1번만 발급되는지 검사합니다. Lua 난독화 엔진은 이번 무료 서버 이식에서 변경하지 않습니다.
- 배포 후 실제 이메일 계정 가입 → LootLabs 광고 1회 완료 → 키 표시 → 도구 열기 → 만료 및 로그아웃을 추가 검증해야 합니다. 이 원격 검증은 아직 하지 않았습니다.
- 일별 정리 작업은 만료 세션·키·요청 제한 기록과 7일 지난 광고 요청을 제거합니다. 사용자 계정은 자동 삭제하지 않습니다. 공개 클라이언트 엔진의 복제·수정까지 차단하는 구조는 아닙니다.

공식 자료: [Workers 무료 한도](https://developers.cloudflare.com/workers/platform/limits/), [D1 무료 요금/한도](https://developers.cloudflare.com/d1/platform/pricing/), [Firebase Spark 요금제](https://firebase.google.com/docs/projects/billing/firebase-pricing-plans), [Firebase Auth REST](https://firebase.google.com/docs/reference/rest/auth), [LootLabs Postback](https://help.lootlabs.gg/en/article/postback-api-1ndz3i2/).
