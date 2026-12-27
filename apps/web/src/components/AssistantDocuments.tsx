'use client'

import { useRef, useState } from 'react'
import { FileText, Loader2, Paperclip, X } from 'lucide-react'
import { AI_SETTINGS } from '@testmaker/core/ai/settings'
import { fileExtension, skipReason, SUPPORTED_EXTENSIONS } from '@testmaker/core/extract/paths'
import { t } from '@testmaker/core/i18n'
import type { ExtractedMaterial } from '@testmaker/core/schema'
import { Button } from '@testmaker/ui'
import type { DocumentHint } from '@/lib/assistantPlan'
import { MIN_GENERATE_CHARS } from '@/lib/materials'

const S = AI_SETTINGS.assistant
const ACCEPT = SUPPORTED_EXTENSIONS.map((extension) => `.${extension}`).join(',')
const isSupported = (name: string) => !skipReason(name) && (SUPPORTED_EXTENSIONS as readonly string[]).includes(fileExtension(name))
/** Readers of documents are big; the overview loads them only for those who attach one. */
const loadImport = () => import('@/lib/importClient')

interface AttachedDocument {
  file: File
  material: ExtractedMaterial
}

/**
 * Documents attached to the request. The text is read in the browser like
 * with any other material; nothing leaves the computer until the teacher
 * sends the request, and the document is saved only once she confirms where.
 */
export function useDocuments(onChange: () => void) {
  const [list, setList] = useState<AttachedDocument[]>([])
  const [reading, setReading] = useState<string | null>(null)
  const [problems, setProblems] = useState<string[]>([])

  async function add(files: File[]) {
    if (files.length === 0 || reading) return
    onChange()
    const wrong: string[] = []
    const next = [...list]
    for (const file of files) {
      const { name } = file
      // Picked again, perhaps corrected in the meantime: the newer one counts.
      const again = next.findIndex((item) => item.file.name === name)
      if (again !== -1) next.splice(again, 1)
      if (next.length >= S.maxDocuments) {
        wrong.push(t('tests:assistant.document.tooMany', { max: S.maxDocuments }))
        break
      }
      if (!isSupported(name)) {
        wrong.push(t('tests:assistant.document.unsupported', { name }))
        continue
      }
      if (file.size > S.documentMaxBytes) {
        wrong.push(t('tests:assistant.document.tooBig', { name, max: S.documentMaxBytes / 1024 / 1024 }))
        continue
      }
      setReading(name)
      try {
        const { extractAll } = await loadImport()
        await extractAll([{ file, relativePath: name }], ({ status, material, reason }) => {
          if (status === 'error') wrong.push(t('tests:assistant.document.failed', { name, reason: reason ?? '' }))
          else if (material?.needsOcr) wrong.push(t('tests:assistant.document.scan', { name }))
          else if (!material || material.text.length < MIN_GENERATE_CHARS) wrong.push(t('tests:assistant.document.empty', { name }))
          else if (next.reduce((sum, item) => sum + item.material.text.length, material.text.length) > S.documentsMaxChars) {
            wrong.push(t('tests:assistant.document.tooLong'))
          } else next.push({ file, material })
        })
      } catch {
        wrong.push(t('tests:assistant.document.failed', { name, reason: t('core:extract.corrupted') }))
      }
    }
    setReading(null)
    setProblems(wrong)
    setList(next)
  }

  return {
    list,
    reading,
    problems,
    add,
    remove: (document: AttachedDocument) => {
      onChange()
      setProblems([])
      setList((current) => current.filter((item) => item !== document))
    },
    hints: (): DocumentHint[] =>
      list.map(({ material }) => ({ name: material.fileName.slice(0, 300), start: material.text.slice(0, S.documentStartMax) })),
    /** Saves the documents into the topic; a retry finds them there and saves nothing twice. */
    save: async (place: { gradeId: string; name: string }) => {
      const { uploadMaterials } = await loadImport()
      const { topicId, materialIds } = await uploadMaterials(
        list.map((item) => item.material),
        { place, files: new Map(list.map((item) => [item.material.relativePath, item.file])) },
      )
      // Never go on without the documents: the test would come from the whole topic.
      if (!topicId || materialIds.length === 0) throw new Error(t('tests:assistant.document.gone'))
      return { topicIds: [topicId], materialIds }
    },
  }
}

export function DocumentPicker({ documents, disabled }: { documents: ReturnType<typeof useDocuments>; disabled: boolean }) {
  const input = useRef<HTMLInputElement>(null)
  const { list, reading, problems } = documents
  return (
    <div className="space-y-2">
      {list.length > 0 ? (
        <ul className="flex flex-wrap gap-2">
          {list.map((item) => (
            <li
              key={item.material.contentHash}
              data-testid="assistant-document"
              className="flex max-w-full items-center gap-2 rounded-[var(--radius-inner)] bg-surface-muted py-1 pr-1 pl-3 text-sm text-fg"
            >
              <FileText className="size-4 shrink-0 text-fg-muted" aria-hidden />
              <span className="min-w-0 truncate">{item.file.name}</span>
              <span className="shrink-0 text-xs text-fg-muted">
                {item.material.pageCount
                  ? t('tests:assistant.document.pages', { count: item.material.pageCount })
                  : t('tests:assistant.document.chars', { count: item.material.text.length })}
              </span>
              <Button
                type="button"
                size="icon-sm"
                variant="ghost"
                disabled={disabled}
                aria-label={t('tests:assistant.document.remove', { name: item.file.name })}
                onClick={() => documents.remove(item)}
              >
                <X className="size-4" aria-hidden />
              </Button>
            </li>
          ))}
        </ul>
      ) : null}
      {problems.length > 0 ? (
        <ul role="alert" className="space-y-1 rounded-[var(--radius-inner)] bg-draft-bg px-3 py-2 text-sm text-draft-fg" data-testid="assistant-document-problem">
          {problems.map((problem) => (
            <li key={problem} className="break-words">{problem}</li>
          ))}
        </ul>
      ) : null}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <input
          ref={input}
          type="file"
          multiple
          accept={ACCEPT}
          className="hidden"
          aria-label={t('tests:assistant.document.add')}
          onChange={(event) => {
            const files = Array.from(event.target.files ?? [])
            // Picking the same file again must be noticed.
            event.target.value = ''
            void documents.add(files)
          }}
        />
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={disabled || reading !== null || list.length >= S.maxDocuments}
          onClick={() => input.current?.click()}
        >
          <Paperclip className="size-3.5" aria-hidden />
          {t('tests:assistant.document.add')}
        </Button>
        <p role="status" className="flex min-w-0 items-center gap-1.5 text-xs text-fg-muted">
          {reading ? (
            <>
              <Loader2 className="size-3.5 shrink-0 animate-spin motion-reduce:animate-none" aria-hidden />
              {t('tests:assistant.document.reading', { name: reading })}
            </>
          ) : (
            t('tests:assistant.document.hint')
          )}
        </p>
      </div>
    </div>
  )
}
