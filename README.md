# Study Player — 공부용 음악 플레이어

공부할 때 틀어 두는 클래식 음악 플레이어. **최종 플레이어는 사이트다**: https://seokhyeonleemed.github.io/music/

- 자유 이용 녹음으로 만든 **기본 곡**(Listening List 작품 등, 아래 "기본 곡" 절)이 사이트에 들어 있어 바로 재생된다.
- **배경 소리(ASMR)**: 백색·분홍·갈색 소음과 빗소리·천둥 번개·파도(실제 녹음)·장작불·바람·시냇물·여름밤 풀벌레를 섞어 듣는다. 켜면 소리에 맞는 움직이는 **풍경** 테마로 바뀐다. 풍경은 계절·**지금 서울**(시계 + 서울 날씨·해 뜨고 짐)·크리스마스 중에서 고른다.
- **분류**(피아노 독주·관현악·협주곡·실내악·기악 독주·성악·재즈·크리스마스 캐롤)별로 모아 듣고, 플레이리스트를 직접 만든다.
- 내 PC의 음악(예: `~\Music\공부용`의 Halidon 앨범 26곡)은 사이트에서 **음악 폴더 열기**로 함께 듣는다. 파일은 어디에도 올라가지 않는다.
- 로컬 앱(`Study Player.bat`, 파이썬 서버 + Chrome 앱 창)도 남겨 두었다. 사이트와 같은 화면이고, 파일 태그 고치기·탐색기 열기가 더 된다.

GitHub: `SeokhyeonLeeMed/music` (`web/`을 Actions로 Pages에 게시).

> **저작권 규칙**: 저장소·사이트에는 퍼블릭 도메인이거나 자유 이용 라이선스(CC0·CC BY·CC BY-SA)인 녹음만 넣는다. 미국 서버(GitHub)에 올리므로 **미국에서도** 자유여야 한다. Halidon 앨범("All rights reserved")은 올리지 않는다. 자세한 기준은 "기본 곡" 절.

## 다음 세션에서 이어서 할 일

| 상태 | 할 일 | 메모 |
|---|---|---|
| ✅ 완료 (2026-12-03) | Halidon 앨범 26곡 분할·정식 명칭·태그(분류 `piano` 포함), 플레이어, 사이트 게시 | 아래 각 절 |
| ✅ 완료 (2026-12-03) | 배경 소리 10가지 + 풍경 테마, 분류, 기본 곡(Listening List 30작품 + 추가 작품, 목록 작품은 적힌 부분만) + 재즈 9곡·재즈풍 캐롤 8곡 = 94트랙·9.8시간·561 MB | "배경 소리", "기본 곡" 절 |
| ✅ 완료 (2026-12-03) | 로고·앱 설치(매니페스트·아이콘) | "로고와 앱 설치" 절 |
| ✅ 완료 (2026-12-03) | 9가지 요청: 잠금 화면 → 다른 웹 앱 열림(매니페스트 `id`), 풍경 고르기(계절·지금 서울·크리스마스), 빗소리·천둥·파도 실제 녹음, 분류 이름 숨김, 테마 이름 잠깐 표시, 소음 색 배경 선택, 재즈·재즈풍 캐롤(분류 분리), iPhone 집중 화면, 0에 점 없는 숫자 글꼴 | 잠금 화면 문제는 **실제 iPhone에서 아이콘을 지우고 다시 추가한 뒤 확인 필요**("로고와 앱 설치" 절) |
| ✅ 완료 (2026-12-03) | 풍경 다시 그림(크리스마스·지금 서울·나무 전반·시냇물·호숫가·겨울 맑음), 해·달 실제 방위·고도, 시냇물 실제 녹음, iOS 배경 소리 되감김 끊김, 곡 저절로 넘어감, 히사이시 조 결의 잔잔한 PD 곡 8개 | "풍경 테마", "화면이 꺼져도 재생", "기본 곡" 절. 끊김·넘어감은 **실제 iPhone 확인 필요**(넘어가면 설정 → 재생 → 재생 기록) |
| ⏳ 남음 | Listening List 중 자유 이용 녹음이 없어 못 넣은 작품 | `web/music/CREDITS.md` 아래쪽 목록. 새 녹음이 Commons·archive.org에 올라오면 `tools/catalog/sources.json`에 넣고 `build_catalog.py` |
| 💡 아이디어 | 다른 공부용 믹스 추가(로컬) | "새 믹스 추가" 절차. 곡 이름 확인을 빼먹지 말 것 |

## 쓰는 법

| 방법 | 어떻게 | 비고 |
|---|---|---|
| **사이트(주)** | https://seokhyeonleemed.github.io/music/ | 기본 곡은 바로. 내 음악은 왼쪽 아래 "음악 폴더 열기"(Chrome·Edge 데스크톱은 폴더를 기억하고 다음 방문엔 "폴더 다시 열기" 한 번. 다른 브라우저는 방문마다 다시 고름). 플레이리스트·설정은 그 브라우저(localStorage)에 남는다 |
| 로컬 앱 | `Study Player.bat` | 처음 한 번 `.venv`를 만든다(Python 3.11+). 보관함은 `~\Music\공부용`(하위 폴더까지) + 기본 곡. 상태는 `data\state.json` |
| 서버만 | `.venv\Scripts\python.exe server.py --no-browser [--port N]` | 개발·시험용 |

- 로컬 앱 기본 포트 47821(쓰이고 있으면 다음 번호). 앱 창은 `chrome.exe --app=… --user-data-dir=data\browser-profile`. 창을 닫으면 서버도 끝난다(브라우저 프로세스가 끝나고 `api/heartbeat`가 20초 넘게 끊기면). 기록 `data\server.log`.
- 사이트와 로컬 앱은 저장 위치가 달라 플레이리스트가 서로 옮겨 가지 않는다(필요하면 M3U 내보내기/가져오기).

## 기능

