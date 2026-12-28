import { Circle, Document, Image, Page, Path, Svg, Text, View } from '@react-pdf/renderer'
import type { ReactNode } from 'react'
import { t } from '../i18n'
import type { Question } from '../schema/question'
import { puzzleInstructions, type PuzzleContent } from '../schema/puzzle'
import { resolveQuestionStyle, type TemplateConfig, type TemplateTheme } from '../schema/template'
import type { RenderableTest, ResolvedTestItem } from '../schema/test'
import { adjustRenderable, numberedItems } from './adjust'
import { formatAcceptedAnswers, formatAnswer, formatGradeBoundaries, formatPartialScoring } from './answerKey'
import { puzzleHeadShown, puzzleKeepsTogether } from './estimate'
import { decorationColor, decorationShapes, formatPoints, HEADER_LOGO_GAP, headerLogoSize, PAGE_HEIGHT, PAGE_WIDTH, printedItems } from './layout'
import { MATH_FONT } from './fonts'
import { hasMath } from '../math/rich'
import { MathText } from './MathText'
import { QuestionBody } from './QuestionBody'
import { PuzzleBody } from './PuzzleBody'
import { TableBlock, TextBlock } from './WorksheetBlocks'
import { pagePadding, questionLabel } from './styles'
import { sanitizeText } from './text'
import { editionMark, qrModules } from './protection'
import { ProtectionLayer, QrMark } from './ProtectionLayer'

const LIGHT = '0.6pt solid #999'

/** One generic document driven by `template.config` — no template is hard-coded. */
export function TestDocument(props: RenderableTest) {
  const { test, variant, protection } = props
  return (
    <Document
      title={documentTitle(test, variant)}
      author={test.header.teacher || undefined}
      creator="TestMaker"
      subject={protection ? t('pdf:protection.subject', { id: protection.editionId }) : undefined}
      keywords={protection ? ['TestMaker', protection.editionId, protection.schoolName].filter(Boolean).join(', ') : undefined}
    >
      <TestPages {...props} />
    </Document>
  )
}

/**
 * Unique copies in one file: the pages of each copy one after another, each
 * with its own edition (id, QR, pattern) — one print job for the copier,
 * yet every paper is told apart. Each copy is a complete renderable, so the
 * variant may differ between copies.
 */
export function CopiesDocument({ copies }: { copies: RenderableTest[] }) {
  const first = copies[0]
  if (!first) return <Document />
  const ids = copies.map((copy) => copy.protection?.editionId).filter(Boolean)
  return (
    <Document
      title={first.test.title}
      author={first.test.header.teacher || undefined}
      creator="TestMaker"
      subject={t('pdf:protection.subjectCopies', { count: copies.length })}
      keywords={['TestMaker', first.protection?.schoolName, ...ids].filter(Boolean).join(', ')}
    >
      {copies.map((copy, index) => (
        <TestPages key={copy.protection?.editionId ?? index} {...copy} />
      ))}
    </Document>
  )
}

/** The title on the paper: with the variant letter when there are two to tell apart. */
function documentTitle(test: RenderableTest['test'], variant: 'A' | 'B'): string {
  return test.variants === 2 || variant === 'B' ? t('pdf:header.variantTitle', { title: test.title, variant }) : test.title
}

