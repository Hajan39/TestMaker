'use client'

import { useCallback, useEffect, useId, useRef, useState, useSyncExternalStore, type Ref } from 'react'

type Field = HTMLInputElement | HTMLTextAreaElement

const never = () => () => {}
/** True only while React takes over the server's HTML, never for a field added later. */
const useHydrating = () => useSyncExternalStore(never, () => false, () => true)

/**
 * Hands over what was typed before the page came alive.
 *
 * The server's HTML can be typed into before the scripts arrive, but nobody
 * listens yet: the text stays in the box while the component still holds the
 * value it was rendered with, so a search does not start and an edited title
 * would not be saved. The field is compared with the value it was given and
 * the difference is reported as an ordinary `onChange`.
 *
 * Only for a controlled field; without `value` the field itself is the truth.
 * Returns the props to put on the element.
 */
export function useTypedEarly<T extends Field>(value: unknown, ref: Ref<T> | undefined) {
  const field = useRef<T | null>(null)
  const latest = useRef(value)
  const mark = useId()
  const hydrating = useHydrating()
  // Read already during the first render: React puts the original text of a
  // text area back while taking the page over, before any effect runs.
  const [found] = useState(() =>
    hydrating && typeof document !== 'undefined'
      ? (document.querySelector<T>(`[data-field="${CSS.escape(mark)}"]`)?.value ?? null)
      : null,
  )

  useEffect(() => {
    latest.current = value
  })

  useEffect(() => {
    if (found === null) return
    const given = latest.current
    // One field per task: React then renders in between, so a second field of
    // the same form does not write over the first one with older data.
    const timer = setTimeout(() => {
      const element = field.current
      if (!element || typeof given !== 'string' || latest.current !== given) return
      // A text area turns every line end into `\n` on its own; that is not typing.
      const original = given.replace(/\r\n?/g, '\n')
      const typed = element.value === original ? found : element.value
      if (typed === original) return
      // React reports a change only when the value differs from the last one it
      // saw. Its own setter on the element tells it the old one, the browser's
      // setter underneath then puts the typed text back.
      const native = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(element), 'value')
      element.value = given
      native?.set?.call(element, typed)
      element.dispatchEvent(new Event('input', { bubbles: true }))
    })
    return () => clearTimeout(timer)
  }, [found])

  const attach = useCallback(
    (element: T | null) => {
      field.current = element
      if (typeof ref === 'function') return ref(element)
      if (ref) ref.current = element
    },
    [ref],
  )
  return { ref: attach, 'data-field': mark }
}
