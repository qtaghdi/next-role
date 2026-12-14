# Next Role 로고

Next Role은 지원 공고와 전형을 한곳에 기록하고 다음 단계를 확인하는 개인 작업 공간이다. 로고의 두 면은 현재 단계와 다음 단계를 나타낸다. 같은 방향으로 잘린 끝과 두 면 사이의 틈을 남겨, 단색으로도 두 단계가 구분되는 N을 만들었다.

시안은 두 조각 N, 계단으로 쌓은 단계, 펼쳐지는 문서로 비교했다. 계단은 성과 그래프로, 문서는 파일 앱으로 읽히기 쉬웠다. 두 조각 N은 제품명의 첫 글자와 전형 진행을 한 실루엣으로 묶고, 작은 아이콘에서도 추가 장식 없이 읽힌다. 다른 브랜드의 경로, 이미지나 글꼴은 포함하지 않는다.

- [단색 마크](../apps/web/public/brand/next-role-mark.svg)는 투명 배경에 놓는다. 헤더와 로그인은 같은 마크를 글자색으로 표시하며 Next Role 텍스트를 항상 함께 둔다.
- [아이콘 원본](../apps/web/public/brand/next-role-icon.svg)은 짙은 파인색 `#152321` 표면 위에 아이보리 `#F0FFF5`와 민트 `#A8E9CA` 두 면을 사용한다. 바깥쪽 여백과 모서리의 투명 영역은 유지한다. favicon은 16px 이상, 헤더 마크는 24px 캔버스를 기준으로 한다. 비율을 늘리거나 두 면 사이의 틈을 없애지 않는다.
- 브라우저 favicon과 데스크톱 아이콘은 같은 색상 SVG에서 만든다. 벡터를 변경할 때 단색 마크와 동일한 기하를 유지한다. 운영체제에서 이미 설치된 아이콘은 새 데스크톱 패키지부터 갱신된다.

## 데스크톱 아이콘 재생성

저장소 루트에서 다음 명령을 실행한다. 모바일 앱은 제공하지 않으므로 Tauri가 별도 폴더에 생성하는 모바일 에셋은 포함하지 않는다.

```sh
icon_output=$(mktemp -d)
pnpm --filter @next-role/desktop exec tauri icon ../web/public/brand/next-role-icon.svg --output "$icon_output"
cp "$icon_output"/*.png "$icon_output/icon.icns" "$icon_output/icon.ico" apps/desktop/src-tauri/icons/
cp "$icon_output/32x32.png" apps/web/public/brand/favicon-32.png
```