- **재생**: 재생/일시정지(살짝 페이드), 이전/다음, 탐색(끌기·시간 표시), 볼륨(휠), 셔플(지금 곡을 맨 앞에 두고 섞음), 반복(전체→한 곡→끔), 대기열("다음에 재생"·"대기열에 추가"), OS 미디어 키, 위치 기억.
- **목록**: 모든 곡(기본 곡은 작곡가 시대순, 그다음 내 폴더 곡 앨범·트랙 순 / 제목·작곡가·길이·최근 추가), 즐겨찾기, 최근 재생, 검색(악센트 무시), 여러 곡 고르기, 오른쪽 클릭 메뉴.
- **분류**: 왼쪽 "분류"(**플레이리스트보다 아래**, 사용자 요구). 누르면 그 분류만 모아 보고 "재생"·"셔플"로 이어 듣는다. 오른쪽 클릭으로 그 분류를 플레이리스트로 만든다. 분류 값: `piano` 피아노 독주, `orchestra` 관현악, `concerto` 협주곡, `chamber` 실내악, `solo` 기악 독주(첼로·오르간 등), `vocal` 성악, `jazz` 재즈, `christmas` 크리스마스 캐롤(재즈풍이어도 `jazz`에 넣지 않는다 — 사용자 요구), `other` 기타. 기본 곡은 `sources.json`의 `category`, 내 파일은 ID3 `TXXX:CATEGORY`(로컬 앱 곡 정보 창에서 바꿀 수 있음, 사이트는 그 브라우저에만 저장).
- **플레이리스트**: 만들기·이름 바꾸기·복제·삭제(되돌리기), 곡 추가(고르기 창·오른쪽 클릭·끌어 놓기), 빼기(Delete, 되돌리기), 끌어서 순서, 한꺼번에 정렬, M3U 내보내기/가져오기. 처음 켤 때 "잔잔한 곡"을 만든다(기본 곡 중 `calm` 표시 + 로컬 Halidon 14곡).
- **테마**(설정 → 테마, T 키): 턴테이블(나무 4종·음반 4색, 진행 따라 움직이는 톤암, 톤암 끌어 탐색, 볼륨 손잡이), 카세트 데크(테이프 감김, 형광 레벨미터), 모던(밝게/어둡게, 강조색, 글자 표지·스펙트럼), **풍경**(아래 "배경 소리"). 한글 글꼴 2가지, 움직임 줄이기, 집중 화면(F).
  - 무대 위 테마 이름(Turntable, 눈 내리는 겨울밤 …)은 바뀔 때만 3초쯤 보였다가 사라진다(사용자 요구).
  - 지금 곡 아래 줄은 연주자만(기본 곡의 분류 이름 "기악 독주" 등은 보이지 않게 — 사용자 요구). 내 파일은 앨범도.
  - 집중 화면(폰·세로 태블릿, 폭 860px 이하): 무대 + 아래 막대 두 줄 그리드. 넓은 화면용 `grid-template-columns: 0 1fr 0`이 좁은 화면의 한 줄 그리드와 섞여 깨지던 것을 고침(2026-12-03 "아이폰에서 전체화면 버튼을 누르니 레이아웃이 다 깨졌다"). 높이는 `100dvh`(iOS 주소창).
  - START·STOP 단추: 불빛은 단추 위쪽 가운데, 글자는 그 아래에 단추 폭 안으로 맞춘다(글자가 불빛을 덮던 것 고침).
  - 턴테이블 성능(2026-12-03 "전체 화면에서 프레임이 떨어진다"): 그림을 SVG 네 겹(고정 바탕 / 돌아가는 라벨 / 고정 반사 / 톤암)으로 나눠, 라벨은 Web Animations(`spin`, 합성 스레드)로 돌리고 톤암은 CSS `transform`만 바꾼다 — 매 프레임 SVG를 다시 그리지 않는다. 겹들은 `.tt-wrap`(ResizeObserver로 1100:760에 꼭 맞춤) 안에 포개고 회전 중심은 퍼센트(`transform-origin`)로 준다. 플래터 테두리 점무늬는 돌리지 않는다(3° 간격 점이 프레임마다 3.3°씩 돌면 마차 바퀴처럼 떨려 보였다 — 실제 스트로브처럼 멈춰 보이는 게 맞다).
- **타이머**: 뽀모도로(시간·휴식 방식 설정, 집중 시작하면 음악도 켬, 휴식 때 음악 계속/작게/멈춤), 수면 타이머(15~90분·곡 끝나면, 음악과 배경 소리를 함께 서서히 줄이고 멈춤).
- **이퀄라이저**: 5밴드 ±12 dB, 프리셋 6가지.
- **곡 정보**: 기본 곡은 연주자·출처·라이선스를 보여 준다. 내 파일은 제목·작곡가·연주자·앨범·분류를 고친다(로컬 앱은 파일 태그에 씀).
- **단축키**: 설정 → 단축키(Space, Ctrl+←/→, ←/→, Ctrl+↑/↓, M, S, R, L, Q, A 배경 소리, F, P, T, Ctrl+F, Delete, Ctrl+A, Esc).

## 배경 소리(ASMR)와 풍경

- 아래 막대의 물결 단추(또는 A) → 섞기 창. 소리마다 켜고 끄고 크기를 정하고, 전체 크기도 있다. 음악과 따로 돈다.
- **빗소리·천둥 번개·파도·시냇물은 실제 녹음**(2026-12-03 사용자: 합성 빗소리·천둥이 "물방울 소리만 넣은 것처럼 인위적", 파도도, 시냇물도 녹음으로). 유튜브 ASMR은 저작권 때문에 못 쓰고, Commons의 CC0·CC BY·CC BY-SA 녹음에서 한 토막을 잘라 쓴다. `tools/build_ambient.py` → `web/ambient/{rain,storm,stream,waves}.mp3`(192 kbps), `sounds.json`(반복 길이·겹침·천둥 시각·출처), `CREDITS.md`. 섞기 창의 "녹음 출처"에서 출처·라이선스를 보여 준다(CC BY 표시 의무).
  - 빗소리: "Falling Rain SFX 1 2016-11-19"(valvalion, CC BY 3.0, 72분짜리 고른 빗소리) 30~90초, 60초 반복. 처음 쓴 "Light Rain Distant Thunder"(kvgarlic, CC0)는 새소리가 섞여 바꿨다. 후보 고르기: 1초 단위 음량 표준편차(이 녹음 0.99 dB)와 튀는 구간·새소리 유무를 봤다. 원본은 65 MB라 `tools/.cache/ambient`에 앞 4분만 두었다(지우면 전체를 받는다).
  - 천둥 번개: "Spring thunderstorm in surburbs"(Judson McCranie, CC BY-SA 4.0, AT3035 두 개) 644~764초, 120초 반복. 천둥 시각과 세기(`events: [{t, k}]`)는 저역(200 Hz 아래)이 주변 중앙값보다 크게 솟는 곳으로 찾아 적고, 풍경이 그 0.45초 전에 세기만큼 번쩍인다.
  - 파도: "Oceanwavescrushing"(Luftrum, CC BY 3.0, 자갈 해변 2 m) 60초 반복. 시작점은 물결 사이 골짜기끼리 잇게 자동으로 고른다.
  - 시냇물: "Snowmelt flowing into lake at Okanagan Mountain Provincial Park"(Extemporalist, CC0, 32분) 30~90초, 60초 반복, −27 LUFS(원본이 −58.6 LUFS로 아주 작아 +31.6 dB). 후보 중 가장 고른 것(jackthemurray는 낮은 웅웅거림, Grgar는 새소리, Boekenhoutspruit는 거센 강, Salt Creek은 밴드 연주). 예전 합성 시냇물(민나르트 거품)은 지웠다.
  - 파일은 [앞 여유 0.5초][반복][겹칠 끝 3초][뒤 여유 0.5초]. 재생기(`ambient.js`의 `loadRecording`)가 받아 풀고 끝 3초를 앞에 같은 세기(sin/cos)로 겹쳐 이음매 없는 반복을 만든다 — mp3 디코더마다 앞 무음이 달라도 이음매가 맞는다. 세기 곡선(`env`)도 이때 계산한다. 음량은 빗소리 −27, 천둥 −26, 파도 −25 LUFS, 가까운 빗방울 같은 봉우리는 제한기로 −1 dBFS 아래.
  - 녹음을 바꾸려면 `build_ambient.py`의 `SOURCES`(Commons 파일 이름, 시작 초, 반복 길이)를 고치고 다시 돌린다. 반복 길이는 **120초의 약수**여야 한다(직접 재생이 120초 안에서 섞는다). 원본은 `tools/.cache/ambient/`(git 제외).
