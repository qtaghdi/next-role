import { expect, test } from '@playwright/test'

test('links GitHub for the existing owner and exposes login only in enabled mode', async ({ page, baseURL }, info) => {
  const enabled = info.project.name === 'enabled'
  const ownerId = '9c5fa8ac-fb98-48f7-b214-056d2a969aaf'
  const rowId = '58f82149-1516-4801-bab1-a59ec4c4c451'
  const calendarDate = new Date().toLocaleDateString('sv-SE', { timeZone:'Asia/Seoul' })
  const started: string[] = []
  let linked = false
  const user = () => ({
    id: ownerId,
    aud: 'authenticated',
    app_metadata: {},
    user_metadata: {},
    created_at: '2026-12-10T00:00:00Z',
    identities: [{ provider: 'google' }, ...(linked ? [{ provider: 'github' }] : [])],
  })
  const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url')
  const token = `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({ sub: ownerId, exp: Math.floor(Date.now() / 1000) + 3600 })}.synthetic`
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }

  await page.route('https://next-role-auth.invalid/**', async (route) => {
    const request = route.request()
    const url = new URL(request.url())
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors })
    if (url.pathname === '/auth/v1/authorize') {
      const provider = url.searchParams.get('provider')
      started.push(provider ?? 'missing-provider')
      return route.fulfill({ status: 302, headers: { location: `${baseURL}/auth/callback?code=${provider}-login` } })
    }
    if (url.pathname === '/auth/v1/user/identities/authorize') {
      expect(url.searchParams.get('provider')).toBe('github')
      expect(request.headers().authorization).toBe(`Bearer ${token}`)
      return route.fulfill({ headers: cors, json: { url: `${baseURL}/auth/callback?code=github-link` } })
    }
    if (url.pathname === '/auth/v1/token') {
      const { auth_code } = request.postDataJSON()
      if (auth_code === 'github-link') linked = true
      return route.fulfill({ headers: cors, json: { access_token: token, refresh_token: 'synthetic-token', expires_in: 3600, token_type: 'bearer', user: user() } })
    }
    if (url.pathname === '/auth/v1/user') return route.fulfill({ headers: cors, json: user() })
    if (url.pathname === '/auth/v1/logout') return route.fulfill({ status: 204, headers: cors })
    if (url.pathname === '/rest/v1/rpc/workspace_schedule') {
      const { range_start,range_end } = request.postDataJSON()
      return route.fulfill({ headers:cors, json:{
        events:range_start <= calendarDate && calendarDate < range_end ? [{
          event_id:rowId,application_id:rowId,company_name:'달력 합성 회사',title:null,kind:'deadline',
          label:null,event_on:calendarDate,starts_at:null,ends_at:null,
        }] : [],upcoming:[],
      } })
    }
    if (url.pathname === '/rest/v1/rpc/workspace_documents') {
      return route.fulfill({ headers:cors, json:{documents:[],versions:[],submissions:[]} })
    }
    if (url.pathname === '/rest/v1/rpc/workspace_insights') return route.fulfill({ headers: cors, json: {
      overall:{passed:2,failed:3,pending:1,excluded:0}, stages:[
        {kind:'document',passed:0,failed:3,pending:0,excluded:0},
        {kind:'interview_2',passed:0,failed:0,pending:1,excluded:0},
      ], missing_dates:0,
    } })
    if (url.pathname === '/rest/v1/rpc/application_access') return route.fulfill({ headers: cors, json: true })
    if (url.pathname === '/rest/v1/rpc/workspace_list') return route.fulfill({ headers: cors, json: [{
      id: rowId, company_name: '계정 연결 합성 공고', title: null, posting_url: null, revision: 1, role: null,region:null,
      status:'reviewing', archived_at:null,deadline_on:null,deadline_at:null,next_stage:null,education:null,experience:null,
      notes:null,tags:[],intent:'reviewing',submitted_on:null,submission_evidence:null,rating:null,annual_salary_min_krw:null,annual_salary_max_krw:null,
    }] })
    return route.fulfill({ status: 404, headers: cors, json: { message: 'Unhandled synthetic endpoint' } })
  })

  await page.goto('/')
  await expect(page.getByRole('button', { name: 'Google로 계속하기' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'GitHub로 계속하기' })).toHaveCount(enabled ? 1 : 0)
  await page.getByRole('button', { name: 'Google로 계속하기' }).click()
  await expect(page.getByRole('link', { name: '계정 연결 합성 공고' })).toBeVisible()
  await page.getByRole('link', { name: '설정' }).click()
  await page.getByRole('button', { name: 'GitHub 연결' }).click()
  await expect(page.getByRole('status')).toHaveText('같은 Next Role 계정에 GitHub를 연결했어요.')
  await expect(page).toHaveURL(/\/settings$/)
  await page.getByRole('button', { name: '로그아웃' }).click()
  await expect(page.getByRole('button', { name: 'Google로 계속하기' })).toBeVisible()
  if (enabled) {
    await page.getByRole('button', { name: 'GitHub로 계속하기' }).click()
    await expect(page.getByRole('link', { name: '계정 연결 합성 공고' })).toBeVisible()
    await page.getByRole('link',{ name:'홈',exact:true }).click()
    await expect(page.getByRole('button',{ name:'월',exact:true })).toHaveAttribute('aria-pressed','true')
    await expect(page.getByRole('button',{ name:'오늘로',exact:true })).toHaveCount(0)
    await page.getByRole('button',{ name:'주',exact:true }).click()
    await expect(page.getByRole('button',{ name:'주',exact:true })).toHaveAttribute('aria-pressed','true')
    await expect(page.getByRole('link',{ name:/달력 합성 회사/ })).toBeVisible()
    await page.getByRole('button',{ name:'목록',exact:true }).click()
    await expect(page.getByRole('button',{ name:'목록',exact:true })).toHaveAttribute('aria-pressed','true')
    await expect(page.getByRole('link',{ name:/달력 합성 회사/ })).toBeVisible()
    await expect(page.locator('.om-schedule-list time')).toHaveCount(1)
    await page.getByRole('button',{ name:'월',exact:true }).click()
    await expect(page.getByRole('table')).toBeVisible()
    await expect(page.getByRole('button',{ name:/일정 1건/ })).toHaveAttribute('aria-current','date')
    await page.getByRole('button',{ name:'일간 보기',exact:true }).click()
    await expect(page.getByRole('button',{ name:'일',exact:true })).toHaveAttribute('aria-pressed','true')
    await expect(page.getByRole('button',{ name:'일',exact:true })).toBeFocused()
    await page.getByRole('button',{ name:'다음 기간',exact:true }).click()
    await expect(page.getByText('일정 없음',{ exact:true })).toBeVisible()
    await page.getByRole('button',{ name:'오늘로',exact:true }).click()
    await expect(page.getByRole('link',{ name:/달력 합성 회사/ })).toHaveAttribute('href',`/applications/${rowId}`)
    await page.getByRole('link',{ name:'제출 자료',exact:true }).click()
    await page.getByText('자료 추가',{ exact:true }).click()
    const documentKind = page.getByRole('combobox',{ name:'자료 종류',exact:true })
    await documentKind.press('ArrowDown')
    await page.getByRole('option',{ name:'포트폴리오',exact:true }).click()
    await expect(documentKind).toContainText('포트폴리오')
    await expect(page.locator('input[type="hidden"][name="kind"]')).toHaveValue('portfolio')
    await page.getByRole('link',{name:'통계'}).click()
    await expect(page.getByRole('link',{name:'통계'})).toHaveAttribute('aria-current','page')
    await expect(page.getByRole('img',{name:/전체 합격률: 40.0%/})).toBeVisible()
    await expect(page.getByRole('img',{name:/서류: 0.0%/})).toBeVisible()
    await expect(page.getByRole('img',{name:'2차 면접: 집계할 결과 없음'})).toBeVisible()
  }
  expect(started).toEqual(enabled ? ['google', 'github'] : ['google'])
})