/** The pages of one test (and its key) — what one copy of the paper is. */
function TestPages(renderable: RenderableTest) {
  const {
  test,
  template,
  items,
  variant,
  withKey,
  filled = false,
  assets,
  gradeScale,
  protection,
  adjustments,
  } = adjustRenderable(renderable)
  const config = template.config
  const numbered = numberedItems(printedItems(items, variant, test), adjustments?.omit)
  const ordered = numbered.map(({ item }) => item)
  const questions = ordered.filter((i) => i.kind === 'question' && i.question)
  const total = questions.reduce(
    (sum, i) => sum + (i.pointsOverride ?? i.question?.points ?? 0),
    0,
  )

  // The letter belongs to the title only when there is something to tell
  // apart: "Kostra A" / "Kostra B". A single-variant test, a worksheet or a
  // standalone puzzle (all `variants === 1`) prints its plain title.
  const title = documentTitle(test, variant)
  const firstContent = ordered.findIndex((item) => item.kind !== 'page_break')
  const heading = { title: test.title, description: test.description }
  // Drawn once per document and repeated on every page by `fixed`.
  // The background layers go under everything; the QR over the margin
  // decorations, so nothing crosses the code.
  const protectionLayer = protection ? <ProtectionLayer protection={protection} title={test.title} /> : null
  const qr = protection ? qrModules(protection.verifyUrl) : null
  // Pages without a footer (the key, templates that turn it off) carry the
  // edition id next to the QR instead, so a photo of any page shows it.
  const mark = protection ? editionMark(protection) : undefined
  const qrMark = qr ? <QrMark modules={qr} config={config} label={config.footer ? undefined : mark} /> : null
  const keyQrMark = qr ? <QrMark modules={qr} config={config} label={mark} /> : null

  return (
    <>
      <Page
        size="A4"
        style={{
          ...pagePadding(config),
          fontFamily: [config.page.fontFamily, MATH_FONT],
          fontSize: config.page.fontSize,
          lineHeight: config.page.lineHeight,
          color: '#111',
        }}
      >
        {protectionLayer}
        <PageDecoration theme={config.theme} />
        {config.header.show ? (
          <Header test={test} title={title} config={config} totalPoints={total} logo={assets[config.header.logo?.assetId ?? '']} />
        ) : null}

        {numbered.map(({ item, index: questionIndex }, index) => {
          if (item.kind === 'question' && item.question) {
            return (
              <QuestionView
                key={item.id}
                item={item}
                question={item.question}
                index={questionIndex}
                config={config}
                graded={test.graded}
                variant={variant}
                assets={assets}
                filled={filled}
              />
            )
          }
          if (item.kind === 'puzzle' && item.puzzle) {
            return (
              <PuzzleView
                key={item.id}
                puzzle={item.puzzle}
                config={config}
                solved={filled}
                // The puzzle does not repeat what the header already says (a
                // standalone puzzle has its title and instructions in the header).
                showTitle={puzzleHeadShown(item.puzzle, config, heading).title}
                showInstructions={puzzleHeadShown(item.puzzle, config, heading).instructions}
                // The first item right below the header stays together only by
                // rows — as a whole it could move to page two, leaving only the
                // header on page one.
                keepTogether={index !== firstContent && puzzleKeepsTogether(item, config, heading)}
              />
            )
          }
          if (item.kind === 'heading') {
            const { theme } = config
            const headingText = sanitizeText(
              config.sectionStyle.uppercase ? (item.text ?? '').toUpperCase() : (item.text ?? ''),
            )
            return theme.sectionBanner ? (
              // A playful worksheet: the heading is a band in the accent colour.
              <View
                key={item.id}
                style={{
                  marginTop: config.sectionStyle.spacingBefore,
                  marginBottom: 6,
                  backgroundColor: theme.accent,
                  borderRadius: theme.radius,
                  paddingVertical: 3,
                  paddingHorizontal: 8,
                }}
                wrap={false}
              >
                <Text style={{ fontSize: config.sectionStyle.fontSize, fontWeight: 'bold', color: '#ffffff' }}>
                  {headingText}
                </Text>
              </View>
            ) : (
              <View
                key={item.id}
                style={{
                  marginTop: config.sectionStyle.spacingBefore,
                  marginBottom: 4,
                  borderBottom: config.sectionStyle.rule ? `1pt solid ${theme.accent}` : undefined,
                  paddingBottom: 2,
                }}
                wrap={false}
              >
                <Text style={{ fontSize: config.sectionStyle.fontSize, fontWeight: 'bold', color: theme.accent }}>
                  {headingText}
                </Text>
              </View>
            )
          }
          if (item.kind === 'instruction') {
            return (
              <Text key={item.id} style={{ marginTop: 8, fontStyle: 'italic', color: '#333' }}>
                {sanitizeText(item.text ?? '')}
              </Text>
            )
          }
          if (item.kind === 'text') {
            // Broken content (unknown variant) must not take the whole worksheet
            // down — the text is at least printed as a plain paragraph.
            return (
              <TextBlock key={item.id} text={item.text ?? ''} variant={item.textContent?.variant ?? 'text'} config={config} />
            )
          }
          if (item.kind === 'table') {
            // A broken table is skipped; the editor shows it as invalid.
            return item.table ? (
              <TableBlock key={item.id} table={item.table} solved={filled} shade={config.theme.accentSoft} />
            ) : null
          }
          if (item.kind === 'page_break') return <View key={item.id} break />
          return null
        })}

        {config.footer ? <Footer title={title} editionId={mark} /> : null}
        {qrMark}
      </Page>

      {withKey ? (
        <KeyPage
          test={test}
          config={config}
          items={ordered}
          variant={variant}
          title={title}
          totalPoints={total}
          gradeScale={gradeScale}
          protectionLayer={protectionLayer}
          qrMark={keyQrMark}
        />
      ) : null}
    </>
  )
}

