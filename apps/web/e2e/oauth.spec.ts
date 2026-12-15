import { expect, test } from '@playwright/test'

test('shows a compact sign-in screen and allows another attempt after OAuth cancellation', async ({page,baseURL}, info) => {
  await page.setViewportSize({width:320,height:640})
  await page.route('https://next-role-auth.invalid/auth/v1/authorize?**', route => {
    const callback = new URL('/auth/callback',baseURL)
    callback.searchParams.set('error','access_denied')
    return route.fulfill({status:302,headers:{location:callback.href}})
  })

  await page.goto('/')
  await expect(page.getByRole('heading',{name:'Next Role',exact:true})).toBeVisible()
  const google = page.getByRole('button',{name:'Google로 계속하기',exact:true})
  await expect(google).toBeVisible()
  const github = page.getByRole('button',{name:'GitHub로 계속하기',exact:true})
  if (info.project.name === 'enabled') {
    await expect(github).toBeVisible()
    const [first,second] = await Promise.all([google.boundingBox(),github.boundingBox()])
    expect(first?.width).toBe(second?.width)
    expect(first!.y + first!.height).toBeLessThan(second!.y)
  } else await expect(github).toHaveCount(0)
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
  await expect(page.getByRole('link',{name:'개인정보 처리 안내'})).toHaveAttribute('href','/privacy')
  await page.keyboard.press('Tab')
  await expect(google).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.getByText('로그인하지 못했어요. 다시 시도하세요.',{exact:true})).toBeVisible()
  await expect(google).toBeEnabled()
})