- **나머지는 합성**한다(`web/js/ambient-dsp.js`, Web Worker). 처음 켤 때 한 번 만들고(2~5초) 이음매 없이 반복한다.
  - 소음: 백색(고른 잡음), 분홍(Paul Kellet 필터), 갈색(적분).
  - 장작불: 낮은 웅웅거림 + 몰려 터지는 딱딱 소리(2차 미분한 짧은 잡음) + 가끔 큰 터짐.
  - 바람: 돌풍 곡선에 따라 중심 주파수가 움직이는 대역 통과 잡음 + 약한 휘파람.
  - 여름밤: 귀뚜라미 6마리(4~5 kHz, 3~4번 떠는 소리를 각자 다른 간격으로) + 낮은 바람.
  - 합성기는 세기 곡선(`env`)도 돌려준다. 풍경 그림이 이것으로 불빛 등을 소리에 맞춘다.
- **풍경 테마**(캔버스, 이미지 파일 없음): 가장 나중에 켠 소리가 그림을 정한다. 비 오는 밤(빗줄기·유리 물방울·빛망울), 폭풍우(천둥 0.45초 전에 번개), 해 질 녘 바다(물결 줄이 수평선에서 해변 쪽으로 원근감 있게 다가오고, 밀려온 물이 소리 세기를 1초쯤 늦게 부드럽게 따라 모래 위로 쓸려 올라왔다 빠진다 — 2026-12-03 사용자 지적으로 다시 만듦. 옆으로 미끄러지는 움직임 금지), 장작불, 바람 부는 들판, 숲속 시냇물, 반딧불 여름밤("여름밤 풀벌레" 소리 — 사용자가 유지 요청), 소음 3가지. **아무 소리도 안 켰으면 고른 풍경**(무대 위 산 모양 단추 또는 설정 → 테마 → 풍경, 값 `settings.scene.view`):
  - 파일: `scenes.js`(무대·비·폭풍·바다·장작불·바람·소음), `scenes-land.js`(겨울·크리스마스·호숫가·시냇물·여름밤·지금 서울), `scene-kit.js`(그림 도구: 씨앗 난수·값 잡음·능선 `ridgeLine`·가문비 `spruce`·활엽수 `broadleaf`·바위·풀·고사리·오두막 `cabin`·선물·가로등).
  - **다시 그림**(2026-12-03 사용자: 크리스마스가 "너무 밤티", 서울·나무 전반을 정교하게, 시냇물이 "늪지대 같다"): 세모 나무·사각 집 대신 가지 층마다 처지고 눈이 얹힌 가문비, 갈래로 뻗어 잎·꽃 덩이를 네 가지 밝기로 찍는 활엽수, 박공·옆벽·창 커튼·고드름·화환이 있는 통나무 오두막, 눈 덮인 바위산(능선 아래 눈 결), 물에 비친 풍경(뒤집어 그리고 물결로 끊음). 모양은 씨앗 난수로 정해 창 크기가 바뀌어도 같다. 세로 화면(아이폰)에서는 가장자리 나무를 빼거나 옮긴다.
  - 자동(기본, 날짜: 3~5월 봄, 6~8월 여름, 9~11월 가을, 12~2월 겨울) / 봄(벚꽃 호숫가 해 질 녘, 꽃잎이 날리고 물에 떠 흐름) / 여름(별·은하수·큰 나무 그림자·반딧불, 가끔 별똥별) / 가을(단풍·은행 호숫가) / 겨울(눈 내리는 밤, 오두막 창 불빛·굴뚝 연기) / **겨울(맑음)**(`winterClear`, 2026-12-03 사용자 요청 "눈 안 내리는 겨울": 눈은 그치고 별·은하수·별똥별, 눈밭이 반짝임).
  - 숲속 시냇물(`Brook`): 한낮 햇살 드는 숲. 개울이 덤불 뒤에서 나와 S자로 굽이쳐 다가오고, 가까울수록 넓고 맑아 바닥 자갈이 보인다. 여울(돌 줄·물거품·물방울), 물 가운데 바위 둘레 물살, 물가 돌·풀·고사리, 햇살 속 먼지. 흐름 줄은 개울을 따라 화면 쪽으로 온다(빠르기는 소리 크기).
  - **지금 서울**(`Live`): 한강 둔치에서 남쪽을 본 풍경 — 바위산, 남산과 N서울타워, 높은 탑, 건너편 아파트·빌딩(옆면·창·옥상), 강변도로와 차, 강(위 풍경이 비침), 아치 다리(교각·차), 이쪽 둔치 산책길·자전거길·가로등, 계절 나무(12~2월 맨가지, 3월 새순, 4월 벚꽃, 5~9월 초록, 10~11월 단풍). 왼쪽 위에 시계·날짜·서울 날씨·해 뜨고 지는 시각.
    - **해·달은 실제 자리**(2026-12-03 사용자: 오후 3시 16분인데 해가 "위에 그냥 떠 있다"): 예전에는 해 뜰 때부터 질 때까지를 화면 가로로 늘려 활을 그려서, 겨울 오후에도 해가 높이 떠 보였다. 지금은 `weather.js`의 `sunPos`·`moonPos`(방위·고도, 오차 1~2도)로 가로 = 방위 105°(동남동)~255°(서남서), 세로 = 고도(60°가 화면 위 6%)에 놓는다. 12월 오후 3시 16분이면 고도 약 16°·방위 약 222° → 오른쪽 아래, 해 지기 직전엔 서쪽 산 뒤로 넘어간다. 달은 위상대로 그리고 낮에는 흐리게. 해 쪽 지평선이 노을빛으로 물든다.
    - 그림은 세 겹: 하늘(해 고도 0.5도·방위 3도·날씨가 바뀔 때 다시), 낮 도시, 밤 도시(불 켜진 창·가게·다리 불빛·물에 비친 불빛). 낮·밤 도시는 처음에 한 번 그리고 해 고도(−6°~+6°)에 따라 섞는다 — 해 질 녘엔 불이 하나둘 켜지는 것처럼 보인다. 새벽 1~5시엔 밤 도시를 불이 적게 다시 그린다.
    - 날씨는 Open-Meteo(키 없음, 서울 시청 좌표만 보냄)에서 15분마다 받아 localStorage에 둔다 — 구름 양만큼 구름, 흐리면 하늘·도시가 회색(밤엔 도시 불빛이 비친 붉은 회색), 비·눈·안개·뇌우(이따금 번개), 바람 세기로 빗줄기 기울기. 오프라인이면 마지막 날씨, 그것도 없으면 맑음 + 계산한 해 뜨고 지는 시각.
  - **크리스마스**(`Christmas`): 눈 오는 밤(세 겹 눈송이), 달무리, 눈 덮인 산과 숲, 먼 마을 불빛, 울타리, 불 켜진 오두막(처마·박공 전구·화환·굴뚝 연기), 가로등과 눈 위 불빛, 발자국, 장식한 가문비 트리(구슬 줄·빛나는 방울·반짝이는 전구·꼭대기 별), 선물 상자.
