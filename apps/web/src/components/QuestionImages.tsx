'use client'

import { useId, useRef, useState } from 'react'
import type { Block, ImageBlock, LabelImagePayload } from '@testmaker/core/schema'
import { LABEL_IMAGE_WIDTH } from '@testmaker/core/pdf/layout'
import {
  Button,
  Checkbox,
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@testmaker/ui'
import { t } from '@testmaker/core/i18n'
import { assetUrl } from '@/lib/assetRules'
import { ImageDialog } from './ImageDialog'

/** Offered widths in percent of the column; an odd one from elsewhere is kept as it is. */
const WIDTHS = [
  { value: 35, key: 'small' },
  { value: 70, key: 'medium' },
  { value: 100, key: 'full' },
] as const

/** Most attachments a question can hold (`blocks` in the schema). */
const MAX_BLOCKS = 5

function WidthSelect({ value, onChange }: { value: number; onChange: (value: number) => void }) {
  const id = useId()
  const nearest = WIDTHS.reduce((a, b) => (Math.abs(b.value - value) < Math.abs(a.value - value) ? b : a))
  return (
    <div className="w-40">
      <Label htmlFor={id}>{t('library:image.width')}</Label>
      <Select value={String(nearest.value)} onValueChange={(next) => onChange(Number(next))}>
        <SelectTrigger id={id} className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {WIDTHS.map((width) => (
            <SelectItem key={width.key} value={String(width.value)}>
              {t(`library:image.widths.${width.key}`)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  )
}

/** Images printed between the prompt and the answer space; for any type of question. */
export function ImageBlocks({ blocks, onChange }: { blocks: Block[]; onChange: (blocks: Block[]) => void }) {
  const [adding, setAdding] = useState(false)
  const uid = useId()
  const patch = (index: number, change: Partial<ImageBlock>) =>
    onChange(blocks.map((block, i) => (i === index && block.kind === 'image' ? { ...block, ...change } : block)))

  return (
    <div className="space-y-3">
      {blocks.map((block, i) =>
        block.kind === 'image' ? (
          <div key={block.assetId} data-testid="question-image" className="flex flex-wrap items-end gap-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={assetUrl(block.assetId)}
              alt={t('ui:paper.question.image')}
              className="h-24 max-w-48 rounded-[var(--radius-inner)] border border-line bg-paper object-contain"
            />
            <WidthSelect value={block.widthPercent} onChange={(widthPercent) => patch(i, { widthPercent })} />
            <div className="min-w-40 flex-1">
              <Label htmlFor={`${uid}-caption-${i}`}>{t('library:image.caption')}</Label>
              <Input
                id={`${uid}-caption-${i}`}
                maxLength={300}
                value={block.caption ?? ''}
                onChange={(event) => patch(i, { caption: event.target.value || undefined })}
              />
            </div>
            <Button size="sm" variant="ghost" onClick={() => onChange(blocks.filter((_, index) => index !== i))}>
              {t('library:image.remove')}
            </Button>
          </div>
        ) : null,
      )}
      {blocks.length < MAX_BLOCKS ? (
        <Button size="sm" variant="outline" onClick={() => setAdding(true)}>
          {t('library:image.add')}
        </Button>
      ) : null}
      {adding ? (
        <ImageDialog
          onClose={() => setAdding(false)}
          onStored={(image) => {
            setAdding(false)
            onChange([...blocks, { kind: 'image', ...image, widthPercent: 70 }])
          }}
        />
      ) : null}
    </div>
  )
}

const clamp = (value: number) => Math.min(1, Math.max(0, value))
/** One arrow key press moves a number by this share of the image. */
const STEP = 0.01

/**
 * „Popis obrázku“: click a place to number it, then write what it is. The
 * numbers are drawn into the image when the question is saved.
 */
export function LabelImageFields({
  payload,
  onChange,
}: {
  payload: Partial<LabelImagePayload>
  onChange: (change: Partial<LabelImagePayload>) => void
}) {
  const [picking, setPicking] = useState(false)
  const uid = useId()
  const dragged = useRef<{ index: number; moved: boolean } | null>(null)
  const list = useRef<HTMLOListElement>(null)
  const labels = payload.labels ?? []
  const spots = payload.spots ?? []
  const source = payload.sourceAssetId ?? payload.assetId ?? ''

  const place = (event: { clientX: number; clientY: number }, box: DOMRect) => ({
    x: clamp((event.clientX - box.left) / box.width),
    y: clamp((event.clientY - box.top) / box.height),
  })
  const move = (index: number, spot: { x: number; y: number }) =>
    onChange({ spots: spots.map((old, i) => (i === index ? spot : old)) })

  return (
    <div className="space-y-3">
      {source ? (
        <>
          <p className="text-sm text-fg-muted">{t('library:image.numberHint')}</p>
          <div
            data-testid="label-image"
            className="relative inline-block max-w-full cursor-copy touch-manipulation border border-line bg-paper select-none"
            onClick={(event) => {
              if (dragged.current?.moved || labels.length >= 20) {
                dragged.current = null
                return
              }
              const spot = place(event, event.currentTarget.getBoundingClientRect())
              // An unused empty label (the form starts with one) takes the place.
              const kept = labels.slice(0, spots.length)
              onChange({ spots: [...spots, spot], labels: [...kept, ''] })
              requestAnimationFrame(() => list.current?.querySelector<HTMLInputElement>('li:last-child input')?.focus())
            }}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={assetUrl(source)} alt={t('ui:paper.question.image')} draggable={false} className="block max-h-[50vh] max-w-full" />
            {spots.map((spot, i) => (
              <button
                key={i}
                type="button"
                aria-label={t('library:image.spot', { number: i + 1 })}
                className="absolute flex size-7 -translate-x-1/2 -translate-y-1/2 cursor-move touch-none items-center justify-center rounded-full border-2 border-paper-fg bg-paper text-xs font-bold text-paper-fg focus-visible:outline-2 focus-visible:outline-brand"
                style={{ left: `${spot.x * 100}%`, top: `${spot.y * 100}%` }}
                onClick={(event) => event.stopPropagation()}
                onPointerDown={(event) => {
                  event.currentTarget.setPointerCapture(event.pointerId)
                  dragged.current = { index: i, moved: false }
                }}
                onPointerMove={(event) => {
                  if (dragged.current?.index !== i || !event.currentTarget.hasPointerCapture(event.pointerId)) return
                  dragged.current.moved = true
                  move(i, place(event, event.currentTarget.parentElement!.getBoundingClientRect()))
                }}
                onPointerUp={() => (dragged.current = null)}
                onKeyDown={(event) => {
                  const [dx, dy] = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key] ?? []
                  if (dx === undefined || dy === undefined) return
                  event.preventDefault()
                  move(i, { x: clamp(spot.x + dx * STEP), y: clamp(spot.y + dy * STEP) })
                }}
              >
                {i + 1}
              </button>
            ))}
          </div>
          <ol ref={list} className="space-y-2">
            {spots.map((_, i) => (
              <li key={i} className="flex items-center gap-2">
                <span className="w-6 text-right text-sm text-fg-muted">{i + 1}.</span>
                <Input
                  aria-label={t('library:image.labelFor', { number: i + 1 })}
                  placeholder={t('library:image.labelPlaceholder')}
                  value={labels[i] ?? ''}
                  onChange={(event) => onChange({ labels: spots.map((__, j) => (j === i ? event.target.value : (labels[j] ?? ''))) })}
                />
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label={t('library:image.removeSpot', { number: i + 1 })}
                  onClick={() =>
                    onChange({ spots: spots.filter((__, j) => j !== i), labels: labels.filter((__, j) => j !== i) })
                  }
                >
                  {t('library:payloadFields.remove')}
                </Button>
              </li>
            ))}
          </ol>
          <div className="flex flex-wrap items-end gap-4">
            <WidthSelect
              value={payload.widthPercent ?? LABEL_IMAGE_WIDTH}
              onChange={(widthPercent) => onChange({ widthPercent })}
            />
            <div className="flex items-center gap-2 pb-2">
              <Checkbox
                id={`${uid}-offer`}
                checked={payload.showLabels ?? false}
                onCheckedChange={(checked) => onChange({ showLabels: checked === true })}
              />
              <Label htmlFor={`${uid}-offer`}>{t('library:image.showLabels')}</Label>
            </div>
          </div>
        </>
      ) : null}
      <Button size="sm" variant="outline" onClick={() => setPicking(true)}>
        {source ? t('library:image.replace') : t('library:image.add')}
      </Button>
      {picking ? (
        <ImageDialog
          onClose={() => setPicking(false)}
          onStored={({ assetId, ratio }) => {
            setPicking(false)
            // Numbers belong to the old picture; the labels are kept only with it.
            onChange({ assetId, sourceAssetId: assetId, ratio, spots: [], labels: [] })
          }}
        />
      ) : null}
    </div>
  )
}
