import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { hydrateRoot, type Root } from 'react-dom/client'
import { renderToString } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Input, Textarea } from '../src'

const changes = vi.fn()

function Form({ initial = '', initialNote = '' }: { initial?: string; initialNote?: string }) {
  const [text, setText] = useState(initial)
  const [note, setNote] = useState(initialNote)
  return (
    <>
      <Input aria-label="Název" value={text} onChange={(event) => (changes('Název'), setText(event.target.value))} />
      <Textarea aria-label="Poznámka" value={note} onChange={(event) => (changes('Poznámka'), setNote(event.target.value))} />
      <output>{`${text}|${note}`}</output>
    </>
  )
}

let root: Root | undefined
let page: HTMLElement | undefined
afterEach(() => {
  act(() => root?.unmount())
  page?.remove()
  root = page = undefined
  changes.mockClear()
})

/** The server's HTML, then someone types, and only then the scripts arrive. */
async function arriveAfter(typing: () => Promise<void>, initial?: string, initialNote?: string) {
  page = document.body.appendChild(document.createElement('div'))
  page.innerHTML = renderToString(<Form initial={initial} initialNote={initialNote} />)
  await typing()
  await act(async () => {
    root = hydrateRoot(page!, <Form initial={initial} initialNote={initialNote} />)
  })
}

describe('typing before the page comes alive', () => {
  it('reaches the component, and typing goes on from there', async () => {
    await arriveAfter(async () => {
      await userEvent.type(screen.getByLabelText('Název'), 'Savci')
      await userEvent.type(screen.getByLabelText('Poznámka'), 'Doplnit')
    })
    expect(screen.getByRole('status')).toHaveTextContent('Savci|Doplnit')
    await userEvent.type(screen.getByLabelText('Název'), ' 2')
    expect(screen.getByLabelText('Název')).toHaveValue('Savci 2')
    expect(screen.getByRole('status')).toHaveTextContent('Savci 2|')
  })

  it('a changed title is taken over, not put back', async () => {
    await arriveAfter(() => userEvent.type(screen.getByLabelText('Název'), ' a ptáci'), 'Savci')
    expect(screen.getByLabelText('Název')).toHaveValue('Savci a ptáci')
    expect(screen.getByRole('status')).toHaveTextContent('Savci a ptáci|')
  })

  it('reports nothing when nobody typed', async () => {
    // Line ends as Windows writes them: the text area changes those by itself.
    await arriveAfter(async () => {}, 'Savci', 'první\r\ndruhý')
    expect(changes).not.toHaveBeenCalled()
    render(<Form initial="Ptáci" />)
    expect(changes).not.toHaveBeenCalled()
  })

  it('still hands the element to the caller’s ref', () => {
    const ref = { current: null as HTMLInputElement | null }
    render(<Input ref={ref} aria-label="S refem" />)
    expect(ref.current).toBe(screen.getByLabelText('S refem'))
  })
})
