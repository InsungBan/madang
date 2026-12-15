# madang — 페이지 서점

나무 책장에서 다음 이야기를 발견하는 온라인 서점입니다. 따뜻한 나뭇결 배경과 입체적인 책 표지 위에서 도서를 둘러보고, 제목을 검색하거나 무작위로 한 권을 만나볼 수 있습니다.

순수 HTML·CSS·JavaScript와 Supabase로 구현했으며 GitHub Pages에서 실행합니다. 실제 결제 없이 회원가입부터 모의 구매, 본인 주문 조회까지 경험할 수 있는 학습용 프로젝트입니다.

## 주요 기능

| 기능 | 설명 |
| --- | --- |
| 도서 목록 | Supabase에 등록된 도서의 제목, 저자, 원화 가격을 카드로 표시합니다. |
| 제목 검색 | 제목에 검색어가 포함된 책을 조회합니다. 빈 검색어는 전체 목록을 표시합니다. |
| 랜덤 책 뽑기 | 검색어와 관계없이 전체 도서 중 한 권을 선택합니다. 두 권 이상이면 같은 책이 연속으로 나오지 않습니다. |
| 회원가입·로그인 | Supabase Auth의 이메일·비밀번호 인증을 사용합니다. 가입 후 세션이 없으면 이메일 확인을 안내합니다. |
| 로그인 상태 표시 | 로그인한 이메일을 표시하고 로그아웃을 지원합니다. |
| 모의 구매 | 로그인한 회원이 수량 1~10권을 선택하고 도서명·수량·예상 금액을 확인한 뒤 구매합니다. |
| 내 주문 | 주문 당시 제목·단가, 수량, 합계, 주문 일시를 최신순으로 표시합니다. 구매 성공 후 자동 갱신합니다. |
| 구매 축하 효과 | 구매 성공 시 책이 선반에 꽂히는 애니메이션을 보여줍니다. |

로딩, 조회 결과 없음, 오류 상태를 구분하고 요청 중 중복 클릭을 방지합니다. 로그아웃과 회원 전환 시에는 이전 주문을 비우고 지연된 응답이 다른 회원의 화면에 표시되지 않도록 처리합니다.

실제 결제, 장바구니, 배송지, 재고 관리, 주문 수정·삭제는 제공하지 않습니다. 모의 구매는 실제 결제나 배송으로 이어지지 않습니다.

## 화면 디자인

- 나뭇결 배경, 월넛색 헤더와 크림색 카드로 작은 목조 서점의 분위기를 표현했습니다.
- 도서 표지는 실제 제목과 저자를 넣고 책등, 종이 단면, 금빛 테두리와 선반 그림자로 입체감을 더했습니다. 실제 출판사의 표지 이미지가 아닌 CSS로 만든 표지입니다.
- 책 위에 마우스를 올리면 표지가 살짝 움직입니다. 모바일에서는 한 열로 배치하며 기기의 동작 줄이기 설정을 반영합니다.
- 외부 이미지나 별도 애니메이션 라이브러리 없이 구현했습니다.

## 사용 기술

- HTML, CSS, JavaScript
- Supabase JavaScript SDK v2: CDN 로드, 버전 고정 및 SRI 무결성 검사
- Supabase Database, Auth, RLS 및 구매 RPC
- GitHub Pages: 정적 파일 배포

앱 실행에 Node.js 서버, React, 패키지 설치나 빌드 과정이 필요하지 않습니다.

## 파일 구성

| 파일 | 역할 |
| --- | --- |
| [index.html](./index.html) | 도서 검색, 회원 인증, 랜덤 도서 및 주문 화면 |
| [style.css](./style.css) | 나무 테마, 입체 도서 표지, 반응형 배치 및 애니메이션 |
| [config.js](./config.js) | Supabase Project URL과 공개용 Publishable key |
| [app.js](./app.js) | 데이터 조회, 인증 상태, 모의 구매 및 화면 처리 |
| [security_hardening.sql](./security_hardening.sql) | 기존 DB의 권한·RLS·구매 함수 보완 |
| [SECURITY.md](./SECURITY.md) | 보안 적용 방법과 실제 DB 검증 절차 |
| [tests/security.test.cjs](./tests/security.test.cjs) | 보안 처리와 랜덤 뽑기·구매 축하 동작의 회귀 검증 |
| [.gitignore](./.gitignore) | 로컬 설정, 비밀 파일, 로그 및 DB 백업 제외 규칙 |

## 설정과 실행

1. Supabase에 초기 `public.books`, `public.orders` 테이블과 `public.purchase_book(p_book_id integer, p_quantity integer)` 함수를 준비합니다. **현재 저장소에는 초기 `database.sql`이 포함되어 있지 않습니다.**
2. 초기 DB 구성이 끝난 프로젝트에서 `security_hardening.sql`을 Supabase SQL Editor의 postgres 역할로 직접 실행합니다. 이 파일은 초기 테이블 생성용이 아닙니다.
3. `config.js`의 `SUPABASE_URL`과 `SUPABASE_PUBLISHABLE_KEY`에 본인 프로젝트의 값을 입력합니다. 키는 `sb_publishable_`로 시작하는 공개용 키만 사용합니다.
4. 프로젝트 주소를 변경했다면 `index.html`의 CSP `connect-src`에 있는 Supabase 주소도 함께 변경합니다.
5. VS Code Live Server로 `index.html`을 열거나, 파일을 저장소에 반영하고 GitHub Pages의 게시 브랜치·폴더가 해당 파일을 가리키도록 설정합니다. 상대 경로를 사용하므로 저장소 하위 경로에서도 실행할 수 있습니다.

`config.js`는 GitHub Pages 실행에 필요하므로 커밋합니다. Secret key나 service_role 키, DB 접속 비밀번호는 넣지 않습니다. CSP가 Live Server의 인라인 자동 새로고침 코드를 차단하므로 수정 후 브라우저에서 직접 새로고침하세요.

## 데이터와 보안

도서와 주문은 실제 Supabase 응답을 사용하며 임시 도서 배열이나 IndexedDB로 대체하지 않습니다. 회원 관리는 Supabase Auth를 사용하고 별도 비밀번호 테이블을 만들지 않습니다.

주문 조회에는 `user_id` 필터를 사용하며 최종 접근 권한은 DB의 RLS가 제한합니다. 구매는 DB 함수를 통해 처리하고 사용자 ID는 인증 정보에서, 제목과 가격은 도서 테이블에서 가져옵니다. 화면의 예상 금액과 관계없이 실제 저장되는 금액은 구매 시점의 DB 가격을 기준으로 합니다.

비밀번호를 직접 DB나 localStorage에 저장하지 않습니다. 로그인 세션 토큰은 Supabase SDK의 기본 동작에 따라 유지됩니다. 공용 기기에서는 이용 후 로그아웃하세요.

보안 SQL 적용 방법, 계정별 구매 제한과 운영 전 확인 사항은 [SECURITY.md](./SECURITY.md)를 참고하세요. 코드에 보안 처리가 있어도 실제 DB에 RLS와 권한 설정이 적용되어 있어야 합니다.

## 로컬 검증

개발 검증 환경에 Node.js가 설치되어 있다면 다음 명령으로 회귀 검증을 실행할 수 있습니다.

```sh
node tests/security.test.cjs
```

Node.js는 검증 도구로만 사용합니다. 검증은 모의 SDK 응답을 사용하므로 실제 Supabase의 RLS 적용 여부나 배포 환경까지 검증하지는 않습니다.
