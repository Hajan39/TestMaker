import { act, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { hydrateRoot, type Root } from 'react-dom/client'
import { renderToString } from 'react-dom/server'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Input, PaperInput, PaperTextarea, Textarea } from '../src'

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
  await act(() => new Promise((resolve) => setTimeout(resolve, 20)))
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

  it('a key pressed right as the page comes alive does not cost the text before it', async () => {
    page = document.body.appendChild(document.createElement('div'))
    page.innerHTML = renderToString(<Form />)
    await userEvent.type(screen.getByLabelText('Název'), 'fotosyntéz')
    await act(async () => {
      root = hydrateRoot(page!, <Form />)
    })
    // No waiting here: the next key comes before any timer runs.
    const field = screen.getByLabelText<HTMLInputElement>('Název')
    fireEvent.change(field, { target: { value: `${field.value}a` } })
    expect(field).toHaveValue('fotosyntéza')
    expect(screen.getByRole('status')).toHaveTextContent('fotosyntéza|')
  })

  it('a changed title is taken over, not put back', async () => {
    await arriveAfter(() => userEvent.type(screen.getByLabelText('Název'), ' a ptáci'), 'Savci')
    expect(screen.getByLabelText('Název')).toHaveValue('Savci a ptáci')
    expect(screen.getByRole('status')).toHaveTextContent('Savci a ptáci|')
  })

  it('a text area that already had text keeps what was added', async () => {
    await arriveAfter(() => userEvent.type(screen.getByLabelText('Poznámka'), ' a dál'), 'Savci', 'První')
    expect(screen.getByLabelText('Poznámka')).toHaveValue('První a dál')
    expect(screen.getByRole('status')).toHaveTextContent('Savci|První a dál')
  })

  it('erased text stays erased', async () => {
    await arriveAfter(() => userEvent.clear(screen.getByLabelText('Název')), 'Savci')
    expect(screen.getByLabelText('Název')).toHaveValue('')
    expect(screen.getByRole('status').textContent).toBe('|')
  })

  it('two fields that write into one object both keep their text', async () => {
    function Row() {
      const [row, setRow] = useState({ a: '', b: '' })
      return (
        <>
          <PaperInput aria-label="A" value={row.a} onChange={(event) => setRow({ ...row, a: event.target.value })} />
          <PaperTextarea aria-label="B" value={row.b} onChange={(event) => setRow({ ...row, b: event.target.value })} />
          <output>{`${row.a}|${row.b}`}</output>
        </>
      )
    }
    page = document.body.appendChild(document.createElement('div'))
    page.innerHTML = renderToString(<Row />)
    await userEvent.type(screen.getByLabelText('A'), 'levá')
    await userEvent.type(screen.getByLabelText('B'), 'pravá')
    await act(async () => {
      root = hydrateRoot(page!, <Row />)
    })
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)))
    expect(screen.getByRole('status')).toHaveTextContent('levá|pravá')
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
