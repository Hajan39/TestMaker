import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ThreePane } from '../src'

/** A window whose width the test can change, like turning a tablet. */
let narrow = false
const listeners = new Set<() => void>()

function resize(next: boolean) {
  act(() => {
    narrow = next
    listeners.forEach((notify) => notify())
  })
}

beforeEach(() => {
  narrow = false
  vi.stubGlobal('matchMedia', (query: string) => ({
    get matches() {
      return narrow
    },
    media: query,
    addEventListener: (_: string, notify: () => void) => listeners.add(notify),
    removeEventListener: (_: string, notify: () => void) => listeners.delete(notify),
  }))
})
afterEach(() => vi.unstubAllGlobals())

const show = () =>
  render(
    <ThreePane first={<a href="#six">6. ročník</a>} second={<p>Měkkýši</p>} firstLabel="Ročníky" secondLabel="Témata" contentLabel="Obsah">
      <input aria-label="Zadání" />
    </ThreePane>,
  )

describe('ThreePane', () => {
  it('keeps what is being written when the window gets narrow and wide again', async () => {
    show()
    const field = screen.getByLabelText('Zadání')
    await userEvent.type(field, 'Kolik je')
    resize(true)
    expect(screen.getByLabelText('Zadání')).toBe(field)
    resize(false)
    expect(screen.getByLabelText('Zadání')).toBe(field)
    expect(field).toHaveValue('Kolik je')
  })

  it('keeps what is being written while another tab is open', async () => {
    narrow = true
    show()
    await userEvent.type(screen.getByLabelText('Zadání'), 'Kolik je')
    await userEvent.click(screen.getByRole('tab', { name: 'Ročníky' }))
    expect(screen.getByRole('tab', { name: 'Ročníky' })).toHaveAttribute('aria-selected', 'true')
    await userEvent.click(screen.getByRole('tab', { name: 'Obsah' }))
    expect(screen.getByLabelText('Zadání')).toHaveValue('Kolik je')
  })

  it('every tab names and controls its panel', () => {
    narrow = true
    show()
    for (const tab of screen.getAllByRole('tab')) {
      const panel = document.getElementById(tab.getAttribute('aria-controls')!)
      expect(panel).toHaveAttribute('role', 'tabpanel')
      expect(panel).toHaveAttribute('aria-labelledby', tab.id)
    }
  })

  it('a wide window has labelled columns and no tabs', () => {
    show()
    expect(screen.queryByRole('tab')).toBeNull()
    expect(within(screen.getByRole('complementary', { name: 'Ročníky' })).getByText('6. ročník')).toBeInTheDocument()
    expect(within(screen.getByRole('region', { name: 'Obsah' })).getByLabelText('Zadání')).toBeInTheDocument()
  })
})
