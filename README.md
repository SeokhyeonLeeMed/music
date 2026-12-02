# Study Player — 공부용 음악 플레이어

공부할 때 틀어 두는 음악 플레이어. 턴테이블·카세트 데크·모던 세 가지 테마, 플레이리스트 편집, 뽀모도로·수면 타이머, 이퀄라이저를 갖췄다.

- **로컬 앱**: `Study Player.bat`을 두 번 누르면 Chrome 앱 창으로 열린다. 창을 닫으면 서버도 저절로 꺼진다.
- **사이트**: https://seokhyeonleemed.github.io/music/ (GitHub `SeokhyeonLeeMed/music`, `web/` 폴더를 Actions로 게시). 음악 폴더를 브라우저에서 직접 열어 재생하며, 파일은 어디에도 올라가지 않는다.

> **음악 파일은 저장소에 넣지 않는다.** 기본 곡(Halidon Music 앨범)은 설명란에 "All rights reserved"라고 적혀 있다. 공개 저장소·Pages에 올리면 배포가 된다. `.gitignore`가 mp3 등을 막고 있다.

## 다음 세션에서 이어서 할 일

| 상태 | 할 일 | 메모 |
|---|---|---|
| ✅ 완료 (2026-12-03) | 기본 앨범 26곡 분할·정식 명칭·태그, 플레이어(로컬 앱+사이트), README, GitHub 게시 | 아래 각 절 |
| 💡 아이디어 | 다른 공부용 믹스 추가 | "새 믹스 추가" 절차대로. 곡 이름 확인을 빼먹지 말 것 |
| 💡 아이디어 | 사이트 판에서 FLAC·M4A 태그 읽기 | 지금은 mp3(ID3)만 태그를 읽고 나머지는 파일 이름에서 짐작한다(`web/js/tags.js`) |

## 실행

| 방법 | 명령 | 비고 |
|---|---|---|
| 로컬 앱 | `Study Player.bat` | 처음 한 번은 `.venv`를 만들고 `requirements.txt`를 설치한다(Python 3.11 이상) |
| 서버만 | `.venv\Scripts\python.exe server.py --no-browser [--port N]` | 개발·시험용. Ctrl+C로 끝 |
| 사이트 | https://seokhyeonleemed.github.io/music/ | Chrome·Edge 데스크톱은 고른 폴더를 기억한다(다음 방문엔 "폴더 다시 열기" 한 번). 다른 브라우저는 방문마다 폴더를 다시 고른다 |

- 기본 포트 47821. 쓰이고 있으면 다음 빈 번호를 쓴다. 이미 이 앱 서버가 떠 있으면 창만 하나 더 연다.
- 앱 창은 `chrome.exe --app=… --user-data-dir=data\browser-profile`로 띄운다(Chrome 없으면 Edge, 둘 다 없으면 기본 브라우저). 서버는 그 브라우저 프로세스가 끝나고 화면의 신호(10초마다 `api/heartbeat`)가 20초 넘게 끊기면 끝난다.
- 서버 기록: `data\server.log`.

## 기능

