import { Path, Svg, Text, View } from '@react-pdf/renderer'
import type { TemplateConfig } from '../schema/template'
import { PAGE_HEIGHT, PAGE_WIDTH } from './layout'
import { guillochePaths, microtextLine, qrPath, qrSize, watermarkLine, type PdfProtection } from './protection'
import { mm } from './styles'
import { sanitizeText } from './text'

/** Quiet blue-grey of security print: visible on a photo, invisible to a reader. */
const INK = '#5b6f8a'

/** Edition id beside the QR on pages without a footer — the footer's own size. */
const ID_LABEL_SIZE = 8

/**
 * The protection layers of one page, drawn first so the test prints over them.
 * Everything is `fixed` and absolutely positioned: it repeats on every page
 * and takes no space, so the questions keep exactly the place they have
 * without protection. Order: guilloché background, watermark and microtext,
 * then (from the caller) the test content.
 */
export function ProtectionLayer({ protection, title }: { protection: PdfProtection; title: string }) {
  const watermark = sanitizeText(watermarkLine(protection, title))
  const micro = sanitizeText(microtextLine(protection))
  // Enough rows to cover the page once the square is turned by 30°.
  const side = Math.ceil(Math.hypot(PAGE_WIDTH, PAGE_HEIGHT)) + 40
  const rows = Math.ceil(side / 46)
  return (
    <>
      <Svg
        fixed
        width={PAGE_WIDTH}
        height={PAGE_HEIGHT}
        viewBox={`0 0 ${PAGE_WIDTH} ${PAGE_HEIGHT}`}
        style={{ position: 'absolute', top: 0, left: 0 }}
      >
        {guillochePaths(protection.editionId).map((d, index) => (
          <Path key={index} d={d} stroke={INK} strokeWidth={0.3} strokeOpacity={0.16} fill="none" />
        ))}
      </Svg>

      {/* A square larger than the page, centred on it and turned — the
          diagonal rows then reach every corner, so a crop of one question
          still carries the school, the test and the edition id. */}
      <View
        fixed
        style={{
          position: 'absolute',
          width: side,
          height: side,
          left: (PAGE_WIDTH - side) / 2,
          top: (PAGE_HEIGHT - side) / 2,
          transform: 'rotate(-30deg)',
          lineHeight: 1,
        }}
      >
        {Array.from({ length: rows }, (_, row) => (
          <Text
            key={row}
            style={{
              height: 46,
              paddingLeft: (row % 2) * 90,
              fontSize: 9,
              color: INK,
              opacity: 0.13,
              maxLines: 1,
            }}
          >
            {Array.from({ length: 6 }, () => watermark).join('        ')}
          </Text>
        ))}
      </View>

      {/* Microtext in all four margins: a trace that survives a tight crop
          of the edge, outside the space where pupils write. */}
      {(['top', 'bottom'] as const).map((edge) => (
        <Text
          key={edge}
          fixed
          style={{
            position: 'absolute',
            [edge]: 4,
            left: 12,
            right: 12,
            height: 5,
            fontSize: 3.6,
            lineHeight: 1,
            color: INK,
            opacity: 0.5,
            maxLines: 1,
          }}
        >
          {micro}
        </Text>
      ))}
      {([4, PAGE_WIDTH - 9] as const).map((x) => (
        <View
          key={x}
          fixed
          style={{
            position: 'absolute',
            left: x - PAGE_HEIGHT / 2 + 2.5,
            top: PAGE_HEIGHT / 2 - 2.5,
            width: PAGE_HEIGHT,
            height: 5,
            transform: 'rotate(-90deg)',
          }}
        >
          <Text style={{ fontSize: 3.6, lineHeight: 1, color: INK, opacity: 0.5, maxLines: 1 }}>{micro}</Text>
        </View>
      ))}
    </>
  )
}

/**
 * QR in the top margin, right-aligned with the content edge — never over
 * content. A plain paper patch under it keeps the background pattern and the
 * watermark out of the code and gives it a quiet zone (up to the four modules
 * a reader expects), still within the margin. Drawn last on the page, over
 * the template's margin decorations — a wave or a star across the code made
 * it unreadable. On a page without a footer (`label`) the edition id sits
 * beside the code, still in the margin, so a photo of that page shows it too.
 */
export function QrMark({ modules, config, label }: { modules: boolean[][]; config: TemplateConfig; label?: string }) {
  const marginTop = mm(config.page.marginTopMm)
  const size = qrSize(marginTop)
  if (size === 0) return null
  const top = (marginTop - size) / 2
  const right = mm(config.page.marginRightMm)
  const quiet = Math.min((4 * size) / modules.length, top, right)
  return (
    <>
      <View
        fixed
        style={{
          position: 'absolute',
          top: top - quiet,
          right: right - quiet,
          width: size + 2 * quiet,
          height: size + 2 * quiet,
          backgroundColor: '#ffffff',
        }}
      />
      <Svg
        fixed
        width={size}
        height={size}
        viewBox={`0 0 ${modules.length} ${modules.length}`}
        style={{ position: 'absolute', top, right }}
      >
        <Path d={qrPath(modules)} fill="#2b2f36" />
      </Svg>
      {label ? (
        // Bottom-aligned with the code, left of it, on its own paper patch so
        // the pattern behind does not eat it on a photo.
        <Text
          fixed
          style={{
            position: 'absolute',
            top: top + size - ID_LABEL_SIZE - 1,
            right: right + size + quiet,
            paddingHorizontal: 2,
            fontSize: ID_LABEL_SIZE,
            lineHeight: 1,
            color: '#555',
            backgroundColor: '#ffffff',
            maxLines: 1,
          }}
        >
          {label}
        </Text>
      ) : null}
    </>
  )
}