function Header({
  test,
  title,
  config,
  totalPoints,
  logo,
}: {
  test: RenderableTest['test']
  /** Title with the variant letter when the test has two variants. */
  title: string
  config: TemplateConfig
  totalPoints: number
  /** Data URL of the school's logo; without it the title simply stands alone. */
  logo?: string
}) {
  const logoSize = logo && config.header.logo ? headerLogoSize(config.header.logo.ratio) : null
  const showScore = config.header.scoreBox && test.graded
  const values: Record<string, string> = {
    school: test.header.school,
    subject: test.header.subject,
    class: test.header.className,
    teacher: test.header.teacher,
    date: test.header.date,
    name: '',
    note: test.header.note,
  }

  return (
    <View style={{ marginBottom: 12 }} wrap={false}>
      {config.header.title.show ? (
        <View style={{ flexDirection: 'row', alignItems: logoSize ? 'center' : 'flex-start', marginBottom: 8 }}>
          {logoSize ? <Image src={logo!} style={{ ...logoSize, marginRight: HEADER_LOGO_GAP }} /> : null}
          <Text
            style={{
              flex: 1,
              fontSize: config.header.title.fontSize,
              fontWeight: 'bold',
              textAlign: config.header.title.align,
              color: config.theme.accent,
            }}
          >
            {sanitizeText(config.header.title.uppercase ? title.toUpperCase() : title)}
          </Text>
          {showScore ? (
            <View style={{ width: 110, border: '1pt solid #111', padding: 4 }}>
              <Text style={{ fontSize: 8 }}>{t('pdf:header.points', { total: totalPoints })}</Text>
              <Text style={{ fontSize: 8, marginTop: 4 }}>{t('pdf:header.grade')}</Text>
            </View>
          ) : logoSize && config.header.title.align === 'center' ? (
            // The same space on the other side keeps the title in the middle of the page.
            <View style={{ width: logoSize.width + HEADER_LOGO_GAP }} />
          ) : null}
        </View>
      ) : null}

      {test.description ? (
        <Text style={{ marginBottom: 6, fontStyle: 'italic', color: '#333' }}>
          {sanitizeText(test.description)}
        </Text>
      ) : null}

      {/* Teacher and note are part of the test data model (`test.header`), but they are
          not fields the pupil fills in — so they are not printed via `config.header.fields`
          (those are fill-in lines) but as a fixed header line, only when filled in. */}
      {test.header.teacher ? (
        <Text style={{ marginBottom: 6 }}>{t('pdf:header.teacher', { name: sanitizeText(test.header.teacher) })}</Text>
      ) : null}

      <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
        {config.header.fields.map((field) => {
          const value = field.value || values[field.key] || ''
          return (
            <View
              key={field.key}
              style={{
                width: `${field.widthPercent}%`,
                flexDirection: 'row',
                alignItems: 'flex-end',
                marginBottom: 6,
                paddingRight: 10,
              }}
            >
              <Text>{sanitizeText(field.label)}:</Text>
              {value ? (
                <Text style={{ marginLeft: 4 }}>{sanitizeText(value)}</Text>
              ) : (
                <View style={{ flex: 1, borderBottom: LIGHT, marginLeft: 4, height: 12 }} />
              )}
            </View>
          )
        })}
      </View>

      {test.header.note ? (
        <Text style={{ marginBottom: 6, fontStyle: 'italic', color: '#333' }}>
          {t('pdf:header.note', { note: sanitizeText(test.header.note) })}
        </Text>
      ) : null}

      {config.header.rule ? (
        <View style={{ borderBottom: `1pt solid ${config.theme.accent}`, marginTop: 2 }} />
      ) : null}
    </View>
  )
}