- **재생**: 재생/일시정지(부드럽게 줄였다 키우기), 이전/다음, 탐색 막대(끌기·마우스 올리면 시간), 볼륨·음소거(휠 가능), 셔플(지금 곡을 맨 앞에 두고 나머지를 섞음), 반복(전체 → 한 곡 → 끔), 재생 대기열("다음에 재생", "대기열에 추가"), 운영체제 미디어 키(Media Session), 끝낼 때 위치 기억, 켤 때 이어서 재생(설정).
- **목록**: 모든 곡(앨범 순·제목·작곡가·길이·최근 추가 정렬), 즐겨찾기, 최근 재생, 검색(악센트 무시: `reverie`로 Rêverie 찾음), 여러 곡 고르기(Shift·Ctrl), 오른쪽 클릭 메뉴.
- **플레이리스트**: 만들기·이름 바꾸기(두 번 누르기 또는 제목 누르기)·복제·삭제(되돌리기), 곡 추가(고르기 창·오른쪽 클릭·왼쪽 이름 위로 끌어 놓기), 빼기(Delete, 되돌리기), 끌어서 순서 바꾸기, 한꺼번에 정렬, M3U 내보내기/가져오기. 재생 중인 플레이리스트를 고치면 재생 순서도 따라 바뀐다. 처음 켤 때 기본 앨범에서 잔잔한 14곡으로 "잔잔한 곡"을 만든다(`store.js`의 `seed`).
- **테마**(설정 → 테마, 단축키 T):
  - 턴테이블: 나무 받침(호두나무·오크·마호가니·검정 래커, 캔버스로 나뭇결을 그림), 음반 색 4가지, 33⅓rpm으로 돌고 천천히 서는 음반, 진행에 따라 안쪽으로 들어가는 톤암, **톤암을 끌면 그 자리로 탐색**, 볼륨 손잡이(끌기·휠), START·STOP 단추, 곡마다 색이 다른 라벨.
  - 카세트 데크: 껍데기 4가지, 진행에 따라 양쪽 테이프 양이 바뀌고 반지름에 맞춰 도는 허브, 형광 표시창(경과 시간, L/R 레벨미터와 피크, 청록·호박·초록).
  - 모던: 밝게·어둡게·시스템, 강조색(7가지+직접 고르기), 작곡가 이름을 크게 쓴 글자 표지, 스펙트럼 막대(끌 수 있음). 곡에 그림이 들어 있으면 그림을 쓴다.
  - 공통: 한글 글꼴(IBM Plex Sans KR / 나눔스퀘어 네오), 움직임 줄이기, 집중 화면(F).
- **타이머**: 뽀모도로(집중·짧은 휴식·긴 휴식 길이, 긴 휴식 간격, 휴식 때 음악 계속/작게/일시정지, 휴식 뒤 바로 집중, 알림음과 크기). 집중을 시작하면 음악도 켜진다. 수면 타이머(15·30·60·90분, 지금 곡 끝나면, 마지막 8초는 서서히 작아짐).
- **이퀄라이저**: 5밴드(80·250·1k·4k·12k Hz, ±12 dB), 프리셋 6가지. 올린 만큼 전체를 조금 낮춰 찢어짐을 막는다.
- **곡 정보**: 제목·작곡가·연주자·앨범 고치기. 로컬 앱은 파일 태그(ID3 v2.3)에 쓰고, 사이트 판은 그 브라우저에만 저장한다. 로컬 앱은 "탐색기에서 보기"도 된다.
- **가져오기**: 창에 음악 파일을 끌어 놓거나 "파일 가져오기". 로컬 앱은 `~\Music\공부용\가져온 곡`에 복사해 계속 쓰고, 사이트 판은 그 방문 동안만 쓴다.
- **단축키**: 설정 → 단축키 탭에 표가 있다(Space, Ctrl+←/→, ←/→ 5초, M, S, R, L, Q, F, P, T, Ctrl+F 또는 /, Delete, Ctrl+A, Esc).

## 폴더 구조

```
music/
├─ Study Player.bat        실행(처음엔 .venv 설치)
├─ server.py               로컬 서버(표준 라이브러리 + mutagen)
├─ requirements.txt        mutagen, numpy, imageio-ffmpeg, yt-dlp  ← 주석에 한글 금지(pip가 cp949로 읽다 실패)
├─ tools/
│  ├─ split_mix.py         긴 믹스 → 곡별 mp3(설명란 타임스탬프 + 무음 경계)
│  ├─ tracklists/*.json    곡 목록(정식 명칭·연주자·확인 근거)
│  └─ test/e2e.cjs         기능 점검(Playwright)
├─ web/                    화면(그대로 Pages에 게시)
│  ├─ index.html, icon.svg
│  ├─ css/ fonts.css · app.css(배치·부품) · themes.css(테마 색 변수)
│  ├─ fonts/               woff2 + OFL 라이선스
│  └─ js/
│     ├─ app.js            시작점: 테마 적용, 아래 막대, 그림 루프, 단축키, 가져오기
│     ├─ backend.js        서버 판/사이트 판 갈림(같은 화면 코드로 둘 다 돌림)
│     ├─ tags.js           사이트 판용 ID3·mp3 길이 읽기
│     ├─ store.js          상태(플레이리스트·설정·재생 위치) — 저장은 backend가
│     ├─ player.js         <audio> + Web Audio(EQ·페이드·볼륨·레벨), 재생 순서·대기열
│     ├─ timer.js          뽀모도로·수면 타이머
│     ├─ stages.js         무대 그림(턴테이블·카세트·모던, SVG)
│     ├─ list.js           왼쪽 목록·곡 목록·대기열·끌어 놓기·M3U
│     ├─ dialogs.js        설정·곡 추가·곡 정보·타이머/EQ 팝오버
│     ├─ ui.js             토스트·메뉴·팝오버·대화상자 부품
│     ├─ icons.js, util.js
├─ .github/workflows/pages.yml   web/ → GitHub Pages
└─ data/                   (git 제외) 사용자 데이터
   ├─ state.json(+.bak)    플레이리스트·설정·재생 위치·뽀모도로
   ├─ config.json          보관함 폴더 목록(없으면 기본값)
   ├─ library_cache.json   태그 읽은 결과(수정 시각·크기가 같으면 다시 안 읽음)
   └─ browser-profile/     앱 창 전용 Chrome 프로필
```

