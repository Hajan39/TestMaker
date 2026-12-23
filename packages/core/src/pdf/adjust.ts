import { answerLines, type RenderableTest, type ResolvedTestItem } from '../schema/test'
import type { TemplateConfig } from '../schema/template'

/** Written answers get this much more room with `space` on. */
const SPACE_FACTOR = 1.5

/** The template with larger print: every text and writing line grows alike. */
function scaleConfig(config: TemplateConfig, scale: number, space: boolean): TemplateConfig {
  const gap = space ? SPACE_FACTOR : 1
  const style = <S extends TemplateConfig['questionStyles'][keyof TemplateConfig['questionStyles']]>(value: S): S =>
    value
      ? {
          ...value,
          ...(value.spacingBefore !== undefined ? { spacingBefore: value.spacingBefore * gap } : {}),
          ...(value.answerLineHeight !== undefined ? { answerLineHeight: value.answerLineHeight * scale } : {}),
          // Two columns of large print would break nearly every option.
          ...(value.optionColumns !== undefined && scale > 1 ? { optionColumns: 1 as const } : {}),
        }
      : value
  return {
    ...config,
    page: {
      ...config.page,
      fontSize: config.page.fontSize * scale,
      textScale: scale,
      lineHeight: Math.max(config.page.lineHeight, scale > 1 ? 1.5 : 0),
    },
    header: { ...config.header, title: { ...config.header.title, fontSize: config.header.title.fontSize * scale } },
    sectionStyle: { ...config.sectionStyle, fontSize: config.sectionStyle.fontSize * scale },
    questionDefaults: style(config.questionDefaults)!,
    questionStyles: Object.fromEntries(
      Object.entries(config.questionStyles).map(([type, value]) => [type, style(value)]),
    ) as TemplateConfig['questionStyles'],
  }
}

/**
 * A copy of the paper for a pupil with support measures. The questions, their
 * order and numbers stay the same as on everyone else's paper — left out
 * questions leave a gap in the numbering — so one key fits all copies.
 */
export function adjustRenderable(renderable: RenderableTest): RenderableTest {
  const { adjustments } = renderable
  if (!adjustments) return renderable
  const { scale, space } = adjustments
  const roomier = (item: ResolvedTestItem): ResolvedTestItem => {
    if (!space || !item.question || (item.question.type !== 'open' && item.question.type !== 'draw')) return item
    return { ...item, linesOverride: Math.ceil(answerLines(item.question, item.linesOverride) * SPACE_FACTOR) }
  }
  return {
    ...renderable,
    items: renderable.items.map(roomier),
    template: { ...renderable.template, config: scaleConfig(renderable.template.config, scale, space) },
  }
}

/**
 * Items in print order with the number each question has on the regular paper,
 * without the ones left out. A heading whose whole section was left out goes too.
 */
export function numberedItems(
  ordered: ResolvedTestItem[],
  omit: readonly string[] = [],
): { item: ResolvedTestItem; index: number }[] {
  const left = new Set(omit)
  let index = -1
  const numbered = ordered.map((item) => ({ item, index: item.kind === 'question' && item.question ? (index += 1) : -1 }))
  if (left.size === 0) return numbered
  return numbered.filter(({ item }, position) => {
    if (left.has(item.id)) return false
    if (item.kind !== 'heading') return true
    const next = ordered.findIndex((other, at) => at > position && other.kind === 'heading')
    const section = ordered.slice(position + 1, next === -1 ? undefined : next).filter((other) => other.kind !== 'page_break')
    const tasks = section.filter((other) => other.kind === 'question')
    return tasks.length === 0 || section.some((other) => other.kind !== 'instruction' && !left.has(other.id))
  })
}