- **소음 색 배경**(`settings.scene.noiseColor`, 기본 켬): 끄면 백색·분홍·갈색 소음을 켜도 배경이 그 색으로 바뀌지 않고, 다른 소리나 고른 풍경이 나온다(섞기 창·풍경 단추·설정에 같은 스위치).
- 성능: 움직이지 않는 바탕(하늘·언덕·나무)은 처음 한 번 캔버스에 그려 두고 매 프레임엔 움직이는 것만 그린다(1280×800에서 처음 그리기 30~250 ms, 프레임당 0.2~2 ms). 캔버스 화소는 약 240만으로 묶는다(큰 화면·고배율). 활엽수 잎은 잎 덩이마다 경로를 칠한다 — 한 경로에 수만 개를 모으면 칠하기가 수 초 걸렸다.
- 설정 → 테마 → 풍경 → "배경 소리와 함께"(기본 켬): 배경 소리를 켜면 풍경으로 바꾸고, 모두 끄면 원래 테마로 돌아간다(`ui.themeBeforeScene`). 턴테이블과 배경 소리는 어울리지 않는다는 사용자 의견에 따른 것.
- 오디오 경로: 음악 `… → master → post → 스피커`, 배경 소리 `소리별 gain → out → 리미터 → post`. 수면 타이머는 `post`를 줄인다.

## 기본 곡(사이트에 들어 있는 녹음)

`tools/catalog/sources.json`(작품·악장·출처·라이선스·분류) → `tools/build_catalog.py` → `web/music/<작곡가>/<작품>-NN.mp3`, `web/music/catalog.json`, `web/music/CREDITS.md`.

