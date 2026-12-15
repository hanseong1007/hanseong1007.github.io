# 병원 통합그룹웨어 (hospital-hub)

병원 **백오피스 통합그룹웨어**입니다. EMR·진료기록을 대신하는 앱이 아니라, 인사·근태 / 총무·비용 /
컴플라이언스 / 조직·소통을 한 곳에서 처리하는 관리 화면입니다. (참고: HAIOS·메디콘솔의 4축 구성)

| 항목 | 값 |
|---|---|
| 웹앱 (Cloudflare Pages) | <https://kdw-portal.pages.dev/hospital-hub/> |
| 웹앱 (GitHub Pages) | <https://hanseong1007.github.io/hospital-hub/> |
| 안드로이드 앱 | `downloads/병원통합그룹웨어.apk` (`com.suho.hospitalhub`, 1.0.0) |
| 동기화 서버 | 구글 시트 + Apps Script (`apps-script/hospital-hub-sync.gs`) |
| 만든 방식 | 순수 HTML/CSS/JS PWA · AES-256-GCM 암호화 · WebView APK |

## 화면 9개

| 탭 | 하는 일 |
|---|---|
| 🏠 홈 | 오늘 내 근무·출퇴근, 결재 대기/내 기안, 필독 공지, 만료 임박(면허·교육·장비·차량), 부서 공지, 병상 현황, 빠른 실행 |
| 🗓️ 근무·연차 | 월간 3교대 근무표(D/E/N/O) 편집(부서장·관리자)과 내 근무 보기, 원탭 출퇴근(지각·초과·주 52시간 경고), 연차 잔여 자동 계산·신청(결재 연동) |
| ✅ 전자결재 | 기안(연차·구매·경비·일반), 결재선 자동(부서장 → 원장/관리자), 승인·반려·코멘트, 문서번호 |
| 📢 공지·캘린더 | 공지 작성(필독·열람 확인자·부서 타깃·예약 게시), 통합 월간 캘린더(근무·휴가·회의·공지) |
| 🏢 총무 | 고정자산(정액 감가상각·장부가·엑셀 붙여넣기), 경비정산(영수증 사진·금액별 전결), 차량·배차(중복 방지·운행일지·보험/검사 만기), 구매·재고(입출고·부족 경고), 병상 |
| 🛡️ 컴플라이언스 | 면허·자격 만료 매트릭스(D-30/D-7 색), 법정의무교육 이수 매트릭스(연도별), 장비 점검·교정, A4 인쇄 |
| 💬 소통 | 회의실 예약(중복 방지)+회의록(안건·결정·액션아이템→담당자 일정), 설문·투표(익명·실시간 집계), 제안·민원 VOC(익명·처리 파이프라인) |
| 📊 경영 | 인건비 추정(출퇴근·근무표 기반), 경비, 부서별 근태 요약, A4 경영보고서 인쇄 |
| 👥 관리자 | 직원 명부(추가·수정·비활성·임시 PIN), 권한·부서, 가입 승인(초대 코드), 병원 설정, 보안 기록, 동기화, 자료 백업 |

모든 목록에 검색·정렬은 표 머리와 필터로, 내려받기는 CSV, 인쇄는 A4로 됩니다.

## 계정과 권한

- **첫 실행**: "병원 관리자 계정 만들기" — 병원 이름·관리자 이름·PIN(4~6자리)을 직접 정합니다.
  **기본 비밀번호는 없습니다** — 로그인 화면이나 관리자 안내에 기본 계정/비밀번호 문구를 넣지 않았습니다.
- **직원 추가**: 관리자 → 직원 명부 → [직원 추가]. 저장하면 **임시 PIN이 한 번만** 보이고,
  직원이 그 PIN으로 처음 로그인하면 새 PIN을 정합니다.
- **가입 신청**: 직원이 로그인 화면에서 초대 코드로 신청 → 관리자가 승인하면 임시 PIN 발급.
- **역할**
  | 역할 | 볼 수 있는 범위 |
  |---|---|
  | `admin` 관리자 | 전체 + 설정·계정·동기화 |
  | `director` 원장 | 전체 + 경영 |
  | `manager` 부서장 | 자기 부서 + 결재 1차 |
  | `staff` 직원 | 내 근무·출퇴근·연차·내 결재·공지·회의·설문·민원 |
- **보안**: PIN은 PBKDF2(솔트, 12만 회) 해시로만 저장 · 5회 실패하면 1분 잠금 ·
  30분 무동작 자동 로그아웃 · 로그인/실패/기안/승인/직원 변경/PIN 재발급을 보안 기록에 남김 ·
  화면 필터링뿐 아니라 **목록을 만들 때부터 권한 밖 자료를 빼서** 내려 줍니다.

## 동기화 (여러 사람·여러 기기)

- 새 구글 시트 + Apps Script 웹앱(`apps-script/hospital-hub-sync.gs`)에 **암호문만** 올립니다.
  브라우저에서 AES-256-GCM 으로 잠근 `{iv, ct}` 를 시트에 저장하므로 직원 이름·급여·민원이
  시트에 평문으로 남지 않습니다. 열쇠는 앱을 쓰는 기기 안에만 있습니다.
