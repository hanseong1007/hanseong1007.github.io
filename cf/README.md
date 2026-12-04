# 실시간 상품 검색 API (Cloudflare Pages Functions)

`card-deal/`(카드할인 최저가) 앱이 쓰는 검색 API 두 개입니다.
GitHub Pages 에서는 이 폴더가 그대로 올라가지만, 실제로 실행되는 곳은 **Cloudflare Pages `kdw-portal`** 입니다.

| 경로 | 하는 일 |
|---|---|
| `/api/shop-search?q=상품명` | 에누리 가격비교에서 실제 판매 상품(이름·최저가·사진·상품 주소)을 찾아 JSON 으로 돌려줍니다. `nid`·`nsec`(네이버 검색 API 키)를 함께 넘기면 네이버 쇼핑 결과(쿠팡·스마트스토어)도 합칩니다. |
| `/api/shop-offers?catalog=상품번호` | 그 상품을 파는 쇼핑몰별 가격·배송비·적립과 **각 몰 상품 페이지 주소**를 싼 순으로 돌려줍니다. |

- 키 없이 동작합니다(에누리 공개 API). 개인정보는 다루지 않고, 검색어도 저장하지 않습니다.
- 두 API 모두 `Access-Control-Allow-Origin: *` 이라 `hanseong1007.github.io/card-deal/` 에서도 그대로 부를 수 있습니다.

## 배포할 때 꼭 지켜야 하는 것

Pages Functions 는 **배포 폴더 안의 `functions/`** 를 보고 묶습니다. 그리고 wrangler 는 `functions/` 를
**명령을 실행한 현재 폴더 기준**으로 찾습니다. 그래서 아래처럼 **배포 폴더로 들어가서** `wrangler pages deploy .` 를 실행해야 합니다.

```bash
D=/workspace/tmp/cf-card/portal
git -C work/repos/hanseong1007.github.io archive origin/main | tar -x -C $D
cp -r work/repos/hanseong1007.github.io/cf/functions $D/functions     # 이 폴더를 배포 폴더 안 functions/ 로

cd $D
wrangler pages deploy . --project-name=kdw-portal --branch=main --commit-dirty=true
```

`wrangler pages deploy /절대/경로` 처럼 바깥에서 부르면 `✨ Compiled Worker successfully` · `Uploading Functions bundle`
문구가 나오지 않고 Functions 가 빠진 채 배포됩니다(그러면 `/api/...` 가 포털 첫 화면을 돌려줍니다).
배포 로그에 그 두 줄이 보이는지 꼭 확인하세요.

## 확인

```bash
curl -s "https://kdw-portal.pages.dev/api/shop-search?q=%EC%9C%84%EB%8B%89%EC%8A%A4%20%EC%A0%9C%EC%8A%B5%EA%B8%B0" | head -c 300
curl -s "https://kdw-portal.pages.dev/api/shop-offers?catalog=85468872" | head -c 300
```