test('links GitHub for the existing owner and exposes login only in enabled mode', async ({ page, context, baseURL }, info) => {
  const enabled = info.project.name === 'enabled'
  const logoFixture = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAIAAAD8GO2jAAAAKklEQVR4nGPQybhDU8QwasGoBaMWjFowasGoBaMWDBULAFb1wEzOsupqAAAAAElFTkSuQmCC','base64')
  let logoDownloads = 0
  let aiConnected = true
  let aiDisconnects = 0
  const postingUrl = 'https://postings.example.test/synthetic'
  const figmaUrl = 'https://www.figma.com/design/FigmaSynthetic123/Synthetic?node-id=24-6'
  let blockPostingEmbed = false
  await context.route(postingUrl, (route) => route.fulfill({
    contentType:'text/html',body:'<h1>합성 공고 원문 내용</h1>',
    headers:blockPostingEmbed ? {'content-security-policy':"frame-ancestors 'none'"} : {},
  }))
  await context.route('https://embed.figma.com/**', (route) => route.fulfill({
    contentType:'text/html',body:'<h1>합성 Figma 프레임</h1>',
  }))
  const ownerId = '9c5fa8ac-fb98-48f7-b214-056d2a969aaf'
  const rowId = '58f82149-1516-4801-bab1-a59ec4c4c451'
  const calendarDate = new Date().toLocaleDateString('sv-SE', { timeZone:'Asia/Seoul' })
  const started: string[] = []
  let linked = false
  let sessionRefreshes = 0
  const portfolioId = 'a935fc90-667d-4ed0-b182-4cf7c903eea3'
  const versionId = '0563c5bb-ab86-40b5-a2e0-5811ed83efe0'
  const olderVersionId = '93d15612-9eff-4dbe-8ae9-22db909d44c6'
  let linkedSubmission = false
  let registeredFigma = false
  const syntheticTemplate = {id:rowId,name:'합성 Notion 자료',version:1,body:'# 합성 템플릿 본문\n\n- [ ] 항목 확인',archive_at:null}
  const syntheticTemplates = [syntheticTemplate]
  let savedNotes: string | undefined
  let savedTitle: string | null = null
  let savedDate: string | null = null
  let checklistLabel = '합성 체크리스트'
  const secondChecklistId = '4dc909bb-1ef6-4b24-9b75-16d075b15824'
  let checklistOrder = [rowId,secondChecklistId]
  const insightRequests: unknown[] = []
  const attachments: Record<string, unknown>[] = []
  let finishSave!: () => void
  const saveGate = new Promise<void>((resolve) => { finishSave = resolve })
  let finishList!: () => void
  const listGate = new Promise<void>((resolve) => { finishList = resolve })
  let finishDetail!: () => void
  const detailGate = new Promise<void>((resolve) => { finishDetail = resolve })
  let finishDocuments!: () => void
  const documentsGate = new Promise<void>((resolve) => { finishDocuments = resolve })
  let finishInsights!: () => void
  const insightsGate = new Promise<void>((resolve) => { finishInsights = resolve })
  let activeListRequests = 0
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
      const callback = new URL('/auth/callback',baseURL)
      callback.searchParams.set('code',`${provider}-login`)
      return route.fulfill({
        contentType:'text/html',
        body:`<script>location.replace(${JSON.stringify(callback.href)})</script>`,
      })
    }
    if (url.pathname === '/auth/v1/user/identities/authorize') {
      expect(url.searchParams.get('provider')).toBe('github')
      expect(request.headers().authorization).toBe(`Bearer ${token}`)
      return route.fulfill({ headers: cors, json: { url: `${baseURL}/auth/callback?code=github-link` } })
    }
    if (url.pathname === '/auth/v1/token') {
      const { auth_code,refresh_token } = request.postDataJSON()
      if (url.searchParams.get('grant_type') === 'refresh_token') {
        expect(refresh_token).toBe('synthetic-token')
        sessionRefreshes++
      }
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
    if (url.pathname === '/rest/v1/rpc/workspace_document_change') {
      const { operation,payload } = request.postDataJSON()
      if (operation === 'link' || operation === 'unlink') {
        expect(payload).toEqual({application_id:rowId,revision:1,version_id:olderVersionId})
        linkedSubmission = operation === 'link'
        return route.fulfill({ headers:cors, json:{id:olderVersionId} })
      }
      if (operation === 'add_link') {
        expect(payload).toMatchObject({document_id:portfolioId,external_url:figmaUrl,label:'피그마 원본'})
        registeredFigma = true
        return route.fulfill({ headers:cors, json:{id:'3e0159f3-0a03-4e58-b241-37aa564c903d'} })
      }
      expect(operation).toBe('reserve')
      return route.fulfill({ headers:cors, json:{ id:rowId, storage_key:ownerId + '/synthetic.pdf' } })
    }
    if (request.method() === 'GET' && url.pathname.endsWith('/fixture-logo.png')) {
      logoDownloads++
      return route.fulfill({ headers:cors, contentType:'image/png', body:logoFixture })
    }
    if (url.pathname.startsWith('/storage/v1/object/next-role-files/')) return request.method() === 'GET'
      ? route.fulfill({ headers:cors, contentType:'application/pdf', body:'%PDF-1.4\n%%EOF' })
      : route.fulfill({ headers:cors, json:{} })
    if (url.pathname === '/rest/v1/rpc/workspace_attach_document_link') {
      expect(request.postDataJSON().payload).toMatchObject({
        name:'합성 신규 링크',kind:'portfolio',external_url:'https://example.test/sample',
      })
      return route.fulfill({headers:cors,json:{id:versionId}})
    }
    if (url.pathname === '/rest/v1/rpc/workspace_attach_pdf') {
      attachments.push(request.postDataJSON().payload)
      return route.fulfill({ headers:cors, json:{id:rowId} })
    }
    if (url.pathname.endsWith('/workspace_templates')) return route.fulfill({headers:cors,json:syntheticTemplates})
    if (url.pathname.endsWith('/workspace_template_change')) {
      const {operation,payload} = request.postDataJSON()
      if (operation === 'create') {
        expect(payload).toEqual({name:'합성 새 템플릿',body:'합성 작성 내용'})
        syntheticTemplates.push({id:'3e0159f3-0a03-4e58-b241-37aa564c903d',archive_at:null,version:1,...payload})
        return route.fulfill({headers:cors,json:{id:syntheticTemplates.at(-1)?.id}})
      }
      expect(operation).toBe('edit')
      expect(payload).toMatchObject({id:rowId,version:1,name:'합성 템플릿 수정',body:'새로운 합성 내용'})
      Object.assign(syntheticTemplate,{name:payload.name,body:payload.body,version:2})
      return route.fulfill({headers:cors,json:{id:rowId}})
    }
    if (url.pathname === '/rest/v1/rpc/workspace_documents') {
      await documentsGate
      return route.fulfill({ headers:cors, json:{
        documents:[{id:rowId,name:'합성 Notion 자료',kind:'other'},{id:portfolioId,name:'합성 포트폴리오',kind:'portfolio'}],
        versions:[{id:ownerId,document_id:rowId,version_no:1,label:'Notion 원문',filename:null,storage_key:null,external_url:null,
          commit_sha:null,source_markdown:'# 합성 Notion 원문\n\n<원문 그대로 표시>'},...[
          {id:olderVersionId,version_no:1,label:'이전 제출본'},{id:versionId,version_no:2,label:'최신 버전'},
        ].map((version) => ({...version,document_id:portfolioId,filename:null,storage_key:null,external_url:'https://example.test/',
          commit_sha:null,source_markdown:null})), ...(registeredFigma ? [{
          id:'3e0159f3-0a03-4e58-b241-37aa564c903d',document_id:portfolioId,version_no:3,label:'피그마 원본',
          filename:null,storage_key:null,external_url:figmaUrl,commit_sha:null,source_markdown:null,
        }] : []), ...(attachments.length ? [{
          id:'4a291697-437e-4b4a-8b30-27f8254ece0e',document_id:portfolioId,version_no:1,label:'합성 PDF',
          filename:'synthetic.pdf',storage_key:ownerId + '/synthetic.pdf',external_url:null,commit_sha:null,source_markdown:null,
        }] : [])],
        submissions:linkedSubmission ? [{application_id:rowId,company_name:'계정 연결 합성 공고',title:null,version_id:olderVersionId}] : [],
      } })
    }
    if (url.pathname === '/rest/v1/rpc/workspace_insights') {
      await insightsGate
      insightRequests.push(request.postDataJSON())
      return route.fulfill({ headers:cors, json:{
        overall:{passed:2,failed:3,pending:1,excluded:0}, stages:[
          {kind:'document',passed:0,failed:3,pending:0,excluded:0},
          {kind:'interview_2',passed:0,failed:0,pending:1,excluded:0},
          {kind:'final_interview',passed:0,failed:0,pending:0,excluded:0},
        ], missing_dates:0,
      } })
    }
    if (url.pathname === '/rest/v1/rpc/application_access') return route.fulfill({ headers: cors, json: true })
    if (url.pathname.endsWith('/workspace_ai_connected')) return route.fulfill({ headers:cors, json:aiConnected })
    if (url.pathname.endsWith('/workspace_ai_disconnect')) {
      aiDisconnects++
      aiConnected = false
      return route.fulfill({ headers:cors, json:null })
    }
    const application = {
      id: rowId, company_name: '계정 연결 합성 공고', title: savedTitle, posting_url: postingUrl, revision: savedTitle ? 2 : 1, role:'프론트엔드',region:null,
      status:savedDate ? 'submitted' : 'reviewing', archived_at:null,deadline_on:null,deadline_at:null,next_stage:null,education:'무관',experience:'1년 이상',
      notes:savedNotes ?? '- [ ] 합성 체크리스트\n이관 전 상태: 검토 중\n기업 규모: 기타\n병특: 미확인\n이전 할 일: 합성 지원 조건 확인\n기업 리뷰: https://www.jobplanet.co.kr/companies/123/reviews',
      tags:[],intent:'reviewing',submitted_on:savedDate,submission_evidence:null,rating:null,annual_salary_min_krw:null,annual_salary_max_krw:null,
    }
    if (url.pathname === '/rest/v1/rpc/workspace_list') {
      if (request.postDataJSON().include_archived) return route.fulfill({ headers:cors, json:[] })
      activeListRequests += 1
      if (activeListRequests === 1) await listGate
      return route.fulfill({ headers:cors, json:[application] })
    }
    if (url.pathname === '/rest/v1/rpc/workspace_detail') {
      await detailGate
      return route.fulfill({ headers:cors, json:{...application,stages:[],checklist:checklistOrder.map((id) => ({id,stage_id:null,section:"application",label:id===rowId ? checklistLabel : '두 번째 준비 항목',checked:id===secondChecklistId})),questions:[],outcome:null} })
    }
    if (url.pathname === '/rest/v1/rpc/workspace_logo') return route.fulfill({ headers:cors, json:ownerId + '/fixture-logo.png' })
    if (url.pathname === '/rest/v1/rpc/workspace_edit_application') {
      const { fields, submission_date, checklist_labels, checklist_orders } = request.postDataJSON()
      if (fields.title === '수정한 합성 공고명' && fields.company_name === application.company_name) {
        expect(fields.role).toBe('프론트엔드')
        expect(fields.notes).toContain('기업 리뷰 평점: 4.2 https://www.jobplanet.co.kr/companies/456/reviews')
        expect(fields.notes).not.toContain('/companies/123/reviews')
        expect(submission_date).toBe('2026-12-14')
        expect(checklist_labels).toEqual([{id:rowId,label:'수정한 합성 체크리스트'}])
        savedNotes = fields.notes
        savedTitle = fields.title
        savedDate = submission_date
        expect(checklist_orders).toEqual([[secondChecklistId,rowId]])
        checklistOrder = checklist_orders[0]
        checklistLabel = checklist_labels[0].label
        return route.fulfill({ headers:cors, json:2 })
      }
      await saveGate
      return route.fulfill({ status:409, headers:cors, json:{code:'40001'} })
    }
    return route.fulfill({ status: 404, headers: cors, json: { message: 'Unhandled synthetic endpoint' } })
  })

  await page.goto('/')
  await expect(page.getByRole('button', { name: 'Google로 계속하기' })).toBeVisible()
  await expect(page).toHaveTitle('로그인')
  await expect(page.getByRole('button', { name: 'GitHub로 계속하기' })).toHaveCount(enabled ? 1 : 0)
  await page.getByRole('button', { name: 'Google로 계속하기' }).click()
  const tableRegion = page.getByRole('region',{name:'공고 목록',exact:true})
  await expect(page.getByRole('status').filter({hasText:'공고 목록을 불러오는 중이에요.'})).toHaveCount(1)
  await expect(tableRegion).toHaveAttribute('aria-busy','true')
  await expect(tableRegion.getByRole('columnheader',{name:'회사·공고'})).toBeVisible()
  await expect(tableRegion.getByRole('columnheader',{name:'직군',exact:true})).toHaveCount(0)
  const mobileSummary = tableRegion.locator('tbody .nr-mobile-application-meta').first()
  await expect(mobileSummary).toBeVisible()
  await expect(tableRegion.locator('tbody tr[aria-hidden="true"]')).toHaveCount(3)
  await expect(tableRegion.locator('.om-skeleton').first()).toHaveCSS('animation-name','none')
  const pendingTableTop = (await tableRegion.boundingBox())?.y ?? -1
  finishList()
  await expect(page.getByRole('link', { name: '계정 연결 합성 공고' })).toBeVisible()
  await expect(tableRegion.getByRole('columnheader',{name:'지원 조건'})).toBeVisible()
  await expect(tableRegion.getByText('경력 1년 이상',{exact:false})).toBeVisible()
  await expect(tableRegion.getByText('학력 무관',{exact:false})).toBeVisible()
  await expect(tableRegion).toHaveAttribute('aria-busy','false')
  await expect(mobileSummary.getByText(/마감/)).toBeVisible()
  expect((await tableRegion.boundingBox())?.y).toBeCloseTo(pendingTableTop,0)
  const activeApplications = page.getByRole('tab',{ name:'공고 목록' })
  await expect(activeApplications).toHaveAttribute('aria-selected','true')
  await activeApplications.press('ArrowRight')
  const archive = page.getByRole('tab',{ name:'보관함' })
  await expect(archive).toHaveAttribute('aria-selected','true')
  await expect(page.getByText('표시할 보관 공고가 없어요.')).toBeVisible()
  await archive.press('ArrowLeft')
  const applicationLink = page.getByRole('link', { name: '계정 연결 합성 공고' })
  expect(activeListRequests).toBe(1)
  await expect(applicationLink).toBeVisible()
  await expect(tableRegion).toHaveAttribute('aria-busy','false')
  await applicationLink.hover()
  await expect(applicationLink).toHaveCSS('text-decoration-line','none')

  const search = page.getByRole('searchbox',{ name:'공고 검색' })
  const roleFilter = page.getByRole('combobox',{name:'직군',exact:true})
  await roleFilter.press('Enter')
  const roleMenu = page.getByRole('listbox')
  await expect(roleMenu).toBeVisible()
  await expect(roleMenu).toHaveCSS('scrollbar-gutter','auto')
  const menuSpacing = await roleMenu.evaluate(menu => {
    const menuBounds = menu.getBoundingClientRect()
    const optionBounds = menu.querySelector('[role="option"]')!.getBoundingClientRect()
    return {
      overflows:menu.scrollHeight > menu.clientHeight,
      difference:Math.abs((optionBounds.left - menuBounds.left) - (menuBounds.right - optionBounds.right)),
    }
  })
  expect(menuSpacing).toEqual({overflows:false,difference:0})
  await roleFilter.press('Escape')
  await expect(roleMenu).toBeHidden()
  await expect(roleFilter).toBeFocused()
  const searchRequests = activeListRequests
  await search.dispatchEvent('compositionstart',{data:''})
  await search.fill('ㅎ')
  await search.press('Enter')
  await expect(search).toHaveValue('ㅎ')
  await expect(page).not.toHaveURL(/[?&]q=/)
  await search.fill('ㅎㅅ 프론트')
  await search.dispatchEvent('compositionend',{data:'ㅎㅅ 프론트'})
  await expect(page).toHaveURL(/[?&]q=/)
  await expect(applicationLink).toBeVisible()
  expect(activeListRequests).toBe(searchRequests)
  await search.fill('없는 회사')
  await expect(page.getByText('조건에 맞는 공고가 없어요.')).toBeVisible()
  expect(activeListRequests).toBe(searchRequests)
  await search.fill('합성')
  await expect(applicationLink).toBeVisible()
  await mobileSummary.getByText(/마감/).click({force:true})
  await expect(page).toHaveURL(new RegExp(`/applications/${rowId}$`))
  await expect(page.getByRole('status').filter({hasText:'공고 상세를 불러오는 중이에요.'})).toHaveCount(1)
  await expect(page.locator('.nr-application-header .om-skeleton').first()).toBeVisible()
  await expect(page.locator('.nr-application-properties .nr-application-property')).toHaveCount(6)
  await expect(page.locator('.nr-application-title-actions .om-skeleton')).toHaveCount(3)
  await expect(page).toHaveTitle('공고 상세')
  finishDetail()
  const logoArtwork = page.getByRole('button',{name:'회사 로고 편집'}).locator('img')
  await expect(logoArtwork).toHaveJSProperty('naturalWidth',32)
  expect(logoDownloads).toBe(1)
  const overview = page.getByRole('region',{name:'개요',exact:true})
  await expect(overview.getByText('합성 지원 조건 확인',{exact:true})).toBeVisible()
  await expect(overview.locator('pre')).toBeHidden()
  await overview.getByText('Notion에서 이관한 기록',{exact:true}).click()
  await expect(overview.locator('pre')).toContainText('- [ ] 합성 체크리스트')
  await overview.getByText('Notion에서 이관한 기록',{exact:true}).click()
  const reviews = page.getByRole('region',{name:'회사 리뷰',exact:true})
  await expect(page.getByRole('region',{name:'지원 조건'})).toContainText('1년 이상')
  await expect(reviews).toBeHidden()
  await overview.getByText('회사 리뷰 보기',{exact:true}).click()
  await expect(reviews.getByRole('link',{name:'잡플래닛 리뷰 열기',exact:true}))
    .toHaveAttribute('href','https://www.jobplanet.co.kr/companies/123/reviews')
  const blind = await reviews.getByRole('link',{name:'블라인드 리뷰 찾기',exact:true}).getAttribute('href')
  expect(new URL(blind!).searchParams.get('q')).toBe('site:teamblind.com/kr/company 계정 연결 합성 공고 리뷰')
  const loadingDocuments = page.getByRole('status').filter({hasText:'연결한 제출본을 불러오는 중이에요.'})
  await expect(loadingDocuments).toHaveCount(1)
  await expect(page).toHaveTitle('계정 연결 합성 공고')
  await expect(loadingDocuments.locator('..').locator('.om-skeleton').first()).toBeVisible()
  await expect(page.getByText('연결한 제출본이 없어요.')).toBeHidden()
  finishDocuments()
  await expect(page.getByText('연결한 제출본이 없어요.')).toBeVisible()
  const breadcrumb = page.getByRole('navigation',{ name:'현재 위치' })
  await expect(breadcrumb.getByText('계정 연결 합성 공고')).toHaveAttribute('aria-current','page')
  await breadcrumb.getByRole('link',{ name:'공고',exact:true }).click()
  await expect(search).toHaveValue('합성')
  await page.getByRole('link',{ name:'계정 연결 합성 공고' }).press('Enter')
  await expect(page.getByRole('heading',{ name:'계정 연결 합성 공고' })).toBeVisible()
  await expect(logoArtwork).toHaveJSProperty('naturalWidth',32)
  expect(logoDownloads).toBe(1)
  const posting = page.getByRole('button',{name:'공고 링크 열기',exact:true})
  const originalViewport = page.viewportSize()
  await page.setViewportSize({width:1280,height:800})
  const previewLayout = page.locator('.nr-preview-layout')
  const beforePreview = await previewLayout.boundingBox()
  await expect(previewLayout).toHaveCSS('transition-property',/grid-template-columns/)
  await posting.click()
  const side = page.getByRole('complementary',{name:'미리보기'})
  const frame = side.locator('iframe')
  await expect(frame).toBeVisible()
  await expect(frame).toHaveAttribute('src',postingUrl)
  await expect(frame).toHaveAttribute('sandbox','allow-scripts')
  await expect(side.getByRole('link',{name:'새 탭에서 열기'})).toHaveAttribute('href',postingUrl)
  const left = await page.getByRole('heading',{name:'계정 연결 합성 공고',level:1,exact:true}).boundingBox()
  const right = await side.boundingBox()
  expect(right?.x ?? 0).toBeGreaterThan((left?.x ?? 0)+(left?.width ?? 0))
  await side.getByRole('button',{name:'미리보기 닫기'}).press('Escape')
  await expect(posting).toBeFocused()
  await expect.poll(() => previewLayout.boundingBox().then(box => box?.x)).toBe(beforePreview?.x)
  blockPostingEmbed = true
  await page.setViewportSize({width:390,height:740})
  await posting.click()
  const mobilePreview = page.getByRole('dialog',{name:'계정 연결 합성 공고 공고 원문'})
  await expect(mobilePreview).toBeVisible()
  const mobileBounds = await mobilePreview.boundingBox()
  expect(mobileBounds?.x).toBe(0)
  expect(mobileBounds?.y).toBe(0)
  expect(mobileBounds?.width).toBe(390)
  await expect(mobilePreview.getByRole('button',{name:'미리보기 닫기'})).toBeFocused()
  expect(mobileBounds?.height).toBe(740)
  await expect(mobilePreview.getByRole('link',{name:'새 탭에서 열기'})).toHaveAttribute('href',postingUrl)
  await mobilePreview.getByRole('button',{name:'미리보기 닫기'}).click()
  await expect(posting).toBeFocused()
  if (originalViewport) await page.setViewportSize(originalViewport)

  const submissionRegion = page.getByRole('region',{name:'제출 자료',exact:true})
  await page.getByRole('button',{name:'제출 자료로 이동'}).click()
  await expect(submissionRegion).toBeFocused()
  const managementViewport = page.viewportSize()
  await page.setViewportSize({width:390,height:740})
  await submissionRegion.getByRole('button',{name:'제출본 추가'}).click()
  await page.getByRole('dialog',{name:'제출본 추가'}).getByRole('link',{name:'보관함에서 제출본 선택'}).click()
  await expect(page).toHaveURL(new RegExp(`/documents\\?application=${rowId}$`))
  await expect(page.getByRole('region',{name:'연결할 공고'})).toContainText('계정 연결 합성 공고')
  await expect(page.getByRole('button',{name:'자료 추가',exact:true})).toHaveCount(0)
  await expect(page.getByRole('button',{name:'PDF 버전 추가',exact:true})).toHaveCount(0)
  const documentSearch = page.getByRole('searchbox',{name:'자료 검색'})
  await documentSearch.fill('포트폴리오')
  await expect(page.getByRole('article',{name:'합성 Notion 자료'})).toHaveCount(0)
  const portfolio = page.getByRole('article',{name:'합성 포트폴리오'})
  await expect(portfolio.getByText('v2 · 최신 버전')).toBeVisible()
  await expect(portfolio.getByText('v1 · 이전 제출본')).toBeHidden()
  await portfolio.getByText('이전 버전 · 1개').click()
  const older = portfolio.getByRole('listitem').filter({hasText:'v1 · 이전 제출본'})
  await older.getByRole('button',{name:'이 공고에 연결',exact:true}).click()
  await expect(older.getByText('이 공고에 연결됨')).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
  await expect(breadcrumb.getByText('제출 자료',{exact:true})).toHaveAttribute('aria-current','page')
  await expect(breadcrumb.getByRole('link',{name:'공고',exact:true})).toHaveAttribute('href',/q=/)
  const applicationCrumb = breadcrumb.getByRole('link',{name:'계정 연결 합성 공고',exact:true})
  await expect(applicationCrumb).toHaveAttribute('href',`/applications/${rowId}`)
  await applicationCrumb.click()
  await expect(page).toHaveURL(new RegExp(`/applications/${rowId}$`))
  await expect(submissionRegion).toBeFocused()
  await expect(submissionRegion.getByText('합성 포트폴리오 · v1 · 이전 제출본')).toBeVisible()
  await expect(breadcrumb.getByRole('link',{name:'공고',exact:true})).toHaveAttribute('href',/q=/)
  await submissionRegion.getByRole('button',{name:'연결 해제',exact:true}).click()
  await page.getByRole('alertdialog',{name:'제출본 연결을 해제할까요?'}).getByRole('button',{name:'연결 해제',exact:true}).click()
  await expect(submissionRegion.getByText('연결한 제출본이 없어요.')).toBeVisible()
  if (managementViewport) await page.setViewportSize(managementViewport)

  const checklist = page.getByRole('listitem').filter({hasText:'합성 체크리스트'})
  await expect(checklist.getByText('이름 수정',{exact:true})).toHaveCount(0)
  await expect(checklist.getByRole('button',{name:/삭제/})).toHaveCount(0)
  await page.getByRole('button',{name:'공고 수정',exact:true}).click()
  const removeAction = page.getByRole('button',{name:'합성 체크리스트 삭제 예약',exact:true})
  await expect(removeAction).toHaveClass(/nr-destructive/)
  await removeAction.click()
  const restoreChecklist = page.getByRole('button',{name:'되돌리기',exact:true})
  await expect(restoreChecklist).toBeFocused()
  await expect(page.getByText('삭제 예정',{exact:false})).toBeVisible()
  await restoreChecklist.click()
  await expect(removeAction).toBeFocused()
  await page.getByRole('region',{name:'공고 편집'}).getByRole('button',{name:'취소',exact:true}).click()
  await expect(checklist.getByRole('checkbox')).toBeVisible()

  const attachPdf = submissionRegion.getByRole('button',{name:'제출본 추가',exact:true})
  await attachPdf.click()
  const attachmentDialog = page.getByRole('dialog',{name:'제출본 추가'})
  const synthetic = {name:'synthetic.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.4\nsynthetic')}
  await page.getByLabel('PDF 파일',{exact:true}).setInputFiles(synthetic)
  const pdfFile = page.getByLabel('PDF 파일',{exact:true})
  await expect(page.getByText('synthetic.pdf',{exact:true})).toBeVisible()
  await page.getByRole('button',{name:'선택한 파일 제거',exact:true}).click()
  await expect(pdfFile).toBeFocused()
  await expect(pdfFile).toHaveValue('')
  await pdfFile.setInputFiles(synthetic)
  await attachmentDialog.getByRole('button',{name:'닫기',exact:true}).click()
  const discardUpload = page.getByRole('alertdialog',{name:'저장하지 않은 입력을 버리고 편집할까요?'})
  await expect(discardUpload).toBeVisible()
  await discardUpload.getByRole('button',{name:'취소',exact:true}).click()
  await expect(page.getByLabel('PDF 파일',{exact:true})).toHaveValue(/synthetic\.pdf$/)
  await page.getByRole('button',{name:'PDF 첨부',exact:true}).click()
  await expect(page.getByText('공고에 PDF를 첨부했어요.',{exact:true})).toBeVisible()
  await expect(attachPdf).toBeFocused()
  expect(attachments.at(-1)).toMatchObject({name:'synthetic',application_id:rowId,revision:1})
  const editLogo = page.getByRole('button',{ name:'회사 로고 편집' })
  await expect(logoArtwork).toBeVisible()
  const logoOverlay = editLogo.locator('.nr-company-logo-edit')
  await expect(logoOverlay).toHaveCSS('opacity','0')
  await editLogo.hover()
  await expect(logoOverlay).toHaveCSS('opacity','1')
  await editLogo.click()
  const logoDialog = page.getByRole('dialog',{ name:'회사 로고' })
  const logoSave = logoDialog.getByRole('button',{ name:'변경 저장' })
  await expect(logoSave).toBeDisabled()
  const imageFile = logoDialog.getByLabel('이미지 파일')
  await imageFile.setInputFiles({name:'invalid.txt',mimeType:'text/plain',buffer:Buffer.from('invalid')})
  await expect(imageFile).toHaveAttribute('aria-invalid','true')
  await expect(logoSave).toBeDisabled()
  await imageFile.setInputFiles({
    name:'truncated.png',mimeType:'image/png',
    buffer:Buffer.from([137,80,78,71,13,10,26,10]),
  })
  await expect(imageFile).toHaveAccessibleDescription(/이미지를 읽을 수 없어요. 다른 파일을 선택하세요./)
  await expect(logoSave).toBeDisabled()
  await imageFile.setInputFiles({
    name:'fixture.png',mimeType:'image/png',
    buffer:Buffer.from('iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAIAAAD8GO2jAAAAKklEQVR4nGPQybhDU8QwasGoBaMWjFowasGoBaMWjFowasGoBaMWDBULAFb1wEzOsupqAAAAAElFTkSuQmCC','base64'),
  })
  await expect(logoDialog.getByText('선택한 이미지 미리보기')).toBeVisible()
  await expect(logoDialog.locator('img')).toHaveJSProperty('naturalWidth',32)
  await expect(logoSave).toBeEnabled()
  await logoDialog.getByRole('button',{name:'선택한 파일 제거',exact:true}).click()
  await expect(logoSave).toBeDisabled()
  await logoDialog.getByRole('button',{ name:'취소' }).click()
  await expect(editLogo).toBeFocused()
  await editLogo.click()
  await expect(logoSave).toBeDisabled()
  await page.keyboard.press('Escape')
  await expect(editLogo).toBeFocused()
  const checklistAdd = page.getByRole('region',{name:'지원 체크리스트'}).getByRole('button',{name:'항목 추가'})
  const checklistDialog = page.getByRole('dialog',{name:'체크리스트 항목 추가'})
  const checklistField = checklistDialog.getByRole('textbox',{name:'새 체크리스트 항목'})
  await expect(checklistDialog).toBeHidden()
  await checklistAdd.press('Enter')
  await expect(checklistField).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(checklistDialog).toBeHidden()
  await expect(checklistAdd).toBeFocused()

  const desktop = page.viewportSize()
  await page.setViewportSize({width:900,height:720})
  const edit = page.getByRole('button',{name:'공고 수정',exact:true})
  const title = page.getByRole('textbox',{name:'공고명',exact:true})
  const editPanel = page.locator('.nr-application-editor')
  const quickDate = page.getByRole('button',{name:'지원일 입력',exact:true})
  await quickDate.click()
  await expect(editPanel.getByLabel('지원일',{exact:true})).toBeFocused()
  await expect(submissionRegion.getByText('제출본 추가',{exact:true})).toHaveCount(0)
  await editPanel.getByRole('button',{name:'취소',exact:true}).click()
  await expect(quickDate).toBeFocused()
  const labelsInView = await page.locator('.nr-application-properties dt').allTextContents()
  const checklistRowHeight = (await checklist.boundingBox())?.height ?? 0
  const headingInView = await page.locator('.nr-application-title').boundingBox()
  const comparison = page.getByText('연봉과 평가',{exact:true})
  await comparison.click()
  await expect(comparison.locator('xpath=ancestor::details[1]')).toHaveJSProperty('open',true)
  await edit.press('Enter')
  await expect(title).toBeFocused()
  await expect(edit).toBeHidden()
  await expect(editPanel.getByRole('textbox',{name:'공고 링크'})).toBeHidden()
  await expect(editPanel.getByRole('textbox',{name:'메모'})).toBeHidden()
  await expect(editPanel.getByRole('textbox',{name:'학력'})).toBeHidden()
  await expect(comparison.locator('xpath=ancestor::details[1]')).toHaveJSProperty('open',true)
  expect(await page.locator('.nr-application-properties dt').allTextContents()).toEqual(labelsInView)
  expect((await page.locator('.nr-application-title').boundingBox())?.x).toBeCloseTo(headingInView?.x ?? 0,0)
  const firstDown = page.getByRole('button',{name:'합성 체크리스트 아래로 이동',exact:true})
  await firstDown.press('Enter')
  await expect(firstDown).toBeFocused()
  await expect(firstDown).toHaveAttribute('aria-disabled','true')
  await title.fill('취소할 합성 공고명')
  await expect(page).toHaveTitle('계정 연결 합성 공고')
  await editPanel.getByRole('button',{name:'취소',exact:true}).click()
  await expect(edit).toBeFocused()
  await expect(title).toBeHidden()
  await edit.click()
  await expect(title).toHaveValue('')
  await title.fill('수정한 합성 공고명')
  const checklistInput = page.getByRole('textbox',{name:'합성 체크리스트 이름',exact:true})
  const checklistEditRow = page.locator('.nr-checklist-row').filter({has:checklistInput})
  expect((await checklistEditRow.boundingBox())?.height).toBeCloseTo(checklistRowHeight,0)
  const labelWidth=(await checklistInput.boundingBox())?.width ?? 0
  expect(labelWidth).toBeLessThan(((await checklistEditRow.boundingBox())?.width ?? 0)/2)
  await expect(firstDown).toHaveAttribute('aria-disabled','false')
  await checklistInput.dispatchEvent('compositionstart',{data:''})
  await checklistInput.fill('ㅅ')
  await expect(checklistInput).toHaveValue('ㅅ')
  await expect(firstDown).toBeVisible()
  await checklistInput.fill('수정한 합성 체크리스트')
  await checklistInput.dispatchEvent('compositionend',{data:'수정한 합성 체크리스트'})
  const renamedDown = page.getByRole('button',{name:'수정한 합성 체크리스트 아래로 이동',exact:true})
  await renamedDown.click()
  await expect(renamedDown).toBeFocused()
  expect((await checklistInput.boundingBox())?.width ?? 0).toBeGreaterThan(labelWidth)
  await editPanel.getByRole('button',{name:'지원일 수정',exact:true}).click()
  const dateInput=editPanel.getByLabel('지원일',{exact:true})
  await expect(dateInput).toBeFocused()
  await dateInput.fill('2026-12-14')
  await expect(dateInput).toHaveValue('2026-12-14')
  await editPanel.getByRole('button',{name:'공고 링크 수정',exact:true}).click()
  const postingLink = editPanel.getByRole('textbox',{name:'공고 링크',exact:true})
  await expect(postingLink).toBeFocused()
  await expect(title).toBeHidden()
  await expect(editPanel.getByText('수정한 합성 공고명',{exact:true})).toBeVisible()
  await editPanel.getByRole('button',{name:'공고명 수정',exact:true}).click()
  await expect(title).toHaveValue('수정한 합성 공고명')
  await expect(postingLink).toBeHidden()
  await editPanel.getByText('회사 리뷰와 평점',{exact:true}).click()
  const reviewLink = editPanel.getByRole('textbox',{name:'잡플래닛 리뷰 링크'})
  await expect(reviewLink).toHaveValue('https://www.jobplanet.co.kr/companies/123/reviews')
  await reviewLink.fill('https://www.jobplanet.co.kr/companies/456/reviews')
  await editPanel.getByRole('textbox',{name:'잡플래닛 평점 (5점)',exact:true}).fill('4.2')
  await editPanel.getByRole('button',{name:'변경 저장',exact:true}).click()
  await expect(edit).toBeFocused()
  await expect(editPanel).toBeHidden()
  await expect(page.getByRole('status',{name:''}).filter({hasText:'공고 정보를 저장했어요.'})).toBeVisible()
  await expect(page.getByText('수정한 합성 공고명',{exact:true})).toBeVisible()
  await expect(page.getByText('2026-12-14',{exact:true})).toBeVisible()
  await overview.getByText('회사 리뷰 보기',{exact:true}).click()
  await expect(reviews.getByText('평점 4.2 / 5 · 직접 기록',{exact:true})).toBeVisible()
  const detailOrder = await page.getByRole('region',{name:'전형과 면접'}).evaluate(stage => {
    const materials = document.getElementById('application-submission')
    const intro = document.querySelector('[aria-label="개요"]')
    return Boolean(materials && intro && (stage.compareDocumentPosition(materials) & 4) && (materials.compareDocumentPosition(intro) & 4))
  })
  expect(detailOrder).toBe(true)
  await expect(page.getByRole('checkbox',{name:'수정한 합성 체크리스트',exact:true})).toBeVisible()
  await expect(page.locator('.nr-checklist-row').first().getByRole('checkbox',{name:'두 번째 준비 항목',exact:true})).toBeChecked()
  await expect(page.getByRole('button',{name:/아래로 이동$/})).toHaveCount(0)
  await expect(page.getByRole('heading',{name:'전형과 면접'})).toBeVisible()
  await expect(page.getByRole('button',{name:'전형 추가',exact:true})).toBeVisible()
  await expect(page).toHaveTitle('계정 연결 합성 공고 · 수정한 합성 공고명')
  await edit.click()
  await expect(title).toHaveValue('수정한 합성 공고명')
  await expect(comparison.locator('xpath=ancestor::details[1]')).toHaveJSProperty('open',true)
  await editPanel.getByRole('button',{name:'학력 수정',exact:true}).click()
  await expect(editPanel.getByRole('textbox',{name:'학력'})).toBeFocused()
  await expect(title).toBeHidden()
  await editPanel.getByRole('button',{name:'회사명 수정',exact:true}).click()

  await page.setViewportSize({width:320,height:720})
  await expect(page.getByRole('textbox',{name:'회사명'})).toBeVisible()
  await expect(editPanel).toBeVisible()
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
  const save = editPanel.getByRole('button',{name:'변경 저장',exact:true})
  await page.getByRole('textbox',{name:'수정한 합성 체크리스트 이름',exact:true}).scrollIntoViewIfNeeded()
  await expect(save).toBeInViewport({ratio:1})
  await expect(editPanel.getByRole('button',{name:'취소',exact:true})).toBeInViewport({ratio:1})
  await save.hover()
  await expect(save).toHaveCSS('animation-name','none')
  if (desktop) await page.setViewportSize(desktop)

  const company = page.getByRole('textbox',{name:'회사명'})
  await company.fill('변경 중인 합성 공고')
  await save.click()
  await expect(page.getByRole('button',{name:'저장 중…',exact:true})).toBeDisabled()
  await page.getByRole('link',{name:'설정',exact:true}).click()
  const savingDialog = page.getByRole('alertdialog',{name:'저장 작업이 진행 중이에요'})
  await expect(savingDialog).toBeVisible()
  await expect(savingDialog.getByRole('button',{name:'나가기'})).toHaveCount(0)
  await savingDialog.getByRole('button',{name:'확인'}).click()
  finishSave()
  await expect(page.getByRole('alert')).toContainText('다른 기기에서 먼저 변경했어요.')
  await expect(company).toHaveValue('변경 중인 합성 공고')
  await page.getByRole('link',{name:'설정',exact:true}).click()
  const unsaved = page.getByRole('alertdialog',{name:'이 페이지에서 나갈까요?'})
  await unsaved.getByRole('button',{name:'취소'}).click()
  await expect(company).toHaveValue('변경 중인 합성 공고')
  await company.fill('계정 연결 합성 공고')

  await breadcrumb.getByRole('link',{name:'공고',exact:true}).click()
  await expect(search).toHaveValue('합성')
  await page.getByRole('button',{ name:'필터 초기화' }).click()
  await expect(search).toHaveValue('')

  await page.getByRole('link', { name: '설정' }).click()
  await page.getByRole('button', { name: 'GitHub 연결' }).click()
  await expect(page.getByRole('status').filter({hasText:'같은 Next Role 계정에 GitHub를 연결했어요.'})).toBeVisible()
  await expect(page).toHaveURL(/\/settings$/)
  await expect(page).toHaveTitle('설정')
  if (enabled) {
    const disconnectAi = page.getByRole('button',{name:'연결 해제',exact:true})
    await disconnectAi.click()
    const aiConfirm = page.getByRole('alertdialog',{name:'외부 AI 연결을 해제할까요?'})
    await expect(aiConfirm).toBeVisible()
    await aiConfirm.getByRole('button',{name:'취소',exact:true}).click()
    expect(aiDisconnects).toBe(0)
    await disconnectAi.click()
    await aiConfirm.getByRole('button',{name:'연결 해제',exact:true}).click()
    await expect(page.getByText('ChatGPT 플러그인에서 Next Role 연결을 시작하세요.')).toBeVisible()
    expect(aiDisconnects).toBe(1)
    await page.evaluate(() => {
      const key = 'sb-next-role-auth-auth-token'
      const saved = JSON.parse(localStorage.getItem(key) ?? 'null')
      if (!saved) throw new Error('No persisted session')
      localStorage.setItem(key,JSON.stringify({...saved,expires_at:1}))
    })
    await page.reload()
    await expect(page.getByRole('heading',{name:'설정',exact:true})).toBeVisible()
    await expect.poll(() => sessionRefreshes).toBeGreaterThan(0)
    await expect(page.getByRole('button',{name:'Google로 계속하기'})).toHaveCount(0)
  }
  await page.getByRole('button', { name: '로그아웃' }).click()
  const logout = page.getByRole('alertdialog',{ name:'로그아웃할까요?' })
  const cancelLogout = logout.getByRole('button',{name:'취소',exact:true})
  await expect(cancelLogout).toHaveClass(/om-button--secondary/)
  await logout.evaluate(panel => {
    const title = panel.querySelector('h2')
    if (!title) throw new Error('Missing logout dialog title')
    const root = panel.ownerDocument.documentElement
    root.dataset.logoutClosingTitle = title.textContent ?? ''
    new MutationObserver(() => {
      root.dataset.logoutClosingTitle = title.textContent ?? ''
    }).observe(title,{characterData:true,childList:true,subtree:true})
  })
  await cancelLogout.click()
  await expect(logout).toBeHidden()
  await expect(page.getByRole('button',{name:'로그아웃'})).toBeFocused()
  await expect(page.locator('html')).toHaveAttribute('data-logout-closing-title','로그아웃할까요?')
  await expect(page).toHaveURL(/\/settings$/)
  await page.getByRole('button', { name: '로그아웃' }).click()
  await logout.getByRole('button',{ name:'로그아웃' }).click()
  await expect(page.getByRole('button', { name: 'Google로 계속하기' })).toBeVisible()
  if (enabled) {
    await page.getByRole('button', { name: 'GitHub로 계속하기' }).click()
    await expect(page.getByRole('link', { name: '계정 연결 합성 공고' })).toBeVisible()
    await page.getByRole('link',{ name:'홈',exact:true }).click()
    await expect(page).toHaveTitle('일정')
    await expect(page.getByRole('table')).toBeVisible()
    await expect(page.getByRole('group',{ name:'캘린더 보기' })).toHaveCount(0)
    await expect(page.getByRole('button',{ name:'일간 보기',exact:true })).toHaveCount(0)
    await expect(page.getByRole('button',{ name:'오늘로',exact:true })).toHaveCount(0)
    await expect(page.getByRole('button',{ name:/일정 1건/ })).toHaveAttribute('aria-current','date')
    const selectedDate = page.getByRole('button',{name:/일정 1건/})
    await expect(selectedDate).toHaveAttribute('aria-pressed','true')
    await expect(selectedDate.locator('time')).toHaveCSS('text-decoration-line','none')
    await expect(selectedDate.locator('time .om-schedule-date-dot')).toBeHidden()
    await expect(selectedDate.locator('.om-schedule-date-number')).toHaveCSS('font-weight','650')
    await expect(selectedDate.locator('.om-schedule-date-number')).toHaveCSS('font-size','15px')
    await expect(page.locator('html')).toHaveCSS('scrollbar-gutter','stable')
    const geometry = () => page.locator('.nr-calendar').evaluate((calendar) => {
      const rect = (selector: string) => {
        const bounds = calendar.querySelector(selector)?.getBoundingClientRect()
        return bounds ? [bounds.x,bounds.width,bounds.height].map(Math.round) : null
      }
      return {
        toolbar:rect('.om-schedule-toolbar'), previous:rect('.om-schedule-period > button:first-child'),
        next:rect('.om-schedule-period > button:last-child'), month:rect('.om-schedule-month-layout'),
        agenda:rect('.om-schedule-month-agenda'),
      }
    })
    const todayGeometry = await geometry()
    await page.locator('.om-schedule-month td:not([data-adjacent]) button[aria-pressed="false"]').first().click()
    expect(await geometry()).toEqual(todayGeometry)
    await page.getByRole('button',{ name:'다음 달',exact:true }).click()
    await expect(page.getByRole('button',{ name:'오늘로',exact:true })).toBeVisible()
    expect(await geometry()).toEqual(todayGeometry)
    await page.getByRole('button',{ name:'오늘로',exact:true }).click()
    await expect(page.getByRole('button',{ name:/일정 1건/ })).toBeFocused()
    await expect(page.getByRole('link',{ name:/달력 합성 회사/ })).toHaveAttribute('href',`/applications/${rowId}`)
    await page.getByRole('link',{ name:'제출 자료',exact:true }).click()
    await expect(page).toHaveTitle('제출 자료')
    await expect(page.getByText('합성 Notion 자료',{exact:true})).toHaveCount(0)
    await expect(page.getByText('Notion 원문 가져오기',{exact:true})).toHaveCount(0)
    await page.getByRole('link',{name:'템플릿 관리',exact:true}).click()
    await expect(page).toHaveTitle('템플릿')
    const templateBreadcrumb = page.getByRole('navigation',{name:'현재 위치'})
    await expect(templateBreadcrumb.getByText('템플릿',{exact:true})).toHaveAttribute('aria-current','page')
    await expect(templateBreadcrumb.getByRole('link',{name:'제출 자료',exact:true})).toHaveAttribute('href','/documents')
    const template = page.getByRole('article',{name:'합성 Notion 자료'})
    await template.getByText('내용 보기',{exact:true}).click()
    await expect(template.getByText('☐ 항목 확인',{exact:true})).toBeVisible()
    await template.getByRole('button',{name:'수정',exact:true}).click()
    await template.getByLabel('이름',{exact:true}).fill('합성 템플릿 수정')
    const templateBody = template.getByLabel('내용',{exact:true})
    await templateBody.fill('새로운 합성 내용')
    await page.getByRole('tab',{name:'보관함',exact:true}).click()
    const guard = page.getByRole('alertdialog',{name:'저장하지 않은 입력을 버리고 편집할까요?'})
    await expect(guard).toBeVisible()
    await guard.getByRole('button',{name:'취소',exact:true}).click()
    await expect(templateBody).toHaveValue('새로운 합성 내용')
    await template.getByRole('button',{name:'변경 저장',exact:true}).click()
    await expect(page.getByRole('article',{name:'합성 템플릿 수정'})).toBeVisible()
    await page.getByRole('link',{name:'새 템플릿',exact:true}).click()
    await expect(page).toHaveURL(/\/templates\/new$/)
    await expect(page).toHaveTitle('새 템플릿')
    await expect(page.getByRole('tablist',{name:'템플릿 범위'})).toHaveCount(0)
    const newTemplateName = page.getByLabel('이름',{exact:true})
    await expect(newTemplateName).toBeFocused()
    await newTemplateName.fill('합성 새 템플릿')
    await page.getByLabel('내용',{exact:true}).fill('합성 작성 내용')
    await page.getByRole('button',{name:'취소',exact:true}).click()
    const leaveTemplate = page.getByRole('alertdialog',{name:'이 페이지에서 나갈까요?'})
    await expect(leaveTemplate).toBeVisible()
    await leaveTemplate.getByRole('button',{name:'취소',exact:true}).click()
    await expect(newTemplateName).toHaveValue('합성 새 템플릿')
    await page.getByRole('button',{name:'템플릿 만들기',exact:true}).click()
    await expect(page).toHaveURL(/\/templates$/)
    await expect(page.getByRole('article',{name:'합성 새 템플릿'})).toBeVisible()
    await expect(page.locator('.om-toast-region').getByText('템플릿을 만들었어요.',{exact:true})).toBeVisible()
    await page.getByRole('main').getByRole('link',{name:'제출 자료',exact:true}).click()
    await expect(page).toHaveTitle('제출 자료')
    const figmaGroup = page.getByRole('article',{name:'합성 포트폴리오'})
    await figmaGroup.getByText(/이전 버전/).click()
    const pdfVersion = figmaGroup.getByRole('listitem').filter({hasText:'합성 PDF'})
    await pdfVersion.getByRole('button',{name:'PDF 미리보기'}).click()
    const pdfPreview = page.getByRole('dialog',{name:'synthetic.pdf'})
    await expect(pdfPreview.locator('iframe')).toHaveAttribute('src',/^blob:/)
    await pdfPreview.getByRole('button',{name:'미리보기 닫기'}).click()
    await figmaGroup.getByText('Figma·외부 링크 추가',{exact:true}).click()
    const versionDialog = page.getByRole('dialog',{name:'Figma·외부 링크 추가'})
    await versionDialog.getByLabel('Figma 또는 외부 링크').fill(figmaUrl)
    await versionDialog.getByLabel('버전 메모',{exact:true}).fill('피그마 원본')
    await versionDialog.getByRole('button',{name:'버전 등록',exact:true}).click()
    await figmaGroup.getByRole('button',{name:'Figma 원본 열기',exact:true}).click()
    const figmaPreview = page.getByRole('dialog',{name:'Figma 원본',exact:true})
    await expect(figmaPreview.locator('iframe')).toBeVisible()
    await expect(figmaPreview.locator('iframe')).toHaveAttribute('src',/^https:\/\/embed\.figma\.com\/design\/FigmaSynthetic123\?/)
    await expect(figmaPreview.locator('iframe')).toHaveAttribute('src',/node-id=24-6/)
    await expect(figmaPreview.getByRole('link',{name:'Figma에서 열기'})).toHaveAttribute('href',figmaUrl)
    await figmaPreview.getByRole('button',{name:'미리보기 닫기'}).click()
    await page.getByText('자료 추가',{exact:true}).click()
    await page.getByRole('tab',{name:'Figma·외부 링크',exact:true}).click()
    const registerLink = page.getByRole('tabpanel',{name:'Figma·외부 링크'})
    await registerLink.getByLabel('Figma 또는 외부 링크').fill('https://example.test/sample')
    await registerLink.getByLabel('자료 이름',{exact:true}).fill('합성 신규 링크')
    const documentKind = registerLink.getByRole('combobox',{name:'자료 종류',exact:true})
    await documentKind.press('ArrowDown')
    await page.getByRole('option',{name:'포트폴리오',exact:true}).click()
    await expect(documentKind).toContainText('포트폴리오')
    await registerLink.getByRole('button',{name:'링크 등록',exact:true}).click()
    await expect(page.locator('.om-toast-region').getByText('자료를 등록했어요.',{exact:true})).toBeVisible()
    const layoutBounds = () => page.locator('main .nr-page-heading').evaluate(header => {
      const {left,right,top} = header.getBoundingClientRect()
      const mainTop = header.closest('main')!.getBoundingClientRect().top
      return [left,right,top-mainTop]
    })
    const documentHeading = await layoutBounds()
    await page.getByRole('link',{name:'통계'}).click()
    await expect(page).toHaveTitle('통계')
    expect(await layoutBounds()).toEqual(documentHeading)
    await expect(page.getByRole('link',{name:'통계'})).toHaveAttribute('aria-current','page')
    const period = page.getByRole('combobox',{name:'지원 기간',exact:true})
    await expect(period).toHaveText('전체 기간')
    await expect(page.getByRole('group',{name:'지원 시작일',exact:true})).toHaveCount(0)
    await expect(page.getByRole('status').filter({hasText:'통계를 불러오는 중이에요.'})).toHaveCount(1)
    await expect(page.locator('.nr-insights-overview .om-skeleton').first()).toBeVisible()
    finishInsights()
    await expect(page.getByText('합격 2건 / 결과 확정 5건',{exact:true})).toBeVisible()
    const paperStage = page.getByRole('listitem').filter({has:page.getByRole('heading',{name:'서류',exact:true})})
    await expect(paperStage.getByText(/통과 0건 \/ 결과 확정/)).toBeVisible()
    const secondInterview = page.getByRole('listitem').filter({has:page.getByRole('heading',{name:'2차 면접',exact:true})})
    await expect(secondInterview.getByText('집계할 결과 없음')).toBeVisible()
    await expect(page.getByRole('heading',{name:'최종 면접',exact:true})).toHaveCount(0)
    await period.click()
    await page.getByRole('option',{name:'최근 30일',exact:true}).click()
    await expect(period).toHaveText('최근 30일')
    const recentStart = new Date(Date.parse(calendarDate) - 29 * 86_400_000).toISOString().slice(0,10)
    await expect.poll(() => insightRequests.at(-1)).toMatchObject({from_date:recentStart,to_date:calendarDate})
    const requestCountBeforeReturningToAll = insightRequests.length
    await period.press('ArrowDown')
    await page.getByRole('option',{name:'전체 기간',exact:true}).click()
    await expect(period).toHaveText('전체 기간')
    await expect(page.getByText('합격 2건 / 결과 확정 5건',{exact:true})).toBeVisible()
    expect(insightRequests).toHaveLength(requestCountBeforeReturningToAll)
    const insightViewport = page.viewportSize()
    await page.setViewportSize({width:320,height:720})
    await period.click()
    const options = page.getByRole('option')
    await expect(options).toHaveCount(4)
    const optionSizes = await options.evaluateAll(elements => elements.map(element => ({
      height:Math.round(element.getBoundingClientRect().height),
      fits:element.scrollWidth <= element.clientWidth,
    })))
    expect(new Set(optionSizes.map(option => option.height)).size).toBe(1)
    expect(optionSizes.every(option => option.fits)).toBe(true)
    await page.getByRole('option',{name:'직접 설정',exact:true}).click()
    const dialog = page.getByRole('dialog',{name:'지원 기간 설정',exact:true})
    const startDate = dialog.getByRole('group',{name:'지원 시작일',exact:true})
    const endDate = dialog.getByRole('group',{name:'지원 종료일',exact:true})
    const submit = dialog.getByRole('button',{name:'적용',exact:true})
    const initialRequests = insightRequests.length
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
    expect(await dialog.evaluate((el) => el.scrollWidth)).toBeLessThanOrEqual(await dialog.evaluate((el) => el.clientWidth))
    await expect(startDate.getByRole('combobox')).toHaveCount(3)
    await expect(endDate.getByRole('combobox')).toHaveCount(3)
    await startDate.getByRole('combobox',{name:'년',exact:true}).selectOption('2026')
    await startDate.getByRole('combobox',{name:'월',exact:true}).selectOption('11')
    await startDate.getByRole('combobox',{name:'일',exact:true}).selectOption('24')
    await endDate.getByRole('combobox',{name:'년',exact:true}).selectOption('2025')
    await expect(dialog.getByText('지원 시작일이 종료일보다 늦어요.',{exact:true})).toBeVisible()
    await expect(startDate.getByRole('combobox',{name:'년',exact:true})).toHaveAttribute('aria-invalid','true')
    await expect(endDate.getByRole('combobox',{name:'년',exact:true})).toHaveAttribute('aria-invalid','true')
    await expect(submit).toBeDisabled()
    expect(insightRequests).toHaveLength(initialRequests)
    await endDate.getByRole('combobox',{name:'년',exact:true}).selectOption('2027')
    await expect(submit).toBeEnabled()
    await submit.click()
    await expect.poll(() => insightRequests.at(-1)).toMatchObject({from_date:'2026-11-24',to_date:expect.stringMatching(/^2027-/)})
    await expect(dialog).toBeHidden()
    await expect(period).toBeFocused()
    await expect(period).toHaveText('지정한 기간')
    await period.click()
    await page.getByRole('option',{name:'직접 설정',exact:true}).click()
    await expect(startDate.getByRole('combobox',{name:'년',exact:true})).toHaveValue('2026')
    await startDate.getByRole('combobox',{name:'일',exact:true}).selectOption('25')
    await page.keyboard.press('Escape')
    await expect(dialog).toBeHidden()
    await expect(period).toBeFocused()
    await period.click()
    await page.getByRole('option',{name:'직접 설정',exact:true}).click()
    await expect(startDate.getByRole('combobox',{name:'일',exact:true})).toHaveValue('24')
    await dialog.getByRole('button',{name:'취소',exact:true}).click()
    await period.click()
    await page.getByRole('option',{name:'전체 기간',exact:true}).click()
    await expect(period).toHaveText('전체 기간')
    if (insightViewport) await page.setViewportSize(insightViewport)

    await page.clock.install({time:new Date('2026-12-31T14:59:58Z')})
    await page.getByRole('link',{name:'홈',exact:true}).click()
    const todayCell = page.locator('.om-schedule button[aria-current="date"]')
    await expect(todayCell.locator('time')).toHaveAttribute('datetime','2026-12-31')
    await page.clock.fastForward(3_000)
    await expect(todayCell.locator('time')).toHaveAttribute('datetime','2027-01-01')
    await expect(todayCell).toHaveAttribute('aria-pressed','true')
    const monthTitle = page.getByRole('button',{name:'2027년 1월',exact:true})
    await monthTitle.press('Enter')
    const yearPicker = page.getByRole('dialog',{name:'연도 선택',exact:true})
    await expect(yearPicker.getByRole('button',{name:'2027년',exact:true})).toBeFocused()
    await yearPicker.getByRole('button',{name:'다음 연도 범위',exact:true}).click()
    await yearPicker.getByRole('button',{name:'2028년',exact:true}).click()
    const monthPicker = page.getByRole('dialog',{name:'2028년 월 선택',exact:true})
    await expect(monthPicker.getByRole('group',{name:'월',exact:true}).getByRole('button')).toHaveCount(12)
    await monthPicker.getByRole('button',{name:'2028년',exact:true}).click()
    await expect(yearPicker.getByRole('button',{name:'2028년',exact:true})).toBeFocused()
    await yearPicker.getByRole('button',{name:'2028년',exact:true}).press('Enter')
    await monthPicker.getByRole('button',{name:'3월',exact:true}).click()
    const newMonth = page.getByRole('button',{name:'2028년 3월',exact:true})
    await expect(newMonth).toBeFocused()
    await newMonth.click()
    await yearPicker.getByRole('button',{name:'2028년',exact:true}).press('Escape')
    await expect(newMonth).toBeFocused()
    await page.getByRole('button',{name:'오늘로',exact:true}).click()
    const pinnedDay = page.locator('.om-schedule button').filter({has:page.locator('time[datetime="2027-01-03"]')})
    await pinnedDay.click()
    await page.clock.setSystemTime(new Date('2027-01-01T15:01:00Z'))
    await page.evaluate(() => window.dispatchEvent(new Event('pageshow')))
    await expect(todayCell.locator('time')).toHaveAttribute('datetime','2027-01-02')
    await expect(pinnedDay).toHaveAttribute('aria-pressed','true')

    await page.getByRole('link',{name:'통계',exact:true}).click()
    await period.click()
    await page.getByRole('option',{name:'최근 30일',exact:true}).click()
    await expect.poll(() => insightRequests.at(-1)).toMatchObject({from_date:'2026-12-04',to_date:'2027-01-02'})
    await page.clock.setSystemTime(new Date('2027-01-02T15:01:00Z'))
    await page.evaluate(() => window.dispatchEvent(new Event('focus')))
    await expect.poll(() => insightRequests.at(-1)).toMatchObject({from_date:'2026-12-05',to_date:'2027-01-03'})
  }
  expect(started).toEqual(enabled ? ['google', 'github'] : ['google'])
})

