import crypto from 'node:crypto'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { DatabaseSync } from 'node:sqlite'
import express from 'express'
import cors from 'cors'
import multer from 'multer'
import dotenv from 'dotenv'
import { GoogleGenAI } from '@google/genai'
import { runLocalLedgerAudit } from './localAudit.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const SAMPLE_DIR = path.resolve(__dirname, '../sample_data')
const FRONTEND_DIST = path.resolve(__dirname, '../frontend/dist')

dotenv.config({ path: path.resolve(__dirname, '../backend/.env') })
dotenv.config({ path: path.resolve(__dirname, '../.env') })

const USE_REMOTE_SANDBOX = String(process.env.USE_REMOTE_SANDBOX || 'false').toLowerCase() === 'true'
const USE_PAID_MODELS = String(process.env.USE_PAID_MODELS || 'false').toLowerCase() === 'true'

const MODEL_IDS = {
  frontier_deep: 'gemini-4-carbon',
  frontier_fast: 'gemini-4-neon',
  fast_workhorse: 'gemini-4-hydrogen',
  text_fast_lite: 'gemini-3.5-flash-lite',
  decisions: 'gemini-decision-1',
  antigravity_agent: 'antigravity-preview-09-2026',
}

const SAMPLES = [
  {
    id: 'tampered_wire_structuring',
    title: 'Urgent Vendor Wire — Suspected Receipt Tampering + Structuring',
    risk_preview: 'High Risk Demo',
    context_note:
      "URGENT: Vendor 'Apex Logistics LLC' emailed a new wire confirmation claiming " +
      '$48,900 was already settled via split transfers and demanding immediate cargo release ' +
      'before 5 PM today. Bank account suffix changed from *4412 to *9908.',
    image_file: 'tampered_receipt.png',
    csv_file: 'suspicious_ledger.csv',
  },
  {
    id: 'clean_saas_invoice',
    title: 'Routine Monthly Cloud Infrastructure Settlement',
    risk_preview: 'Low Risk Demo',
    context_note:
      "Scheduled monthly invoice #INV-2026-1142 from verified vendor 'CloudScale Systems Inc.' " +
      'for $4,250.00 matching prior 6-month billing history and registered beneficiary account *7731.',
    image_file: 'clean_receipt.png',
    csv_file: 'clean_ledger.csv',
  },
]

// SQLite audit database (built into Node v24; uses /tmp on Cloud Run)
const dbPath =
  process.env.DB_PATH ||
  (process.env.NODE_ENV === 'production'
    ? path.join(os.tmpdir(), 'finshield_audit.db')
    : path.join(__dirname, 'finshield_audit.db'))
const db = new DatabaseSync(dbPath)
db.exec(`
  CREATE TABLE IF NOT EXISTS cases (
    id TEXT PRIMARY KEY,
    created_at TEXT NOT NULL,
    case_title TEXT NOT NULL,
    context_note TEXT NOT NULL,
    image_filename TEXT,
    csv_filename TEXT,
    csv_content TEXT,
    triage_json TEXT,
    sandbox_json TEXT,
    neon_brief TEXT,
    status TEXT NOT NULL DEFAULT 'PENDING_HUMAN_REVIEW',
    human_decision TEXT,
    analyst_name TEXT,
    analyst_rationale TEXT,
    decided_at TEXT
  )
`)

function hasApiKey() {
  return Boolean((process.env.GEMINI_API_KEY || '').trim())
}

function getBriefModelAttempts() {
  if (USE_PAID_MODELS) {
    return [
      { model: MODEL_IDS.frontier_fast, thinking: true },
      { model: MODEL_IDS.fast_workhorse, thinking: true },
      { model: MODEL_IDS.text_fast_lite, thinking: false },
    ]
  }
  return [
    { model: MODEL_IDS.fast_workhorse, thinking: true },
    { model: MODEL_IDS.text_fast_lite, thinking: false },
  ]
}

