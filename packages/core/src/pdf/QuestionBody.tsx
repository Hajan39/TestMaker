import { Image, Path, Svg, Text, View } from '@react-pdf/renderer'
import { t } from '../i18n'
import type { Block } from '../schema/blocks'
import { BLANK_MARK, type PaperBackground, type Question } from '../schema/question'
import type { QuestionStyle, TemplateConfig } from '../schema/template'
import { answerLines } from '../schema/test'
import { formatAcceptedAnswers } from './answerKey'
import {
  backgroundCount,
  GRID_SIZE,
  PAGE_WIDTH,
  RECORD_LINES,
  STAFF_LINE,
  STAFF_STEP,
  IMAGE_MAX_HEIGHT, LABEL_IMAGE_WIDTH, numberedBlanks, offeredLabels, tableBlankNumbers } from './layout'
import { displayOrder } from './shuffle'
import { LETTERS } from './styles'
import { hasMath, plainMath } from '../math/rich'
import { MathText } from './MathText'
import { mm } from './styles'
import { sanitizeText } from './text'

interface Props {
  question: Question
  style: QuestionStyle
  config: TemplateConfig
  variant: 'A' | 'B'
  assets: Record<string, string>
  /** Answer line count override from the test item; empty = as the question says. */
  linesOverride?: number | null
  /**
   * The teacher's filled-in copy: the same layout as the pupils' paper, with
   * the correct answers written into it in red.
   */
  filled?: boolean
}

const BORDER = '1pt solid #444'
const LIGHT = '0.6pt solid #999'
/** Colour of answers in the filled-in copy — like a teacher's red pen. */
const ANSWER = '#c62828'

/** Question body — everything below the prompt: options, lines, tables, images. */
export function QuestionBody({ question, style, config, variant, assets, linesOverride, filled = false }: Props) {
  return (
    <View>
      {question.blocks.map((block, i) => (
        <BlockView key={i} block={block} assets={assets} shade={config.theme.accentSoft} scale={config.page.textScale} />
      ))}
      <AnswerArea
        question={question}
        style={style}
        config={config}
        variant={variant}
        assets={assets}
        linesOverride={linesOverride}
        filled={filled}
      />
    </View>
  )
}

function BlockView({
  block,
  assets,
  shade,
  scale,
}: {
  block: Block
  assets: Record<string, string>
  shade: string
  /** Size of the small print (`page.textScale`). */
  scale: number
}) {
  if (block.kind === 'image') {
    return (
      <View style={{ marginTop: 6, marginBottom: 4 }}>
        <Picture src={assets[block.assetId]} widthPercent={block.widthPercent} ratio={block.ratio} />
        {block.caption ? (
          <Text style={{ fontSize: 8 * scale, color: '#555', marginTop: 2 }}>{sanitizeText(block.caption)}</Text>
        ) : null}
      </View>
    )
  }
  return (
    <View style={{ marginTop: 6, marginBottom: 4 }}>
      {block.caption ? <Text style={{ fontSize: 9 * scale, marginBottom: 2 }}>{sanitizeText(block.caption)}</Text> : null}
      <View style={{ border: LIGHT }}>
        {block.rows.map((row, r) => (
          <View key={r} style={{ flexDirection: 'row', borderBottom: r < block.rows.length - 1 ? LIGHT : undefined }}>
            {row.map((cell, c) => (
              <View
                key={c}
                style={{
                  flex: cell.colSpan ?? 1,
                  padding: 4,
                  minHeight: 16,
                  borderRight: c < row.length - 1 ? LIGHT : undefined,
                  backgroundColor: cell.header ? shade : undefined,
                }}
              >
                <MathText text={cell.blank ? '' : cell.text} style={{ fontWeight: cell.header ? 'bold' : 'normal' }} />
              </View>
            ))}
          </View>
        ))}
      </View>
    </View>
  )
}