test('reviews AI-prepared applications and writes only the selected records', async ({ page, baseURL }) => {
  const ownerId = '7eaf436a-0ce4-43f0-be37-8c2655d542d0'
  const source = 'a30e34ea-89f6-43e3-9e2d-36aba18f2fd4'
  const duplicate = 'edee6e84-a2a1-4dec-83ba-9bf41634422a'
  const created = 'db42ddff-684d-4248-8845-19b2de02a905'
  const existing = '80404dc5-5676-4ff5-ac13-2419944a1a04'
  const user = {id:ownerId,aud:'authenticated',app_metadata:{},user_metadata:{},created_at:'2026-12-10T00:00:00Z'}
  const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url')
  const token = `${encode({alg:'HS256',typ:'JWT'})}.${encode({sub:ownerId,exp:Math.floor(Date.now()/1000)+3600})}.synthetic`
  const cors = {'access-control-allow-origin':'*','access-control-allow-headers':'*'}
  const digest = 'a'.repeat(64)
  const entries = [
    {source_id:source,fields:{company_name:'합성 신규 공고',title:'개발자'}},
    {source_id:duplicate,fields:{company_name:'합성 기존 공고',posting_url:'https://example.test/duplicate'}},
  ]
  let writes = 0
  await page.route('https://next-role-auth.invalid/**',async (route) => {
    const request = route.request()
    if (request.method()==='OPTIONS') return route.fulfill({status:204,headers:cors})
    switch (new URL(request.url()).pathname) {
      case '/auth/v1/authorize':
        return route.fulfill({contentType:'text/html',body:`<script>location.replace(${JSON.stringify(`${baseURL}/auth/callback?code=google-import`)})</script>`})
      case '/auth/v1/token':
        return route.fulfill({headers:cors,json:{access_token:token,refresh_token:'synthetic-token',expires_in:3600,token_type:'bearer',user}})
      case '/auth/v1/user':
        return route.fulfill({headers:cors,json:user})
      case '/rest/v1/rpc/application_access':
        return route.fulfill({headers:cors,json:true})
      case '/rest/v1/rpc/workspace_list':
        return route.fulfill({headers:cors,json:[]})
      case '/rest/v1/rpc/workspace_application_import': {
        const body = request.postDataJSON()
        expect(body.entries).toEqual(entries)
        if (body.selected_ids) {
          writes += 1
          expect(body).toMatchObject({selected_ids:[source],expected_preview:digest})
          return route.fulfill({headers:cors,json:{applied:[{source_id:source,application_id:created,status:'create'}]}})
        }
        const base = {checklist_count:0,stage_count:0,has_outcome:false,submission_evidence:null,changes:[]}
        return route.fulfill({headers:cors,json:{preview:digest,rows:[
          {...base,source_id:source,application_id:null,company_name:'합성 신규 공고',status:'create',reason:null},
          {...base,source_id:duplicate,application_id:existing,company_name:'합성 기존 공고',status:'duplicate',reason:'same_fields'},
        ]}})
      }
      default:
        return route.fulfill({status:404,headers:cors,json:{message:'Unhandled synthetic endpoint'}})
    }
  })
  await page.goto('/applications')
  await page.getByRole('button',{name:'Google로 계속하기'}).click()
  await page.getByRole('link',{name:'공고',exact:true}).click()
  await page.getByRole('link',{name:'일괄 가져오기',exact:true}).click()
  await page.getByLabel('공고 JSON').fill('{')
  await page.getByRole('button',{name:'가져올 내용 검토',exact:true}).click()
  await expect(page.getByRole('alert')).toHaveText('JSON 형식을 확인해 주세요.')
  await page.getByLabel('JSON 파일 열기').setInputFiles({
    name:'synthetic-import.json',mimeType:'application/json',
    buffer:Buffer.from(JSON.stringify({version:1,applications:entries})),
  })
  await page.getByRole('button',{name:'가져올 내용 검토',exact:true}).click()
  await expect(page.getByRole('heading',{name:'검토 결과',exact:true})).toBeFocused()
  await expect(page.getByText('기존 공고와 내용이 같아요.')).toBeVisible()
  const apply = page.getByRole('button',{name:'선택한 공고 반영',exact:true})
  await expect(apply).toBeDisabled()
  expect(writes).toBe(0)
  await page.getByRole('button',{name:'신규만 모두 선택',exact:true}).click()
  const review = page.getByRole('region',{name:'검토 결과'})
  await expect(review.getByRole('checkbox')).toHaveCount(1)
  await expect(review.getByRole('checkbox',{name:/합성 신규 공고/})).toBeChecked()
  await apply.click()
  await expect(page.getByRole('heading',{name:'1건을 반영했어요.'})).toBeFocused()
  await expect(page.getByRole('link',{name:'합성 신규 공고 · 신규 추가'})).toHaveAttribute('href',`/applications/${created}`)
  expect(writes).toBe(1)
})