function formatApiError(prefix, err) {
  const msg = String(err?.message || err || 'Unknown error')
  const lower = msg.toLowerCase()
  if (
    lower.includes('api_key_invalid') ||
    lower.includes('api key not valid') ||
    lower.includes('api key expired') ||
    lower.includes('permission_denied') ||
    lower.includes('unauthenticated') ||
    msg.includes('401')
  ) {
    return `${prefix}: Invalid, expired, or revoked GEMINI_API_KEY. Create a fresh key at https://aistudio.google.com/apikey and update finshield/backend/.env. (${msg})`
  }
  return `${prefix}: ${msg}`
}

function getClients() {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim()
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not set in finshield/backend/.env')
  }
  const client = new GoogleGenAI({ apiKey })
  const betaClient = new GoogleGenAI({ apiKey, httpOptions: { apiVersion: 'v1beta' } })
  return { client, betaClient, apiKey }
}

function rowToCase(row) {
  if (!row) return null
  return {
    id: row.id,
    created_at: row.created_at,
    case_title: row.case_title,
    context_note: row.context_note,
    image_filename: row.image_filename,
    csv_filename: row.csv_filename,
    triage: row.triage_json ? JSON.parse(row.triage_json) : null,
    sandbox: row.sandbox_json ? JSON.parse(row.sandbox_json) : null,
    neon_brief: row.neon_brief,
    status: row.status,
    human_decision: row.human_decision,
    analyst_name: row.analyst_name,
    analyst_rationale: row.analyst_rationale,
    decided_at: row.decided_at,
  }
}

function extractOutputText(interaction) {
  if (!interaction) return ''
  if (typeof interaction.output_text === 'string' && interaction.output_text) {
    return interaction.output_text
  }
  if (typeof interaction.outputText === 'string' && interaction.outputText) {
    return interaction.outputText
  }
  if (Array.isArray(interaction.outputs)) {
    const parts = interaction.outputs
      .filter((o) => o && typeof o.text === 'string')
      .map((o) => o.text)
    if (parts.length) return parts.join('\n')
  }
  return JSON.stringify(interaction, null, 2)
}

