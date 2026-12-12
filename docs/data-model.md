# 데이터 모델

Notion 참고 페이지를 이관할 때는 문서 버전의 `source_markdown`에 원문 텍스트를 저장한다. 버전에는 비공개 파일, 외부 링크, 원문 텍스트 중 하나만 존재한다. 원문 텍스트는 기존 소유자 읽기 정책을 따르고 제출본에 연결할 수 없다.

## 공통

운영 저장소는 Supabase PostgreSQL이다. 키는 Postgres가 생성하는 uuid, 절대 시각은 timestamptz, 날짜만 필요한 값은 date. API에서는 시각을 명시 오프셋이 있는 ISO 8601 문자열, 날짜를 YYYY-MM-DD로 반환한다. 쓰기 대상에 updated_at과 revision(1부터 증가)을 둔다. nullable 필드에 빈 문자열을 저장하지 않는다. 금액은 정수 KRW, 예상 연봉은 아는 하한·상한만 저장하고 최소 0, 둘 다 있으면 하한 ≤ 상한. 한국어 화면은 ko-KR, 일정 기준은 Asia/Seoul 고정이다.

모든 제품 테이블에 owner_id uuid를 두고 인증된 소유자별 RLS를 설정한다. 단일 사용자 서비스여도 레코드 또는 연결에 대한 다른 owner_id를 허용하지 않는다. 부모 참조에서 (owner_id,id)를 일치시키고, 공고 내 전형 참조는 (owner_id,application_id,stage_id)로 범위를 강제한다. owner_id는 기본값을 클라이언트에서 받지 않고 쓰기 RPC에서 auth.uid()로 설정한다. 관리용 마이그레이션과 소유자 테이블은 별도 비공개 스키마로 분리한다.

## 테이블

| 이름 | 주요 컬럼과 제약 |
| --- | --- |
| companies | id, name, logo_blob_id?, created_at, updated_at, revision. 이름만으로 기존 회사를 자동 병합하지 않는다. 공고 추가 시 등록 회사 직접 선택 또는 새 회사 입력. |
| applications | id, company_id, title?, posting_url?, role?, region?, education?, experience?, annual_salary_min_krw?, annual_salary_max_krw?, rating? CHECK 1..5, intent, submitted_on?, submission_evidence?, archived_at?, deadline_on?, deadline_at?, notes?, created_at, updated_at, revision. 날짜·일시 마감은 동시에 저장하지 않는다. |
| application_tags | application_id, label. NFC·트림 후 공고 내 유일. |
| stages | id, application_id, kind, attempt_no, label?, format, planned_on?, starts_at?, ends_at?, venue?, join_url?, activity, result?, decided_on?, notes?, created_at, updated_at, revision. UNIQUE(application_id,kind,attempt_no). |
| application_outcomes | application_id PK, decision?, decision_on?, disposition, disposition_on?, note?, updated_at, revision. 미기록 날짜는 비워둔다. |
| checklist_items | id, application_id, stage_id?, section, label, checked, position, updated_at, revision. 중복 position은 id로 정렬. stage_id는 같은 공고의 stage만 참조한다. |
| interview_questions | id, application_id, stage_id, kind, question, answer?, reflection?, position, updated_at, revision. kind = expected/actual. 면접 종류만 허용. |
| documents | id, name, type, archived_at?, created_at, updated_at, revision. type = resume/cover_letter/portfolio/other. |
| document_versions | id, document_id, version_no, label?, blob_id?, external_url?, commit_sha?, created_at. UNIQUE(document_id,version_no). blob 또는 URL 중 정확히 하나. SHA(40/64자리 hex)는 URL이 있을 때만 허용한다. |
| submissions | id, application_id, document_version_id, linked_at. UNIQUE(application_id,document_version_id). |
| blobs | id, bucket, object_key UNIQUE, sha256, byte_length, content_type, status, expires_at?, created_at. 키는 서버가 생성한다. 예약에서 확정 후 매핑 불변. |
| import_sources / import_links | sources(id, source_key UNIQUE, schema_version, created_at), links(source_id, external_id, entity_kind, entity_id, fingerprint, revision_at_import). UNIQUE(source_id,external_id,entity_kind). 원본 ID로만 중복 판정. |
| private.app_owners | auth_user_id PK, enabled. 운영자만 변경하는 단일 소유자 허용 목록. |
| private.mutation_requests | owner_id, request_id, operation, request_fingerprint, result_id, created_at. UNIQUE(owner_id,request_id). 다른 내용으로 request_id를 재사용할 수 없다. |
| 마이그레이션 | Supabase migration 이력을 사용한다. 이미 적용한 SQL 파일을 수정하지 않는다. |