- **넣는 기준**(미국 GitHub에 올리므로 미국 기준까지): Musopen 녹음(퍼블릭 도메인 표시·CC0), 연주자가 직접 CC0·CC BY·CC BY-SA로 낸 녹음, 1925년 이전에 나온 녹음(미국 PD), 미국 정부(군악대) 녹음, 갱신되지 않아 PD가 된 미국 녹음. **넣지 않음**: Commons에서 "PD EU Audio"로만 표시된 1926~1960년대 녹음(예: Casals 1936~39, Koussevitzky 1929, Hüsch 1933, Fricsay 1953 — 미국에서 아직 보호), 비영리(NC)·변경 금지(ND), MIDI를 기계로 소리 낸 것(piano-midi.de 등), 작품 자체가 미국에서 보호 중인 것(라흐마니노프 「파가니니 주제 랩소디」, 1934).
- **Listening List(Fall 2026)**: 목록에 적힌 **부분만** 넣는다(사용자 요청 2026-12-03). 목록이 "1st Mt"처럼 악장을 가리키면 그 악장 하나를(3분 발췌가 아니라 악장 전체 파일로), "1st / 2nd / 3rd / 4th"처럼 여럿이면 그 악장들을, 악장 표시가 없으면(예: Liszt 피아노 협주곡 1번, 토카타와 푸가) 작품 전체를 넣는다. 같은 작품의 목록에 없는 부분(예: 「피가로」·「마술피리」 서곡)은 넣지 않는다. 그래서 첼로 모음곡 1번은 프렐류드만, 트럼펫 협주곡은 3악장, Mozart 교향곡 40번·「아이네 클라이네」·Beethoven 3번·Chopin·Rachmaninoff 협주곡은 1악장, 클라리넷 협주곡은 2악장, 「월광」은 1·3악장, Beethoven 5번·「비창」은 전 악장. 목록 표기의 오류는 정식 명칭으로 바로잡았다(Clarinet Concerto는 K. 626이 아니라 **K. 622**, "Violin Suite No. 2"는 **Partita No. 2, BWV 1004**, Haydn "Trumpet Concert" → Trumpet Concerto, Hob. VIIe:1 등). 「피가로의 결혼」 아리아는 특정되지 않아 가장 잘 알려진 "Voi che sapete"를 넣었다. `sources.json`의 각 악장에는 고정 번호 `n`이 있어 일부만 넣어도 곡 아이디·파일 이름이 바뀌지 않는다.
- **히사이시 조 같은 곡**(2026-12-03 사용자 요청): 히사이시 조(1950~ )의 곡은 저작권이 살아 있어 사이트에 넣을 수 없다(내가 산 파일은 "음악 폴더 열기"로 들을 수 있음). 대신 결이 비슷한 잔잔한 퍼블릭 도메인 곡 8개를 자유 이용 녹음으로 넣었다(모두 `calm`): Satie 「짐노페디」 1번(Robin Alciatore, Musopen), Debussy 「아라베스크」 1번·「아마빛 머리의 소녀」(Patrizia Prati 실황, CC BY-SA 4.0), Ravel 「죽은 왕녀를 위한 파반」(Thérèse Dussaut 1976, CC BY-SA 2.0), Schumann 「트로이메라이」(Musopen), Elgar 「사랑의 인사」(Emanuel Salvador·Pau Casan, CC BY 3.0), Massenet 「타이스의 명상곡」(김봄소리·Pallavi Mahidhara 실황, CC BY 3.0), Saint-Saëns 「백조」(Matilda Colliard·Stefano Ligoratti, CC BY 4.0). 뺀 것: Ravel 파반의 Pracchia-78 판(가상 악기로 만든 소리), Marcelle Meyer 1956 「아마빛 머리의 소녀」(미국 보호), Liszt 「사랑의 꿈」 Pandora 판(연주자 불명). 새 작품만 만들 때는 `build_catalog.py --missing`.
- 넣은 작품(★ = Listening List, 괄호는 넣은 부분): Bach 첼로 모음곡 1번★(프렐류드, Chris)·Goldberg 변주곡★(아리아, Shelley Katz)·토카타와 푸가★(Ashtar Moïra 오르간), Haydn 트럼펫 협주곡★(3악장)·현악 4중주 "종달새", Mozart 「아이네 클라이네 나흐트무지크」★(1악장)·교향곡 40번★(1악장)·클라리넷 협주곡★(2악장)·"Voi che sapete"★(Melba)·밤의 여왕 아리아★, Beethoven 「엘리제를 위하여」★·「비창」★·「월광」★(1·3악장)·교향곡 3번★(1악장)·5번★, Schubert 「마왕」★·「음악에게」★·소나타 D. 664, Chopin 녹턴 Op. 9-2★·왈츠 Op. 64-2★·에튀드 Op. 10-5 "흑건"★·10-12 "혁명"★·마주르카 Op. 17-4★·「영웅」 폴로네즈★·피아노 협주곡 1번★(1악장, 피아노+현악 4중주판)·**에튀드 Op. 10-4("추격")·Op. 25-11 "겨울바람"**(Martha Goldstein)·**녹턴 10곡**(Op. 9-1·9-3·15-1·27-1·32-1·48-1·55-1·55-2·72-1·B. 49, Musopen)·녹턴 Op. 27-2·발라드 1번·환상즉흥곡·「빗방울」 전주곡·**타란텔라 Op. 43**, Liszt 「라 캄파넬라」★·피아노 협주곡 1번★, Mendelssohn 「핑갈의 동굴」, Brahms 헝가리 춤곡 5번★(Nikisch 1920)·「대학 축전 서곡」★·교향곡 3번, Tchaikovsky 「1812년」★, Dvořák 「아메리카」 4중주, Grieg 「페르 귄트」 모음곡 1번, Debussy 「달빛」, Rachmaninoff 피아노 협주곡 2번★(1악장), **Gershwin 「랩소디 인 블루」**(1924 재즈 밴드판, Bramwell Tovey·미 해병대 군악대). 라 캄파넬라는 처음부터 들어 있다.
- **재즈·크리스마스 캐롤**(2026-12-03 사용자: "캐롤도 재즈풍으로, 재즈 플레이리스트에는 캐롤 넣지 말 것"): 녹음은 모두 미 군악대(공무 저작물 = 미국 PD) — 공군 밴드 Airmen of Note(빅밴드)·Diplomats, 육군 U.S. Army Blues, 육군 Field Band Jazz Ambassadors. 녹음이 PD여도 **곡**이 보호 중이면 안 되므로 곡은 전래곡·1929년 이전 출판·군악대원이 근무 중 쓴 곡만 넣는다. 캐롤(`christmas`) 8곡: Good King Wenceslas, Away in a Manger, Hark! The Herald Angels Sing, O Christmas Tree, We Three Kings, Go Tell It on the Mountain, It Came Upon the Midnight Clear, Joy to the World. 재즈(`jazz`) 9곡: Stardust(1927), Sweet Georgia Brown(1925, 끝 박수는 `to`로 자름), 아리랑·사쿠라(전래곡 편곡), Sheridan Square·Eagle Eyes·Skyscrapers·Little Dreamer, Big Dreams·Hickory and Twine(단원 작곡). **뺀 것**: Winter Wonderland(1934)·Frosty·Let It Snow·Christmas Song 등 1930년 이후 곡. 작곡가 폴더는 성(Jr. 같은 꼬리는 뺌, `surname()`).
- 못 넣은 것과 이유는 `web/music/CREDITS.md` 아래쪽(Partita 2번·인벤션 1번·놀람 교향곡·K. 545·오보에 협주곡·송어·겨울 나그네·세레나데·Aufenthalt·Adelaide·대공 3중주·마제파 2곡·리골레토 패러프레이즈·파가니니 랩소디).
- **긴 모음은 하나만**: Goldberg 변주곡처럼 곡이 아주 많은 모음은 하나만 둔다(사용자 요청). 목록에 없는 추가 작품(4중주·교향곡·모음곡 등)은 악장별로 모두 넣는다("악장별로 나뉜 건 괜찮다"). 기본 곡에서 빠진 곡은 저장된 플레이리스트·즐겨찾기·대기열에서 저절로 지운다(`store.js`의 `pruneBuiltin`, 아이디가 `pd-`인 것만).
- **위상 검사**(2026-12-03 "바흐가 전체적으로 이상하다"): 처음 넣은 첼로 녹음(John Michel)은 좌우 채널 위상이 뒤집혀 있었다(상관 −0.89 — 텅 빈 소리, 휴대폰 스피커처럼 모노로 합치면 거의 지워짐). Bach 세 곡을 모두 다른 녹음으로 바꾸고, `build_catalog.py`가 좌우 상관이 −0.3보다 낮으면 멈추게 했다. 다른 곡은 모두 0 이상(마이크를 넓게 벌린 피아노 녹음은 0 근처가 정상).
- **음량**: 작품마다 EBU R128로 재서 −20 LUFS에 맞추되 최대치 −1 dBFS를 넘지 않게 한 배율만 곱한다(악장 사이 셈여림은 그대로). mp3 128 kbps(역사적 모노 녹음은 96 kbps 모노). GitHub Pages 한도 1 GB 안에 들게 이 정도로 둔다.
- **다시 만들기/추가**: `sources.json`에 작품을 넣고(`commons`: Commons 파일 이름, `ia`: archive.org `항목/경로`) `.venv\Scripts\python.exe tools\build_catalog.py`(`--only 이름`으로 일부만). 원본은 `tools/catalog/.cache/`(git 제외)에 남는다. **Wikimedia 파일 서버는 연속으로 받으면 429와 `Retry-After: 600`을 준다** — 스크립트는 Commons 파일 사이 20초를 쉬고 Retry-After를 지킨다. 그래서 여러 곡을 받을 때는 같은 녹음의 archive.org 사본이 있으면 그쪽을 쓴다(Goldberg 아리아는 archive.org `OpenGoldbergVariations`).
- 곡 아이디는 `작곡가-작품-NN`(slug)이라 다시 만들어도 같다 → 플레이리스트가 이어진다. 사이트에서는 `pd-` 앞붙이.

## 화면이 꺼져도 재생(iPhone·iPad)