- `rev` 기반 충돌 처리, 기기 간 합치기(삭제는 tombstone), 20초 조용한 자동 동기화.
- **기본 /exec 주소는 `js/sync-default.js` 에 들어 있어** 관리자는 동기화 화면에서
  **동기화 암호만** 넣으면 됩니다. 암호는 저장소에 적지 않습니다(관리자가 직접 정함).
- 새 기기를 붙일 때: 첫 화면 아래 **[이미 쓰는 병원이 있나요? 동기화로 연결하기]** →
  주소는 미리 채워져 있으니 암호만 넣으면 병원 자료를 받고, 자기 PIN으로 로그인합니다.
- 동기화 암호를 바꾸면 옛 암호로 잠긴 시트 자료를 열 수 없습니다. 그럴 때는
  관리자 → 동기화 → **[시트 다시 맞추기]** 로 지금 기기 자료를 새 기준으로 올립니다.

## 배포 방법 (직접 할 때)

### 웹앱

- GitHub Pages: `hospital-hub/` 폴더를 `main` 에 올리면 <https://hanseong1007.github.io/hospital-hub/>.
- Cloudflare Pages `kdw-portal`:

  ```bash
  D=/workspace/tmp/hh-deploy
  git -C work/repos/hanseong1007.github.io archive origin/main | tar -x -C $D
  cp -r work/repos/hanseong1007.github.io/cf/functions $D/functions
  cd $D && wrangler pages deploy . --project-name=kdw-portal --branch=main --commit-dirty=true
  ```

  로그에 `✨ Compiled Worker successfully` · `Uploading Functions bundle` 두 줄이 보여야 합니다
  (Functions `/api/shop-*` 가 `kdw-portal`에 함께 살고 있습니다).

### 동기화 서버

1. 구글 시트를 새로 만들고 이름을 `병원 통합그룹웨어 동기화` 로 정합니다.
2. 메뉴 **확장 프로그램 → Apps Script** 에 `apps-script/hospital-hub-sync.gs` 를 붙여 넣습니다.
3. **배포 → 새 배포 → 웹앱 · 실행 '나' · 액세스 '모든 사용자'** 로 배포하고 나온 `/exec` 주소를
   `js/sync-default.js` 에 넣습니다(또는 관리자 화면에서 주소를 직접 넣습니다).
4. 코드를 고쳤을 때는 **배포 → 배포 관리 → 수정(연필) → 새 버전 → 배포** 로 같은 주소를 유지합니다.

### APK

```bash
export JAVA_HOME=/workspace/.toolchain/jdk-17.0.21.1+2
export ANDROID_HOME=/workspace/.toolchain/sdk
export GRADLE_USER_HOME=/workspace/.toolchain/gradle-home
cd documents/hospital-hub-apk
/workspace/.toolchain/gradle-8.7/bin/gradle --offline clean assembleRelease
cp app/build/outputs/apk/release/app-release.apk /workspace/downloads/병원통합그룹웨어.apk
```

서명은 `keystore/kdw.jks`(alias `kdw`, 경덕 앱들과 같은 인증서) v2·v3. 세로 고정,
`assets/offline.html` 로 인터넷이 끊겼을 때 안내 화면을 띄웁니다.

## 자료 구조

`js/data.js` 의 상태 한 덩어리(암호문으로 저장·동기화):

```
{ v, org{name, logo, depts[], addr, tel}, users[], joins[],
  shifts[], attendance[], leaves[], approvals[],
  notices[], noticeReads[], events[],
  rooms[], meetings[], surveys[], surveyVotes[], voc[],
  assets[], expenses[], vehicles[], trips[], inventory[], moves[],
  certs[], training[], equipment[], beds[], logs[],
  settings{}, tomb{}, updatedAt }
```

## 검증 기록 (2026-12-15)

- 390px·1440px 전 화면 9탭 + 하위 화면 26개: 가로 넘침 0, 콘솔 오류 0.
- 관리자 계정 만들기 → 직원 3명 추가(부서 다르게) → 임시 PIN 로그인 → 새 PIN 정하기 통과.
- 출퇴근 → 연차 신청 → 부서장 승인 → 원장 최종 승인 → 연차 '승인' 상태 확인.
- 필독 공지 열람 기록, 회의실 같은 시간 중복 예약 차단, 설문 익명 참여(userId 없음),
  익명 민원 처리(접수→완료), 자산 정액 감가상각 계산 일치, 50만원 이상 경비 전결(원장 포함) 최종 승인.
- 컴플라이언스 D-7 빨강 / D-30 노랑, 경영보고서 A4 PDF 생성.
- 동기화: 가짜 서버로 기기 2대 합치기·rev 충돌 복구·삭제 전파, **실제 구글 시트**로
  올리기 → 새 기기에서 받기 → 정리(빈 병원)까지 왕복 확인.
- APK: `apksigner verify` v2·v3 통과, `aapt2` 패키지 `com.suho.hospitalhub` / 라벨 `병원 통합그룹웨어` 확인.
  실기기 설치·첫 로그인은 아직 확인하지 않았습니다.

## 참고

- 시연용 샘플(가상 인물·수치)을 넣어 시작할 수 있습니다. 관리자 → 자료 → **시연용 자료 지우기**로
  한 번에 지웁니다. 실제 환자 정보는 넣지 않습니다(병상은 이니셜만).
- 사용 안내서(그림 설명서)는 아직 만들지 않았습니다.
