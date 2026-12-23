'use client'

import { Fragment, useState } from 'react'
import Link from 'next/link'
import { ChevronDown, Copy, Download, History, Loader2, ShieldCheck } from 'lucide-react'
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  downloadPdf,
  toast,
} from '@testmaker/ui'
import { t } from '@testmaker/core/i18n'
import { useMutation } from '@tanstack/react-query'
import { errorMessage } from '@/lib/requestJson'
import { ShareLinkDialog, requestShareLink } from '@/components/ShareLinkDialog'
import { AdjustedPrintDialog } from '@/components/AdjustedPrintDialog'
import { UniqueCopiesDialog } from '@/components/UniqueCopiesDialog'

/**
 * Downloading a test in one place.
 *
 * The builder and the test list used to disagree on whether the answer key was
 * attached: the teacher could not tell from the label what would come out of
 * the printer — and at worst handed the solutions to the pupils.
 *
 * So the actions are named after who the paper is for: **Zadání pro žáky**
 * (blank) and **Vyplněná pro mě** (the same paper with the correct answers
 * written in red — easier to grade against than a separate key list; `key=1`
 * still renders the old key page for API callers), for variant A and B. Both
 * places in the app take this list from here so their labels cannot drift apart
 * again.
 *
 * There is no separate "print" action: the file is downloaded and printed from
 * wherever the teacher opens it. Each item names its file type, and with the
 * school's PDF protection on the menu says so — and warns at the Word item
 * that a Word file (meant for further editing) carries no protection.
 */

/** One menu item: what happens, what it is called and what to show while waiting. */
export interface PrintAction {
  key: string
  label: string
  /** What comes out — shown next to the label so the teacher knows before clicking. */
  file: 'pdf' | 'word'
  busyLabel: string
  run: () => Promise<void>
}

/** PDF render URL; `filled=1` writes the correct answers into the test. */
function pdfHref(testId: string, variant: 'A' | 'B', filled: boolean): string {
  return `/api/tests/${testId}/pdf?variant=${variant}${filled ? '&filled=1' : ''}`
}

/**
 * Actions grouped by variant. With a single variant the variant is left out of
 * the labels (nothing to choose from); with two it is included so every label
 * is unambiguous.
 */
export function printGroups(testId: string, variants: number): { variant: 'A' | 'B'; actions: PrintAction[] }[] {
  const list: ('A' | 'B')[] = variants === 2 ? ['A', 'B'] : ['A']
  return list.map((variant) => {
    const suffix = variants === 2 ? t('tests:print.variantSuffix', { variant }) : ''
    return {
      variant,
      actions: [
        {
          key: `pdf-zadani-${variant}`,
          label: t('tests:print.downloadStudents', { suffix }),
          file: 'pdf',
          busyLabel: t('tests:print.preparingPdf'),
          run: () => downloadPdf(pdfHref(testId, variant, false)),
        },
        {
          key: `pdf-vyplnena-${variant}`,
          label: t('tests:print.downloadFilled', { suffix }),
          file: 'pdf',
          busyLabel: t('tests:print.preparingPdf'),
          run: () => downloadPdf(pdfHref(testId, variant, true)),
        },
        {
          // Word is for editing the assignment further, so only the pupil version has it.
          key: `word-zadani-${variant}`,
          label: t('tests:print.downloadWord', { suffix }),
          file: 'word',
          busyLabel: t('tests:print.preparingWord'),
          run: () => downloadPdf(`/api/tests/${testId}/docx?variant=${variant}`, 'test.docx'),
        },
      ],
    }
  })
}

/**
 * Items for an existing dropdown (the test list has Edit and Delete in the
 * same menu). The caller handles waiting and errors — it knows where they fit
 * in its layout.
 */
