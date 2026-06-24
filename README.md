# Mobile Audience LED

스마트폰 300대 이상을 WebSocket으로 연결해 하나의 LED 캔버스처럼 제어하는 웹 기반 행사 시스템입니다.

## 현재 구현 범위

### Phase 1 — 프로젝트 기반

- React + Vite 관리자 웹
- React + Vite 참가자 모바일 웹
- Node.js + Express + Socket.IO 서버
- pnpm workspace 기반 모노레포
- Health API와 행사 bootstrap API

### Phase 2 — 실시간 연결 엔진

- 참가자 자동 세션 생성과 브라우저 ID 유지
- 참가자 ID 기준 중복 연결 교체
- 연결 중단 후 동일 세션 재접속
- heartbeat와 서버 시간 오프셋 보정
- `online`, `stale`, `offline` 상태 판정
- 운영자 화면의 좌석별 연결 상태 표시
- 300명 동시 연결과 재접속 부하 테스트

### Phase 3 — 참가자 화면 MVP

- 행사명과 좌석번호 표시
- 서버 기준 행사 시작 시각
- `00:03:25` 형식의 실시간 카운트다운
- 대기·진행·종료 화면 상태 전환
- Screen Wake Lock을 이용한 화면 꺼짐 방지
- Wake Lock 미지원 기기의 자동 잠금 해제 안내
- 연결·재연결·오프라인 상태 표시
- 모바일 safe area와 가로·세로 화면 대응

### Phase 4 — 운영자 대시보드 MVP

- 전체 흰색 점등
- 컬러 피커와 추천 색상 적용
- 전체 OFF
- 서버 권위의 현재 점등 상태 저장
- 재접속 단말의 최신 색상 자동 복구
- 명령별 대상 수, ACK 수, 미응답 수, 성공률 표시
- 동일 단말의 중복 ACK 방지
- 300대 전체 점등·색상 변경·OFF 부하 테스트

### Phase 5 — 시간 동기화 시스템

- 모든 제어 명령에 UTC epoch milliseconds `executeAt` 포함
- 운영자 화면에서 1·2·3·5초 실행 준비 시간 선택
- 연결 직후 5회 왕복 시간 측정
- RTT가 가장 짧은 3개 표본의 중앙 오프셋 사용
- 보정된 서버 시각 기준 단말 예약 실행
- 실제 실행 시각과 `latenessMs` 보고
- 명령별 최소·최대·p50·p95·p99 실행 지연 표시
- 잘못된 실행 지연값과 중복 ACK 방어
- 300대 예약 실행 부하 테스트

로컬 300대 테스트 기준 점등·색상·OFF 명령 모두 100% ACK이며 p95 지연은 약 19ms였습니다. 실제 현장 결과는 Wi-Fi와 단말 상태에 따라 달라질 수 있습니다.

### Phase 6 — Digital Twin

- 별도 React 기반 전광판 웹
- 기본 15행 × 20열, 총 300석 시뮬레이터
- `A01`부터 `O20`까지 좌석 자동 생성
- 좌석별 온라인·불안정·오프라인·미접속 상태 표시
- 참가자와 같은 `executeAt` 기준 색상·OFF 반영
- 서버 시각 오프셋을 적용한 전광판 예약 실행
- 현재 출력 색상과 접속 현황 표시
- 브라우저 전체 화면 전광판 모드
- 300석 연결·색상 미러링 부하 테스트

### Phase 7 — 좌석 매핑 시스템

- 15행 × 20열 좌석을 row·column·x·y 좌표로 모델링
- `A01~O20` 좌석 코드 정규화
- HMAC 기반 좌석 QR 토큰 생성·검증
- 운영용 좌석·QR 정보 API
- 동일 좌석의 다른 참가자 중복 점유 방지
- 전체·특정 행·특정 열·개별 좌석 대상 선택
- 선택 좌석에만 Socket 명령 전송 및 ACK 집계
- 참가자 재접속 시 자신의 좌석 색상만 복구
- Digital Twin 좌석별 독립 색상 상태
- 300대 연결 상태에서 A행 20대만 제어하는 부하 테스트