외래키는 Postgres 복합 제약으로 강제한다. 미허용 직접 쓰기는 차단하고 레코드 전이는 RPC 트랜잭션을 사용한다. UPDATE는 기대 revision 일치 여부를 트랜잭션에서 검사한다. 공고·회사·문서·전형·제출 버전은 1차에서 영구삭제 API를 만들지 않는다. 항목·질문·연결은 명시적으로 지울 수 있다. 상태·파일 링크 변경은 관련 리비전과 같은 트랜잭션에 저장한다. 정렬 인덱스는 stages(application_id,kind,attempt_no), applications(submitted_on), applications(deadline_on), applications(deadline_at), submissions(document_version_id)부터 시작한다. 시각 정렬은 아래 cutoff 규칙을 사용한다.

## 상태와 일정

- intent는 reviewing/planned. 실제 지원은 날짜 submitted_on의 존재로 결정한다. 상태 선택은 지원 전 의향, 지원 기록, 전형 결과, 최종 결과 중 해당 사실을 편집한다. 이관일을 지원일로 대체하지 않는다.
- kind는 document, screening_call, coding_test, assignment, interview_1, interview_2, interview_3_plus, final_interview, offer_discussion, other. other는 자체 label을 요구한다. attempt_no는 Postgres가 해당 종류 내에서 1씩 늘린다. 전형 결과는 pass/fail/no_show/withdrawn 또는 null, activity는 planned/waiting/completed/canceled. pass/fail/no_show가 있으면 completed, withdrawn이면 completed 또는 canceled. 일정만 추가해도 결과는 null이다. 일정의 유무와 전형 결과는 독립적이다. 기록 정정은 해당 행 수정이며 재응시는 새 행이다.
- 지원 최종 decision은 pass/fail 또는 null. disposition은 none/withdrawn/offer_review/accepted/declined/closed. offer_review·accepted·declined는 decision=pass일 때만 가능, withdrawn은 decision=null일 때만 가능하다. decision=fail이면 none/closed만 가능. 날짜 미확인은 null을 허용하고, 알려진 disposition 날짜가 decision 날짜보다 앞설 수 없다. 통상 제출 기록이 없는 공고에는 최종 결과가 없어야 하며, 이관에서 지원일 없이 명시 결과가 있으면 원본 출처를 표시하는 submission_evidence=notion_explicit가 필요하다. 이 예외는 운영 UI에서 빈 지원일을 고쳐 통합할 수 있게 한다.
- 목록 상태 우선순위. ① 입사 확정 / 오퍼 거절 / 오퍼 검토 / 지원 철회 → ② 최종 합격 / 불합격 → ③ 종료 → ④ 실제 활동이 남은 전형 중 waiting(결과 대기) 또는 planned(전형 진행) → ⑤ 마지막 결정된 단계가 통과면 서류 합격·코딩 테스트 합격·과제 합격·1/2/3차+ 면접 합격·최종 면접 합격, 전형에서만 탈락한 경우에는 전형 결과 상세를 보여주고 전체 불합격을 추정하지 않는다 → ⑥ 지원 완료 / 지원 예정 / 검토 중. 지원일 미상 이관 예외는 evidence로 ④~⑥에서 지원 완료 취급한다. 동일 우선순위 내 결정된 전형은 decided_on 있는 것 우선, 내림차순 후 created_at, id 순. 진행 전형에 기다리는 결과가 하나라도 있으면 결과 대기가 전형 진행에 우선한다. 보관은 이 계산과 분리한다. 근거 없는 레거시 상태는 원문으로만 보존한다.
- 날짜만 지정한 마감은 한국 시간 그날이 끝날 때까지 유효하다. 정렬 키와 지난 마감 판정은 다음 날 00:00(경계 포함 이후에는 지남)으로 계산한다. 일시 마감은 해당 순간부터 지남으로 처리한다. 캘린더에는 정렬 키가 아니라 원래 날짜의 셀에 올린다. 마감 null은 활성 마감 목록에서 숨기고 공고 전체에서는 마지막으로 둔다.
- 일정의 planned_on과 starts_at은 동시에 저장하지 않는다. ends_at은 starts_at이 있는 경우에만 허용하고 끝 ≥ 시작. 마감과 전형 모두 날짜 미정 지원. 다음 전형은 보관·종료·최종 결과가 없는 공고에서 결과 없는 활성 전형 중 미래 일정(날짜만이면 오늘 포함) 우선, 다음으로 결과 대기, 마지막으로 일정 미정 순이다. 같은 순위는 예정 시각, created_at, id 순서다. 지난 일정의 planned는 지난 일정 표시 후 사용자가 대기로 수정할 수 있다. 캘린더는 활성 공고의 조회 기간 내 전형 기록을 결과 유무와 관계없이 표시하되 취소 건은 숨긴다. 끝이 다른 날이더라도 시작일에 한 번만 표시한다.

