import { describe, expect, it } from 'vitest'
import { dndAccessibility } from '@/lib/dndAnnouncements'

/**
 * Reordering from the keyboard is the alternative to dragging, and a screen
 * reader follows it only through these texts: they name a place in the list,
 * never an internal id.
 */
describe('reordering announcements', () => {
  const { announcements, screenReaderInstructions } = dndAccessibility(['item-31', 'item-32', 'item-33'])
  const active = { id: 'item-32' } as never

  it('names the place in the list, not the item id', () => {
    const texts = [
      announcements.onDragStart({ active }),
      announcements.onDragOver({ active, over: { id: 'item-33' } as never }),
      announcements.onDragEnd({ active, over: { id: 'item-33' } as never }),
    ]
    expect(texts[0]).toContain('2 z 3')
    expect(texts[1]).toContain('3 z 3')
    expect(texts[2]).toContain('3 z 3')
    for (const text of texts) expect(text).not.toContain('item-')
  })

  it('says so when the move is cancelled, and explains the keys up front', () => {
    expect(announcements.onDragEnd({ active, over: null })).toBe(announcements.onDragCancel({ active, over: null }))
    expect(screenReaderInstructions.draggable).toContain('Escape')
  })
})
