export interface ParsedSandboxMetrics {
  exposureAtRiskUsd: number | null
  exposureTxCount: number | null
  totalTransactions: number | null
  totalVolumeUsd: number | null
  burstCount: number | null
  burstSpanSeconds: number | null
  burstAccountId: string | null
  structuringCount: number | null
  structuringTotalUsd: number | null
  duplicateRefs: Array<{ refId: string; txIds: string[] }>
  accountChanges: Array<{ beneficiary: string; accounts: string[] }>
  hasStructuredData: boolean
}

export interface ParsedBriefSection {
  title: string
  bullets: string[]
  codeBlock?: string
}

const PATTERN_LABELS: Record<string, string> = {
  clean_legitimate: 'Legitimate Payment',
  invoice_spoofing: 'Invoice Spoofing',
  receipt_tampering: 'Receipt Tampering',
  urgency_social_engineering: 'Urgency Scam',
  other: 'Needs Manual Review',
}

const ROUTE_LABELS: Record<string, string> = {
  auto_clear: 'Safe to Clear',
  sandbox_audit: 'Deep Audit Needed',
  immediate_hold: 'Hold Funds Immediately',
  other: 'Manual Review',
}

const DECISION_LABELS: Record<string, string> = {
  HOLD_AND_ESCALATE: 'Payment Held & Escalated',
  REQUEST_VERIFICATION: 'Callback Verification Requested',
  APPROVE_PAYMENT: 'Payment Approved & Released',
}

export function formatPattern(key: string): string {
  return PATTERN_LABELS[key] || key.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())
}

export function formatRoute(key: string): string {
  return ROUTE_LABELS[key] || key.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())
}

export function formatDecision(key: string | null | undefined): string {
  if (!key) return 'Awaiting Decision'
  return DECISION_LABELS[key] || key.replace(/_/g, ' ')
}

export function formatCurrency(amount: number | null | undefined): string {
  if (amount == null || Number.isNaN(amount)) return '—'
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: amount % 1 === 0 ? 0 : 2,
  }).format(amount)
}

export function formatDuration(seconds: number | null | undefined): string {
  if (seconds == null || Number.isNaN(seconds)) return ''
  if (seconds < 60) return `${Math.round(seconds)} sec`
  const mins = (seconds / 60).toFixed(1)
  return `${mins} min`
}

function findNumber(obj: Record<string, unknown>, keys: string[]): number | null {
  for (const k of keys) {
    const val = obj[k]
    if (typeof val === 'number' && !Number.isNaN(val)) return val
  }
  return null
}

/**
 * Extracts verified JSON audit numbers from the Linux Sandbox output text.
 * Gracefully falls back when custom CSVs produce different JSON schemas.
 */
