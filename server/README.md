# AntiLuaVoid 계정 / LootLabs 24시간 키 서버

**무료 배포는 [Cloudflare + D1 + Firebase Auth 안내](../cloudflare/README.md)를 사용하세요.** 이 문서의 Node/SQLite 서버와 Render 설정은 선택 가능한 기존 대안입니다. 무료 구성의 프런트엔드는 이메일 로그인을 사용하며, 이 기존 서버를 사용할 때는 `access-config.js`의 `loginMode`를 `username`으로 바꿔야 합니다.

GitHub Pages는 정적 화면만 제공합니다. 이 Node 24 서버를 HTTPS 서버와 영구 디스크에 배포해야 실제 회원가입, 로그인 및 키 발급이 작동합니다. GitHub Actions를 상시 서버로 사용하지 마세요. 현재 `access-config.js`의 API 주소가 비어 있으므로 공개 화면은 준비 중 상태이며, 키 검증을 통과하지 못하면 도구를 열지 않습니다.

## 실행과 배포

### Render 배포 설정 준비

저장소 루트 `render.yaml`은 Node 24, Singapore, 단일 Starter 웹 서버와 1 GB 영구 디스크를 선언합니다. 이는 **유료 구성**이며 적용 전에 비용을 확인해야 합니다. 실제 Render 계정 연결과 리소스 생성은 아직 하지 않았습니다. 공식 안내 기준 Starter 월 $7 + 디스크 1 GB 월 $0.25로 기본 약 $7.25이며 세금과 초과 사용량은 별도입니다. 무료 Render 웹 서비스의 로컬 파일은 재시작 시 사라지므로 현재 SQLite 계정 서버를 무료 인스턴스에 배포하면 안 됩니다.

