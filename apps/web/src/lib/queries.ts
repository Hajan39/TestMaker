import type { NumberedQuestion } from '@/lib/tests'
import type { QueueCounts, QueueJob } from '@/lib/jobs'
import { jsonBody, requestJson } from '@/lib/requestJson'
import { t } from '@testmaker/core/i18n'

/**
 * Query keys and fetchers in one place, so components that show the same data
 * share one cache entry and one invalidation (`invalidateQueries({ queryKey: queryKeys.jobs.all })`).
 */
export const queryKeys = {
  jobs: {
    all: ['jobs'] as const,
    counts: ['jobs', 'counts'] as const,
    list: ['jobs', 'list'] as const,
  },
  library: {
    search: (needle: string) => ['library', 'search', needle] as const,
  },
  materials: {
    text: (id: string) => ['materials', 'text', id] as const,
  },
  tests: {
    /** `opener` is the dialog that asks — the id is known only once the test is saved. */
    questions: (opener: string) => ['tests', 'questions', opener] as const,
  },
}

export type JobCounts = Pick<QueueCounts, 'queued' | 'running' | 'error'> & { topicId?: string }

/** Counts for the toolbar indicator. */
export async function fetchJobCounts(): Promise<JobCounts> {
  const data = await requestJson<JobCounts>('/api/jobs', undefined, t('generation:queue.loadFailed'))
  return { running: data.running ?? 0, queued: data.queued ?? 0, error: data.error ?? 0, topicId: data.topicId }
}

export interface JobList {
  counts: QueueCounts
  jobs: QueueJob[]
}

/** The whole generation overview. */
export async function fetchJobList(): Promise<JobList> {
  const data = await requestJson<QueueCounts & { jobs: QueueJob[] }>(
    '/api/jobs?vypis=1',
    undefined,
    t('generation:queue.loadFailed'),
  )
  const { jobs = [], ...counts } = data
  return { counts: counts as QueueCounts, jobs }
}

/** Extracted text of one material, for its preview. */
export async function fetchMaterialText(id: string): Promise<string> {
  const data = await requestJson<{ text: string }>(
    `/api/materials/${encodeURIComponent(id)}/text`,
    undefined,
    t('library:materialPreview.loadFailed'),
  )
  return data.text ?? ''
}

/** Questions of a saved test with their numbers on paper. */
export async function fetchTestQuestions(testId: string): Promise<NumberedQuestion[]> {
  const data = await requestJson<{ questions: NumberedQuestion[] }>(
    `/api/tests/${encodeURIComponent(testId)}/questions`,
    undefined,
    t('tests:adjusted.loadFailed'),
  )
  return data.questions ?? []
}

export interface EditionAccessAnswer {
  recorded: boolean
  repeated: boolean
  at: string | null
}

/** The notice page behind the QR confirms an opening from a visible tab. */
export async function confirmEditionAccess(editionId: string, token: string): Promise<EditionAccessAnswer> {
  const data = await requestJson<EditionAccessAnswer>(
    `/api/vydani/${encodeURIComponent(editionId)}/pristup`,
    jsonBody('POST', { token }),
    t('tests:protection.notice.notRecorded'),
  )
  return { recorded: data.recorded === true, repeated: data.repeated === true, at: data.at ?? null }
}