- iOS는 화면이 꺼지거나 앱이 뒤로 가면 Web Audio(AudioContext)를 멈춘다. 그래서 iOS에서는 **직접 재생** 방식을 쓴다(`player.js`의 `directMode`, 설정 → 재생 → "화면이 꺼져도 재생": 자동(iOS만)·켬·끔, 바꾸면 새로 고침).
  - 음악: `<audio>`를 Web Audio에 잇지 않고 그대로 튼다(잠금 화면 재생·다음 곡은 Media Session).
  - 배경 소리: 켠 소리를 하나로 섞어(`ambient.js`의 `mixNow`, tanh로 찢어짐 방지) WAV로 만들어 `<audio loop>`로 튼다. 섞는 길이는 켠 소리 중 가장 긴 반복(60초, 천둥 번개를 켜면 120초). 이음매가 없도록 소리 길이는 모두 120초의 약수(소음 12초, 풀벌레 30초, 빗소리·파도·시냇물·장작불·바람 60초, 천둥 번개 120초). 녹음은 OfflineAudioContext(44.1 kHz)로 푼다. 크기를 바꾸면 손을 뗀 뒤 다시 섞는다.
  - **되감길 때 소리가 끊기던 것**(2026-12-03 사용자: "다시 시작되는 과정에서 소리가 끊겨"): `<audio loop>`는 끝에서 처음으로 돌아갈 때 수십 ms 비는 틈이 있다(iOS에서 특히). 그래서 같은 섞음을 `<audio>` 둘(A·B)에 반 바퀴 어긋나게 넣고, 세기를 파일에 미리 구워 둔다 — A는 자기 되감김 앞뒤 0.35초를 0으로 하고 1.6초 동안 sin으로 올라오며, B는 √(1−A²)(같은 세기 합). 그러면 어느 쪽이 되감기는 순간에도 다른 쪽이 소리를 다 낸다(iOS는 `audio.volume`을 못 바꾸므로 파일에 굽는다). 다시 섞을 때는 `<audio>` 두 쌍을 번갈아 쓰고, 새 쌍이 'playing'이 된 뒤 옛 쌍을 멈춘다(바꿀 때 끊김도 없앰).
  - 알림음: OfflineAudioContext로 미리 만든 WAV를 `<audio>`로. iOS는 사용자 동작 없이 `<audio>`를 못 트므로, 배경 소리 단추·뽀모도로 시작을 누를 때 무음을 한 번 틀어 허락을 받아 둔다(`silentUrl`).
  - 빠지는 것: 이퀄라이저, 부드러운 멈춤, 실제 레벨미터(재생 중엔 잔잔한 가짜 값), 휴식 때 소리 줄이기, 수면 타이머 서서히 줄이기. iOS는 `audio.volume`을 못 바꿔 소리 크기 막대를 숨긴다(기기 버튼).
- **곡이 저절로 넘어가던 문제**(2026-12-03 사용자: "웹앱에서 곡이 계속 자동으로 넘어간다"):
  - 턴테이블 톤암을 **누르기만 해도** 손가락 각도로 탐색해, 톤암 끝 쪽을 누르면 곡 끝으로 가서 다음 곡이 됐다. 화면을 스크롤하려고 톤암 위에 손가락을 댔다 떼도(pointercancel) 같았다. 이제 8 px 넘게 끌어야 탐색하고(끝은 99%까지만), 톡 누르면 재생/정지, pointercancel은 무시한다(`stages.js`의 `setupArmDrag`).
  - 받던 파일이 끊겨 브라우저가 곡 중간에 `ended`를 내면(휴대폰 망 전환·잠금 화면 등) 다음 곡으로 넘기지 않고 그 자리부터 다시 받는다(두 번까지, `onEnded`). 오류가 나도 1.5초·3초 뒤 그 자리부터 두 번 다시 받아 보고, 그래도 안 될 때만 다음 곡으로(`onError`).
  - 원인을 나중에 찾을 수 있게 곡이 바뀐 까닭(끝남·다음 단추·잠금 화면·오류·다시 받기·없는 곡)을 최근 40개 남긴다 — **설정 → 재생 → 재생 기록**(localStorage `sp-playlog`).
- 확인: 데스크톱 Chrome에서 iPhone 흉내(Playwright `devices['iPhone 13']`)로 음악이 AudioContext 없이 재생되고, 빗소리+장작불이 WAV 반복으로 섞여 나오며, 풍경이 세기를 따라가고, 알림음이 나는 것까지 확인. **실제 iPhone에서 화면을 끈 상태는 이 PC에서 확인할 수 없다** — 사용자 확인 필요.

## 로고와 앱 설치

- 로고 `web/icons/logo.svg`: 음반 위에 톤암 자리로 연필이 놓인 모양(음악 + 공부). 검은 음반·크림색 라벨·호박색 연필. 둥근 사각형 속 글자 같은 흔한 모양은 피했다. 왼쪽 위 이름 옆, 탭 아이콘, 앱 아이콘, OS 미디어 표시에 쓴다.
- 웹 앱 설치(Chrome·Edge "앱 설치", 휴대폰 "홈 화면에 추가"): `web/manifest.webmanifest`(id `/music/`, start_url·scope `./`, standalone, 배경·테마 색 `#16120e`), 아이콘 192·512(일반, 투명 배경), 마스커블 192·512(바탕을 채우고 로고를 0.7배로 — 원으로 잘려도 안전 영역 안), apple-touch-icon 180, favicon 32. Chrome 설치 검사(`Page.getInstallabilityErrors`) 오류 없음.
- **잠금 화면 재생 표시를 누르면 다른 앱(Unified Map)이 열리던 문제**(2026-12-03): 같은 주소(seokhyeonleemed.github.io)의 다른 홈 화면 앱과 섞이지 않게 매니페스트에 `id: "/music/"`를 따로 적었다. iOS는 홈 화면에 추가할 때의 정보로 앱을 구별하므로, **예전에 추가한 Study Player 아이콘은 지우고 사이트를 Safari로 열어 다시 "홈 화면에 추가"**해야 한다. 다른 앱(Unified Map 등) 안의 링크로 열면 그 앱 안에서 재생되어 잠금 화면도 그 앱으로 간다 — Study Player 아이콘으로 직접 연다. 실제 iPhone 확인은 사용자 몫.
- 설치한 앱의 제목 표시줄 색은 `<meta name="theme-color">`를 테마의 `--bg-2`로 바꿔 지금 테마를 따른다(`app.js`의 `applyTheme`).
- 로고를 고치면 `node tools/render_icons.cjs web/icons/logo.svg web/icons`로 PNG를 다시 만든다(`... <폴더> preview`는 크기별·밝기별 확인 시트). 이미 설치한 앱의 아이콘은 Chrome이 다음 실행 때 매니페스트를 다시 읽어 바꾸며, 바뀌지 않으면 앱을 지우고 다시 설치한다.

## 폴더 구조

