---
name: next-role-operations
description: Work on qtaghdi/next-role. Use when asked to improve Next Role, verify or deploy its production site, import Notion job applications and reference pages, check Google OAuth and Calendar, or maintain application editing, Korean search, checklists, company reviews, and Figma/PDF submission previews.
---

# Next Role 운영

1. 현재 저장소와 `main`, `AGENTS.md`, 열린 PR·이슈와 다른 세션의 변경을 먼저 확인하라. Next Role은 개인 저장소다. Oddmash 조직의 저장소 운영 규칙을 여기에 자동 적용하지 마라.
2. 작업에 맞춰 아래 참조에서 필요한 부분을 읽고, 실제 코드·운영 상태가 문서와 일치하는지 확인하라.
3. 합성 공고와 합성 첨부로 검증하라. 인증값, 실제 공고·면접·문서 내용과 백업은 GitHub, 로그, 공개 환경 변수에 올리지 마라.
4. 구현, 테스트, 머지, 배포, 운영 서비스 검증, 데이터 이관을 분리 보고하라. “끝났냐”는 질문만으로 머지나 운영 쓰기를 하지 마라. 배포를 요청받으면 승인된 범위에서 운영 확인까지 이어가라.

- [운영·이관](references/release-and-import.md) — SQL 선적용과 호환성, Vercel 운영 확인, Notion 공고/원문 이관, Google 공개 승인.
- [제품 검증](references/workspace-ux.md) — 공고 편집, 한글 검색, 회사 리뷰, 제출 자료와 미리보기.
