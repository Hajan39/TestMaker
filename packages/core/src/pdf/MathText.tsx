import { Text, View } from '@react-pdf/renderer'
import { hasMath, parseMath, type MathNode } from '../math/rich'
import { sanitizeText } from './text'

// Loose on purpose: the keys are split between the block and its words below.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Style = Record<string, any>

/** Layout properties that belong to the whole block, not to its single words. */
const BLOCK = ['flex', 'width', 'marginTop', 'marginBottom', 'marginLeft', 'marginRight', 'paddingRight'] as const

function split(style: Style): { block: Style; text: Style } {
  const block: Record<string, unknown> = {}
  const text: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(style)) {
    ;((BLOCK as readonly string[]).includes(key) ? block : text)[key] = value
  }
  return { block: block as Style, text: text as Style }
}

/**
 * User text on paper, with fractions one above the other and roots with a
 * bar. react-pdf cannot put boxes inside a line of text, so a text with a
 * formula is laid out word by word; any other text stays a plain `Text`.
 */
export function MathText({ text, style = {}, fontSize = 10 }: { text: string; style?: Style; fontSize?: number }) {
  if (!hasMath(text)) return <Text style={style}>{sanitizeText(text)}</Text>
  const { block, text: textStyle } = split(style)
  const size = typeof textStyle.fontSize === 'number' ? textStyle.fontSize : fontSize
  return (
    <View style={block}>
      {text.split('\n').map((line, i) => (
        <View key={i} style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center' }}>
          <Nodes nodes={parseMath(line)} style={textStyle} size={size} />
        </View>
      ))}
    </View>
  )
}

function Nodes({ nodes, style, size }: { nodes: MathNode[]; style: Style; size: number }) {
  return (
    <>
      {nodes.map((node, i) => {
        if (node.kind === 'text') return <Words key={i} text={node.text} style={style} size={size} />
        if (node.kind === 'root') {
          return (
            <View key={i} style={{ flexDirection: 'row', alignItems: 'center' }}>
              <Text style={{ ...style, fontSize: size * 1.15, lineHeight: 1 }}>{node.sign}</Text>
              <View
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  borderTop: `0.7pt solid ${style.color ?? '#111'}`,
                  paddingTop: 1,
                  paddingHorizontal: 1,
                }}
              >
                <Nodes nodes={node.body} style={style} size={size} />
              </View>
            </View>
          )
        }
        const inner = { ...style, fontSize: size * 0.88, lineHeight: 1.1 }
        const line = { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 2 } as const
        return (
          <View key={i} style={{ marginHorizontal: 1.5, marginVertical: 1, alignItems: 'stretch' }}>
            <View style={line}>
              <Nodes nodes={node.top} style={inner} size={size * 0.88} />
            </View>
            <View style={{ ...line, borderTop: `0.7pt solid ${style.color ?? '#111'}`, paddingTop: 1.5 }}>
              <Nodes nodes={node.bottom} style={inner} size={size * 0.88} />
            </View>
          </View>
        )
      })}
    </>
  )
}

/** Words as separate boxes, so the line can break between them; spaces become margins. */
function Words({ text, style, size }: { text: string; style: Style; size: number }) {
  const space = size * 0.27
  return (
    <>
      {/* The space follows its word, so a wrapped line starts at the margin. */}
      {[...text.matchAll(/([^ \t]*)([ \t]*)/g)].map(([whole, word = '', after = ''], i) =>
        whole ? (
          <Text key={i} style={{ ...style, marginRight: after ? space : 0 }}>
            {sanitizeText(word)}
          </Text>
        ) : null,
      )}
    </>
  )
}
