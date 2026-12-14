import { describe,expect,it } from 'vitest'
import { prepare, toWebBatch, toWebArchives } from './notion.mjs'
const app='ef4a42e5-a9f5-44e3-8da5-4368dc1a6f43'
const result='e1691347-75c8-41f5-a2ea-ac36af830c0a'
const input=(properties)=>({id:app,created_time:'2026-12-20T00:00:00Z',properties,blocks:[]})
const title=(plain_text)=>({type:'title',title:[{plain_text}]})
const select=(name)=>({type:'select',select:{name}})
const fixture=(applications,results=[])=>({format:1,extracted_at:'2026-12-21T00:00:00Z',applications,results})
const config={excluded_pages:[],assets:[]}
describe('Notion synthetic cutover',()=>{
  it('keeps source IDs stable and never infers outcomes from a status label',async()=>{
    const raw=fixture([input({'회사명':title('합성 공고'),'상태':select('2차 면접 합격'),'공고 마감':{type:'date',date:{start:'2026-12-29'}}})])
    const left=await prepare(raw,config)
    expect(left.data).toEqual((await prepare(raw,config)).data)
    expect(left.data.applications[0]).toMatchObject({deadline_on:'2026-12-29',submission_evidence:'notion_explicit'})
    expect(left.data.application_outcomes).toEqual([])
  })
  it('maps explicit outcomes and blocks missing files or result relationships',async()=>{
    const raw=fixture([input({'회사명':title('합성 공고'),'최종 결과':select('합격'),'제출본':{type:'files',files:[{name:'missing.pdf'}]}})],
      [{id:result,created_time:'2026-12-21T00:00:00Z',properties:{공고:{type:'relation',relation:[]},결과:select('통과'),전형:select('서류')}}])
    const planned=await prepare(raw,config)
    expect(planned.data.application_outcomes[0]).toMatchObject({decision:'pass'})
    expect(planned.report.blocked).toEqual(['SUBMITTED_FILE_NOT_PROVIDED','MISSING_RESULT_RELATION'])
  })
  it('keeps the source text alongside a clearly marked Korean salary range',async()=>{
    const raw=fixture([input({'회사명':title('합성 공고'),'예상 연봉':{
      type:'rich_text',rich_text:[{plain_text:'3,000만~4,000만 원 (합성 출처)'}],
    }})])
    const {data}=await prepare(raw,config)
    expect(data.applications[0]).toMatchObject({annual_salary_min_krw:30000000,annual_salary_max_krw:40000000})
    expect(data.applications[0].notes).toContain('합성 출처')
  })
})

it('exports a web batch without database IDs and preserves original Notion identity',async()=>{
  const row=input({'회사명':title('웹 이관 합성 공고'),'상태':select('지원 예정')})
  row.blocks=[{id:result,type:'to_do',text:'웹에서 가져올 체크리스트',checked:true}]
  const source=fixture([row])
  const data=toWebBatch(source,await prepare(source,config))
  expect(data.applications[0]).toMatchObject({source_id:app,fields:{company_name:'웹 이관 합성 공고',intent:'planned'},
    checklist:[{label:'웹에서 가져올 체크리스트',checked:true}]})
  expect(data.applications[0].fields).not.toHaveProperty('company_id')
})

it('exports Notion reference pages separately without changing source text',async()=>{
  const source={...fixture([]),supporting:[{id:app,title:'합성 원문',markdown:'- [x] 원문 유지'}]}
  const prepared=await prepare(source,config)
  const archives=toWebArchives(prepared).archives
  expect(archives).toEqual([{document_id:prepared.data.documents[0].id,version_id:prepared.data.document_versions[0].id,
    name:'합성 원문',markdown:'- [x] 원문 유지'}])
})
