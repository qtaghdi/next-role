import type { SupabaseClient } from '@supabase/supabase-js'
import { z } from 'zod'
import { applicationDetail, applicationRow } from '../features/applications/model'
import type { ApplicationDetail, ApplicationGateway } from '../features/applications/model'

const unavailable = '저장소에 연결할 수 없어요. 잠시 후 다시 시도하세요.'

export const ownerAccess = async (client: SupabaseClient) => {
  const { data, error } = await client.rpc('application_access')
  if (error) throw new Error(unavailable)
  return z.boolean().parse(data)
}

export const createGateway = (client: SupabaseClient): ApplicationGateway => ({
  list: async () => {
    const { data, error } = await client.rpc('application_list')
    if (error) throw new Error(unavailable)
    return z.array(applicationRow).parse(data)
  },
  get: async (id) => {
    const { data, error } = await client.rpc('application_get', { application_id: id }).maybeSingle()
    if (error) throw new Error(unavailable)
    return applicationDetail.nullable().parse(data)
  },
  create: async (input, requestId) => {
    const { data, error } = await client.rpc('application_create', {
      request_id: requestId,
      company_name: input.companyName,
      title: input.title || null,
      posting_url: input.postingUrl || null,
    })
    if (error?.code === '42501') throw new Error('이 계정에는 공고를 저장할 권한이 없어요.')
    if (error?.code === '22023') throw new Error('입력값을 확인하세요. 저장이 계속 실패하면 목록을 확인해 주세요.')
    if (error) throw new Error(unavailable)
    return z.uuid().parse(data)
  },
})

export const createDemoGateway = (): ApplicationGateway => {
  const key = 'next-role-demo-applications'
  const rows = () => z.array(applicationDetail).parse(JSON.parse(sessionStorage.getItem(key) ?? '[]'))
  return {
    list: async () => rows(),
    get: async (id) => rows().find((row) => row.id === id) ?? null,
    create: async (input, requestId) => {
      const current = rows()
      if (current.some((row) => row.id === requestId)) return requestId
      const detail: ApplicationDetail = {
        id: requestId,
        company_name: input.companyName,
        title: input.title || null,
        posting_url: input.postingUrl || null,
        created_at: new Date().toISOString(),
        revision: 1,
        checklist: ['공고 요건 확인', '제출 자료 준비', '지원 완료 여부 기록'].map((label) =>
          ({ id: crypto.randomUUID(), label, checked: false })),
      }
      sessionStorage.setItem(key, JSON.stringify([detail, ...current]))
      return requestId
    },
  }
}
