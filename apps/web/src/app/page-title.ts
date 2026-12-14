import { useLayoutEffect } from 'react'

const productTitle = 'Next Role'

export const usePageTitle = (page: string) => {
  const title = page ? `${page} | ${productTitle}` : productTitle
  useLayoutEffect(() => {
    document.title = title
    return () => {
      if (document.title === title) document.title = productTitle
    }
  },[title])
}

export const PageTitle = ({ title }: { title: string }) => {
  usePageTitle(title)
  return null
}

export const applicationPageLabel = (company?: string, posting?: string | null) => {
  const parts = [company,posting].map((part) => part?.replace(/\s+/g,' ').trim()).filter(Boolean)
  return parts.join(' · ') || '공고 상세'
}