export function PrintMenuItems({
  testId,
  variants,
  disabled = false,
  pdfProtection = false,
  accessHistory = pdfProtection,
  onRun,
  onUniqueCopies,
  onAdjusted,
}: {
  testId: string
  variants: number
  disabled?: boolean
  /** The school protects test PDFs (`schools.pdfProtection`). */
  pdfProtection?: boolean
  /**
   * There is an access history to look at — also after protection was
   * switched off, when papers printed before still record access.
   */
  accessHistory?: boolean
  onRun: (action: PrintAction) => void
  /** Opens the unique copies dialog (only offered with protection on). */
  onUniqueCopies?: () => void
  /** Opens the dialog for a pupil with support measures. */
  onAdjusted: () => void
}) {
  const groups = printGroups(testId, variants)
  return (
    <>
      {pdfProtection ? (
        <DropdownMenuLabel className="flex items-center gap-1.5 text-xs font-normal text-fg-soft" data-testid="print-protection-on">
          <ShieldCheck aria-hidden="true" className="size-3.5 text-brand" />
          {t('tests:print.protectionOn')}
        </DropdownMenuLabel>
      ) : null}
      {accessHistory && testId ? (
        // Access history of the QR on this test's printed editions — no setup, just a look.
        <DropdownMenuItem asChild>
          <Link href={`/tests/${testId}/vydani`}>
            <History aria-hidden="true" className="size-3.5" />
            {t('tests:protection.access.menuItem')}
          </Link>
        </DropdownMenuItem>
      ) : null}
      {groups.map((group, index) => (
        <Fragment key={group.variant}>
          {index > 0 ? <DropdownMenuSeparator /> : null}
          {group.actions.map((action) => (
            <DropdownMenuItem key={action.key} disabled={disabled} className="items-start" onSelect={() => onRun(action)}>
              <span className="min-w-0 flex-1">
                {action.label}
                {action.file === 'word' && pdfProtection ? (
                  <span className="block text-xs text-fg-muted" data-testid="print-word-unprotected">
                    {t('tests:print.wordUnprotected')}
                  </span>
                ) : null}
              </span>
              <span className="ml-3 shrink-0 pt-px text-xs text-fg-muted">
                {action.file === 'word' ? t('tests:print.fileWord') : t('tests:print.filePdf')}
              </span>
            </DropdownMenuItem>
          ))}
        </Fragment>
      ))}
      <DropdownMenuSeparator />
      <DropdownMenuItem disabled={disabled} onSelect={() => onAdjusted()}>
        {t('tests:adjusted.menuItem')}
      </DropdownMenuItem>
      {pdfProtection && onUniqueCopies ? (
        <>
          <DropdownMenuItem disabled={disabled} onSelect={() => onUniqueCopies()}>
            <Copy aria-hidden="true" className="size-3.5" />
            {t('tests:copies.menuItem')}
          </DropdownMenuItem>
        </>
      ) : null}
    </>
  )
}

/**
 * Standalone menu for the builder bar — including waiting and the error message.
 *
 * The PDF is rendered on the server from the saved state. With unsaved changes
 * an older version than the one the teacher sees would download — so the menu
 * saves first (`ensureSaved`) and renders what was just saved.
 */
