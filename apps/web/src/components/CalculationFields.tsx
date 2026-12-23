'use client'

import { useId, useRef } from 'react'
import { hasMath, placesIn, withNumbers } from '@testmaker/core/math'
import {
  PAPER_BACKGROUNDS,
  questionContentSchema,
  tidyPayload,
  validateQuestionContent,
  variablesFor,
  type QuestionContent,
} from '@testmaker/core/schema'
import { t } from '@testmaker/core/i18n'
import {
  Button,
  Checkbox,
  DecimalInput,
  Input,
  Label,
  MathText,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Textarea,
} from '@testmaker/ui'
import { insertInto } from './FormulaBar'

type Payload = Record<string, unknown>
type Variables = Parameters<typeof variablesFor>[1]

const BACKGROUND_LABELS = {
  blank: 'library:payloadFields.backgroundBlank',
  grid: 'library:payloadFields.backgroundGrid',
  staff: 'library:payloadFields.backgroundStaff',
} as const

/** What is printed in the space for a drawing or a calculation. */
export function BackgroundSelect({ value, onChange }: { value: unknown; onChange: (next: string) => void }) {
  const id = useId()
  return (
    <div className="w-44">
      <Label htmlFor={id}>{t('library:payloadFields.background')}</Label>
      <Select value={String(value ?? 'blank')} onValueChange={onChange}>
        <SelectTrigger id={id} className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {PAPER_BACKGROUNDS.map((background) => (
            <SelectItem key={background} value={background}>
              {t(BACKGROUND_LABELS[background])}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  )
}

/**
 * A calculation or a word problem. Ranges and the formula show up only once
 * the prompt has a place for a changing number, so a plain example stays a
 * prompt and an answer.
 */
export function CalculationFields({ payload, onChange }: { payload: Payload; onChange: (next: Payload) => void }) {
  const uid = useId()
  const id = (name: string) => `calculation-${name}-${uid}`
  const promptRef = useRef<HTMLTextAreaElement>(null)
  const set = (values: Payload) => onChange({ ...payload, ...values })
  const prompt = String(payload.prompt ?? '')
  // Ranges of deleted numbers stay in the form, so an undone deletion loses nothing.
  const known = (payload.variables as Variables | undefined) ?? []
  const variables = variablesFor(prompt, known)
  const setVariable = (name: string, values: Partial<Variables[number]>) =>
    set({
      variables: [
        ...known.filter((variable) => !variables.some((used) => used.name === variable.name)),
        ...variables.map((variable) => (variable.name === name ? { ...variable, ...values } : variable)),
      ],
    })

  function insertNumber() {
    const used = placesIn(prompt)
    const name = [...'abcdefgh'].find((letter) => !used.includes(letter))
    if (promptRef.current && name) insertInto(promptRef.current, `[${name}]`)
  }

  const result = payload.resultAs === 'fraction' ? 'fraction' : payload.decimals === 0 ? 'integer' : 'decimal'
  return (
    <div className="space-y-3">
      <div>
        <Label htmlFor={id('prompt')}>{t('library:payloadFields.prompt')}</Label>
        <Textarea
          id={id('prompt')}
          ref={promptRef}
          value={prompt}
          onChange={(event) => set({ prompt: event.target.value })}
        />
        <Button size="sm" variant="outline" className="mt-2" disabled={variables.length >= 8} onClick={insertNumber}>
          {t('library:payloadFields.insertNumber')}
        </Button>
      </div>

      {variables.length > 0 ? (
        <div className="space-y-3 rounded-[var(--radius-inner)] bg-surface-muted p-3" data-testid="changing-numbers-fields">
          <p className="text-sm text-fg-soft">{t('library:payloadFields.numbersHint')}</p>
          <table className="text-sm">
            <thead className="text-left text-xs text-fg-muted">
              <tr>
                {(['numberName', 'numberMin', 'numberMax', 'numberStep'] as const).map((key) => (
                  <th key={key} className="pr-2 font-medium">
                    {t(`library:payloadFields.${key}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {variables.map((variable) => (
                <tr key={variable.name}>
                  <td className="pr-2 font-medium">[{variable.name}]</td>
                  {([['min', 'numberMin'], ['max', 'numberMax'], ['step', 'numberStep']] as const).map(([key, label]) => (
                    <td key={key} className="py-0.5 pr-2">
                      <DecimalInput
                        className="w-20"
                        aria-label={t('library:payloadFields.numberField', {
                          name: variable.name,
                          field: t(`library:payloadFields.${label}`),
                        })}
                        value={variable[key]}
                        onValueChange={(value) => setVariable(variable.name, { [key]: value })}
                      />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
          <div className="flex flex-wrap gap-3">
            <div className="min-w-48 flex-1">
              <Label htmlFor={id('formula')}>{t('library:payloadFields.formula')}</Label>
              <Input
                id={id('formula')}
                value={String(payload.formula ?? '')}
                placeholder={t('library:payloadFields.formulaPlaceholder')}
                onChange={(event) => set({ formula: event.target.value })}
              />
            </div>
            <div className="w-24">
              <Label htmlFor={id('unit')}>{t('library:payloadFields.unit')}</Label>
              <Input
                id={id('unit')}
                value={String(payload.unit ?? '')}
                maxLength={20}
                placeholder={t('library:payloadFields.unitPlaceholder')}
                onChange={(event) => set({ unit: event.target.value })}
              />
            </div>
            <div className="w-44">
              <Label htmlFor={id('result')}>{t('library:payloadFields.resultAs')}</Label>
              <Select
                value={result}
                onValueChange={(next) =>
                  set({ resultAs: next === 'fraction' ? 'fraction' : 'decimal', decimals: next === 'integer' ? 0 : 2 })
                }
              >
                <SelectTrigger id={id('result')} className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="integer">{t('library:payloadFields.resultInteger')}</SelectItem>
                  <SelectItem value="decimal">{t('library:payloadFields.resultDecimal')}</SelectItem>
                  <SelectItem value="fraction">{t('library:payloadFields.resultFraction')}</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <NumbersSample payload={payload} />
        </div>
      ) : (
        <div>
          <Label htmlFor={id('answer')}>{t('library:payloadFields.calculationAnswer')}</Label>
          <Input
            id={id('answer')}
            value={String(payload.answer ?? '')}
            onChange={(event) => set({ answer: event.target.value })}
          />
        </div>
      )}

      <div className="flex flex-wrap items-end gap-3">
        <div className="w-44">
          <Label htmlFor={id('lines')}>{t('library:payloadFields.calculationSpace')}</Label>
          <Input
            id={id('lines')}
            type="number"
            min={1}
            max={30}
            value={Number(payload.lines ?? 6)}
            onChange={(event) => set({ lines: Number(event.target.value) || 1 })}
          />
        </div>
        <BackgroundSelect value={payload.background} onChange={(background) => set({ background })} />
      </div>
      <label className="flex items-center gap-2 text-sm text-fg-soft">
        <Checkbox checked={payload.steps === true} onCheckedChange={(checked) => set({ steps: checked === true })} />
        {t('library:payloadFields.steps')}
      </label>
    </div>
  )
}

/** Both papers with their numbers and results, or what still stops them. */
function NumbersSample({ payload }: { payload: Payload }) {
  if (!String(payload.formula ?? '').trim()) return null
  const parsed = questionContentSchema.safeParse({ type: 'calculation', payload: tidyPayload('calculation', payload) })
  if (!parsed.success) return null
  const problems = validateQuestionContent(parsed.data as QuestionContent)
  if (problems.length > 0) return <p className="text-sm text-danger">{problems.join(' ')}</p>
  const samples = (['A', 'B'] as const).map((variant) => {
    const { prompt, answer } = withNumbers(parsed.data as QuestionContent, variant).payload as { prompt: string; answer: string }
    return { variant, prompt, answer }
  })
  return (
    <div className="space-y-1 text-sm" data-testid="numbers-sample">
      {samples.map(({ variant, prompt, answer }) => (
        <p key={variant} className={hasMath(prompt) ? 'leading-loose' : undefined}>
          <MathText text={t('library:payloadFields.sample', { variant, prompt })} />{' '}
          <span className="font-medium text-brand">
            <MathText text={t('library:payloadFields.sampleAnswer', { answer })} />
          </span>
        </p>
      ))}
      {samples.some(({ answer }) => answer.startsWith('≈')) ? (
        <p className="text-fg-muted">{t('library:payloadFields.sampleRounded')}</p>
      ) : null}
    </div>
  )
}
