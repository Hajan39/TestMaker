'use client'

import { useEffect, useRef, useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import { Button, Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@testmaker/ui'
import { t } from '@testmaker/core/i18n'
import { errorMessage } from '@/lib/requestJson'
import {
  openPictures,
  PICTURE_ACCEPT,
  storeImage,
  type CropArea,
  type PictureSource,
  type StoredImage,
} from '@/lib/questionImage'

type Opened = Awaited<ReturnType<typeof openPictures>>

/**
 * Getting an image into a question: pick or paste a file, choose a picture
 * when the file holds more of them (a Word document, PDF pages), optionally
 * cut out a part. Nothing but the final cut leaves the browser.
 */
export function ImageDialog({ onClose, onStored }: { onClose: () => void; onStored: (image: StoredImage) => void }) {
  const [opened, setOpened] = useState<Opened | null>(null)
  const [canvas, setCanvas] = useState<HTMLCanvasElement | null>(null)
  const [crop, setCrop] = useState<CropArea | null>(null)
  const input = useRef<HTMLInputElement>(null)

  useEffect(() => () => opened?.close(), [opened])

  const pick = useMutation({
    mutationFn: (picture: PictureSource) => picture.draw(),
    onSuccess: (drawn) => {
      setCrop(null)
      setCanvas(drawn)
    },
  })
  const open = useMutation({
    mutationFn: openPictures,
    onSuccess: (result) => {
      setCanvas(null)
      setOpened(result)
      if (result.pictures.length === 1) pick.mutate(result.pictures[0]!)
    },
  })
  const store = useMutation({
    mutationFn: () => storeImage(canvas!, crop ?? undefined),
    onSuccess: onStored,
  })

  const load = (file: File | undefined | null) => {
    if (file && !open.isPending && !store.isPending) open.mutate(file)
  }
  const error = open.error ?? pick.error ?? store.error
  const many = opened !== null && opened.pictures.length > 1

  return (
    <Dialog open onOpenChange={(next) => { if (!next) onClose() }}>
      <DialogContent
        className="max-h-[90vh] max-w-3xl overflow-y-auto"
        onPaste={(event) => {
          const file = [...event.clipboardData.files][0]
          if (!file) return
          event.preventDefault()
          load(file)
        }}
        onDragOver={(event) => event.preventDefault()}
        onDrop={(event) => {
          event.preventDefault()
          load(event.dataTransfer.files[0])
        }}
      >
        <DialogHeader>
          <DialogTitle>{t('library:image.title')}</DialogTitle>
          <DialogDescription>
            {canvas ? t('library:image.cropHint') : many ? t('library:image.chooseHint') : t('library:image.pickHint')}
          </DialogDescription>
        </DialogHeader>

        <input
          ref={input}
          type="file"
          accept={PICTURE_ACCEPT}
          className="hidden"
          aria-label={t('library:image.file')}
          onChange={(event) => {
            load(event.target.files?.[0])
            // The same file can be picked again after an error.
            event.target.value = ''
          }}
        />

        {canvas ? (
          <Cropper canvas={canvas} crop={crop} onChange={setCrop} />
        ) : many ? (
          <>
            <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              {opened.pictures.map((picture, i) => (
                <li key={i}>
                  <PictureButton picture={picture} number={i + 1} disabled={pick.isPending} onPick={() => pick.mutate(picture)} />
                </li>
              ))}
            </ul>
            {opened.truncated ? <p className="text-sm text-fg-muted">{t('library:image.truncated')}</p> : null}
          </>
        ) : null}

        {open.isPending || pick.isPending ? <p className="text-sm text-fg-muted">{t('library:image.opening')}</p> : null}
        {error ? (
          <p role="alert" className="text-sm text-danger" data-testid="image-error">
            {errorMessage(error, t('library:image.unreadable'))}
          </p>
        ) : null}

        <div className="flex flex-wrap justify-end gap-2">
          {canvas && many ? (
            <Button variant="ghost" className="mr-auto" disabled={store.isPending} onClick={() => setCanvas(null)}>
              {t('library:image.backToList')}
            </Button>
          ) : null}
          <Button variant="outline" disabled={store.isPending} onClick={() => input.current?.click()}>
            {opened ? t('library:image.pickOther') : t('library:image.pick')}
          </Button>
          {canvas ? (
            <Button disabled={store.isPending} onClick={() => store.mutate()}>
              {store.isPending ? t('common:actions.saving') : crop ? t('library:image.useCrop') : t('library:image.use')}
            </Button>
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
  )
}

/** Shows a canvas as is, without encoding it into an image first. */
function CanvasView({ canvas, className }: { canvas: HTMLCanvasElement; className?: string }) {
  const target = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const view = target.current
    if (!view) return
    view.width = canvas.width
    view.height = canvas.height
    view.getContext('2d')?.drawImage(canvas, 0, 0)
  }, [canvas])
  return <canvas ref={target} className={className} />
}

/** One picture of a document or page of a PDF, drawn only once it scrolls into view. */
function PictureButton({
  picture,
  number,
  disabled,
  onPick,
}: {
  picture: PictureSource
  number: number
  disabled: boolean
  onPick: () => void
}) {
  const button = useRef<HTMLButtonElement>(null)
  const [preview, setPreview] = useState<HTMLCanvasElement | null>(null)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    const element = button.current
    if (!element) return
    let live = true
    const observer = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return
      observer.disconnect()
      picture.draw().then(
        (drawn) => {
          if (!live) return
          const small = document.createElement('canvas')
          const scale = Math.min(1, 360 / Math.max(drawn.width, drawn.height))
          small.width = Math.max(1, Math.round(drawn.width * scale))
          small.height = Math.max(1, Math.round(drawn.height * scale))
          small.getContext('2d')?.drawImage(drawn, 0, 0, small.width, small.height)
          setPreview(small)
        },
        () => live && setFailed(true),
      )
    })
    observer.observe(element)
    return () => {
      live = false
      observer.disconnect()
    }
  }, [picture])
  return (
    <button
      ref={button}
      type="button"
      disabled={disabled || failed}
      aria-label={t('library:image.pictureNumber', { number })}
      className="flex h-36 w-full items-center justify-center overflow-hidden rounded-[var(--radius-inner)] border border-line bg-paper p-1 hover:border-brand focus-visible:outline-2 focus-visible:outline-brand"
      onClick={onPick}
    >
      {preview ? (
        <CanvasView canvas={preview} className="max-h-full max-w-full" />
      ) : (
        <span className="text-xs text-paper-fg">{failed ? t('library:image.cannotShow') : number}</span>
      )}
    </button>
  )
}