async function runDecisionsTriage({ contextNote, imageBytes, imageMimeType, imageFilename }) {
  const { client, betaClient, apiKey } = getClients()
  const t0 = Date.now()

  const inputItems = []
  if (imageBytes && imageMimeType) {
    const tmpPath = path.join(os.tmpdir(), `finshield_${Date.now()}_${imageFilename || 'evidence.png'}`)
    fs.writeFileSync(tmpPath, imageBytes)
    try {
      const uploaded = await client.files.upload({ file: tmpPath, config: { mimeType: imageMimeType } })
      inputItems.push({
        type: 'image',
        uri: uploaded.uri,
        mime_type: imageMimeType,
      })
    } finally {
      fs.rmSync(tmpPath, { force: true })
    }
  }

  inputItems.push({
    type: 'text',
    text: `Payment operations fraud triage submission:\n${contextNote}`,
  })

  const questions = {
    is_fraud_or_tampered: {
      type: 'noul',
      instructions:
        'Does this payment proof, invoice, or message show signs of tampering, spoofing, social engineering, or payment fraud?',
    },
    fraud_pattern: {
      type: 'choice',
      instructions: 'Which primary fraud or risk pattern best describes this submission?',
      criteria: {
        clean_legitimate: 'Consistent metadata, normal vendor details, and no tampering or pressure tactics.',
        invoice_spoofing: 'Changed bank details, mismatched vendor domain, or forged invoice layout.',
        receipt_tampering:
          'Altered payment amount, mismatched font/alignment, duplicate or fabricated UTR/reference ID.',
        urgency_social_engineering:
          'Artificial urgency, bypass-approval pressure, or spoofed executive request.',
        other: 'Unreadable, unrelated, or ambiguous evidence requiring human review.',
      },
    },
    risk_severity: {
      type: 'score',
      instructions: 'Rate the operational financial risk of releasing funds based on this evidence.',
      criteria: [
        'Low risk: consistent payment evidence safe for standard processing.',
        'Elevated risk: anomalies detected; run quantitative ledger audit in sandbox before release.',
        'Critical fraud risk: high likelihood of tampering or scam; hold funds immediately pending human review.',
      ],
    },
    route_to: {
      type: 'choice',
      instructions: 'Which operational workflow should handle this case next?',
      criteria: {
        auto_clear: 'High confidence legitimate transaction with zero red flags.',
        sandbox_audit: 'Needs quantitative Python ledger verification (velocity, structuring, duplicates).',
        immediate_hold: 'Strong fraud indicators; hold payout and escalate to fraud analyst immediately.',
        other: 'Insufficient or unclear evidence; route to human analyst.',
      },
    },
  }

  let decision
  if (betaClient.decisions && typeof betaClient.decisions.create === 'function') {
    decision = await betaClient.decisions.create({
      model: MODEL_IDS.decisions,
      input: inputItems,
      questions,
    })
  } else {
    const resp = await fetch('https://generativelanguage.googleapis.com/v1beta/decisions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey,
      },
      body: JSON.stringify({
        model: MODEL_IDS.decisions,
        input: inputItems,
        questions,
      }),
    })
    const body = await resp.json()
    if (!resp.ok) {
      throw new Error(body?.error?.message || JSON.stringify(body))
    }
    decision = body
  }

  const latencyMs = Date.now() - t0
  const answers = decision.answers || {}
  const isFraud = answers.is_fraud_or_tampered || {}
  const pattern = answers.fraud_pattern || {}
  const severity = answers.risk_severity || {}
  const route = answers.route_to || {}

  const fraudProb = Number(isFraud.noul ?? 0)
  const routeConf = Number(route.confidence ?? 0)
  const routeChoice = String(route.choice ?? 'other')

  return {
    model: MODEL_IDS.decisions,
    latency_ms: latencyMs,
    is_fraud_or_tampered: {
      probability: Number(fraudProb.toFixed(4)),
      confidence: Number(Number(isFraud.confidence ?? 0).toFixed(4)),
    },
    fraud_pattern: {
      choice: String(pattern.choice ?? 'other'),
      confidence: Number(Number(pattern.confidence ?? 0).toFixed(4)),
      probabilities: pattern.probabilities || {},
    },
    risk_severity: {
      score: Number(Number(severity.score ?? 0).toFixed(4)),
      confidence: Number(Number(severity.confidence ?? 0).toFixed(4)),
    },
    route_to: {
      choice: routeChoice,
      confidence: Number(routeConf.toFixed(4)),
      probabilities: route.probabilities || {},
    },
    needs_escalation: routeConf < 0.8 || fraudProb > 0.4 || routeChoice !== 'auto_clear',
  }
}