```
music/
├─ Study Player.bat        로컬 앱 실행(처음엔 .venv 설치)
├─ server.py               로컬 서버(표준 라이브러리 + mutagen)
├─ requirements.txt        mutagen, numpy, imageio-ffmpeg, yt-dlp  ← 주석에 한글 금지(pip가 cp949로 읽다 실패)
├─ tools/
│  ├─ build_catalog.py     기본 곡 만들기(받기·음량·mp3·catalog.json·CREDITS.md)
│  ├─ render_icons.cjs     로고 SVG → 아이콘 PNG(Playwright)
│  ├─ build_ambient.py     배경 소리 녹음 자르기·반복 잇기·음량·천둥 시각·출처 → web/ambient
│  ├─ catalog/sources.json 기본 곡 출처·라이선스·정식 명칭·분류(.cache/는 git 제외)
│  ├─ split_mix.py         긴 믹스 → 곡별 mp3(draft / split / retag)
│  ├─ tracklists/*.json    로컬 믹스 곡 목록(정식 명칭·연주자·확인 근거·분류)
│  └─ test/e2e.cjs         기능 점검(Playwright)
├─ web/                    화면(그대로 Pages에 게시)
│  ├─ index.html, manifest.webmanifest(웹 앱 설치)
│  ├─ icons/               logo.svg(원본), 앱 아이콘 PNG(일반·마스커블·애플·favicon)
│  ├─ music/               기본 곡 mp3 + catalog.json + CREDITS.md
│  ├─ css/ fonts.css · app.css(배치·부품) · themes.css(테마 색·풍경·섞기 창)
│  ├─ fonts/               woff2 + OFL 라이선스
│  ├─ ambient/             배경 소리 녹음(빗소리·천둥 번개·파도·시냇물 mp3, sounds.json, CREDITS.md)
│  └─ js/
│     ├─ app.js            시작점: 테마, 아래 막대, 그림 루프, 단축키, 가져오기, 풍경 자동 전환
│     ├─ backend.js        서버 판/사이트 판 갈림 + 기본 곡 목록 합치기
│     ├─ tags.js           사이트 판용 ID3(분류 포함)·mp3 길이 읽기
│     ├─ store.js          상태·분류 이름·정렬
│     ├─ player.js         <audio> + Web Audio(EQ·페이드·볼륨·레벨·post), 재생 순서·대기열
│     ├─ ambient.js        배경 소리 섞기(재생·크기·세기 곡선)
│     ├─ ambient-dsp.js    배경 소리 합성(Web Worker, 소음·장작불·바람·풀벌레)
│     ├─ weather.js        서울 날씨(Open-Meteo)·해·달 방위와 고도·해 뜨고 지는 시각·달 위상
│     ├─ scenes.js         풍경 테마 무대(캔버스) + 비·폭풍·바다·장작불·바람·소음
│     ├─ scenes-land.js    겨울·크리스마스·호숫가·시냇물·여름밤·지금 서울
│     ├─ scene-kit.js      풍경 그림 도구(능선·나무·바위·오두막…)
│     ├─ stages.js         턴테이블·카세트·모던(SVG), 테마 목록
│     ├─ timer.js          뽀모도로·수면 타이머
│     ├─ list.js           왼쪽 목록(보관함·플레이리스트·분류)·곡 목록·대기열·끌어 놓기·M3U
│     ├─ dialogs.js        설정·곡 추가·곡 정보·타이머/EQ/배경 소리 팝오버
│     ├─ ui.js, icons.js, util.js
├─ .github/workflows/pages.yml   web/ → GitHub Pages
└─ data/                   (git 제외) 로컬 앱 사용자 데이터: state.json, config.json, library_cache.json, browser-profile/
```

## 내 음악 폴더(로컬 Halidon 앨범 등)

- 로컬 앱 기본 보관함 `~\Music\공부용`(하위 폴더까지). 사이트는 "음악 폴더 열기"로 고른 폴더.
- 건너뛰는 것: 이름이 `_`·`.`으로 시작하는 폴더, `_source.json`에 적힌 원본 믹스(같은 곡이 두 번 나오지 않게). 원본 파일은 지우거나 옮기지 않는다.
- 곡 아이디 = 경로의 해시. **파일을 옮기거나 이름을 바꾸면 플레이리스트에서 "없는 파일"로 보인다.**

## Halidon 앨범 전처리(2026-12-03, 로컬 전용)

원본: `~\Music\공부용\The Best of Classical Piano ｜ Chopin, Beethoven, Debussy....mp3`(1:50:48), 영상 https://www.youtube.com/watch?v=RPxuhz02ITQ (HALIDONMUSIC, 2023-04-26). 결과: `~\Music\공부용\The Best of Classical Piano\01 Chopin - … .mp3` ~ `26 …`, `_source.json`. 모두 분류 `piano`.

- **자르기**: 설명란 타임스탬프 ±12초 안의 −60 dBFS 이하 0.6초+ 구간 중 가장 긴 것을 경계로, 앞 0.4초·뒤 1.2초를 남기고 **재인코딩 없이**(`-c copy`) 잘랐다. 경계 26곳이 곡 수와 맞았다.
- **곡 확인**: 구간별 CQT 크로마로 조성·마지막 화음, 길이를 확인. 26곡 모두 맞았다(근거는 곡 목록 JSON `check`).
- **설명란과 달리 고친 것**:

| 곡 | 설명란 | 고친 것 | 근거 |
|---|---|---|---|
| 13 | Nocturnes, Op. 15: No. 2 in **F-sharp minor** | **F-sharp major** | Op. 15 No. 2는 F♯ 장조. 끝 화음 F♯-A♯-C♯, 길이 3:23 |
| 24 | 1:45:26 Preludes, Op. 28: No. 7 | 실제 위치 **1:39:46**(38초) | 1:45:26에는 경계가 없다(템페스트 한가운데) |
| 25 | 1:40:29 Tempest III | 위치는 맞음 | 설명란 순서가 꼬여 YouTube 챕터에서는 빠져 있었다 |
| 3·19·25 | 조성 없음 | C-sharp minor, E-flat major, D minor 보충 | |
| 21 | "Für Elise" | WoO 59 보충 | |
| 22 | (경계) | 2.6초 쉼 뒤 여린 C단조 마지막 화음까지 포함 | 크로마 C-E♭-G |
| 기타 | 표기 | Suite bergamasque·Clair de lune·Grande valse brillante(소문자), Book I, 별칭 따옴표, Brahms "No. 2, Intermezzo in A major" | |

- Debussy L. 번호는 1977년 르쥐르 번호(개정판 L. 76, L. 82). 연주자는 설명란 묶음 단위로 추정(13~18번 등), 이름은 서양식 순서·악센트로 통일.
- 파일 이름 `NN 작곡가성 - 제목.mp3`(`": "`→`" - "`, `"`→`'`). 태그 ID3 v2.3: TIT2, TPE1·TCOM(작곡가), TALB, TPE2(Halidon Music), TRCK, TCON, TYER, TXXX:PERFORMER, **TXXX:CATEGORY**, COMM.

