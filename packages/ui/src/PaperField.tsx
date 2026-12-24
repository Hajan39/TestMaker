'use client'

import type { ComponentProps } from 'react'
import { useTypedEarly } from './useTypedEarly'

/**
 * Fields written straight on the paper — no frame and no look of their own,
 * the paper gives them its font and colours. Use these instead of a bare
 * `<input>` or `<textarea>`: text typed before the page came alive counts.
 */
export function PaperInput({ ref, ...props }: ComponentProps<'input'>) {
  return <input {...props} {...useTypedEarly(props.value, ref)} />
}

export function PaperTextarea({ ref, ...props }: ComponentProps<'textarea'>) {
  return <textarea {...props} {...useTypedEarly(props.value, ref)} />
}
