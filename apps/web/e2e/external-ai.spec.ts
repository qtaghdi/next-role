import { expect, test } from '@playwright/test'

test('returns to AI consent after login and reviews a draft before saving it', async ({page, baseURL}) => {
  const draft = '58f82149-1516-4801-bab1-a59ec4c4c451'
  const owner = '9c5fa8ac-fb98-48f7-b214-056d2a969aaf'
  const fields = {company_name:'합성 AI 회사', title:'프론트엔드 개발자'}
  const entries = [{source_id:draft,fields}]
  const preview = 'a'.repeat(64)
  const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url')
  const token = `${encode({alg:'HS256'})}.${encode({sub:owner,exp:Math.floor(Date.now() / 1000) + 3600})}.synthetic`
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }
  let saves = 0

  await page.route('https://next-role-auth.invalid/**', async route => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    if (request.method() === 'OPTIONS') return route.fulfill({status:204,headers:cors})
    if (path === '/auth/v1/authorize') return route.fulfill({
      status:302,headers:{location:new URL('/auth/callback?code=synthetic',baseURL).href},
    })
    if (path === '/auth/v1/token') return route.fulfill({headers:cors,json:{
      access_token:token,refresh_token:'synthetic',expires_in:3600,token_type:'bearer',
      user:{id:owner,aud:'authenticated',app_metadata:{},user_metadata:{},identities:[{provider:'google'}]},
    }})
    if (path.endsWith('/application_access')) return route.fulfill({headers:cors,json:true})
    if (path.endsWith('/workspace_ai_draft')) {
      expect(request.postDataJSON()).toEqual({draft_id:draft})
      return route.fulfill({headers:cors,json:{version:1,applications:entries}})
    }
    if (path.endsWith('/workspace_application_import')) {
      const body = request.postDataJSON()
      expect(body.entries).toEqual(entries)
      if (body.selected_ids) {
        saves += 1
        expect(body).toMatchObject({expected_preview:preview,selected_ids:[draft]})
        return route.fulfill({headers:cors,json:{applied:[{source_id:draft,application_id:owner,status:'create'}]}})
      }
      return route.fulfill({headers:cors,json:{preview,rows:[{
        source_id:draft,application_id:null,company_name:fields.company_name,status:'create',reason:null,
        changes:[],checklist_count:0,stage_count:0,has_outcome:false,submission_evidence:null,
      }]}})
    }
    return route.fulfill({status:404,headers:cors})
  })
  await page.route('**/api/ai-oauth?**', route => {
    expect(route.request().headers().authorization).toBe('Bearer ' + token)
    const params = new URL(route.request().url()).searchParams
    expect(params.get('decision')).toBe('approve')
    expect(params.get('state')).toBe('synthetic-state')
    return route.fulfill({json:{redirect:'https://chatgpt.invalid/callback'}})
  })
  await page.route('https://chatgpt.invalid/callback', route =>
    route.fulfill({status:302,headers:{location:new URL('/applications/import?draft=' + draft,baseURL).href}}))

  await page.setViewportSize({width:320,height:640})
  await page.goto('/settings/ai/authorize?state=synthetic-state')
  await page.getByRole('button',{name:'Google로 계속하기'}).click()
  await expect(page.getByRole('heading',{name:'외부 AI 연결'})).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
  await page.getByRole('button',{name:'연결 허용'}).click()
  await expect(page.getByRole('textbox',{name:'공고 JSON'})).toHaveValue(/합성 AI 회사/)
  expect(saves).toBe(0)
  await page.getByRole('button',{name:'가져올 내용 검토'}).click()
  await expect(page.getByRole('heading',{name:'검토 결과'})).toBeFocused()
  expect(saves).toBe(0)
  await page.getByRole('button',{name:'신규만 모두 선택'}).click()
  await page.getByRole('button',{name:'선택한 공고 반영'}).click()
  await expect(page.getByRole('heading',{name:'1건을 반영했어요.'})).toBeVisible()
  expect(saves).toBe(1)
})