## 통계 계약

기간은 시작일 이상, 끝일 이하의 **지원일 코호트**다. 범위를 고르지 않으면 지원일을 모르는 이관 기록도 포함한다. 날짜 필터 적용 시 그런 기록은 제외하고 제외 수를 알려준다. 보관 여부는 무시한다. 실제 지원일 또는 이관 근거가 있는 공고만 표본에 들어간다.

| 지표 | 계산 |
| --- | --- |
| 지원 전체 | 공고당 최종 decision 하나. pass 합계와 fail 합계. 오퍼 거절은 입사를 선택하지 않은 합격이다. 명시 결정이 없는 지원 철회는 분모에 없다. |
| 전형별 | 공고 × kind당 결정된 pass/fail 중 attempt_no가 가장 큰 것 하나. 뒤의 대기/미응시/철회가 이전 확정 결과를 덮지 않는다. 최종 면접 통과로 전체 합격을 추정하지 않는다. |
| 미결정/제외 | 지원 전체는 결정이 없으면 disposition=withdrawn을 제외, 그 외는 미결정. 전형별로 확정 시도가 없으면 마지막 시도가 no_show/withdrawn 또는 canceled이면 제외, 그 외는 미결정. 그 전형 자체의 기록이 없으면 아무 집계에도 넣지 않는다. |
| 표시 | decided = passed + failed. 0이면 rate = null, UI는 '집계할 결과 없음'. 그 외 rate = passed / decided, 소수 한 자리 % 및 분수 표시. 실제 데이터 0/3만 0%로 표시한다. |

예시. 한 공고의 2차 시도 1 탈락 + 시도 2 대기면 2차 0/1이다. 시도 2 통과를 저장하면 1/1이다. 같은 공고에서 최종 면접 통과만 기록하면 전체 합격은 아직 미결정이다. 별도 최종 합격 기록 후 오퍼를 거절하면 전체 1/1을 유지한다.

`workspace_schedule(range_start, range_end)`는 인증된 소유자의 일정만 읽으며 시작일 포함·종료일 제외로 최대 42일을 조회한다. 월간 양끝의 인접 날짜가 범위에 포함된다.