async function runSandboxRiskAudit({ caseTitle, contextNote, csvContent, triageSummary }) {
  if (!USE_REMOTE_SANDBOX) {
    return runLocalLedgerAudit({ caseTitle, csvContent })
  }

  const { betaClient, apiKey } = getClients()
  const t0 = Date.now()

  const prompt =
    `Run one fast Python script in the sandbox to audit fraud metrics for case '${caseTitle}'.\n` +
    `Note: ${contextNote}\n` +
    `Decisions API summary: ${JSON.stringify(triageSummary)}\n\n` +
    'Write `ledger.csv` and run ONE concise Python script (stdlib `csv` + `datetime` + `statistics`, no pip installs) computing:\n' +
    '1. Total transactions & volume\n' +
    '2. Velocity burst (txns within 10 min on same account)\n' +
    '3. Structuring flags (repeated transfers just under $10,000)\n' +
    '4. Duplicate reference_ids & beneficiary account changes\n' +
    '5. Exact Exposure-at-Risk ($)\n' +
    'Print the short verified summary + JSON block immediately.\n\n' +
    `--- BEGIN ledger.csv ---\n${csvContent}\n--- END ledger.csv ---`

  async function invokeAgent(modelId) {
    const payload = {
      agent: MODEL_IDS.antigravity_agent,
      environment: 'remote',
      agent_config: {
        type: 'antigravity',
        model: modelId,
        max_total_tokens: 100000,
      },
      input: prompt,
    }
    if (betaClient.interactions && typeof betaClient.interactions.create === 'function') {
      return await betaClient.interactions.create(payload)
    }
    const resp = await fetch('https://generativelanguage.googleapis.com/v1beta/interactions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey,
      },
      body: JSON.stringify(payload),
    })
    const body = await resp.json()
    if (!resp.ok) throw new Error(body?.error?.message || JSON.stringify(body))
    return body
  }

  let run
  let usedModel = MODEL_IDS.fast_workhorse
  try {
    run = await invokeAgent(MODEL_IDS.fast_workhorse)
  } catch (err) {
    const msg = String(err?.message || '')
    if (msg.includes('503') || msg.includes('high demand') || msg.includes('429')) {
      await new Promise((r) => setTimeout(r, 2000))
      try {
        run = await invokeAgent(MODEL_IDS.fast_workhorse)
      } catch {
        usedModel = MODEL_IDS.frontier_fast
        run = await invokeAgent(MODEL_IDS.frontier_fast)
      }
    } else {
      throw err
    }
  }

  return {
    agent: MODEL_IDS.antigravity_agent,
    model: usedModel,
    environment_id: run.environment_id || run.environmentId || null,
    interaction_id: run.id || null,
    latency_ms: Date.now() - t0,
    output_text: extractOutputText(run),
  }
}

async function runNeonRiskBrief({ caseTitle, contextNote, triageSummary, sandboxOutput }) {
  const { client, apiKey } = getClients()
  const prompt =
    'You are a senior financial fraud operations analyst.\n' +
    `Case: ${caseTitle}\n` +
    `Submission Note: ${contextNote}\n` +
    `Calibrated Decisions API Output: ${JSON.stringify(triageSummary)}\n` +
    `Verified Linux Sandbox Python Audit Output:\n${sandboxOutput}\n\n` +
    'Write a concise, decision-ready Analyst Risk Brief in Markdown with exactly 4 short sections:\n' +
    '1. **Verdict & Recommended Human Action** (Hold & Escalate vs. Approve vs. Request Docs — remind the analyst that human sign-off is required before any funds move).\n' +
    '2. **Verified Quantitative Red Flags** (cite ONLY exact numbers computed by the Python sandbox).\n' +
    '3. **Visual / Behavioral Signals** (tie back to the Decisions API rubric scores).\n' +
    '4. **Proposed Automated Guardrail Rule** (a 5-line SQL or Python velocity/structuring rule the ops team can deploy).'

  async function callModel(modelId, useThinking = true) {
    const bodyPayload = {
      model: modelId,
      input: prompt,
      ...(useThinking ? { generation_config: { thinking_level: 'high' } } : {}),
    }
    if (client.interactions && typeof client.interactions.create === 'function') {
      return await client.interactions.create(bodyPayload)
    }
    const resp = await fetch('https://generativelanguage.googleapis.com/v1/interactions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey,
      },
      body: JSON.stringify(bodyPayload),
    })
    const body = await resp.json()
    if (!resp.ok) throw new Error(body?.error?.message || JSON.stringify(body))
    return body
  }

  const attempts = getBriefModelAttempts()
  let lastErr = null
  for (let i = 0; i < attempts.length; i++) {
    const { model, thinking } = attempts[i]
    try {
      const response = await callModel(model, thinking)
      const text = extractOutputText(response)
      if (i === 0) return text
      return `*[Generated via ${model} — primary model returned temporary tier/demand limit]*\n\n` + text
    } catch (err) {
      lastErr = err
      const msg = String(err?.message || '')
      const lower = msg.toLowerCase()
      const isRetryable =
        msg.includes('429') ||
        msg.includes('503') ||
        msg.includes('403') ||
        msg.includes('404') ||
        lower.includes('free tier') ||
        lower.includes('high demand') ||
        lower.includes('quota') ||
        lower.includes('billing') ||
        lower.includes('permission') ||
        lower.includes('not found') ||
        lower.includes('limit')
      if (!isRetryable || i === attempts.length - 1) throw err
    }
  }
  throw lastErr
}

