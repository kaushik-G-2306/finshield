/**
 * Deterministic local transaction ledger analyzer (Option A).
 *
 * Replaces the paid/preview remote Antigravity Linux sandbox for Stage 2 CSV
 * auditing with instant, exact, zero-cost JavaScript calculations. Outputs a
 * readable summary plus a fenced JSON block matching the exact schema expected
 * by `frontend/src/utils/parseAudit.ts` (`parseSandboxMetrics`).
 */

function splitCsvLine(line) {
  const fields = []
  let current = ''
  let inQuotes = false
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"'
        i++
      } else {
        inQuotes = !inQuotes
      }
    } else if (ch === ',' && !inQuotes) {
      fields.push(current.trim())
      current = ''
    } else {
      current += ch
    }
  }
  fields.push(current.trim())
  return fields
}

function parseCsvRows(csvContent) {
  const lines = String(csvContent || '')
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)

  if (lines.length < 2) return []

  const headers = splitCsvLine(lines[0]).map((h) => h.toLowerCase().trim())
  const rows = []
  for (let i = 1; i < lines.length; i++) {
    const values = splitCsvLine(lines[i])
    const row = {}
    for (let j = 0; j < headers.length; j++) {
      row[headers[j]] = values[j] ?? ''
    }
    rows.push(row)
  }
  return rows
}

function pick(row, keys, fallback = '') {
  for (const key of keys) {
    if (row[key] !== undefined && row[key] !== '') return row[key]
  }
  return fallback
}

function parseAmount(raw) {
  const cleaned = String(raw || '').replace(/[$,\s]/g, '')
  const num = Number.parseFloat(cleaned)
  return Number.isFinite(num) ? num : 0
}

function round2(value) {
  return Math.round(value * 100) / 100
}

function normalizeTransactions(csvContent) {
  const rawRows = parseCsvRows(csvContent)
  return rawRows.map((row, idx) => {
    const tsRaw = pick(row, ['timestamp_utc', 'timestamp', 'ts', 'date', 'created_at'])
    const tsMs = tsRaw ? Date.parse(tsRaw) : Number.NaN
    return {
      tx_id: pick(row, ['tx_id', 'transaction_id', 'id'], `ROW-${idx + 1}`),
      timestamp_utc: tsRaw,
      ts_ms: Number.isFinite(tsMs) ? tsMs : null,
      account_id: pick(row, ['account_id', 'from_account', 'source_account', 'account'], 'UNKNOWN'),
      beneficiary: pick(row, ['beneficiary', 'vendor', 'payee', 'merchant'], 'UNKNOWN'),
      beneficiary_acct: pick(
        row,
        ['beneficiary_acct', 'beneficiary_account', 'to_account', 'dest_account', 'acct'],
        ''
      ),
      amount_usd: parseAmount(pick(row, ['amount_usd', 'amount', 'value_usd', 'value'], '0')),
      reference_id: pick(row, ['reference_id', 'utr', 'ref_id', 'reference', 'invoice_id'], ''),
      channel: pick(row, ['channel', 'rail', 'method'], ''),
      status: pick(row, ['status', 'state'], '').toUpperCase(),
    }
  })
}

function findVelocityBursts(transactions, windowSeconds = 600) {
  const byAccount = new Map()
  for (const tx of transactions) {
    if (tx.ts_ms === null) continue
    if (!byAccount.has(tx.account_id)) byAccount.set(tx.account_id, [])
    byAccount.get(tx.account_id).push(tx)
  }

  const windowMs = windowSeconds * 1000
  const bursts = []

  for (const [accountId, list] of byAccount.entries()) {
    list.sort((a, b) => a.ts_ms - b.ts_ms)
    let i = 0
    while (i < list.length) {
      let j = i
      while (j + 1 < list.length && list[j + 1].ts_ms - list[i].ts_ms <= windowMs) {
        j++
      }
      const count = j - i + 1
      if (count >= 2) {
        const spanSeconds = Math.round((list[j].ts_ms - list[i].ts_ms) / 1000)
        const txIds = list.slice(i, j + 1).map((t) => t.tx_id)
        const totalUsd = round2(list.slice(i, j + 1).reduce((sum, t) => sum + t.amount_usd, 0))
        bursts.push({
          account_id: accountId,
          count,
          span_seconds: spanSeconds,
          total_usd: totalUsd,
          tx_ids: txIds,
        })
        i = j + 1
      } else {
        i++
      }
    }
  }

  bursts.sort((a, b) => b.count - a.count || a.span_seconds - b.span_seconds)
  return bursts
}

