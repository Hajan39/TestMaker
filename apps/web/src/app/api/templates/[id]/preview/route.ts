import { sampleRenderableTest } from '@testmaker/core/pdf'
import { renderTestToBuffer } from '@testmaker/core/pdf/node'
import { t } from '@testmaker/core/i18n'
import { loadAssetData } from '@/lib/assets'
import { loadGradeScale } from '@/lib/schools'
import { loadTemplate, templateImages } from '@/lib/templates'
import { withScope } from '@/lib/user'

export const runtime = 'nodejs'

/** Template preview: a sample test rendered with its settings. */
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  return withScope(async (account) => {
  const { id } = await params
  const graded = new URL(request.url).searchParams.get('graded') !== '0'

  const template = await loadTemplate(account, id)
  if (!template) return new Response(t('tests:api.templateNotFound'), { status: 404 })

  // The key of the sample prints the school's own grade scale, as a real test would.
  const { scale: gradeScale } = await loadGradeScale(account)
  const buffer = await renderTestToBuffer({
    ...sampleRenderableTest(template, graded),
    assets: await loadAssetData(account, templateImages(template)),
    gradeScale,
  })

  return new Response(new Uint8Array(buffer), {
    headers: {
      'content-type': 'application/pdf',
      'content-disposition': 'inline',
      // The preview only changes with the template; `TemplatePreview` adds a version to the URL.
      'cache-control': 'private, max-age=60',
    },
  })
  })
}