[배포 설정 검토](https://render.com/deploy?repo=https://github.com/koyo141013/LuaVoid)에서 설정을 검토할 수 있습니다. 이 링크를 여는 것만으로 비용 발생 리소스를 승인하지 마세요. 배포 후 Render의 실제 HTTPS 주소를 `access-config.js`에 연결합니다. 광고 링크가 아직 없어도 계정 서버를 먼저 배포할 수 있으며, `/health`는 `lootlabsConfigured: false`로 응답하고 키 발급은 준비 중으로 거부합니다. Postback 비밀값은 Render가 자동 생성하며 공개 저장소에 저장하지 않습니다. 광고 설정 시 Render 환경변수 화면에서 확인하여 LootLabs에 직접 입력하세요.

Vercel Hobby는 개인·비상업 용도용이므로 LootLabs 광고 수익을 붙이는 서비스의 운영 배포 대상으로 사용하지 않습니다. Vercel Functions에 로컬 SQLite를 배치하는 방식도 영구 계정 저장을 보장하지 않습니다.

공식 자료: [Render 영구 디스크](https://render.com/docs/disks), [Render 무료 서비스 제한](https://render.com/docs/free), [Render 웹 서버 가격](https://render.com/hosting/web-apps), [Vercel 이용 조건](https://vercel.com/legal/terms).

### 서버 실행

1. Node 24 설치 후 이 `server` 디렉터리에서 `.env.example`을 `.env`로 복사합니다.
2. 로컬 테스트는 `DATABASE_PATH=access.sqlite`, `SITE_ORIGIN=http://localhost:8080`으로 설정합니다. 외부 배포는 `SITE_ORIGIN=https://koyo141013.github.io`로 유지합니다(경로 제외).
3. `npm test`, `npm start`를 실행합니다. 외부 배포는 Dockerfile을 사용해도 됩니다. `/data`를 **영구 볼륨**에 연결하고 SQLite 파일 백업을 설정하세요. 단일 인스턴스로 실행해야 합니다. 임시 파일시스템에 배포하면 재배포 시 계정과 키가 사라집니다.
4. HTTPS 리버스 프록시를 연결합니다. 소스의 비밀번호·토큰·Authorization 헤더·Postback 전체 URL을 로깅하지 마세요. 접근 로그에서 `/api/lootlabs/` 경로를 제외하세요. TLS가 없는 공개 서버에 비밀번호를 보내지 마세요.
5. `/health`가 응답하는 HTTPS 주소를 루트의 `access-config.js`의 `apiBase`에 입력해 GitHub Pages에 배포합니다. API 주소는 공개값입니다. `.env`, SQLite 파일, Postback 비밀값은 GitHub에 올리지 마세요.

## LootLabs 링크 생성

- 광고 링크 생성 시 **목적지 URL**: `https://koyo141013.github.io/LuaVoid/?key=return`
- 생성된 광고 링크를 서버 환경변수 `LOOTLABS_LINK`에 입력합니다. LootLabs 광고 티어와 작업 수는 대시보드에서 선택하세요. 이 코드는 광고를 자동 실행하지 않습니다.
- `node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"`로 무작위 비밀값을 생성해 `LOOTLABS_POSTBACK_SECRET`에 넣습니다.
- LootLabs Advanced에서 Postback을 활성화하고 다음 URL로 설정합니다:
  `https://YOUR-API/api/lootlabs/YOUR_PRIVATE_SECRET?click_id={CLICK_ID}&ip={IP}&unique_id={UNIQUE_ID}`
- 공식 문서: https://help.lootlabs.gg/en/article/postback-api-1ndz3i2/
- 서버 재시작 후 `/health`의 `lootlabsConfigured`가 true인지 확인하고 **실제 광고 1회 완료 → Postback 수신 → 키 표시 → 로그인**을 테스트하세요. 설정 true는 실제 광고 검증 성공을 의미하지 않습니다.

공식 Postback 문서에는 요청 서명 기능이 명시되어 있지 않습니다. 이 구현은 비공개 랜덤 Postback 경로를 공유 비밀값으로 검증합니다. 비밀 경로는 LootLabs와 서버에만 보관하고 클라이언트에 보내지 않습니다. 유출되면 비밀값을 교체해야 합니다. 브라우저의 복귀 URL, Referer, 타이머만으로 완료를 승인하지 않습니다. `puid`에는 계정명 대신 256비트 랜덤 요청값을 전달합니다. `ip`는 저장하지 않습니다. 공식 문서에 따라 `click_id`로 요청을 찾고 `unique_id`의 중복 완료를 거부합니다.

## 사용자 흐름

아이디/비밀번호로 계정 만들기 → 로그인 키 얻기 → LootLabs 광고 완료 → 같은 탭으로 복귀 → 키 표시(알림이 늦으면 광고 완료 확인) → 키 복사 / 도구 열기. 계정에 귀속된 랜덤 키이며 광고 완료가 확인된 시점부터 정확히 24시간입니다. 재사용한 완료 알림으로 기간이 연장되지 않습니다. 키 원문은 수령 응답에 한 번만 전달합니다. 같은 탭의 세션 저장소에 로그인 토큰·키·진행 요청을 보관하므로 복귀할 때 이어집니다. 비밀번호는 브라우저 저장소에 넣지 않습니다. 탭을 닫기 전 키를 보관하세요. 새 탭에서는 계정과 키로 다시 로그인합니다.

비밀번호는 랜덤 솔트와 Node scrypt로 저장합니다. 세션과 로그인 키는 SHA-256 해시만 DB에 저장하고, 세션은 24시간 뒤 만료됩니다. 로그아웃 시 서버 세션을 폐기합니다. 키는 다른 계정에 양도할 수 없습니다. 계정 복구·관리자 UI·이메일 인증은 포함하지 않았습니다. 공개 운영 전에 계정 복구, 삭제 요청 처리와 개인정보 안내를 운영 정책에 맞춰 추가해야 합니다. 회원가입은 IP당 시간당 5회, 인증은 30회, 키 시작은 계정당 20회로 제한합니다. 프록시의 임의 X-Forwarded-For를 신뢰하지 않으며 프록시 뒤에서는 같은 연결 IP로 제한이 합산됩니다. 대규모 운영은 신뢰할 수 있는 프록시 설정과 외부 요청 제한 계층이 필요합니다.

입력 Lua 코드는 서버로 보내지 않습니다. 매 작업 전 서버에 계정/키 유효성을 확인하고, 만료되면 화면을 잠급니다. 공개 GitHub에 있는 클라이언트 난독화 엔진을 복제하거나 수정하는 것까지 막지는 못합니다. 엔진 자체의 강제 과금/접근 통제가 필요하면 별도 비공개 서버 실행으로 옮겨야 하며, 그 경우 원본 코드 전송 방식과 개인정보 안내도 바뀝니다.