/** An uploaded image, never taller than `IMAGE_MAX_HEIGHT` and never distorted. */
function Picture({ src, widthPercent, ratio }: { src: string | undefined; widthPercent: number; ratio?: number }) {
  if (!src) {
    // A missing attachment used to be skipped silently, leaving an
    // unexplained gap on the printed test. A visible notice is better.
    return (
      <View
        style={{
          width: `${widthPercent}%`,
          border: LIGHT,
          padding: 8,
          minHeight: 32,
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <Text style={{ fontSize: 9, color: '#a33' }}>{t('pdf:question.imageMissing')}</Text>
      </View>
    )
  }
  return (
    <Image
      src={src}
      style={
        ratio
          ? { width: `${widthPercent}%`, maxWidth: IMAGE_MAX_HEIGHT * ratio }
          : { width: `${widthPercent}%`, maxHeight: IMAGE_MAX_HEIGHT, objectFit: 'contain' }
      }
    />
  )
}

function AnswerArea({ question, style, config, variant, assets, linesOverride, filled }: Props) {
  switch (question.type) {
    case 'open':
      return (
        <Lines
          count={answerLines(question, linesOverride ?? null)}
          height={style.answerLineHeight}
          text={filled ? plainMath(question.payload.answer) : undefined}
          fontSize={config.page.fontSize}
        />
      )

    case 'draw':
      // Empty space, squares or staves — the pupil draws into it.
      return (
        <Space
          height={answerLines(question, linesOverride ?? null) * style.answerLineHeight}
          background={question.payload.background}
          config={config}
          boxed={style.boxed}
        >
          {filled ? <MathText text={question.payload.answer} style={{ color: ANSWER, fontSize: 9 }} /> : null}
        </Space>
      )

    case 'calculation': {
      const { steps, background } = question.payload
      const label = (text: string) => <Text style={{ marginTop: 6 }}>{text}</Text>
      const space = (lines: number) => (
        <Space height={lines * style.answerLineHeight} background={background} config={config} boxed={style.boxed} />
      )
      return (
        <View>
          {steps ? label(t('pdf:question.record')) : null}
          {steps ? space(RECORD_LINES) : null}
          {steps ? label(t('pdf:question.working')) : null}
          {space(answerLines(question, linesOverride ?? null))}
          <View style={{ flexDirection: 'row', alignItems: 'flex-end', marginTop: 8 }}>
            <Text>{t('pdf:question.answerLabel')}</Text>
            <View style={{ flex: 1, borderBottom: LIGHT, marginLeft: 6, minHeight: 14 }}>
              {filled ? <MathText text={question.payload.answer} style={{ color: ANSWER }} fontSize={config.page.fontSize} /> : null}
            </View>
          </View>
        </View>
      )
    }

    case 'short_answer': {
      // The teacher's filled-in copy also lists the other answers she accepts.
      const accepted = filled ? formatAcceptedAnswers(question) : null
      return (
        <View>
          <View style={{ flexDirection: 'row', alignItems: 'flex-end', marginTop: 6 }}>
            <Text>{t('pdf:question.answerLabel')}</Text>
            <View style={{ flex: 1, borderBottom: LIGHT, marginLeft: 6, minHeight: 14 }}>
              {filled ? <MathText text={question.payload.answer} style={{ color: ANSWER }} fontSize={config.page.fontSize} /> : null}
            </View>
          </View>
          {accepted ? <Text style={{ color: ANSWER, fontSize: 8, marginTop: 2 }}>{sanitizeText(accepted)}</Text> : null}
        </View>
      )
    }

    case 'single_choice':
    case 'multi_choice': {
      const marker = question.type === 'single_choice' ? 'letter' : 'box'
      const correct = !filled
        ? []
        : question.type === 'single_choice'
          ? [question.payload.correctIndex]
          : question.payload.correctIndices
      return (
        <Options
          options={question.payload.options}
          columns={style.optionColumns}
          marker={marker}
          correct={correct}
          fontSize={config.page.fontSize}
        />
      )
    }

    case 'true_false':
      return (
        <View style={{ marginTop: 6, border: LIGHT }}>
          <View style={{ flexDirection: 'row', backgroundColor: config.theme.accentSoft, borderBottom: LIGHT }}>
            <View style={{ flex: 1, padding: 4 }}>
              <Text style={{ fontWeight: 'bold' }}>{t('pdf:question.statement')}</Text>
            </View>
            <View style={{ width: 44, padding: 4, borderLeft: LIGHT, alignItems: 'center' }}>
              <Text style={{ fontWeight: 'bold' }}>{t('pdf:yes')}</Text>
            </View>
            <View style={{ width: 44, padding: 4, borderLeft: LIGHT, alignItems: 'center' }}>
              <Text style={{ fontWeight: 'bold' }}>{t('pdf:no')}</Text>
            </View>
          </View>
          {question.payload.statements.map((statement, i) => (
            <View
              key={i}
              style={{
                flexDirection: 'row',
                borderBottom: i < question.payload.statements.length - 1 ? LIGHT : undefined,
              }}
            >
              <View style={{ flex: 1, padding: 4 }}>
                {/* The statement number is in the key too — without it the teacher would count rows while grading. */}
                <MathText text={`${i + 1}. ${statement.text}`} fontSize={config.page.fontSize} />
              </View>
              <Mark show={Boolean(filled) && statement.isTrue} />
              <Mark show={Boolean(filled) && !statement.isTrue} />
            </View>
          ))}
        </View>
      )

    case 'fill_blank': {
      // Every blank gets a sequence number in brackets — the key refers to it by
      // the same marks (see `numberedBlanks`, also used by the builder's paper
      // page), so answers need not be matched by their order in the text.
      const text = numberedBlanks(sanitizeText(question.payload.text))
      return (
        <View style={{ marginTop: 6 }}>
          {hasMath(question.payload.text) ? (
            // A formula cannot be split into coloured parts; the answers stay in their places.
            <MathText
              text={filled ? filledBlanks(question.payload.text, question.payload.blanks) : numberedBlanks(question.payload.text)}
              style={{ lineHeight: 1.9 }}
              fontSize={config.page.fontSize}
            />
          ) : filled ? (
            <Text style={{ lineHeight: 1.9 }}>
              {sanitizeText(question.payload.text)
                .split(BLANK_MARK)
                .map((part, i, parts) => (
                  <Text key={i}>
                    {part}
                    {i < parts.length - 1 ? (
                      <Text style={{ color: ANSWER, textDecoration: 'underline' }}>
                        {` (${i + 1}) ${sanitizeText(question.payload.blanks[i] ?? '')} `}
                      </Text>
                    ) : null}
                  </Text>
                ))}
            </Text>
          ) : (
            <Text style={{ lineHeight: 1.9 }}>{text}</Text>
          )}
          {question.payload.wordBank.length > 0 ? (
            <View style={{ marginTop: 6, padding: 5, border: LIGHT }}>
              <Text style={{ fontSize: 9 * config.page.textScale }}>
                {t('pdf:question.wordBank', { words: question.payload.wordBank.map(sanitizeText).join(' • ') })}
              </Text>
            </View>
          ) : null}
        </View>
      )
    }

    case 'matching':
      return (
        <View style={{ marginTop: 6 }}>
          <AnswerHint text={t('pdf:question.matchingHint')} scale={config.page.textScale} />
          <View style={{ flexDirection: 'row' }}>
            <View style={{ flex: 1, paddingRight: 8 }}>
              {question.payload.left.map((item, i) => (
                <View key={i} style={{ flexDirection: 'row', marginBottom: 5, alignItems: 'flex-start' }}>
                  <AnswerBox
                    value={
                      filled
                        ? (() => {
                            const pair = question.payload.pairs.find(([l]) => l === i)
                            return pair ? (LETTERS[pair[1]] ?? String(pair[1] + 1)) : ''
                          })()
                        : ''
                    }
                  />
                  <MathText text={`${i + 1}. ${item}`} style={{ flex: 1 }} fontSize={config.page.fontSize} />
                </View>
              ))}
            </View>
            <View style={{ flex: 1, paddingLeft: 8, borderLeft: LIGHT }}>
              {question.payload.right.map((item, i) => (
                <MathText key={i} text={`${LETTERS[i] ?? i + 1}) ${item}`} style={{ marginBottom: 5 }} fontSize={config.page.fontSize} />
              ))}
            </View>
          </View>
        </View>
      )

    case 'ordering': {
      const order = displayOrder(question, variant)
      return (
        <View style={{ marginTop: 6 }}>
          <AnswerHint text={t('pdf:question.orderingHint')} scale={config.page.textScale} />
          {order.map((sourceIndex, i) => (
            <View key={i} style={{ flexDirection: 'row', marginBottom: 5, alignItems: 'flex-start' }}>
              {/* Items are stored in the correct order, so the source index is the answer. */}
              <AnswerBox value={filled ? String(sourceIndex + 1) : ''} />
              <MathText text={question.payload.items[sourceIndex] ?? ''} style={{ flex: 1 }} fontSize={config.page.fontSize} />
            </View>
          ))}
        </View>
      )
    }

    case 'table_fill': {
      // Empty cells are numbered in the order of their answers in the key —
      // otherwise they would have to be matched by table position.
      const blankNumbers = tableBlankNumbers(question.payload.rows)
      return (
        <View style={{ marginTop: 6, border: LIGHT }}>
          <View style={{ flexDirection: 'row', backgroundColor: config.theme.accentSoft, borderBottom: LIGHT }}>
            {question.payload.headers.map((header, i) => (
              <View
                key={i}
                style={{ flex: 1, padding: 4, borderRight: i < question.payload.headers.length - 1 ? LIGHT : undefined }}
              >
                <MathText text={header} style={{ fontWeight: 'bold' }} fontSize={config.page.fontSize} />
              </View>
            ))}
          </View>
          {question.payload.rows.map((row, r) => (
            <View
              key={r}
              style={{ flexDirection: 'row', borderBottom: r < question.payload.rows.length - 1 ? LIGHT : undefined }}
            >
              {row.map((cell, c) => (
                <View
                  key={c}
                  style={{ flex: 1, padding: 4, minHeight: 18, borderRight: c < row.length - 1 ? LIGHT : undefined }}
                >
                  {cell ? (
                    <MathText text={cell} fontSize={config.page.fontSize} />
                  ) : filled ? (
                    <MathText
                      text={question.payload.answers[(blankNumbers[r]?.[c] ?? 0) - 1] ?? ''}
                      style={{ color: ANSWER }}
                      fontSize={config.page.fontSize}
                    />
                  ) : (
                    <Text style={{ color: '#777' }}>{`(${blankNumbers[r]?.[c]})`}</Text>
                  )}
                </View>
              ))}
            </View>
          ))}
        </View>
      )
    }

    case 'label_image': {
      const offered = offeredLabels(question.payload)
      return (
        <View style={{ marginTop: 6 }}>
          <Picture
            src={assets[question.payload.assetId]}
            widthPercent={question.payload.widthPercent ?? LABEL_IMAGE_WIDTH}
            ratio={question.payload.ratio}
          />
          {offered.length > 0 ? (
            <View style={{ marginTop: 6, padding: 5, border: LIGHT }}>
              <Text style={{ fontSize: 9 * config.page.textScale }}>
                {t('pdf:question.wordBank', { words: offered.map(sanitizeText).join(' • ') })}
              </Text>
            </View>
          ) : null}
          {question.payload.labels.map((label, i) => (
            <View key={i} style={{ flexDirection: 'row', alignItems: 'flex-end', marginTop: 4 }}>
              <Text>{i + 1}.</Text>
              <View style={{ flex: 1, borderBottom: LIGHT, marginLeft: 6, minHeight: 13 }}>
                {filled ? <Text style={{ color: ANSWER }}>{sanitizeText(label)}</Text> : null}
              </View>
            </View>
          ))}
        </View>
      )
    }

    default:
      return null
  }
}

/** Blank text with the answers in place of the blanks — for texts with a formula. */
function filledBlanks(text: string, blanks: string[]): string {
  let blank = 0
  return text.replace(BLANK_MARK, () => ` (${(blank += 1)}) ${blanks[blank - 1] ?? ''} `)
}

/** Room for a drawing or a calculation, empty or on squares or staves. */
function Space({
  height,
  background,
  config,
  boxed,
  children,
}: {
  height: number
  background: PaperBackground | undefined
  config: TemplateConfig
  boxed: boolean
  children?: React.ReactNode
}) {
  if (!background || background === 'blank') return <View style={{ marginTop: 6, height }}>{children}</View>
  const width = PAGE_WIDTH - mm(config.page.marginLeftMm) - mm(config.page.marginRightMm) - (boxed ? 14 : 0)
  const { columns, rows } = backgroundCount(background, width, height)
  const path =
    background === 'grid'
      ? [
          ...Array.from({ length: rows + 1 }, (_, r) => `M0.5 ${r * GRID_SIZE + 0.5}H${columns * GRID_SIZE + 0.5}`),
          ...Array.from({ length: columns + 1 }, (_, c) => `M${c * GRID_SIZE + 0.5} 0.5V${rows * GRID_SIZE + 0.5}`),
        ]
      : Array.from({ length: rows }, (_, staff) =>
          Array.from({ length: 5 }, (__, line) => `M0 ${8 + staff * STAFF_STEP + line * STAFF_LINE}H${width}`),
        ).flat()
  return (
    <View style={{ marginTop: 6, height }}>
      <Svg width={width} height={height} style={{ position: 'absolute', top: 0, left: 0 }}>
        <Path d={path.join('')} stroke={background === 'grid' ? '#b5b5b5' : '#555555'} strokeWidth={0.5} fill="none" />
      </Svg>
      {children}
    </View>
  )
}

/**
 * Short hint on how to fill in the answer (a letter or a sequence number) —
 * without it, in matching and ordering the pupil only sees an empty box and
 * has to guess what is expected. It belongs to rendering, not to question
 * data, since it explains the box symbol in general, not a specific question.
 */
function AnswerHint({ text, scale }: { text: string; scale: number }) {
  return <Text style={{ fontSize: 8 * scale, color: '#555', marginBottom: 4 }}>{text}</Text>
}

/** Empty answer box (matching, ordering); in the filled-in copy it holds the answer. */
function AnswerBox({ value }: { value: string }) {
  return (
    <View style={{ width: 22, height: 14, border: BORDER, marginRight: 6, alignItems: 'center', justifyContent: 'center' }}>
      {/* With the page line height the text would not fit the box and react-pdf would drop it. */}
      {value ? <Text style={{ color: ANSWER, fontWeight: 'bold', fontSize: 9, lineHeight: 1 }}>{value}</Text> : null}
    </View>
  )
}

/** Yes/No cell of a true/false row; in the filled-in copy the correct one is crossed. */
function Mark({ show }: { show: boolean }) {
  return (
    <View style={{ width: 44, borderLeft: LIGHT, alignItems: 'center', justifyContent: 'center' }}>
      {show ? <Text style={{ color: ANSWER, fontWeight: 'bold' }}>X</Text> : null}
    </View>
  )
}

/**
 * Answer lines. In the filled-in copy the sample answer is written over them,
 * one text line per ruled line, so the paper keeps the pupils' layout. A
 * longer answer simply continues below the lines.
 */
function Lines({ count, height, text, fontSize }: { count: number; height: number; text?: string; fontSize: number }) {
  return (
    <View style={{ marginTop: 6 }}>
      {Array.from({ length: count }, (_, i) => (
        <View key={i} style={{ borderBottom: LIGHT, height }} />
      ))}
      {text ? (
        <Text
          style={{
            position: 'absolute',
            top: 0,
            left: 2,
            right: 2,
            color: ANSWER,
            fontSize,
            // Each text line takes exactly one ruled line and sits just above it.
            lineHeight: height / fontSize,
            paddingTop: Math.max(0, height - fontSize * 1.25),
          }}
        >
          {sanitizeText(text)}
        </Text>
      ) : null}
    </View>
  )
}

function Options({
  options,
  columns,
  marker,
  correct,
  fontSize,
}: {
  options: string[]
  columns: 1 | 2
  marker: 'letter' | 'box'
  /** Correct option indices to mark in the filled-in copy; empty for pupils. */
  correct: number[]
  fontSize: number
}) {
  const rendered = options.map((option, i) => {
    const isCorrect = correct.includes(i)
    return (
    <View
      key={i}
      style={{
        flexDirection: 'row',
        alignItems: 'flex-start',
        marginTop: 4,
        width: columns === 2 ? '50%' : '100%',
        paddingRight: columns === 2 ? 8 : 0,
      }}
    >
      {marker === 'box' ? (
        <View
          style={{
            width: 9,
            height: 9,
            border: isCorrect ? `1pt solid ${ANSWER}` : BORDER,
            backgroundColor: isCorrect ? ANSWER : undefined,
            marginRight: 6,
            marginTop: 1.5,
          }}
        />
      ) : hasMath(option) ? null : (
        <Text style={{ marginRight: 4, color: isCorrect ? ANSWER : undefined, fontWeight: isCorrect ? 'bold' : 'normal' }}>
          {LETTERS[i] ?? i + 1})
        </Text>
      )}
      <MathText
        text={marker === 'letter' && hasMath(option) ? `${LETTERS[i] ?? i + 1}) ${option}` : option}
        style={{ flex: 1, color: isCorrect ? ANSWER : undefined, fontWeight: isCorrect ? 'bold' : 'normal' }}
        fontSize={fontSize}
      />
    </View>
    )
  })

  return (
    <View style={{ marginTop: 2, flexDirection: 'row', flexWrap: 'wrap' }}>{rendered}</View>
  )
}
