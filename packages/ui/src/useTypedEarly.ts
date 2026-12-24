'use client'

import { useCallback, useEffect, useRef, type Ref } from 'react'

type Field = HTMLInputElement | HTMLTextAreaElement

/**
 * Hands over what was typed before the page came alive.
 *
 * The server's HTML can be typed into before the scripts arrive, but nobody
 * listens yet: the text stays in the box while the component still holds the
 * value it was rendered with, so a search does not start and an edited title
 * would not be saved. On the first commit the field is compared with the value
 * it was given and the difference is reported as an ordinary `onChange`.
 *
 * Only for a controlled field; without `value` the field itself is the truth.
 * (A text area that already came with text is out of reach: React puts the
 * original back while taking the page over.)
 * Returns the ref to put on the element.
 */
export function useTypedEarly<T extends Field>(value: unknown, ref: Ref<T> | undefined) {
  const field = useRef<T | null>(null)
  const given = useRef(value)

  useEffect(() => {
    const element = field.current
    if (!element || typeof given.current !== 'string') return
    const typed = element.value
    // A text area turns every line end into `\n` on its own; that is not typing.
    if (typed === '' || typed === given.current.replace(/\r\n?/g, '\n')) return
    // React reports a change only when the value differs from the last one it
    // saw. Its own setter on the element tells it the old one, the browser's
    // setter underneath then puts the typed text back.
    const native = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(element), 'value')
    element.value = given.current
    native?.set?.call(element, typed)
    element.dispatchEvent(new Event('input', { bubbles: true }))
  }, [])

  return useCallback(
    (element: T | null) => {
      field.current = element
      if (typeof ref === 'function') return ref(element)
      if (ref) ref.current = element
    },
    [ref],
  )
}
