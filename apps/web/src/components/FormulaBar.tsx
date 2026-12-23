'use client'

import type { RefObject } from 'react'
import { ChevronDown } from 'lucide-react'
import { hasMath } from '@testmaker/core/math'
import { t } from '@testmaker/core/i18n'
import { Button, Collapsible, CollapsibleContent, CollapsibleTrigger, MathText } from '@testmaker/ui'

/** `|` marks where the cursor goes; selected text takes its place. */
const TEMPLATES = [
  { key: 'fraction', sign: '{1}/{2}', insert: '{|}/{}' },
  { key: 'root', sign: '√{x}', insert: '√{|}' },
  { key: 'cubeRoot', sign: '∛{x}', insert: '∛{|}' },
] as const

const GROUPS = [
  { key: 'math', symbols: '·:×÷−±≤≥≠≈=%‰°π∞→⇌∠⊥∥△∈' },
  { key: 'powers', symbols: '⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻ⁿ₀₁₂₃₄₅₆₇₈₉ₐₙₓ' },
  { key: 'greek', symbols: 'αβγδεηθλμνρσφωΔΣΩ' },
  { key: 'foreign', symbols: 'äöüßÄÖÜàâæçéèêëîïôœùûñ¿¡ìò' },
] as const

type Field = HTMLInputElement | HTMLTextAreaElement

export const isTextField = (target: EventTarget | null): target is Field =>
  target instanceof HTMLTextAreaElement || (target instanceof HTMLInputElement && target.type === 'text')

/** Inserts at the cursor and lets React know, as if it were typed. */
export function insertInto(field: Field, template: string) {
  const start = field.selectionStart ?? field.value.length
  const end = field.selectionEnd ?? start
  const selected = field.value.slice(start, end)
  const [before = '', after = ''] = template.split('|')
  const text = template.includes('|') ? `${before}${selected}${after}` : template
  // With something selected it becomes the numerator and the cursor moves on to the denominator.
  const next = selected && after.includes('{') ? start + text.lastIndexOf('}') : start + before.length + selected.length
  field.focus()
  field.setRangeText(text, start, end, 'end')
  field.setSelectionRange(template.includes('|') ? next : start + text.length, template.includes('|') ? next : start + text.length)
  field.dispatchEvent(new Event('input', { bubbles: true }))
}

/**
 * Signs and formulas for whichever field the teacher was last in. Closed by
 * default: most questions need none of it.
 */
export function FormulaBar({ field, preview }: { field: RefObject<Field | null>; preview: string[] }) {
  const insert = (template: string) => {
    if (field.current?.isConnected) insertInto(field.current, template)
  }
  // The field must keep its cursor while a sign is being clicked.
  const keepFocus = (event: React.MouseEvent) => event.preventDefault()
  const formulas = preview.filter(hasMath)
  return (
    <>
      <Collapsible>
        <CollapsibleTrigger asChild>
          <Button type="button" size="sm" variant="ghost" className="group -ml-2.5 gap-1.5">
            <ChevronDown className="size-4 transition-transform group-data-[state=open]:rotate-180" />
            {t('library:formulaBar.open')}
          </Button>
        </CollapsibleTrigger>
        <CollapsibleContent className="space-y-2 pt-2" data-testid="formula-bar">
          <p className="text-xs text-fg-muted">{t('library:formulaBar.hint')}</p>
          <div className="flex flex-wrap gap-1">
            {TEMPLATES.map(({ key, sign, insert: template }) => (
              <Button
                key={key}
                type="button"
                size="sm"
                variant="outline"
                aria-label={t(`library:formulaBar.${key}`)}
                title={t(`library:formulaBar.${key}`)}
                onMouseDown={keepFocus}
                onClick={() => insert(template)}
              >
                <MathText text={sign} />
              </Button>
            ))}
          </div>
          {GROUPS.map(({ key, symbols }) => (
            <div key={key} role="group" aria-label={t(`library:formulaBar.${key}`)} className="flex flex-wrap gap-0.5">
              {[...symbols].map((symbol) => (
                <Button
                  key={symbol}
                  type="button"
                  size="sm"
                  variant="ghost"
                  className="size-8 p-0 text-base"
                  aria-label={t('library:formulaBar.insert', { symbol })}
                  onMouseDown={keepFocus}
                  onClick={() => insert(symbol)}
                >
                  {symbol}
                </Button>
              ))}
            </div>
          ))}
        </CollapsibleContent>
      </Collapsible>
      {formulas.length > 0 ? (
        <div className="mt-2 rounded-[var(--radius-inner)] bg-surface-muted px-3 py-2 text-sm" data-testid="formula-preview">
          <p className="text-xs text-fg-muted">{t('library:formulaBar.preview')}</p>
          {formulas.map((text, i) => (
            <p key={i}>
              <MathText text={text} />
            </p>
          ))}
        </div>
      ) : null}
    </>
  )
}
