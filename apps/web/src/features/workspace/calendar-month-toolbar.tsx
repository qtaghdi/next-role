import { TZDate } from '@date-fns/tz'
import { Button, IconButton } from '@oddmash/ui/button'
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle, DialogTrigger } from '@oddmash/ui/dialog'
import { addMonths, format } from 'date-fns'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { useLayoutEffect, useRef, useState } from 'react'
import { Icon } from './presentation'

const monthLabel = new Intl.DateTimeFormat('ko-KR', { year:'numeric', month:'long', timeZone:'UTC' })
const yearsPerPage = 12
const firstYearOnPage = (year: number) => Math.floor(year / yearsPerPage) * yearsPerPage

export const CalendarMonthToolbar = ({ date, today, titleId, onDateChange, onToday }: {
  date: string
  today: string
  titleId: string
  onDateChange: (next: string) => void
  onToday: () => void
}) => {
  const [open,setOpen] = useState(false)
  const [step,setStep] = useState<'year' | 'month'>('year')
  const [chosenYear,setChosenYear] = useState(Number(date.slice(0,4)))
  const [firstYear,setFirstYear] = useState(() => firstYearOnPage(chosenYear))
  const selectedChoice = useRef<HTMLButtonElement>(null)
  const currentYear = Number(date.slice(0,4))
  const currentMonth = Number(date.slice(5,7))

  useLayoutEffect(() => {
    if (open) selectedChoice.current?.focus()
  },[open,step])

  const chooseMonth = (month: number) => {
    const target = String(chosenYear).padStart(4,'0') + '-' + String(month).padStart(2,'0')
    if (target !== date.slice(0,7)) onDateChange(today.startsWith(target + '-') ? today : target + '-01')
    setOpen(false)
  }
  const shiftMonth = (offset: number) => {
    const day = new TZDate(date + 'T00:00:00Z','UTC')
    onDateChange(format(addMonths(day,offset),'yyyy-MM-dd'))
  }

  return <header className="om-schedule-toolbar om-schedule-month-toolbar nr-calendar-toolbar" data-om-fixed-view>
    <div className="om-schedule-period">
      <IconButton size="sm" variant="ghost" aria-label="이전 달" onClick={() => shiftMonth(-1)}><Icon icon={ChevronLeft} /></IconButton>
      <Dialog open={open} onOpenChange={next => {
        if (next) {
          setStep('year')
          setChosenYear(currentYear)
          setFirstYear(firstYearOnPage(currentYear))
        }
        setOpen(next)
      }}>
        <DialogTrigger asChild>
          <Button id={titleId} title="연도와 월 선택" className="nr-calendar-month-button" size="sm" variant="ghost">
            {monthLabel.format(new Date(date + 'T00:00:00Z'))}
          </Button>
        </DialogTrigger>
        <DialogContent onOpenAutoFocus={event => {
          if (!selectedChoice.current) return
          event.preventDefault()
          selectedChoice.current.focus()
        }}>
          <DialogTitle className="nr-calendar-picker-heading">
            {step === 'year' ? '연도 선택' : <><button type="button" className="nr-calendar-picker-year-link"
              title="연도 다시 선택" onClick={() => setStep('year')}>{chosenYear}년</button>{' 월 선택'}</>}
          </DialogTitle>
          <DialogDescription className="sr-only">
            {step === 'year' ? '연도를 고르면 월을 선택할 수 있어요.' : '월을 선택하면 해당 달로 이동해요.'}
          </DialogDescription>
          {step === 'year' ? <>
            <div className="nr-calendar-picker-years">
              <IconButton size="sm" variant="ghost" aria-label="이전 연도 범위" disabled={firstYear < yearsPerPage}
                onClick={() => setFirstYear(value => value - yearsPerPage)}><Icon icon={ChevronLeft} /></IconButton>
              <p aria-live="polite">{firstYear}년–{firstYear + yearsPerPage - 1}년</p>
              <IconButton size="sm" variant="ghost" aria-label="다음 연도 범위" disabled={firstYear + yearsPerPage > 9999}
                onClick={() => setFirstYear(value => value + yearsPerPage)}><Icon icon={ChevronRight} /></IconButton>
            </div>
            <div className="nr-calendar-picker-grid" role="group" aria-label="연도">
              {Array.from({length:yearsPerPage},(_,index) => firstYear + index).map(year =>
                <Button key={year} size="sm" variant={year === chosenYear ? 'primary' : 'ghost'}
                  ref={year === chosenYear ? selectedChoice : undefined} disabled={year < 1 || year > 9999}
                  onClick={() => { setChosenYear(year); setStep('month') }}>{year}년</Button>)}
            </div>
          </> :
            <div className="nr-calendar-picker-grid mt-3" role="group" aria-label="월">
              {Array.from({length:12},(_,index) => index + 1).map(month =>
                <Button key={month} size="sm" variant={chosenYear === currentYear && month === currentMonth ? 'primary' : 'ghost'}
                  ref={month === currentMonth ? selectedChoice : undefined} onClick={() => chooseMonth(month)}>{month}월</Button>)}
            </div>
          }
          <div className="mt-4 flex justify-end">
            <DialogClose asChild><Button size="sm" variant="danger">닫기</Button></DialogClose>
          </div>
        </DialogContent>
      </Dialog>
      <IconButton size="sm" variant="ghost" aria-label="다음 달" onClick={() => shiftMonth(1)}><Icon icon={ChevronRight} /></IconButton>
    </div>
    <Button size="sm" variant="ghost" className="om-schedule-return" disabled={date === today}
      data-reserved={date === today || undefined} aria-hidden={date === today || undefined} onClick={onToday}>오늘로</Button>
  </header>
}
