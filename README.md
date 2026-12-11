# coc-clan-jelly-tracker

젤리 연합 8개 클랜의 클랜원·클랜전·습격전·리그전을 보여 주는 GitHub Pages 사이트예요.

- 화면: 대시보드, 전체 인원, 클랜전(공격 횟수), 습격전(공격 횟수), 리그전, 내 정보
- 데이터: GitHub Actions가 매시간 Clash of Clans 공식 API를 호출해 `data/*.json`에 커밋하고 Pages로 배포해요.
- 빌드 도구 없음. `index.html` + `assets/` 의 ES 모듈이 `data/`의 JSON을 읽어요.

## 처음 설정 (한 번만)

1. **CoC API 키 만들기**: https://developer.clashofclans.com → My Account → Create New Key
   - 허용 IP에 `45.79.218.79` 입력 (RoyaleAPI 프록시 IP. Actions 서버 IP는 매번 바뀌어서 고정 IP 프록시를 거쳐요)
2. **키 등록**: 저장소 Settings → Secrets and variables → Actions → New repository secret
   - Name: `COC_API_TOKEN`, Secret: 만든 키
3. **Pages 켜기**: Settings → Pages → Source를 **GitHub Actions** 로 선택
4. **첫 실행**: Actions 탭 → Sync & Deploy → Run workflow

## 고칠 곳

| 파일 | 내용 |
|---|---|
| `data/config.json` | 연합 클랜 목록 (태그, 이름, 색) |
| `data/hero_caps.json` | 타운홀별 영웅 최대 레벨 (풀방/오버홀 판정 기준) |
| `scripts/sync.mjs` | 데이터 수집 |
| `assets/js/pages/*.js` | 화면별 코드 |

## 로컬에서 보기

```bash
python3 -m http.server 8000   # http://localhost:8000
COC_API_TOKEN=... COC_API_BASE=https://api.clashofclans.com/v1 node scripts/sync.mjs   # 내 IP를 허용한 키로 직접 수집
```
