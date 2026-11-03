// CSV export: values open safely and intact in Excel and other spreadsheets.
import { describe, expect, it } from 'vitest'
import { toCsv } from '../src/lib/format'

describe('CSV export', () => {
  it('quotes commas, quotes and line breaks, including a lone carriage return', () => {
    expect(toCsv([['a,b', 'say "hi"', 'one\ntwo', 'one\rtwo']])).toBe('"a,b","say ""hi""","one\ntwo","one\rtwo"')
  })

  it('stops text being run as a spreadsheet formula', () => {
    expect(toCsv([['=HYPERLINK("x")', '+1', '-2', '@SUM(A1)', 'Wanjiru']])).toBe(`"'=HYPERLINK(""x"")",'+1,'-2,'@SUM(A1),Wanjiru`)
  })

  it('leaves numbers as numbers and ends rows with CRLF', () => {
    expect(toCsv([['Rate', -1.5], ['x', 90]])).toBe('Rate,-1.5\r\nx,90')
  })
})