## 보관함

- 기본 보관함 폴더: `~\Music\공부용`(하위 폴더까지). 설정 → 보관함에서 폴더 추가(윈도 폴더 고르기 창 또는 경로 붙여 넣기)·빼기·다시 읽기.
- 건너뛰는 것: 이름이 `_`·`.`으로 시작하는 폴더, 그리고 `_source.json`에 적힌 원본 믹스(곡별로 나눈 뒤 같은 곡이 두 번 나오지 않게). 원본 파일은 지우거나 옮기지 않는다.
- 곡 아이디 = 절대 경로의 sha1 앞 16자(사이트 판은 "폴더 이름/상대 경로"의 해시). **파일을 옮기거나 이름을 바꾸면 플레이리스트에서 "없는 파일"로 보인다.**

## 기본 앨범 전처리(2026-12-03)

원본: `~\Music\공부용\The Best of Classical Piano ｜ Chopin, Beethoven, Debussy....mp3`(1:50:48, 48 kHz, 약 221 kbps VBR), 영상 https://www.youtube.com/watch?v=RPxuhz02ITQ (HALIDONMUSIC, 2023-04-26). 결과: `~\Music\공부용\The Best of Classical Piano\01 Chopin - … .mp3` ~ `26 …`, `_source.json`.

- **자르기**: 설명란 타임스탬프 ±12초 안에서 −60 dBFS 아래가 0.6초 이상 이어지는 구간(0.5초 안의 잡음으로 끊긴 것은 합침) 가운데 가장 긴 것을 경계로 썼다. 곡 앞 0.4초·뒤 1.2초를 남기고 **다시 인코딩 없이**(`-c copy`, 경계가 모두 디지털 무음 속) 잘랐다. 경계 26곳이 설명란 곡 수와 맞았다.
- **곡 확인**: 구간마다 CQT 크로마로 조성(Krumhansl 프로파일)과 마지막 6초 화음을 보고, 길이를 일반 연주 길이와 비교했다. 26곡 모두 맞았다. 확인 근거는 곡 목록 JSON의 `check`에 있다.
- **설명란과 달리 고친 것**:

| 곡 | 설명란 | 고친 것 | 근거 |
|---|---|---|---|
| 13 | Nocturnes, Op. 15: No. 2 in **F-sharp minor** | **F-sharp major** | Op. 15 No. 2는 F♯ 장조(F♯ 단조는 Op. 48 No. 2, 약 7분). 끝 화음 F♯-A♯-C♯, 길이 3:23 |
| 24 | 1:45:26 Preludes, Op. 28: No. 7 | 실제 위치 **1:39:46**(38초) | 1:45:26에는 무음 경계가 없다(템페스트 한가운데). 헨델 뒤 38초짜리 A장조 곡 |
| 25 | 1:40:29 Tempest III | 위치는 맞음 | 설명란에서 프렐류드 7번보다 아래에 적혀 순서가 꼬여, YouTube 챕터에서는 이 곡이 빠져 있었다 |
| 3·19·25 | 조성 없음 | C-sharp minor, E-flat major, D minor 보충 | |
| 21 | Bagatelle No. 25 "Für Elise" | WoO 59 보충 | |
| 22 | (경계) | 끝의 2.6초 쉼 뒤 여린 C단조 마지막 화음까지 이 곡에 포함 | 크로마 C-E♭-G |
| 기타 | 표기 | Suite bergamasque·Clair de lune·Grande valse brillante(프랑스어 소문자), Book I, 별칭에 따옴표, Brahms "No. 2, Intermezzo in A major" | |