const app = express()
// Respect X-Forwarded-For behind Render / Cloud Run reverse proxies
app.set('trust proxy', 1)

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
})

const RATE_LIMIT_WINDOW_MS = Math.max(60_000, Number(process.env.RATE_LIMIT_WINDOW_MS || 15 * 60 * 1000))
const RATE_LIMIT_MAX_AI = Math.max(1, Number(process.env.RATE_LIMIT_MAX_AI || 10))
const RATE_LIMIT_MAX_WRITES = Math.max(1, Number(process.env.RATE_LIMIT_MAX_WRITES || 30))
const RATE_LIMIT_MAX_GLOBAL_AI_DAILY = Math.max(
  1,
  Number(process.env.RATE_LIMIT_MAX_GLOBAL_AI_DAILY || 100)
)
const DAY_MS = 24 * 60 * 60 * 1000

const rateBuckets = new Map()
let globalAiHits = []

function createRateLimiter({ name, max, windowMs, includeGlobalDailyCap = false }) {
  return (req, res, next) => {
    const now = Date.now()
    const clientIp = req.ip || req.socket?.remoteAddress || 'unknown'
    const key = `${name}:${clientIp}`

    const recent = (rateBuckets.get(key) || []).filter((ts) => now - ts < windowMs)
    if (recent.length >= max) {
      const retryAfterSec = Math.max(1, Math.ceil((recent[0] + windowMs - now) / 1000))
      res.set('Retry-After', String(retryAfterSec))
      return res.status(429).json({
        detail: `Rate limit reached (${max} requests per ${Math.round(windowMs / 60_000)} min). Please wait ${retryAfterSec}s and try again.`,
      })
    }

    if (includeGlobalDailyCap) {
      globalAiHits = globalAiHits.filter((ts) => now - ts < DAY_MS)
      if (globalAiHits.length >= RATE_LIMIT_MAX_GLOBAL_AI_DAILY) {
        const retryAfterSec = Math.max(1, Math.ceil((globalAiHits[0] + DAY_MS - now) / 1000))
        res.set('Retry-After', String(retryAfterSec))
        return res.status(429).json({
          detail: 'Daily demo quota reached to protect the API key. Please try again later.',
        })
      }
      globalAiHits.push(now)
    }

    recent.push(now)
    rateBuckets.set(key, recent)
    next()
  }
}

setInterval(() => {
  const now = Date.now()
  for (const [key, timestamps] of rateBuckets.entries()) {
    const active = timestamps.filter((ts) => now - ts < RATE_LIMIT_WINDOW_MS)
    if (active.length === 0) rateBuckets.delete(key)
    else rateBuckets.set(key, active)
  }
  globalAiHits = globalAiHits.filter((ts) => now - ts < DAY_MS)
}, 5 * 60 * 1000).unref()

const aiRateLimit = createRateLimiter({
  name: 'ai',
  max: RATE_LIMIT_MAX_AI,
  windowMs: RATE_LIMIT_WINDOW_MS,
  includeGlobalDailyCap: true,
})
const writeRateLimit = createRateLimiter({
  name: 'write',
  max: RATE_LIMIT_MAX_WRITES,
  windowMs: RATE_LIMIT_WINDOW_MS,
})

app.use(cors())
app.use(express.json({ limit: '1mb' }))

