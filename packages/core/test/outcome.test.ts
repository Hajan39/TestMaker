import { describe, expect, it } from 'vitest'
import { parseOutcomes } from '../src/schema'

describe('pasted outcomes', () => {
  it('recognises codes, bullets and lines without a code', () => {
    expect(
      parseOutcomes('ČJL-9-1-02p  žák čte\n• M-5-1-01: žák počítá\r\n\n- žák bez kódu\nP-9-2-01 – žák popíše\nČesko-polské vztahy popíše'),
    ).toEqual([
      { code: 'ČJL-9-1-02p', text: 'žák čte' },
      { code: 'M-5-1-01', text: 'žák počítá' },
      { code: '', text: 'žák bez kódu' },
      { code: 'P-9-2-01', text: 'žák popíše' },
      { code: '', text: 'Česko-polské vztahy popíše' },
    ])
  })

  it('keeps the last text of a repeated code and skips a bare code', () => {
    expect(parseOutcomes('M-5-1-01 starý\nM-5-1-01 nový\nM-5-1-02')).toEqual([{ code: 'M-5-1-01', text: 'nový' }])
  })
})