function QuestionView({
  item,
  question,
  index,
  config,
  graded,
  variant,
  assets,
  filled,
}: {
  item: ResolvedTestItem
  question: Question
  index: number
  config: TemplateConfig
  graded: boolean
  variant: 'A' | 'B'
  assets: Record<string, string>
  filled: boolean
}) {
  const style = resolveQuestionStyle(config, question.type)
  const label = questionLabel(index, config.numbering)
  const points = item.pointsOverride ?? question.points
  const showPoints = config.showPoints && graded
  // Partial scoring belongs to the teacher's filled-in copy only, never to the pupils' paper.
  const scoring = filled && graded ? formatPartialScoring(question, points) : null
  const prompt = (question.payload as { prompt?: string }).prompt ?? ''

  return (
    <View
      style={{
        marginTop: style.spacingBefore,
        border: style.boxed ? `0.8pt solid ${config.theme.border}` : undefined,
        borderRadius: style.boxed ? config.theme.radius : 0,
        padding: style.boxed ? 6 : 0,
      }}
      wrap={question.type === 'open'}
    >
      <View style={{ flexDirection: 'row' }}>
        {label && config.theme.numberBadge ? (
          // The number in a filled circle — the label without its punctuation.
          <View
            style={{
              width: 16,
              height: 16,
              borderRadius: 8,
              backgroundColor: config.theme.accent,
              alignItems: 'center',
              justifyContent: 'center',
              marginRight: 6,
            }}
          >
            <Text style={{ color: '#ffffff', fontWeight: 'bold', fontSize: 8.5, lineHeight: 1 }}>{String(index + 1)}</Text>
          </View>
        ) : label && !hasMath(prompt) ? (
          <Text style={{ fontWeight: 'bold', marginRight: 5 }}>{label}</Text>
        ) : null}
        <MathText
          // Next to a tall fraction the number would sit too high; inside the text it lines up.
          text={label && hasMath(prompt) && !config.theme.numberBadge ? `${label} ${prompt}` : prompt}
          style={{ flex: 1, fontWeight: 'bold' }} fontSize={config.page.fontSize} />
        {showPoints ? (
          <Text style={{ fontSize: 8 * config.page.textScale, color: '#555', marginLeft: 6 }}>
            {t('pdf:points', { points: formatPoints(points) })}
          </Text>
        ) : null}
      </View>
      <QuestionBody
        linesOverride={item.linesOverride}
        question={question}
        style={style}
        config={config}
        variant={variant}
        assets={assets}
        filled={filled}
      />
      {scoring ? <Text style={{ fontSize: 8, color: '#555', marginTop: 3 }}>{scoring}</Text> : null}
    </View>
  )
}

/**
 * A puzzle in a test. Title, instructions and grid (for a cryptogram the
 * phrase boxes) are always unbreakable — a grid split by a page break is
 * useless. When the puzzle fits a page by estimate (`keepTogether`), it stays
 * together as a whole and moves to the next page if needed. A taller puzzle
 * breaks by rows of the word list, crossword and clues; kept whole, react-pdf
 * would squash it onto one page.
 */