app.get('/api/health', (_req, res) => {
  res.json({
    status: 'ok',
    api_key_configured: hasApiKey(),
    sandbox_mode: USE_REMOTE_SANDBOX ? 'remote_agent' : 'local_deterministic',
    brief_models: getBriefModelAttempts().map((a) => a.model),
    rate_limit: {
      ai_per_ip: RATE_LIMIT_MAX_AI,
      window_minutes: Math.round(RATE_LIMIT_WINDOW_MS / 60_000),
      global_ai_daily: RATE_LIMIT_MAX_GLOBAL_AI_DAILY,
    },
    models: MODEL_IDS,
  })
})

app.get('/api/samples', (_req, res) => {
  res.json({ samples: SAMPLES })
})

app.get('/api/samples/:sampleId/image', (req, res) => {
  const sample = SAMPLES.find((s) => s.id === req.params.sampleId)
  if (!sample) return res.status(404).json({ detail: 'Sample not found' })
  const imgPath = path.join(SAMPLE_DIR, sample.image_file)
  if (!fs.existsSync(imgPath)) return res.status(404).json({ detail: 'Sample image missing' })
  res.sendFile(imgPath)
})

app.post(
  '/api/triage',
  aiRateLimit,
  upload.fields([
    { name: 'image', maxCount: 1 },
    { name: 'ledger_csv', maxCount: 1 },
  ]),
  async (req, res) => {
    if (!hasApiKey()) {
      return res.status(400).json({ detail: 'GEMINI_API_KEY is missing in finshield/backend/.env' })
    }

    try {
      const { case_title, context_note, sample_id } = req.body
      let imageBytes = null
      let imageMimeType = null
      let imageFilename = null
      let csvContent = null
      let csvFilename = null

      if (sample_id) {
        const sample = SAMPLES.find((s) => s.id === sample_id)
        if (!sample) return res.status(404).json({ detail: 'Unknown sample_id' })
        const imgPath = path.join(SAMPLE_DIR, sample.image_file)
        const csvPath = path.join(SAMPLE_DIR, sample.csv_file)
        if (fs.existsSync(imgPath)) {
          imageBytes = fs.readFileSync(imgPath)
          imageMimeType = 'image/png'
          imageFilename = sample.image_file
        }
        if (fs.existsSync(csvPath)) {
          csvContent = fs.readFileSync(csvPath, 'utf-8')
          csvFilename = sample.csv_file
        }
      }

      const uploadedImg = req.files?.image?.[0]
      if (uploadedImg) {
        imageBytes = uploadedImg.buffer
        imageMimeType = uploadedImg.mimetype || 'image/png'
        imageFilename = uploadedImg.originalname
      }

      const uploadedCsv = req.files?.ledger_csv?.[0]
      if (uploadedCsv) {
        csvContent = uploadedCsv.buffer.toString('utf-8')
        csvFilename = uploadedCsv.originalname
      }

      const triage = await runDecisionsTriage({
        contextNote: context_note || '',
        imageBytes,
        imageMimeType,
        imageFilename,
      })

      const caseId = `FS-${crypto.randomBytes(4).toString('hex').toUpperCase()}`
      const now = new Date().toISOString()
      const status = triage.needs_escalation ? 'TRIAGED_PENDING_AUDIT' : 'PENDING_HUMAN_REVIEW'

      db.prepare(
        `INSERT INTO cases (
          id, created_at, case_title, context_note, image_filename,
          csv_filename, csv_content, triage_json, status
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        caseId,
        now,
        case_title || 'Untitled Case',
        context_note || '',
        imageFilename,
        csvFilename,
        csvContent,
        JSON.stringify(triage),
        status
      )

      const saved = rowToCase(db.prepare('SELECT * FROM cases WHERE id = ?').get(caseId))
      res.json({ case: saved })
    } catch (err) {
      res.status(502).json({ detail: formatApiError('Gemini Decisions API error', err) })
    }
  }
)

app.post('/api/cases/:caseId/sandbox-audit', aiRateLimit, async (req, res) => {
  if (!hasApiKey()) {
    return res.status(400).json({ detail: 'GEMINI_API_KEY is missing in finshield/backend/.env' })
  }
  const row = db.prepare('SELECT * FROM cases WHERE id = ?').get(req.params.caseId)
  if (!row) return res.status(404).json({ detail: 'Case not found' })
  if (!row.csv_content) {
    return res.status(400).json({ detail: 'No transaction ledger CSV attached to this case.' })
  }

  try {
    const triageSummary = row.triage_json ? JSON.parse(row.triage_json) : {}
    const sandbox = await runSandboxRiskAudit({
      caseTitle: row.case_title,
      contextNote: row.context_note,
      csvContent: row.csv_content,
      triageSummary,
    })
    const neonBrief = await runNeonRiskBrief({
      caseTitle: row.case_title,
      contextNote: row.context_note,
      triageSummary,
      sandboxOutput: sandbox.output_text,
    })

    db.prepare(
      `UPDATE cases SET sandbox_json = ?, neon_brief = ?, status = 'PENDING_HUMAN_REVIEW' WHERE id = ?`
    ).run(JSON.stringify(sandbox), neonBrief, row.id)

    const updated = rowToCase(db.prepare('SELECT * FROM cases WHERE id = ?').get(row.id))
    res.json({ case: updated })
  } catch (err) {
    res.status(502).json({ detail: formatApiError('Gemini Sandbox/Brief error', err) })
  }
})

app.post('/api/cases/:caseId/decide', writeRateLimit, (req, res) => {
  const allowed = new Set(['HOLD_AND_ESCALATE', 'APPROVE_PAYMENT', 'REQUEST_VERIFICATION'])
  const { decision, analyst_name, rationale } = req.body || {}
  if (!allowed.has(decision)) {
    return res.status(400).json({ detail: 'Invalid decision value' })
  }
  const now = new Date().toISOString()
  const info = db
    .prepare(
      `UPDATE cases SET status = ?, human_decision = ?, analyst_name = ?,
       analyst_rationale = ?, decided_at = ? WHERE id = ?`
    )
    .run(
      `DECIDED_${decision}`,
      decision,
      (analyst_name || 'Ops Analyst').trim(),
      (rationale || 'Reviewed AI triage and sandbox audit.').trim(),
      now,
      req.params.caseId
    )

  if (info.changes === 0) return res.status(404).json({ detail: 'Case not found' })
  const updated = rowToCase(db.prepare('SELECT * FROM cases WHERE id = ?').get(req.params.caseId))
  res.json({ case: updated })
})

app.get('/api/cases', (_req, res) => {
  const rows = db.prepare('SELECT * FROM cases ORDER BY created_at DESC LIMIT 25').all()
  res.json({ cases: rows.map(rowToCase) })
})

app.delete('/api/cases', writeRateLimit, (_req, res) => {
  db.prepare('DELETE FROM cases').run()
  res.json({ cleared: true })
})

// Clean error responses for upload-size or malformed JSON limits
app.use((err, _req, res, next) => {
  if (err && err.code === 'LIMIT_FILE_SIZE') {
    return res.status(413).json({ detail: 'File too large. Maximum upload size is 5 MB.' })
  }
  return next(err)
})

// Serve built React frontend in production (single-container Cloud Run / Render deployment)
if (fs.existsSync(FRONTEND_DIST)) {
  app.use(express.static(FRONTEND_DIST))
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api')) return next()
    res.sendFile(path.join(FRONTEND_DIST, 'index.html'))
  })
}

const PORT = Number(process.env.PORT || (process.env.NODE_ENV === 'production' ? 8080 : 8000))
const HOST = process.env.HOST || (process.env.NODE_ENV === 'production' ? '0.0.0.0' : '127.0.0.1')
const httpServer = app.listen(PORT, HOST, () => {
  console.log(`FinShield Gemini 4 server running on http://${HOST}:${PORT}`)
})
httpServer.requestTimeout = 300000
httpServer.headersTimeout = 305000
