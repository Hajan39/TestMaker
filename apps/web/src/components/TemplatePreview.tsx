'use client'

import { useEffect, useRef, useState } from 'react'
import { t } from '@testmaker/core/i18n'
import { Delayed, LoadingPaper, cn } from '@testmaker/ui'

/**
 * Template preview as a real PDF page. The same renderer that produces the
 * final test draws it, so the preview never drifts from the result.
 *
 * Drawn into a canvas with pdf.js, not embedded as a PDF: Chrome on Android
 * shows nothing for a PDF in an iframe (only a download button), and Safari
 * never reported when one had loaded. The page is drawn only once it scrolls
 * near the screen — the templates page holds several previews.
 */
export function TemplatePreview({
  templateId,
  graded = true,
  className,
  decorative = false,
}: {
  templateId: string
  graded?: boolean
  className?: string
  /**
   * Preview inside a button (template picker): screen readers skip it, the
   * button itself says which template it is.
   */
  decorative?: boolean
}) {
  const [state, setState] = useState<'loading' | 'ready' | 'failed'>('loading')
  const wrapRef = useRef<HTMLDivElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const src = `/api/templates/${templateId}/preview${graded ? '' : '?graded=0'}`

  useEffect(() => {
    const wrap = wrapRef.current
    const canvas = canvasRef.current
    if (!wrap || !canvas) return
    let cancelled = false
    setState('loading')

    async function draw(target: HTMLCanvasElement, width: number) {
      try {
        const [response, { renderPdfFirstPage }] = await Promise.all([fetch(src), import('@testmaker/core/extract')])
        if (!response.ok) throw new Error(String(response.status))
        const data = await response.arrayBuffer()
        if (cancelled) return
        await renderPdfFirstPage(data, target, width)
        if (!cancelled) setState('ready')
      } catch {
        if (!cancelled) setState('failed')
      }
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return
        observer.disconnect()
        void draw(canvas, wrap.clientWidth)
      },
      { rootMargin: '300px' },
    )
    observer.observe(wrap)
    return () => {
      cancelled = true
      observer.disconnect()
    }
  }, [src])

  return (
    <div
      ref={wrapRef}
      className={cn(
        'relative aspect-[210/297] w-full overflow-hidden rounded border border-line bg-paper',
        className,
      )}
    >
      {/*
        A page skeleton holds the place until the preview appears. No flicker:
        the skeleton is transparent for the first 400 ms (see `ui-delayed`), so
        it never shows for a preview drawn straight away.
      */}
      {state === 'loading' ? (
        <Delayed label={t('tests:templatePreview.loading')} className="absolute inset-0">
          <LoadingPaper />
        </Delayed>
      ) : null}
      {state === 'failed' ? (
        <p className="absolute inset-0 grid place-items-center p-4 text-center text-sm text-fg-muted" data-testid="template-preview-failed">
          {t('tests:templatePreview.failed')}
        </p>
      ) : null}
      <canvas
        ref={canvasRef}
        role={decorative ? undefined : 'img'}
        aria-label={decorative ? undefined : t('tests:templatePreview.title')}
        aria-hidden={decorative || undefined}
        data-testid="template-preview"
        data-state={state}
        className="size-full"
      />
    </div>
  )
}