export function PrintMenu({
  testId,
  variants,
  unsaved = false,
  ensureSaved,
  share,
  pdfProtection = false,
  accessHistory = pdfProtection,
}: {
  /** `null` for a test that was never saved. */
  testId: string | null
  variants: number
  /** Unsaved changes (or a never-saved test) — they are saved before the download. */
  unsaved?: boolean
  /** Saves the test and resolves to its id; `null` when saving failed (the caller shows why). */
  ensureSaved?: () => Promise<string | null>
  /**
   * Print link for the author (left out for a colleague's test). `available`
   * is false without `AUTH_SECRET`; `mail` says whether e-mail is configured.
   */
  share?: { available: boolean; mail: boolean }
  /** The school protects test PDFs — shown in the menu, with a warning at Word. */
  pdfProtection?: boolean
  /** Offer the access history (see `PrintMenuItems`). */
  accessHistory?: boolean
}) {
  // Rendering the PDF takes seconds; without this the click seemed to do nothing.
  const [work, setWork] = useState<string | null>(null)
  const [shareOpen, setShareOpen] = useState(false)
  const [copiesOpen, setCopiesOpen] = useState(false)
  const [adjustedOpen, setAdjustedOpen] = useState(false)
  const shareMutation = useMutation({ mutationFn: requestShareLink })

  /** The link points at the saved test, so unsaved changes are saved first. */
  async function openShare() {
    setWork(t('tests:share.creating'))
    try {
      const id = unsaved || !testId ? ((await ensureSaved?.()) ?? null) : testId
      if (!id) return
      setShareOpen(true)
      shareMutation.mutate(id)
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setWork(null)
    }
  }

  async function run(action: PrintAction) {
    setWork(action.busyLabel)
    try {
      const id = unsaved || !testId ? ((await ensureSaved?.()) ?? null) : testId
      if (!id) return
      // The labels did not depend on the id; the action is rebuilt for the saved one.
      const ready = printGroups(id, variants)
        .flatMap((group) => group.actions)
        .find((candidate) => candidate.key === action.key)
      await ready?.run()
    } catch (cause) {
      toast.error(cause instanceof Error ? cause.message : String(cause))
    } finally {
      setWork(null)
    }
  }

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          {/* Printing is where the work ends, so it is a primary action next to Save. */}
          <Button size="sm" disabled={work !== null} aria-busy={work !== null || undefined}>
            {work ? (
              <>
                <Loader2 className="size-3.5 animate-spin" />
                {work}
              </>
            ) : (
              <>
                <Download aria-hidden="true" className="size-3.5" />
                {t('tests:print.menu')}
                <ChevronDown aria-hidden="true" className="size-3.5" />
              </>
            )}
          </Button>
        </DropdownMenuTrigger>
        {/* Never wider than the phone: a long note used to push the menu past the screen edge. */}
        <DropdownMenuContent align="end" className="max-w-[min(20rem,calc(100vw-1rem))]">
          {unsaved ? (
            <DropdownMenuLabel className="text-xs font-normal text-fg-soft" data-testid="print-save-first">
              {t('tests:print.saveFirst')}
            </DropdownMenuLabel>
          ) : null}
          <PrintMenuItems
            testId={testId ?? ''}
            variants={variants}
            pdfProtection={pdfProtection}
            accessHistory={accessHistory}
            onRun={(action) => void run(action)}
            onUniqueCopies={() => setCopiesOpen(true)}
            onAdjusted={() => setAdjustedOpen(true)}
          />
          {share ? (
            <>
              <DropdownMenuSeparator />
              {share.available ? (
                <DropdownMenuItem onSelect={() => void openShare()}>{t('tests:share.menuItem')}</DropdownMenuItem>
              ) : (
                <DropdownMenuLabel className="text-xs font-normal text-fg-soft" data-testid="share-unavailable">
                  {t('tests:share.unavailable')}
                </DropdownMenuLabel>
              )}
            </>
          ) : null}
        </DropdownMenuContent>
      </DropdownMenu>
      <AdjustedPrintDialog
        open={adjustedOpen}
        onOpenChange={setAdjustedOpen}
        variants={variants}
        resolveTestId={async () => (unsaved || !testId ? ((await ensureSaved?.()) ?? null) : testId)}
      />
      {pdfProtection ? (
        <UniqueCopiesDialog
          open={copiesOpen}
          onOpenChange={setCopiesOpen}
          variants={variants}
          // The copies come from the saved test, so unsaved changes are saved first.
          resolveTestId={async () => (unsaved || !testId ? ((await ensureSaved?.()) ?? null) : testId)}
        />
      ) : null}
      {share ? (
        <ShareLinkDialog
          open={shareOpen}
          onOpenChange={setShareOpen}
          link={shareMutation.data ?? null}
          pending={shareMutation.isPending}
          error={shareMutation.error ? errorMessage(shareMutation.error, t('tests:share.createFailed')) : null}
          mail={share.mail}
        />
      ) : null}
    </>
  )
}
