import { z } from 'zod'
import { schoolLookSchema } from '@testmaker/core/schema'
import { t } from '@testmaker/core/i18n'
import { MANAGEMENT_ROLES } from '@/lib/role'
import { loadSchoolLook, saveSchoolLook } from '@/lib/schools'
import { withScope, writeAudit } from '@/lib/user'

export const runtime = 'nodejs'

/** `{ look }` stores the school's colours and logo; `{ look: null }` removes them. */
export async function PUT(request: Request) {
  return withScope(
    async (account) => {
      const parsed = z.object({ look: schoolLookSchema.nullable() }).safeParse(await request.json())
      if (!parsed.success) return Response.json({ error: t('admin:errors.invalidData') }, { status: 400 })

      const result = await saveSchoolLook(account, parsed.data.look)
      if (!result.ok) return Response.json({ error: result.error }, { status: result.status })

      await writeAudit({
        schoolId: account.schoolId,
        userId: account.userId,
        action: parsed.data.look ? 'vzhled-upraven' : 'vzhled-odebran',
        entity: 'school',
        entityId: account.schoolId,
      })
      return Response.json({ look: await loadSchoolLook(account) })
    },
    { role: MANAGEMENT_ROLES },
  )
}
