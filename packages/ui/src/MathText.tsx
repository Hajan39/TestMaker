import { Fragment } from 'react'
import { hasMath, parseMath, type MathNode } from '@testmaker/core/math'

/**
 * Text with fractions and roots drawn as on paper (`pdf/MathText.tsx` in
 * core draws the same for the PDF). Text without a formula comes out as is.
 */
export function MathText({ text }: { text: string }) {
  return hasMath(text) ? <Nodes nodes={parseMath(text)} /> : <>{text}</>
}

function Nodes({ nodes }: { nodes: MathNode[] }) {
  return nodes.map((node, i) => {
    if (node.kind === 'text') return <Fragment key={i}>{node.text}</Fragment>
    if (node.kind === 'root') {
      return (
        <span key={i} className="inline-flex items-stretch whitespace-nowrap">
          <span className="self-center">{node.sign}</span>
          <span className="border-t border-current px-[0.1em]">
            <Nodes nodes={node.body} />
          </span>
        </span>
      )
    }
    return (
      <span key={i} className="mx-[0.15em] inline-flex flex-col items-center align-middle text-[0.88em] leading-tight">
        <span className="px-[0.2em]">
          <Nodes nodes={node.top} />
        </span>
        {/* Read aloud and copied as „1/2“; the bar itself is a border. */}
        <span className="sr-only">/</span>
        <span className="self-stretch border-t border-current px-[0.2em] text-center">
          <Nodes nodes={node.bottom} />
        </span>
      </span>
    )
  })
}
