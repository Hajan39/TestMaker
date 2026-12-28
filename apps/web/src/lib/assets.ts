import 'server-only'
import { and, eq, inArray } from 'drizzle-orm'
import { assets, db } from '@/db'
import type { AssetType } from './assetRules'
import { newId } from './ids'
import { inSchool, type Scope } from './user'

/** Images used in questions. Shared by the school like the bank itself. */

/** The type by the first bytes — what the browser claims about a file is not trusted. */
export function sniffImage(bytes: Uint8Array): AssetType | null {
  if ([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((byte, i) => bytes[i] === byte)) return 'image/png'
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg'
  return null
}

export async function saveAsset(scope: Scope, image: { mimeType: AssetType; bytes: Uint8Array }): Promise<string> {
  const id = newId()
  await db.insert(assets).values({
    id,
    schoolId: scope.schoolId,
    mimeType: image.mimeType,
    data: Buffer.from(image.bytes),
    sizeBytes: image.bytes.byteLength,
  })
  return id
}

export async function loadAsset(scope: Scope, id: string): Promise<{ mimeType: string; data: Buffer } | null> {
  const [row] = await db
    .select({ mimeType: assets.mimeType, data: assets.data })
    .from(assets)
    .where(and(inSchool(scope, assets), eq(assets.id, id)))
    .limit(1)
  return row ? { mimeType: row.mimeType, data: Buffer.from(row.data) } : null
}

/** Images as data URLs — what the PDF and Word renderers embed. */
export async function loadAssetData(scope: Scope, ids: Iterable<string>): Promise<Record<string, string>> {
  const wanted = [...new Set(ids)]
  if (wanted.length === 0) return {}
  const rows = await db
    .select()
    .from(assets)
    .where(and(inSchool(scope, assets), inArray(assets.id, wanted)))
  return Object.fromEntries(
    rows.map((row) => [row.id, `data:${row.mimeType};base64,${Buffer.from(row.data).toString('base64')}`]),
  )
}