/** Smaller drags are a click, not a cut. */
const MIN_CROP = 0.03

/** The picture with a rectangle dragged over it. Without one the whole picture is used. */
function Cropper({
  canvas,
  crop,
  onChange,
}: {
  canvas: HTMLCanvasElement
  crop: CropArea | null
  onChange: (crop: CropArea | null) => void
}) {
  const start = useRef<{ x: number; y: number } | null>(null)
  const at = (event: React.PointerEvent<HTMLElement>) => {
    const box = event.currentTarget.getBoundingClientRect()
    const inside = (value: number) => Math.min(1, Math.max(0, value))
    return { x: inside((event.clientX - box.left) / box.width), y: inside((event.clientY - box.top) / box.height) }
  }
  return (
    <div className="flex flex-col items-center gap-2">
      <div
        data-testid="image-cropper"
        className="relative inline-block cursor-crosshair touch-none border border-line bg-paper select-none"
        onPointerDown={(event) => {
          event.currentTarget.setPointerCapture(event.pointerId)
          start.current = at(event)
          onChange(null)
        }}
        onPointerMove={(event) => {
          const from = start.current
          if (!from) return
          const to = at(event)
          const area = {
            x: Math.min(from.x, to.x),
            y: Math.min(from.y, to.y),
            width: Math.abs(from.x - to.x),
            height: Math.abs(from.y - to.y),
          }
          onChange(area.width > MIN_CROP && area.height > MIN_CROP ? area : null)
        }}
        onPointerUp={() => (start.current = null)}
        onPointerCancel={() => (start.current = null)}
      >
        <CanvasView canvas={canvas} className="block max-h-[55vh] max-w-full" />
        {crop ? (
          <span
            aria-hidden="true"
            className="absolute border-2 border-brand bg-brand/10"
            style={{
              left: `${crop.x * 100}%`,
              top: `${crop.y * 100}%`,
              width: `${crop.width * 100}%`,
              height: `${crop.height * 100}%`,
            }}
          />
        ) : null}
      </div>
      {crop ? (
        <Button size="sm" variant="ghost" onClick={() => onChange(null)}>
          {t('library:image.cancelCrop')}
        </Button>
      ) : null}
    </div>
  )
}