## 새 믹스 추가(로컬)

1. 영상을 mp3로 받는다(`Claude-assisted Projects\yt-tools`). `~\Music\공부용`에 둔다.
2. `.venv\Scripts\python.exe tools\split_mix.py draft <영상 주소> "<원본 mp3>" tools\tracklists\<이름>.json`
3. **곡 이름을 확인하고 정식 명칭으로 고친다**(사용자 요구). 설명란은 자주 틀린다. `title`·`composer`·`short`·`performer`, 그리고 `category`(전체 또는 곡마다)를 채운다. 조성은 `yt-tools\.venv`의 librosa로 크로마를 보면 빠르다.
4. `split_mix.py split <json> --dry-run`으로 경계 확인 → 없이 돌려 자르기. 제목·분류만 고칠 때는 `split_mix.py retag <json>`.
5. 사이트는 "보관함 다시 읽기"(또는 폴더 다시 열기), 로컬 앱은 "보관함 다시 읽기".

## 사이트 판 세부

- `web/`만 게시(`.github/workflows/pages.yml`, `main`에 `web/**` push 시). Pages 설정 build_type `workflow`. **Pages 한도 1 GB** — `web/music` 크기를 늘릴 때 확인.
- `backend.js`: 주소가 `*.github.io`면 사이트 판, 아니면 `api/ping`이 이 앱이면 서버 판. 주소는 모두 상대 경로(`api/…`, `music/…`).
- 폴더: `showDirectoryPicker` 핸들을 IndexedDB(`study-player`/`roots`)에 둔다. 없으면 `<input webkitdirectory>`(그 방문만). 상태 localStorage `study-player:state`, 곡 정보 편집 `study-player:meta`.
- `.gitignore`는 mp3를 막고 `web/music/**/*.mp3`만 예외로 푼다.
- **저장이 막힌 브라우저**(2026-12-03 사용자: 아이패드 하나에서만 "서버에 연결하지 못했습니다: The operation is insecure"): Safari의 "모든 쿠키 차단"(설정 → 앱 → Safari → 고급)이나 스크린 타임·기관 관리 설정이 켜져 있으면 `localStorage`를 건드리기만 해도 SecurityError가 난다. 예전에는 `scan()`의 곡 정보 편집 읽기가 이를 받지 않아 시작이 통째로 멈췄다. 이제 저장소는 모두 `util.js`의 `kv`를 거친다 — 막혔으면 이번 방문 동안만 메모리에 두고(`kv.ok = false`), 시작할 때 "플레이리스트·설정이 저장되지 않습니다" + "까닭"(설정 끄는 길) 알림. 시작 실패 문구도 사이트 판에서는 "시작하지 못했습니다"로. 시험: Playwright에서 `localStorage` getter가 SecurityError를 던지게 해 확인.

## 설계 규칙·함정

- **글꼴**: 각지고 깔끔한 계열, **Noto Sans·Arial·맑은 고딕 금지**(사용자 요구). 라틴 IBM Plex Sans(Plex Sans KR엔 악센트 글자가 없음), 한글 IBM Plex Sans KR 또는 나눔스퀘어 네오(`unicode-range`), 숫자 Chivo Mono(사용자 요구: 0 가운데 점 없는 글꼴), 라벨 Plex Sans Condensed. 모두 `web/fonts`.
- **디자인**: Claude 티 나는 모양(미색 바탕, 알약 단추, 그림자 카드, "다음 →")을 쓰지 않는다. 모서리 2px, 선과 여백.
- **보안(로컬 서버)**: 127.0.0.1만, 쓰기 요청은 `X-Study-Player: 1` 헤더와 Host 확인.
- **탐색**: 서버는 `/audio/`와 `web/` 아래 음악 파일 모두 Range(206)로 보낸다.
- **Web Audio**: 볼륨은 `master`(값²), 페이드 `fade`, 뽀모도로 휴식 `duck`, 수면 타이머 `post`(배경 소리도 함께). 일반 브라우저에서 자동 재생이 막히면 "화면을 한 번 누르면" 알림.
- **버튼 안에 입력칸 금지**(Chrome에서 입력 안 됨) — 이름 바꾸기는 줄을 `div`로 바꾼다.
- **파이썬**: `PYTHONUTF8=1`. ffmpeg는 `imageio-ffmpeg`의 것. bat는 CRLF, 한글은 `chcp 65001` 뒤에.

## 시험

```
:: 창 두 개에서(데이터는 임시 폴더로)
set STUDY_PLAYER_DATA=%TEMP%\sp-test & set PYTHONUTF8=1 & .venv\Scripts\python.exe server.py --no-browser --port 8790
cd web & python -m http.server 8791 --bind 127.0.0.1
:: 처음 실행 시험은 %TEMP%\sp-test\state.json을 지우고
node tools\test\e2e.cjs
:: 게시된 사이트만: set SKIP_SERVER=1 & set SP_SITE=https://seokhyeonleemed.github.io/music/ & node tools\test\e2e.cjs
```

- Playwright는 `..\fretaid\node_modules\playwright`, 설치된 Chrome(`channel: 'chrome'`). 사진은 `%TEMP%\study-player-shots`.
- 확인 항목: 기본 곡+내 폴더 합치기, 분류(플레이리스트 아래, 피아노만 재생), 재생·다음/이전·Range 탐색·셔플/반복, 플레이리스트 만들기/추가/끌어 놓기/순서/빼기/되돌리기, 대기열, 즐겨찾기, 뽀모도로와 음악 연동, 배경 소리 → 풍경 자동 전환과 복귀, 기본 곡 정보 창, 다시 열기. 사이트 판: 기본 곡 바로 재생, 폴더 열기로 ID3·분류·길이 읽기.

## 라이선스

- 코드: 사용자 개인 프로젝트.
- 기본 곡: 곡마다 다름 — `web/music/CREDITS.md`(연주자·라이선스·출처). CC BY·CC BY-SA 녹음은 저작자 표시를 지키고 변환 파일도 같은 라이선스.
- 글꼴: IBM Plex(© IBM Corp.), 나눔스퀘어 네오(© NAVER Corp.) — SIL OFL 1.1. `web/fonts/`.
- 배경 소리: 빗소리·천둥 번개·파도·시냇물은 Commons의 자유 이용 녹음(`web/ambient/CREDITS.md`, CC BY 3.0·CC BY-SA 4.0·CC0 — 고친 파일도 같은 라이선스), 나머지는 코드로 합성. 풍경은 코드로 그림(그림 파일 없음).
- 숫자 글꼴 Chivo Mono(SIL OFL, `web/fonts/OFL-Chivo-Mono.txt`).
- Halidon 앨범: 저장소에 없음(Halidon Music 저작물, 로컬 전용).