- Debussy의 L. 번호(Rêverie L. 68, Suite bergamasque L. 75)는 설명란대로 1977년 르쥐르 목록 번호다(2001년 개정판은 L. 76, L. 82).
- **연주자**: 설명란에서 빈 줄로 묶인 곡들 아래 한 줄을 그 묶음 전체의 연주자로 보았다. 묶음에 곡이 여럿인 경우(예: 13~18번 = Domonkos Csabay)는 추정이다. 이름은 서양식 순서·악센트로 통일했다(Csabay Domonkos → Domonkos Csabay, Hodozsò/Nobert Hodozso → Norbert Hodozsó, Tunde → Tünde, Istvan → István).
- **파일 이름**: `NN 작곡가성 - 제목.mp3`. 파일 이름에 못 쓰는 글자는 `": "` → `" - "`, `"` → `'`로 바꾼다. 태그 제목은 원래 표기(콜론·큰따옴표) 그대로다.
- **태그**: ID3 v2.3. 제목(TIT2), 아티스트·작곡가(TPE1·TCOM = 작곡가 전체 이름), 앨범(TALB), 앨범 아티스트(TPE2 = Halidon Music), 트랙(TRCK n/26), 장르 Classical, 연도 2023, 연주자(TXXX:PERFORMER), 설명(COMM = 영상 주소 @ 시작 시각).

## 새 믹스 추가

1. 영상을 mp3로 받는다(`Claude-assisted Projects\yt-tools`의 YouTube Downloader). 파일을 `~\Music\공부용`에 둔다.
2. 곡 목록 초안을 만든다.
   ```
   .venv\Scripts\python.exe tools\split_mix.py draft <영상 주소> "<원본 mp3>" tools\tracklists\<이름>.json
   ```
3. **곡 이름을 확인하고 정식 명칭으로 고친다**(사용자 요구 사항). 설명란은 자주 틀린다(조성 오기, 시간 순서 꼬임, 별칭만 적음). JSON의 `title`(정식 명칭), `composer`(전체 이름), `short`(파일 이름에 쓸 성), `performer`를 고친다. 조성은 `librosa`가 있는 `yt-tools\.venv`로 구간 크로마를 보면 빨리 확인된다.
4. 경계를 미리 본다: `tools\split_mix.py split <json> --dry-run`. "무음을 못 찾았다"가 나오면 설명란 시간이 틀린 것이다. 앞뒤 곡 길이와 조성으로 실제 위치를 찾아 `start`를 고친다(무음이 정말 없는 이어진 곡은 `"exact": true`).
5. `--dry-run` 없이 돌리면 출력 폴더(JSON의 `output`)에 곡별 mp3와 `_source.json`이 생긴다. 플레이어에서 "보관함 다시 읽기".

## 사이트 판(GitHub Pages)

- `web/`만 게시된다(`.github/workflows/pages.yml`, `main`에 `web/**`가 바뀌어 push되면 자동). 저장소 Pages 설정은 build_type `workflow`.
- `backend.js`가 시작할 때 갈래를 고른다. 주소가 `*.github.io`면 사이트 판, 아니면 `api/ping`이 이 앱이면 서버 판, 아니면 사이트 판.
- 사이트 판에서 폴더 고르기는 `showDirectoryPicker`(Chrome·Edge 데스크톱)를 쓰고, 폴더 핸들은 IndexedDB(`study-player`/`roots`)에 둔다. 그 밖의 브라우저는 `<input webkitdirectory>`로 고르고, 그 방문에만 쓴다. 상태는 localStorage(`study-player:state`), 곡 정보 편집은 `study-player:meta`에 둔다.
- 화면 코드의 주소는 모두 상대 경로다(`api/…`, `audio/…`). `/music/` 아래에서도 돌아가게 하려면 앞에 `/`를 붙이지 않는다.

## 설계 규칙·함정

