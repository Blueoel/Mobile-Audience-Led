# 외부 인터넷/태블릿 운영 가이드

## 1. 접속 방식

## 0. 권장 공개 HTTPS 구조

초기 운영은 단일 공개 서버 구조를 권장합니다.

```text
https://show.example.com/admin  → 관리자 태블릿
https://show.example.com/join   → 참가자 스마트폰
https://show.example.com/twin   → 전광판
https://show.example.com        → Node.js + Socket.IO 서버
```

장점:

- HTTPS 인증서가 하나만 필요합니다.
- Socket.IO가 같은 도메인에서 동작해 CORS 문제가 줄어듭니다.
- 관리자/참가자/전광판이 같은 배포 버전을 사용합니다.
- 행사 직전 업데이트와 롤백이 단순합니다.

공개 배포 빌드:

```bash
pnpm build:public
pnpm start:public
```

Docker 배포:

```bash
docker build -t mobile-audience-led .
docker run -p 3000:3000 --env-file .env mobile-audience-led
```

Render 같은 Node.js 호스팅을 사용할 경우 이 저장소의 `render.yaml`을 기준으로 배포할 수 있습니다.

- Build Command: `corepack enable && pnpm install --frozen-lockfile && pnpm build:public`
- Start Command: `pnpm start:public`
- Health Check: `/health/live`

공개 서버에서는 다음 환경변수를 사용합니다.

```env
NODE_ENV=production
SERVE_STATIC_APPS=true
CLIENT_ORIGINS=https://show.example.com
EVENT_START_AT=2026-07-01T19:00:00+09:00
ALLOW_UNSAFE_SEAT_CODE=false
SEAT_TOKEN_SECRET=충분히-긴-무작위-비밀키
```

배포 후 접속 주소:

```text
관리자: https://show.example.com/admin
참가자: https://show.example.com/join
전광판: https://show.example.com/twin
상태확인: https://show.example.com/health/ready
```

### 같은 와이파이에서 시연

개발 PC와 스마트폰/태블릿이 같은 와이파이에 있으면 PC의 내부 IP로 접속합니다.

- 관리자 태블릿: `http://PC_IP:5173`
- 참가자 스마트폰: `http://PC_IP:5174`
- 전광판/Digital Twin: `http://PC_IP:5175`
- 서버: `http://PC_IP:3000`

예시:

```text
http://192.168.219.100:5173
http://192.168.219.100:5174
http://192.168.219.100:5175
```

웹앱은 접속한 호스트 이름을 기준으로 서버 주소를 자동 계산합니다.  
예를 들어 참가자가 `http://192.168.219.100:5174`로 접속하면 Socket.IO 서버는 자동으로 `http://192.168.219.100:3000`을 사용합니다.

### 각자 다른 인터넷 환경에서 접속

참가자가 개인 스마트폰 데이터망으로 들어오는 행사는 로컬 IP로는 불가능합니다. 반드시 공개 HTTPS 주소가 필요합니다.

권장 구조:

```text
https://admin.example.com  → 관리자 태블릿
https://join.example.com   → 참가자 스마트폰
https://twin.example.com   → 전광판
https://api.example.com    → Node.js + Socket.IO 서버
```

운영 환경 변수 예시:

```env
CLIENT_ORIGINS=https://admin.example.com,https://join.example.com,https://twin.example.com
VITE_SERVER_URL=https://api.example.com
VITE_TWIN_URL=https://twin.example.com
ALLOW_UNSAFE_SEAT_CODE=false
SEAT_TOKEN_SECRET=충분히-긴-무작위-비밀키
```

스마트폰 브라우저는 보안 정책이 엄격하므로 실제 행사에서는 HTTPS가 사실상 필수입니다.

## 2. 관리자 태블릿 운영

관리자 태블릿에서는 다음 주소를 사용합니다.

```text
https://admin.example.com
```

로컬 시연에서는:

```text
http://PC_IP:5173
```

관리자 태블릿 체크리스트:

- 화면 자동 잠금 해제
- 배터리 충분히 충전 또는 전원 연결
- 브라우저 새로고침 후 서버 연결 상태 확인
- 행사 시작 시간 저장 여부 확인
- 카운트다운 초 설정 확인
- 좌석 배치 행/열 확인
- 비상 전체 점등/OFF 버튼 위치 숙지

## 3. 참가자 입장

참가자는 QR 또는 안내 링크로 접속합니다.

```text
https://join.example.com
```

좌석 번호 입력 방식:

```text
https://join.example.com
```

좌석이 포함된 QR 방식:

```text
https://join.example.com/?seat=A01
```

운영 모드에서는 좌석 도용을 줄이기 위해 QR 토큰 방식을 권장합니다.

```env
ALLOW_UNSAFE_SEAT_CODE=false
```

## 4. 배포 선택지

간단한 테스트:

- ngrok
- Cloudflare Tunnel

실제 행사:

- VPS + Nginx + HTTPS
- Render/Fly.io/Railway 같은 Node.js 배포 서비스
- 정적 웹은 Vercel/Netlify/Cloudflare Pages
- Socket.IO 서버는 WebSocket 지원이 확실한 곳에 배포

## 5. 현장 네트워크 주의사항

- 관객 300명 이상이면 행사장 와이파이보다 개인 LTE/5G가 더 안정적일 수 있습니다.
- 단, 개인망 사용 시 반드시 공개 HTTPS 배포가 필요합니다.
- 관리자 태블릿과 전광판은 가능하면 안정적인 와이파이 또는 유선망을 권장합니다.
- 행사 시작 전 최소 30분 전에 실제 스마트폰 10대 이상으로 리허설하세요.
