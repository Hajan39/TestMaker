import { Path, Svg, Text, View } from '@react-pdf/renderer'
import type { TemplateConfig } from '../schema/template'
import { PAGE_HEIGHT, PAGE_WIDTH } from './layout'
import { guillochePaths, microtextLine, qrPath, qrSize, watermarkLine, type PdfProtection } from './protection'
import { mm } from './styles'
import { sanitizeText } from './text'

/** Quiet blue-grey of security print: visible on a photo, invisible to a reader. */
const INK = '#5b6f8a'

/**
 * The protection layers of one page, drawn first so the test prints over them.
 * Everything is `fixed` and absolutely positioned: it repeats on every page
 * and takes no space, so the questions keep exactly the place they have
 * without protection. Order: guilloché background, watermark and microtext,
 * then (from the caller) the test content.
 */
export function ProtectionLayer({
  protection,
  title,
  qr,
  config,
}: {
  protection: PdfProtection
  title: string
  qr: boolean[][] | null
  config: TemplateConfig
}) {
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

      {qr ? <QrMark modules={qr} config={config} /> : null}
    </>
  )
}

/** QR in the top margin, right-aligned with the content edge — never over content. */
function QrMark({ modules, config }: { modules: boolean[][]; config: TemplateConfig }) {
  const marginTop = mm(config.page.marginTopMm)
  const size = qrSize(marginTop)
  if (size === 0) return null
  return (
    <Svg
      fixed
      width={size}
      height={size}
      viewBox={`0 0 ${modules.length} ${modules.length}`}
      style={{ position: 'absolute', top: (marginTop - size) / 2, right: mm(config.page.marginRightMm) }}
    >
      <Path d={qrPath(modules)} fill="#2b2f36" />
    </Svg>
  )
}
