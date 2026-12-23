/** What both the browser and the server hold about question images. No database here. */

/** Printed images only: react-pdf and Word both read these two. */
export const ASSET_TYPES = ['image/png', 'image/jpeg'] as const
export type AssetType = (typeof ASSET_TYPES)[number]

/** Longest side in pixels — about 240 dots per inch across the whole page. */
export const ASSET_MAX_SIDE = 1_600
/** Images live in the database, so they stay small. */
export const ASSET_MAX_BYTES = 1_500_000

export const assetUrl = (id: string): string => `/api/assets/${encodeURIComponent(id)}`
