# Render 공개 HTTPS 배포 체크리스트

## 1. GitHub 저장소 준비

이 프로젝트 폴더를 GitHub 저장소로 올립니다.

```bash
git init
git add .
git commit -m "Prepare public HTTPS deployment"
git branch -M main
git remote add origin https://github.com/YOUR_ID/mobile-audience-led.git
git push -u origin main
```

현재 폴더의 `.git`은 비어 있을 수 있으므로 `git status`가 실패하면 `git init`부터 다시 실행하면 됩니다.

## 2. Render에서 Web Service 생성

Render 공식 흐름:

1. Render Dashboard 접속
2. New → Web Service
3. GitHub 저장소 연결
4. 이 저장소 선택
5. 아래 값 확인

```text
Runtime / Environment: Node
Build Command: corepack enable && pnpm install --frozen-lockfile && pnpm build:public
Start Command: pnpm start:public
Health Check Path: /health/live
```

`render.yaml`이 있으므로 Blueprint로 생성해도 됩니다.

## 3. Render 환경변수

초기 테스트는 `render.yaml` 기본값으로 가능합니다.

운영 전에는 Render Dashboard에서 아래 값을 확인하세요.

```env
NODE_ENV=production
SERVE_STATIC_APPS=true
CLIENT_ORIGINS=*
EVENT_ID=launch-2026
EVENT_NAME=새로운 미래를 열어가는 빛
EVENT_SUBTITLE=2026 출범식 LIGHT SHOW
EVENT_WAITING_MESSAGE=잠시 후 모든 화면이 하나의 빛으로 연결됩니다.
EVENT_START_AT=2026-07-01T19:00:00+09:00
EVENT_DURATION_MS=7200000
SEAT_ROWS=15
SEAT_COLUMNS=20
ALLOW_UNSAFE_SEAT_CODE=true
SEAT_TOKEN_SECRET=Render에서 자동 생성 또는 긴 무작위 문자열
```

행사 운영 시에는 좌석 QR 토큰을 쓰는 편이 안전합니다.

```env
ALLOW_UNSAFE_SEAT_CODE=false
```

## 4. 배포 후 접속 주소

Render 기본 주소가 `https://mobile-audience-led.onrender.com`라면:

```text
관리자 태블릿: https://mobile-audience-led.onrender.com/admin
참가자 스마트폰: https://mobile-audience-led.onrender.com/join
전광판: https://mobile-audience-led.onrender.com/twin
상태 확인: https://mobile-audience-led.onrender.com/health/ready
```

## 5. 업데이트 방법

수정 후:

```bash
git add .
git commit -m "Update light show"
git push
```

Render는 연결된 브랜치에 push가 들어오면 자동으로 다시 빌드/배포합니다.  
공식 문서 기준으로, 빌드 실패 시 기존 실행 버전은 유지됩니다.

## 6. 행사 전 체크

- 관리자 태블릿에서 `/admin` 접속
- 참가자 스마트폰 3대 이상에서 `/join` 접속
- 좌석번호 입력 테스트
- 카운트다운 시작 테스트
- 내 빛 켜기 테스트
- 100% 점등 후 확산/슬로건 전환 확인
- 전광판 `/twin` 미러링 확인