export function runLocalLedgerAudit({ caseTitle, csvContent }) {
  const t0 = Date.now()
  const transactions = normalizeTransactions(csvContent)

  const totalTransactions = transactions.length
  const totalVolumeUsd = round2(transactions.reduce((sum, tx) => sum + tx.amount_usd, 0))

  // 1. Velocity bursts: 2+ transactions within 10 minutes on the same account
  const velocityBursts = findVelocityBursts(transactions, 600)

  // 2. Structuring / split-transfer flags: 2+ transfers in [$9,000, $9,999.99]
  const structuringCandidates = transactions.filter(
    (tx) => tx.amount_usd >= 9000 && tx.amount_usd < 10000
  )
  const structuringTxns = structuringCandidates.length >= 2 ? structuringCandidates : []
  const structuringTotalUsd = round2(structuringTxns.reduce((sum, tx) => sum + tx.amount_usd, 0))

  // 3. Duplicate reference / UTR IDs
  const refGroups = new Map()
  for (const tx of transactions) {
    if (!tx.reference_id) continue
    if (!refGroups.has(tx.reference_id)) refGroups.set(tx.reference_id, [])
    refGroups.get(tx.reference_id).push(tx.tx_id)
  }
  const duplicateReferenceIds = {}
  const duplicateTxIds = new Set()
  for (const [refId, txIds] of refGroups.entries()) {
    if (txIds.length > 1) {
      duplicateReferenceIds[refId] = txIds
      for (const id of txIds) duplicateTxIds.add(id)
    }
  }

  // 4. Beneficiary account changes (sorted chronologically when timestamps exist)
  const chronological = [...transactions].sort((a, b) => {
    if (a.ts_ms === null && b.ts_ms === null) return 0
    if (a.ts_ms === null) return 1
    if (b.ts_ms === null) return -1
    return a.ts_ms - b.ts_ms
  })

  const beneficiaryAccounts = new Map()
  for (const tx of chronological) {
    if (!tx.beneficiary_acct) continue
    if (!beneficiaryAccounts.has(tx.beneficiary)) beneficiaryAccounts.set(tx.beneficiary, [])
    const accts = beneficiaryAccounts.get(tx.beneficiary)
    if (!accts.includes(tx.beneficiary_acct)) accts.push(tx.beneficiary_acct)
  }

  const beneficiaryAccountChanges = {}
  const changedAcctTxIds = new Set()
  for (const [beneficiary, accts] of beneficiaryAccounts.entries()) {
    if (accts.length > 1) {
      beneficiaryAccountChanges[beneficiary] = accts
      const baselineAcct = accts[0]
      for (const tx of chronological) {
        if (tx.beneficiary === beneficiary && tx.beneficiary_acct && tx.beneficiary_acct !== baselineAcct) {
          changedAcctTxIds.add(tx.tx_id)
        }
      }
    }
  }

  // 5. Newly introduced beneficiaries (for extra visibility on smurfing cases)
  const settledBeneficiaries = new Set(
    transactions.filter((tx) => tx.status === 'SETTLED').map((tx) => tx.beneficiary)
  )
  const newPendingBeneficiaries = [
    ...new Set(
      transactions
        .filter((tx) => tx.status !== 'SETTLED' && !settledBeneficiaries.has(tx.beneficiary))
        .map((tx) => tx.beneficiary)
    ),
  ]

  // 6. Exposure-at-Risk: union of all flagged transactions
  const flaggedTxIdSet = new Set()
  for (const b of velocityBursts) {
    for (const id of b.tx_ids) flaggedTxIdSet.add(id)
  }
  for (const tx of structuringTxns) flaggedTxIdSet.add(tx.tx_id)
  for (const id of duplicateTxIds) flaggedTxIdSet.add(id)
  for (const id of changedAcctTxIds) flaggedTxIdSet.add(id)

  const exposureTxIds = transactions.filter((tx) => flaggedTxIdSet.has(tx.tx_id)).map((tx) => tx.tx_id)
  const exposureAtRiskUsd = round2(
    transactions
      .filter((tx) => flaggedTxIdSet.has(tx.tx_id))
      .reduce((sum, tx) => sum + tx.amount_usd, 0)
  )

  const metrics = {
    total_transactions: totalTransactions,
    total_volume_usd: totalVolumeUsd,
    velocity_bursts_10min: velocityBursts,
    structuring_flags: {
      count: structuringTxns.length,
      total_usd: structuringTotalUsd,
      tx_ids: structuringTxns.map((tx) => tx.tx_id),
    },
    duplicate_reference_ids: duplicateReferenceIds,
    beneficiary_account_changes: beneficiaryAccountChanges,
    new_beneficiaries: newPendingBeneficiaries,
    exposure_at_risk_usd: exposureAtRiskUsd,
    exposure_tx_ids: exposureTxIds,
  }

  const summaryLines = [
    `Local Deterministic Ledger Audit — ${caseTitle}`,
    `Total Transactions: ${totalTransactions} | Total Volume: $${totalVolumeUsd.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
    `Exposure-at-Risk: $${exposureAtRiskUsd.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} (${exposureTxIds.length} flagged txns)`,
    velocityBursts.length
      ? `Velocity Bursts (10 min): ${velocityBursts.map((b) => `${b.count} txns on ${b.account_id} in ${b.span_seconds}s ($${b.total_usd.toLocaleString('en-US')})`).join('; ')}`
      : 'Velocity Bursts (10 min): None detected',
    structuringTxns.length
      ? `Structuring Flags ($9k–$9,999.99): ${structuringTxns.length} txns totaling $${structuringTotalUsd.toLocaleString('en-US')}`
      : 'Structuring Flags ($9k–$9,999.99): None detected',
    Object.keys(duplicateReferenceIds).length
      ? `Duplicate Reference IDs: ${Object.entries(duplicateReferenceIds).map(([ref, ids]) => `${ref} (${ids.join(', ')})`).join('; ')}`
      : 'Duplicate Reference IDs: None detected',
    Object.keys(beneficiaryAccountChanges).length
      ? `Beneficiary Account Changes: ${Object.entries(beneficiaryAccountChanges).map(([b, accts]) => `${b} (${accts.join(' -> ')})`).join('; ')}`
      : 'Beneficiary Account Changes: None detected',
    newPendingBeneficiaries.length
      ? `New Unsettled Beneficiaries: ${newPendingBeneficiaries.join(', ')}`
      : 'New Unsettled Beneficiaries: None detected',
    '',
    '```json',
    JSON.stringify(metrics, null, 2),
    '```',
  ]

  return {
    agent: 'local-deterministic-audit',
    model: 'pure-js-ledger-v1',
    environment_id: 'local',
    interaction_id: null,
    latency_ms: Math.max(1, Date.now() - t0),
    output_text: summaryLines.join('\n'),
  }
}
