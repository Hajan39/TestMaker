import { t } from '@testmaker/core/i18n'
import { CopiesError, renderTestCopies, renderTestPdf } from '@/lib/editions'
import { publicOrigin } from '@/lib/share'
import { withScope } from '@/lib/user'

export const runtime = 'nodejs'
export const maxDuration = 120

/**
 * Renders a test to PDF. `variant=A|B`; `filled=1` writes the correct answers
 * into the test (the teacher's copy); `key=1` appends the answer key page.
 * `kopie=N` makes N unique copies of the pupil version in one file, each its
 * own protected edition; `varianty=A|B|stridat` says which variant each gets.
 */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return withScope(async (account) => {
  const { id } = await params
  const url = new URL(request.url)
  const variant = url.searchParams.get('variant') === 'B' ? 'B' : 'A'
  const withKey = url.searchParams.get('key') === '1'
  const filled = url.searchParams.get('filled') === '1'
  const copies = url.searchParams.get('kopie')

  if (copies !== null) {
    const mode = url.searchParams.get('varianty')
    try {
      const pdf = await renderTestCopies(account, id, {
        count: Number(copies),
        variant: mode === 'B' || mode === 'stridat' ? mode : 'A',
        origin: publicOrigin(request),
      })
      if (!pdf) return new Response(t('tests:api.testNotFound'), { status: 404 })
      const safeTitle = pdf.title.replace(/[^\p{L}\p{N} _-]/gu, '').trim() || 'test'
      return pdfResponse(pdf.buffer, `${safeTitle} ${t('tests:pdfFile.copiesSuffix', { count: Number(copies) })}.pdf`)
    } catch (error) {
      if (error instanceof CopiesError) return Response.json({ error: error.message }, { status: error.status })
      throw error
    }
  }

  // Someone else's test can't get here even with a guessed id: `renderTestPdf`
  // only lets through own or shared ones.
  const pdf = await renderTestPdf(account, id, { variant, withKey, filled, origin: publicOrigin(request) })
  if (!pdf) return new Response(t('tests:api.testNotFound'), { status: 404 })

  const { buffer } = pdf
  const safeTitle = pdf.title.replace(/[^\p{L}\p{N} _-]/gu, '').trim() || 'test'
  const suffix = filled ? t('tests:pdfFile.filledSuffix') : withKey ? t('tests:pdfFile.keySuffix') : ''
  const fileName = `${safeTitle} ${variant}${suffix}.pdf`

  return pdfResponse(buffer, fileName)
  })
}

function pdfResponse(buffer: Buffer, fileName: string): Response {
  return new Response(new Uint8Array(buffer), {
    headers: {
      'content-type': 'application/pdf',
      'content-disposition': `inline; filename*=UTF-8''${encodeURIComponent(fileName)}`,
      'cache-control': 'no-store',
    },
  })
}
