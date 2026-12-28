'use client'

import { Check } from 'lucide-react'
import { templatesFor, testVisibilitySchema, type Template } from '@testmaker/core/schema'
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
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from '@testmaker/ui'
import { t } from '@testmaker/core/i18n'
import { TemplatePreview } from '@/components/TemplatePreview'
import type { TestSettingsValue } from './types'

/**
 * Test settings — subtitle, header, template and variants. Opens from the bar
 * as a Sheet, not as a block above the content. The test title does not belong
 * here: the test cannot be saved without it, so it sits in the builder header
 * where it is visible without opening anything.
 */
export function TestSettings({
  value,
  templates,
  onChange,
  worksheet = false,
  visibilityLocked = false,
}: {
  value: TestSettingsValue
  templates: Template[]
  onChange: (next: TestSettingsValue) => void
  /** Worksheet: no grades and no variants — nothing on a worksheet is graded or copied. */
  worksheet?: boolean
  /** A colleague editing a shared test: who sees it is the author's call. */
  visibilityLocked?: boolean
}) {
  return (
    <Sheet>
      <SheetTrigger asChild>
        <Button size="sm" variant="outline">
          {worksheet ? t('tests:settings.titleWorksheet') : t('tests:settings.title')}
        </Button>
      </SheetTrigger>
      <SheetContent className="w-full overflow-y-auto sm:max-w-lg">
        <SheetHeader>
          <SheetTitle>{worksheet ? t('tests:settings.titleWorksheet') : t('tests:settings.title')}</SheetTitle>
        </SheetHeader>

        <div className="space-y-4 px-4 pb-4">
          <div>
            <Label htmlFor="test-description">{t('tests:settings.description')}</Label>
            <Input
              id="test-description"
              value={value.description}
              maxLength={1000}
              onChange={(event) => onChange({ ...value, description: event.target.value })}
            />
          </div>

          <div className={worksheet ? 'hidden' : undefined}>
            <Label htmlFor="test-variants">{t('tests:settings.variants')}</Label>
            <Select
              value={String(value.variants)}
              onValueChange={(next) => onChange({ ...value, variants: next === '2' ? 2 : 1 })}
            >
              <SelectTrigger id="test-variants" className="w-full" aria-describedby="test-variants-hint">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="1">{t('tests:settings.variantsA')}</SelectItem>
                <SelectItem value="2">{t('tests:settings.variantsAB')}</SelectItem>
              </SelectContent>
            </Select>
            <p id="test-variants-hint" className="mt-1 text-xs text-fg-muted">
              {t('tests:settings.variantsHint')}
            </p>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <Label htmlFor="test-header-school">{t('tests:settings.school')}</Label>
              <Input
                id="test-header-school"
                value={value.header.school}
                onChange={(event) => onChange({ ...value, header: { ...value.header, school: event.target.value } })}
              />
            </div>
            <div>
              <Label htmlFor="test-header-subject">{t('tests:settings.subject')}</Label>
              <Input
                id="test-header-subject"
                value={value.header.subject}
                onChange={(event) => onChange({ ...value, header: { ...value.header, subject: event.target.value } })}
              />
            </div>
            <div>
              <Label htmlFor="test-header-class">{t('tests:settings.className')}</Label>
              <Input
                id="test-header-class"
                value={value.header.className}
                placeholder={t('tests:settings.blankLine')}
                onChange={(event) =>
                  onChange({ ...value, header: { ...value.header, className: event.target.value } })
                }
              />
            </div>
            <div>
              <Label htmlFor="test-header-date">{t('tests:settings.date')}</Label>
              <Input
                id="test-header-date"
                value={value.header.date}
                placeholder={t('tests:settings.blankLine')}
                onChange={(event) => onChange({ ...value, header: { ...value.header, date: event.target.value } })}
              />
            </div>
          </div>

          {/* The choice is not told by colour alone: the selected card is
              pressed for screen readers and carries a check mark. */}
          <fieldset aria-describedby="test-template-hint">
            <legend className="text-sm leading-none font-medium">{t('tests:settings.template')}</legend>
            <p id="test-template-hint" className="mt-1 mb-2 text-xs text-fg-muted">
              {t('tests:settings.templateHint')}
            </p>
            <div className="grid grid-cols-2 gap-3">
              {templatesFor(templates, worksheet ? 'pracovni_list' : 'pisemka', value.templateId).map((template) => {
                const selected = template.id === value.templateId
                return (
                  <button
                    key={template.id}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => onChange({ ...value, templateId: template.id })}
                    className={
                      'rounded-lg border p-1.5 text-left transition-colors ' +
                      (selected ? 'border-brand bg-brand-bg' : 'border-line hover:border-fg-muted')
                    }
                  >
                    <TemplatePreview templateId={template.id} config={template.config} graded={value.graded} decorative />
                    <span className="mt-1.5 flex items-center gap-1 px-1 text-sm font-medium text-fg-soft">
                      {selected ? <Check aria-hidden="true" className="size-4 shrink-0 text-brand" /> : null}
                      {template.name}
                    </span>
                    <span className="block px-1 pb-1 text-xs text-fg-muted">{template.description}</span>
                  </button>
                )
              })}
            </div>
          </fieldset>

          {/* The answer key is not set here: it is chosen at print time,
              between "Zadání pro žáky" and "Vyplněná pro mě". */}
          <div className="flex flex-wrap gap-5">
            <label className={worksheet ? 'hidden' : 'flex items-center gap-2 text-sm text-fg-soft'}>
              <Checkbox
                checked={value.graded}
                onCheckedChange={() => onChange({ ...value, graded: !value.graded })}
              />
              {t('tests:settings.graded')}
            </label>
          </div>
          {/* Sharing helps when someone is ill and a colleague covers the class —
              she can at least print it instead of building it again, or even
              fix it when the author allows editing. Only the author decides. */}
          {visibilityLocked ? null : (
            <div>
              <Label htmlFor="test-visibility">{t('tests:settings.visibility')}</Label>
              <Select
                value={value.visibility}
                onValueChange={(next) => onChange({ ...value, visibility: testVisibilitySchema.parse(next) })}
              >
                <SelectTrigger id="test-visibility" className="w-full" aria-describedby="test-visibility-hint">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="soukrome">{t('tests:settings.visibilityPrivate')}</SelectItem>
                  <SelectItem value="skola">{t('tests:settings.visibilitySchool')}</SelectItem>
                  <SelectItem value="skola_uprava">{t('tests:settings.visibilitySchoolEdit')}</SelectItem>
                </SelectContent>
              </Select>
              <p id="test-visibility-hint" className="mt-1 text-xs text-fg-muted">
                {value.visibility === 'soukrome'
                  ? t('tests:settings.visibilityPrivateHint')
                  : value.visibility === 'skola'
                    ? t('tests:settings.visibilitySchoolHint')
                    : t('tests:settings.visibilitySchoolEditHint')}
              </p>
            </div>
          )}
          {worksheet ? (
            <div>
              <label className="flex items-center gap-2 text-sm text-fg-soft">
                <Checkbox
                  checked={value.onlyMaterials}
                  onCheckedChange={() => onChange({ ...value, onlyMaterials: !value.onlyMaterials })}
                />
                {t('worksheets:new.onlyMaterials')}
              </label>
              <p className="mt-1 text-xs text-fg-muted">{t('worksheets:builder.onlyMaterialsHint')}</p>
            </div>
          ) : null}
        </div>
      </SheetContent>
    </Sheet>
  )
}
