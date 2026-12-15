import { expect, test } from '@playwright/test'

test('switches and disconnects the calendar account without changing the workspace login', async ({ page, baseURL }) => {
  const ownerId = '9c5fa8ac-fb98-48f7-b214-056d2a969aaf'
  const user = { id: ownerId, aud: 'authenticated', app_metadata: {}, user_metadata: {}, identities: [] }
  const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url')
  const token = `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({ sub: ownerId, exp: Math.floor(Date.now() / 1000) + 3600 })}.synthetic`
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }
  let email: string | null = null
  let synched = false
  let loginCount = 0
  let automaticRequests = 0
  let scheduleRequests = 0
  let finishSchedule!: () => void
  const delaySchedule = new Promise<void>(resolve => { finishSchedule = resolve })
  const eventDate = new Date(Date.now() + 9 * 3_600_000).toISOString().slice(0,10)
  await page.route('https://next-role-auth.invalid/**', async route => {
    const request = route.request()
    const path = new URL(request.url()).pathname
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors })
    if (path === '/auth/v1/authorize') {
      loginCount += 1
      return route.fulfill({ status: 303, headers: { location: baseURL + '/auth/callback?code=synthetic' } })
    }
    if (path === '/auth/v1/token') return route.fulfill({
      headers: cors, json: { access_token: token, refresh_token: 'synthetic', expires_in: 3600, token_type: 'bearer', user },
    })
    if (path === '/auth/v1/user') return route.fulfill({ headers: cors, json: user })
    if (path.endsWith('/application_access')) return route.fulfill({ headers: cors, json: true })
    if (path.endsWith('/workspace_schedule')) {
      scheduleRequests++
      const refreshed = scheduleRequests > 1
      if (refreshed) await delaySchedule
      return route.fulfill({ headers:cors, json:{ upcoming:[], events:[{
        event_id:ownerId, application_id:ownerId, company_name:refreshed ? '갱신된 합성 일정' : '캐시할 합성 일정',
        title:null, kind:'deadline', label:null, event_on:eventDate, starts_at:null, ends_at:null,
      }] } })
    }
    if (path.endsWith('/workspace_list')) return route.fulfill({ headers: cors, json: [] })
    return route.fulfill({ status: 404, headers: cors, json: {} })
  })
  await page.route('**/api/google-calendar**', async route => {
    if (route.request().method() === 'GET') {
      email = email ? 'second@example.com' : 'first@example.com'
      synched = false
      return route.fulfill({ status: 303, headers: { location: baseURL + '/settings?calendar=connected' } })
    }
    expect(route.request().headers().authorization).toBe('Bearer ' + token)
    const { action } = route.request().postDataJSON()
    if (action === 'connect') return route.fulfill({ json: { url: baseURL + '/api/google-calendar?launch=synthetic' } })
    if (action === 'auto-sync') automaticRequests += 1
    if (action === 'sync') synched = Boolean(email)
    if (action === 'disconnect') email = null
    return route.fulfill({ json: { connection: email
      ? { email, syncedAt: synched ? '2026-12-14T02:00:00Z' : null, syncFailed: false, cleanupFailed: false }
      : null } })
  })

  await page.goto('/')
  await page.getByRole('button', { name: 'Google로 계속하기' }).click()
  const home = page.getByRole('link',{name:'홈',exact:true})
  const settings = page.getByRole('link',{name:'설정',exact:true})
  await home.click()
  const cachedEvent = page.getByRole('link',{name:/캐시할 합성 일정/})
  await expect(cachedEvent).toBeVisible()
  await settings.click()
  await home.click()
  await expect(cachedEvent).toBeVisible()
  expect(scheduleRequests).toBe(1)
  await expect.poll(() => automaticRequests).toBe(1)
  await page.reload()
  await expect.poll(() => scheduleRequests).toBe(2)
  await expect(cachedEvent).toBeVisible()
  await expect(page.getByText('선택한 날짜의 일정을 불러오는 중이에요.')).toHaveCount(0)
  finishSchedule()
  await expect(page.getByRole('link',{name:/갱신된 합성 일정/})).toBeVisible()
  await settings.click()
  const connect = page.getByRole('button', { name: 'Google 캘린더 연결', exact: true })
  await expect(connect).toBeVisible()
  await expect.poll(() => automaticRequests).toBe(2)
  await page.evaluate(() => {
    window.dispatchEvent(new Event('focus'))
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await expect(connect).toBeVisible()
  await expect(page.locator('img[src="/brand/google-calendar.png"]')).toHaveJSProperty('naturalWidth',64)
  await connect.click()
  await expect(page.getByText('first@example.com')).toBeVisible()
  await page.getByText('아이폰 기본 캘린더에 표시하기').click()
  await expect(page.getByText(/캘린더 계정에서 위와 같은/)).toBeVisible()

  const change = page.getByRole('button', { name: '캘린더 계정 변경' })
  await change.focus()
  await page.keyboard.press('Enter')
  await expect(page.getByRole('alertdialog')).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(change).toBeFocused()
  await expect(page.getByText('first@example.com')).toBeVisible()
  await change.click()
  await page.getByRole('button', { name: 'Google 계정 선택' }).click()
  await expect(page.getByText('second@example.com')).toBeVisible()

  await page.getByRole('button', { name: '지금 동기화' }).click()
  await expect(page.getByText(/최근 동기화/)).toBeVisible()
  await page.getByRole('button', { name: '연결 해제', exact: true }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: '연결 해제', exact: true }).click()
  await expect(page.getByRole('button', { name: 'Google 캘린더 연결', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: '로그아웃' })).toBeVisible()
  expect(loginCount).toBe(1)

  // Reload and both OAuth redirects start a new daily check in the browser.
  await expect.poll(() => automaticRequests).toBe(4)
  const twoDaysAgo = new Date(Date.now() - 2 * 86_400_000).toISOString().slice(0, 10)
  await page.clock.install({ time: new Date(twoDaysAgo + 'T14:59:30Z') })
  await page.evaluate(() => window.dispatchEvent(new Event('pageshow')))
  await expect.poll(() => automaticRequests).toBe(5)
  await page.clock.fastForward(31_000)
  await expect.poll(() => automaticRequests).toBe(6)
})
