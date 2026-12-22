import type { Announcements, ScreenReaderInstructions, UniqueIdentifier } from '@dnd-kit/core'
import { t } from '@testmaker/core/i18n'

/**
 * What a screen reader hears while a list is reordered from the keyboard.
 * dnd-kit's own texts are English and name items by internal ids ("Draggable
 * item item-32 was dropped over droppable area item-33"), which tells a Czech
 * teacher nothing. Here an item is named by its place in the list.
 */
export function dndAccessibility(ids: readonly UniqueIdentifier[]): {
  announcements: Announcements
  screenReaderInstructions: ScreenReaderInstructions
} {
  const total = ids.length
  const place = (id: UniqueIdentifier | undefined) => (id === undefined ? 0 : ids.indexOf(id) + 1)
  return {
    screenReaderInstructions: { draggable: t('common:dnd.instructions') },
    announcements: {
      onDragStart: ({ active }) => t('common:dnd.picked', { position: place(active.id), total }),
      onDragOver: ({ over }) => (over ? t('common:dnd.over', { position: place(over.id), total }) : undefined),
      onDragEnd: ({ over }) =>
        over ? t('common:dnd.dropped', { position: place(over.id), total }) : t('common:dnd.cancelled'),
      onDragCancel: () => t('common:dnd.cancelled'),
    },
  }
}