- **글꼴**: 각지고 깔끔한 계열, **Noto Sans·Arial·맑은 고딕 금지**(사용자 요구). 라틴은 IBM Plex Sans(Plex Sans KR에는 é·ü 같은 악센트 글자가 없다), 한글은 IBM Plex Sans KR 또는 나눔스퀘어 네오(`unicode-range`로 한글만), 숫자는 IBM Plex Mono, 라벨은 IBM Plex Sans Condensed. 모두 `web/fonts`에 들어 있어 오프라인에서도 같다. `font-display: block`으로 대체 글꼴이 잠깐 보이는 것도 막았다.
- **디자인**: Claude가 흔히 만드는 모양(미색 바탕, 알약 단추, 그림자 카드 격자, "다음 →" 단추)은 쓰지 않는다. 모서리 2px, 선과 여백으로 나눈다.
- **보안**: 서버는 127.0.0.1에만 열린다. 쓰기 요청(PUT/PATCH/POST)은 `X-Study-Player: 1` 헤더와 Host(127.0.0.1·localhost)를 확인한다. 다른 사이트가 로컬 서버에 파일을 쓰지 못하게 하려는 것이다.
- **오디오 탐색**: 서버가 Range 요청(206)을 지원해야 Chrome에서 탐색이 된다. `server.py`의 `_file`.
- **Web Audio**: `createMediaElementSource`를 쓰므로 볼륨은 `audio.volume`이 아니라 `master` 게인(값² 곡선)이다. 페이드는 `fade`, 타이머의 소리 줄이기는 `duck` 게인. 앱 창은 `--autoplay-policy=no-user-gesture-required`로 띄워 켤 때 이어서 재생이 된다. 일반 브라우저에서 막히면 "화면을 한 번 누르면" 알림을 띄운다.
- **버튼 안에 입력칸을 넣지 말 것**: Chrome에서 입력이 안 된다. 플레이리스트 이름 바꾸기는 줄 전체를 입력용 `div`로 바꾼다(`list.js`의 `inlineRename`).
- **파이썬**: `PYTHONUTF8=1`로 돌린다(bat가 설정). `requirements.txt`에 한글 주석을 넣으면 pip가 cp949로 읽다가 실패한다. `split_mix.py`의 ffmpeg는 `imageio-ffmpeg`가 가진 것을 쓴다(PATH에 ffmpeg 없음).
- **bat 파일**: CRLF, 한글은 `chcp 65001` 뒤에만 둔다.

## 시험

```
:: 창 두 개에서(데이터는 임시 폴더로)
set STUDY_PLAYER_DATA=%TEMP%\sp-test & set PYTHONUTF8=1 & .venv\Scripts\python.exe server.py --no-browser --port 8790
cd web & python -m http.server 8791 --bind 127.0.0.1
:: 그다음(처음 실행 시험을 하려면 %TEMP%\sp-test\state.json을 먼저 지운다)
node tools\test\e2e.cjs
```

- Playwright는 형제 폴더 `..\fretaid\node_modules\playwright`를 빌려 쓰고 설치된 Chrome(`channel: 'chrome'`)으로 띄운다.
- 서버 판 26항목(재생·다음/이전·탐색·셔플/반복·플레이리스트 만들기/추가/끌어 놓기/순서/빼기/되돌리기·대기열·즐겨찾기·뽀모도로와 음악 연동·EQ·다시 열기)과 사이트 판 7항목(폴더 읽기·ID3·길이·재생·localStorage)을 확인하고, 화면 사진을 `%TEMP%\study-player-shots`에 남긴다. 2026-12-03 모두 통과.
- 앱 창 시험(수동): `Study Player.bat` → 창이 뜨고 `data\server.log`에 "서버 시작" → 창을 닫으면 약 15~45초 뒤 "창이 닫혀 서버를 끝냄".

## 라이선스

- 코드: 사용자 개인 프로젝트.
- 글꼴: IBM Plex(© IBM Corp.), 나눔스퀘어 네오(© NAVER Corp.) — 모두 SIL Open Font License 1.1. `web/fonts/OFL-IBM-Plex.txt`, `web/fonts/README.md`.
- 음악: 저장소에 없음. 기본 앨범은 Halidon Music의 저작물.