export function PuzzleView({
  puzzle,
  config,
  showTitle,
  showInstructions,
  keepTogether,
  solved = false,
}: {
  puzzle: PuzzleContent
  config: TemplateConfig
  showTitle: boolean
  showInstructions: boolean
  keepTogether: boolean
  /** The teacher's filled-in copy shows the puzzle solved in place. */
  solved?: boolean
}) {
  const body = (
    <PuzzleBody
      puzzle={puzzle}
      solved={solved}
      // When kept together as a whole, the wrapper carries the space above. Without
      // title and instructions (a standalone puzzle has them in the header) the
      // space below the header is enough.
      spacingBefore={keepTogether || (!showTitle && !showInstructions) ? 0 : config.sectionStyle.spacingBefore}
      head={
        <>
          {showTitle ? (
            <Text style={{ fontSize: config.sectionStyle.fontSize, fontWeight: 'bold' }}>
              {sanitizeText(puzzle.title)}
            </Text>
          ) : null}
          {showInstructions ? (
            <Text style={{ fontStyle: 'italic', color: '#333' }}>{sanitizeText(puzzleInstructions(puzzle))}</Text>
          ) : null}
        </>
      }
    />
  )
  // A breakable puzzle is returned as a flat list of blocks directly into the
  // page (see `PuzzleBody`) — no wrapping `View`.
  return keepTogether ? (
    <View style={{ marginTop: config.sectionStyle.spacingBefore }} wrap={false}>
      {body}
    </View>
  ) : (
    body
  )
}

function KeyPage({
  test,
  config,
  items,
  variant,
  title,
  totalPoints,
  gradeScale,
  protectionLayer,
  qrMark,
}: {
  test: RenderableTest['test']
  config: TemplateConfig
  items: ResolvedTestItem[]
  variant: 'A' | 'B'
  /** Title with the variant letter when the test has two variants. */
  title: string
  totalPoints: number
  gradeScale: RenderableTest['gradeScale']
  /** The key leaks the answers — the most valuable page to trace, so it is protected too. */
  protectionLayer: ReactNode
  qrMark: ReactNode
}) {
  let index = -1
  return (
    <Page
      size="A4"
      style={{
        ...pagePadding(config),
        fontFamily: [config.page.fontFamily, MATH_FONT],
        fontSize: config.page.fontSize,
        lineHeight: config.page.lineHeight,
        color: '#111',
      }}
    >
      {protectionLayer}
      <Text style={{ fontSize: 14, fontWeight: 'bold', marginBottom: 2 }}>
        {t('pdf:key.title', { title: sanitizeText(title) })}
      </Text>
      {test.graded ? (
        <View style={{ marginBottom: 10 }}>
          <Text style={{ fontSize: 9, color: '#555' }}>
            {t('pdf:key.totalPoints', { points: formatPoints(totalPoints) })}
          </Text>
          {/* The school's grade table for this total, so the teacher grades straight from the key. */}
          {formatGradeBoundaries(totalPoints, gradeScale) ? (
            <Text style={{ fontSize: 9, color: '#555' }}>{formatGradeBoundaries(totalPoints, gradeScale)}</Text>
          ) : null}
        </View>
      ) : (
        <View style={{ marginBottom: 10 }} />
      )}

      {items.map((item) => {
        if (item.kind === 'heading') {
          return (
            <Text key={item.id} style={{ marginTop: 10, fontWeight: 'bold' }}>
              {sanitizeText(item.text ?? '')}
            </Text>
          )
        }
        if (item.kind === 'puzzle' && item.puzzle) {
          return (
            // Only the title with the grid is unbreakable; the description of
            // where each word lies may break onto the next page for a large grid.
            <PuzzleBody
              key={item.id}
              puzzle={item.puzzle}
              solved
              spacingBefore={8}
              head={<Text style={{ fontWeight: 'bold' }}>{sanitizeText(t('pdf:key.solution', { title: item.puzzle.title }))}</Text>}
            />
          )
        }
        if (item.kind === 'table' && item.table) {
          return <TableBlock key={item.id} table={item.table} solved />
        }
        if (item.kind !== 'question' || !item.question) return null
        index += 1
        const question = item.question
        const points = item.pointsOverride ?? question.points
        const scoring = test.graded ? formatPartialScoring(question, points) : null
        const accepted = formatAcceptedAnswers(question)
        const answer = formatAnswer(question, variant)
        const number = questionLabel(index, config.numbering) || `${index + 1}.`
        const worth = test.graded ? ` ${t('pdf:points', { points: formatPoints(points) })}` : ''
        return (
          <View key={item.id} style={{ marginTop: 6 }} wrap={false}>
            {hasMath(answer) ? (
              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <Text style={{ fontWeight: 'bold', marginRight: 3 }}>{number}</Text>
                <MathText text={answer} fontSize={config.page.fontSize} />
                {worth ? <Text style={{ color: '#555', fontSize: 8, marginLeft: 3 }}>{worth.trim()}</Text> : null}
              </View>
            ) : (
              <Text>
                <Text style={{ fontWeight: 'bold' }}>{number} </Text>
                {sanitizeText(answer)}
                {worth ? <Text style={{ color: '#555', fontSize: 8 }}>{worth}</Text> : null}
              </Text>
            )}
            {accepted ? (
              <Text style={{ fontSize: 8, color: '#555', marginLeft: 14 }}>{sanitizeText(accepted)}</Text>
            ) : null}
            {question.explanation ? (
              <MathText text={question.explanation} style={{ fontSize: 8, color: '#555', marginLeft: 14 }} />
            ) : null}
            {scoring ? <Text style={{ fontSize: 8, color: '#555', marginLeft: 14 }}>{scoring}</Text> : null}
          </View>
        )
      })}
      {qrMark}
    </Page>
  )
}