export function parseSandboxMetrics(outputText: string | null | undefined): ParsedSandboxMetrics {
  const empty: ParsedSandboxMetrics = {
    exposureAtRiskUsd: null,
    exposureTxCount: null,
    totalTransactions: null,
    totalVolumeUsd: null,
    burstCount: null,
    burstSpanSeconds: null,
    burstAccountId: null,
    structuringCount: null,
    structuringTotalUsd: null,
    duplicateRefs: [],
    accountChanges: [],
    hasStructuredData: false,
  }
  if (!outputText) return empty

  const jsonMatch = outputText.match(/```json\s*([\s\S]*?)```/i)
  if (!jsonMatch) return empty

  try {
    const data = JSON.parse(jsonMatch[1]) as Record<string, unknown>

    const exposureAtRiskUsd = findNumber(data, [
      'exposure_at_risk_usd',
      'exposure_at_risk',
      'flagged_exposure_usd',
    ])
    const exposureTxIds = Array.isArray(data.exposure_tx_ids) ? data.exposure_tx_ids : null
    const totalTransactions = findNumber(data, ['total_transactions', 'tx_count', 'transaction_count'])
    const totalVolumeUsd = findNumber(data, ['total_volume_usd', 'total_volume'])

    let burstCount: number | null = null
    let burstSpanSeconds: number | null = null
    let burstAccountId: string | null = null
    const bursts = data.velocity_bursts_10min || data.velocity_bursts
    if (Array.isArray(bursts) && bursts.length > 0 && typeof bursts[0] === 'object' && bursts[0]) {
      const b = bursts[0] as Record<string, unknown>
      burstCount = findNumber(b, ['count', 'tx_count'])
      burstSpanSeconds = findNumber(b, ['span_seconds', 'duration_seconds'])
      burstAccountId = typeof b.account_id === 'string' ? b.account_id : null
    }

    let structuringCount: number | null = null
    let structuringTotalUsd: number | null = null
    const structuring = data.structuring_flags
    if (structuring && typeof structuring === 'object' && !Array.isArray(structuring)) {
      const s = structuring as Record<string, unknown>
      structuringCount = findNumber(s, ['count', 'tx_count'])
      structuringTotalUsd = findNumber(s, ['total_usd', 'total_amount'])
    } else if (Array.isArray(structuring)) {
      structuringCount = structuring.length
    }

    const duplicateRefs: Array<{ refId: string; txIds: string[] }> = []
    const dupObj = data.duplicate_reference_ids
    if (dupObj && typeof dupObj === 'object' && !Array.isArray(dupObj)) {
      for (const [refId, ids] of Object.entries(dupObj as Record<string, unknown>)) {
        if (Array.isArray(ids)) {
          duplicateRefs.push({ refId, txIds: ids.map(String) })
        }
      }
    }

    const accountChanges: Array<{ beneficiary: string; accounts: string[] }> = []
    const acctObj = data.beneficiary_account_changes
    if (acctObj && typeof acctObj === 'object' && !Array.isArray(acctObj)) {
      for (const [beneficiary, accts] of Object.entries(acctObj as Record<string, unknown>)) {
        if (Array.isArray(accts)) {
          accountChanges.push({ beneficiary, accounts: accts.map(String) })
        }
      }
    }

    const hasStructuredData =
      exposureAtRiskUsd !== null ||
      totalTransactions !== null ||
      burstCount !== null ||
      structuringCount !== null

    return {
      exposureAtRiskUsd,
      exposureTxCount: exposureTxIds ? exposureTxIds.length : structuringCount,
      totalTransactions,
      totalVolumeUsd,
      burstCount,
      burstSpanSeconds,
      burstAccountId,
      structuringCount,
      structuringTotalUsd,
      duplicateRefs,
      accountChanges,
      hasStructuredData,
    }
  } catch {
    return empty
  }
}

function cleanMarkdownInline(line: string): string {
  return line
    .replace(/^[-*•]\s*/, '')
    .replace(/\*\*(.*?)\*\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .trim()
}

export function parseAnalystBrief(briefText: string | null | undefined): {
  modelNote: string | null
  summaryVerdict: string | null
  keyReasons: string[]
  guardrailCode: string | null
  sections: ParsedBriefSection[]
} {
  if (!briefText) {
    return { modelNote: null, summaryVerdict: null, keyReasons: [], guardrailCode: null, sections: [] }
  }

  let text = briefText.trim()
  let modelNote: string | null = null

  const noteMatch = text.match(/^\*\[(.*?)\]\*\s*/)
  if (noteMatch) {
    modelNote = noteMatch[1]
    text = text.slice(noteMatch[0].length).trim()
  }

  let guardrailCode: string | null = null
  const codeMatch = text.match(/```(?:python|sql)?\s*([\s\S]*?)```/i)
  if (codeMatch) {
    guardrailCode = codeMatch[1].trim()
  }

  const textNoCode = text.replace(/```[\s\S]*?```/g, '').trim()
  const rawChunks = textNoCode.split(/^###\s+/m).filter((c) => c.trim())

  const sections: ParsedBriefSection[] = rawChunks.map((chunk) => {
    const lines = chunk.split('\n').map((l) => l.trim()).filter(Boolean)
    const rawTitle = (lines[0] || 'Summary').replace(/^\d+\.\s*/, '').replace(/\*\*/g, '')
    const bullets = lines.slice(1).map(cleanMarkdownInline).filter(Boolean)
    return { title: rawTitle, bullets }
  })

  const verdictSection = sections.find((s) => s.title.toLowerCase().includes('verdict'))
  const summaryVerdict =
    verdictSection?.bullets.find((b) => b.toLowerCase().startsWith('recommended action:'))?.replace(/^recommended action:\s*/i, '') ||
    verdictSection?.bullets[1] ||
    verdictSection?.bullets[0] ||
    null

  const quantSection = sections.find((s) => s.title.toLowerCase().includes('quantitative') || s.title.toLowerCase().includes('red flag'))
  const signalSection = sections.find((s) => s.title.toLowerCase().includes('visual') || s.title.toLowerCase().includes('signal'))

  const keyReasons = [
    ...(quantSection?.bullets || []),
    ...(signalSection?.bullets.slice(0, 2) || []),
  ].slice(0, 6)

  return { modelNote, summaryVerdict, keyReasons, guardrailCode, sections }
}