### Phase 8 — 웨이브 엔진

- 좌→우 웨이브
- 우→좌 웨이브
- 중앙에서 좌우로 확산
- 중심 좌표에서 원형 확산
- 1.5·3·5·8초 진행 시간 선택
- 전체·행·열·개별·사각 영역에 웨이브 적용
- x·y 정규화 좌표 기반 좌석별 `executeAt` 계산
- 참가자별 개인화된 예약 명령 전송
- Digital Twin에서 동일한 좌석별 시간 맵 재생
- 웨이브 전체 ACK와 p50·p95·p99 실행 지연 측정

로컬 300대 좌→우 테스트에서는 정확히 1,000ms 동안 A01에서 A20까지 진행되었고 300/300 ACK, p95 지연 14ms를 기록했습니다.

### Phase 9 — 로고·문구 엔진

- PNG 업로드와 MIME·5MB 크기 검증
- 원본 비율을 유지한 contain 리사이즈
- 20×15 좌석 해상도 색상 샘플링
- 투명 영역 검정 처리
- PNG 원본 컬러 또는 선택 색상 단색 변환
- 최대 20자 문구 Canvas rasterize
- 굵은 글꼴 자동 크기 조정과 중앙 정렬
- 300석 프레임 미리보기
- 좌석별 색상만 참가자에게 개인화 전송
- Digital Twin 동일 프레임 미러링
- 검정 픽셀 OFF 처리
- 프레임 명령 ACK와 동기화 지연 측정

300석 테스트에서 파랑 100석·검정 200석 패턴이 참가자와 Twin에 동일하게 출력되었고 300/300 ACK를 기록했습니다.

## 로컬 실행

```bash
pnpm install
pnpm dev
```

- 관리자: http://localhost:5173
- 참가자: http://localhost:5174/?seat=A01
- Digital Twin: http://localhost:5175
- 서버: http://localhost:3000
- 상태 확인: http://localhost:3000/health/ready

참가자 URL의 `seat` 값을 변경해 여러 좌석을 시험할 수 있습니다.

```text
http://localhost:5174/?seat=A01
http://localhost:5174/?seat=A02
http://localhost:5174/?seat=B01
```

개발 기본값에서는 서버 시작 후 3분 25초 뒤 행사가 시작됩니다.

## 행사 시각 설정

운영 환경에서는 절대 시작 시각을 ISO 8601 형식으로 지정합니다.

```env
EVENT_START_AT=2026-07-01T19:00:00+09:00
EVENT_DURATION_MS=7200000
```

`EVENT_START_AT`이 없으면 `EVENT_START_DELAY_MS`가 사용됩니다.

```env
EVENT_START_DELAY_MS=205000
```

## 검증

```bash
pnpm typecheck
pnpm build
pnpm test:event
pnpm test:control
pnpm test:twin
pnpm test:seats
pnpm test:wave
pnpm test:frame
pnpm test:session
```

서버를 실행한 상태에서 기본 300명 연결 테스트:

```bash
pnpm test:connections
pnpm test:controls
pnpm test:twin:load
pnpm test:targeted
pnpm test:waves
pnpm test:frames
```

연결 수를 바꾸려면 환경 변수를 사용합니다.

```powershell
$env:PARTICIPANTS=500
pnpm test:connections
```

## 환경 변수

`.env.example`을 참고합니다. 운영 배포에서는 `CLIENT_ORIGINS`, `VITE_SERVER_URL`, `EVENT_START_AT`을 실제 HTTPS 주소와 행사 시각으로 지정해야 합니다.

운영에서는 좌석 코드만으로 접속하지 못하도록 다음 값을 설정합니다.

```env
ALLOW_UNSAFE_SEAT_CODE=false
SEAT_TOKEN_SECRET=충분히-긴-무작위-비밀값
```

좌석별 QR 토큰 정보:

```text
GET /api/admin/events/launch-2026/seats
```

## 다음 구현

Phase 10 시나리오 에디터:

1. 연출 단계 저장·순서 편집
2. 상대 시간 기반 자동 실행
3. 대기·점등·웨이브·로고·문구 단계
4. 실행·일시 중단·중단·재시작
