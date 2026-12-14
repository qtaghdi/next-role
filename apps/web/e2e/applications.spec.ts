import { test, expect } from '@playwright/test'

test('validates and reopens a synthetic application after reload', async ({ page }) => {
  await page.goto('/applications')
  await expect(page.getByText('첫 공고를 추가해 보세요.')).toBeVisible()
  await page.getByRole('link', { name: '공고 추가' }).click()
  await page.getByRole('button', { name: '저장' }).click()
  await expect(page.getByText('회사명을 입력하세요.')).toBeVisible()
  await page.getByLabel('회사명').fill('합성회사')
  await page.getByRole('link', { name:'취소' }).click()
  const leave = page.getByRole('alertdialog', { name:'이 페이지에서 나갈까요?' })
  await leave.getByRole('button', { name:'취소' }).click()
  await expect(page.getByLabel('회사명')).toHaveValue('합성회사')
  await page.getByLabel('공고명').fill('프론트엔드')
  await page.getByLabel('공고 링크').fill('https://example.com/job')
  await page.getByRole('button', { name: '저장' }).click()
  await expect(page.getByRole('heading', { name: '합성회사' })).toBeVisible()
  await page.reload()
  await expect(page.getByRole('heading', { name: '지원 체크리스트' })).toBeVisible()
  await expect(page.getByText('공고 요건 확인')).toBeVisible()
  await page.getByRole('link', { name: 'Next Role' }).click()
  await expect(page.getByRole('link', { name: /합성회사/ })).toBeVisible()
})

test('shows privacy information without signing in', async ({ page }) => {
  await page.goto('/privacy')
  await expect(page.getByRole('heading',{name:'개인정보 처리 안내'})).toBeVisible()
  await expect(page.getByRole('heading',{name:'Google 캘린더 연결'})).toBeVisible()
})