function Footer({ title, editionId }: { title: string; editionId?: string }) {
  return (
    <View
      fixed
      style={{
        position: 'absolute',
        bottom: 14,
        left: 0,
        right: 0,
        flexDirection: 'row',
        justifyContent: 'space-between',
        paddingHorizontal: 40,
        // The line height inherited from the page gets multiplied by the font
        // size again on every page relayout for text with `render` (react-pdf
        // 4.9 converts already converted points as a multiplier). The page
        // number then grew to thousands of points and the footer slid off the
        // paper. An empty value means the natural height from font metrics,
        // which relayout does not change.
        lineHeight: '',
      }}
    >
      <Text style={{ fontSize: 8, color: '#777' }}>
        {sanitizeText(title)}
        {editionId ? `  ·  ${editionId}` : ''}
      </Text>
      <Text
        style={{ fontSize: 8, color: '#777' }}
        // Counted within the test only — key pages after it are not added to the total.
        render={({ subPageNumber, subPageTotalPages }) =>
          t('pdf:footer.page', { page: subPageNumber, total: subPageTotalPages })
        }
      />
    </View>
  )
}

/** Shapes in the page margins of a playful template, repeated on every page. */
function PageDecoration({ theme }: { theme: TemplateTheme }) {
  const shapes = decorationShapes(theme.decoration)
  if (shapes.length === 0) return null
  return (
    <Svg
      fixed
      width={PAGE_WIDTH}
      height={PAGE_HEIGHT}
      viewBox={`0 0 ${PAGE_WIDTH} ${PAGE_HEIGHT}`}
      style={{ position: 'absolute', top: 0, left: 0 }}
    >
      {shapes.map((shape, i) =>
        shape.kind === 'circle' ? (
          <Circle key={i} cx={shape.cx} cy={shape.cy} r={shape.r} fill={decorationColor(theme, shape.tone)} />
        ) : (
          <Path key={i} d={shape.d} fill={decorationColor(theme, shape.tone)} />
        ),
      )}
    </Svg>
  )
}
