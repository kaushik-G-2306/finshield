import React, { useEffect, useMemo, useState } from 'react'
import {
  ShieldCheck,
  ShieldAlert,
  AlertTriangle,
  CheckCircle2,
  Upload,
  FileSpreadsheet,
  Lock,
  ChevronDown,
  ChevronUp,
  SearchCheck,
  Clock,
  Sparkles,
  X,
  Trash2,
} from 'lucide-react'
import {
  formatCurrency,
  formatDecision,
  formatDuration,
  formatPattern,
  formatRoute,
  parseAnalystBrief,
  parseSandboxMetrics,
} from './utils/parseAudit'

interface TriageResult {
  model: string
  latency_ms: number
  is_fraud_or_tampered: { probability: number; confidence: number }
  fraud_pattern: {
    choice: string
    confidence: number
    probabilities: Record<string, number>
  }
  risk_severity: { score: number; confidence: number }
  route_to: {
    choice: string
    confidence: number
    probabilities: Record<string, number>
  }
  needs_escalation: boolean
}

interface SandboxResult {
  agent: string
  model: string
  environment_id: string | null
  interaction_id: string | null
  latency_ms: number
  output_text: string
}

interface CaseRecord {
  id: string
  created_at: string
  case_title: string
  context_note: string
  image_filename: string | null
  csv_filename: string | null
  triage: TriageResult | null
  sandbox: SandboxResult | null
  neon_brief: string | null
  status: string
  human_decision: string | null
  analyst_name: string | null
  analyst_rationale: string | null
  decided_at: string | null
}

export default function App() {
  const [apiKeyConfigured, setApiKeyConfigured] = useState<boolean | null>(null)

  const [caseTitle, setCaseTitle] = useState('')
  const [contextNote, setContextNote] = useState('')
  const [imageFile, setImageFile] = useState<File | null>(null)
  const [imagePreviewUrl, setImagePreviewUrl] = useState<string>('')
  const [csvFile, setCsvFile] = useState<File | null>(null)

  const [activeCase, setActiveCase] = useState<CaseRecord | null>(null)
  const [cases, setCases] = useState<CaseRecord[]>([])

  const [loadingTriage, setLoadingTriage] = useState(false)
  const [loadingSandbox, setLoadingSandbox] = useState(false)
  const [loadingDecision, setLoadingDecision] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string>('')

  const [analystName, setAnalystName] = useState('Ops Analyst')
  const [rationale, setRationale] = useState('')
  const [showTechLogs, setShowTechLogs] = useState(false)
  const [recentExpanded, setRecentExpanded] = useState(true)
  const [clearingCases, setClearingCases] = useState(false)

  useEffect(() => {
    fetch('/api/health')
      .then((r) => r.json())
      .then((data) => setApiKeyConfigured(Boolean(data.api_key_configured)))
      .catch(() => setApiKeyConfigured(false))

    refreshCases()
  }, [])

  function refreshCases() {
    fetch('/api/cases')
      .then((r) => r.json())
      .then((data) => setCases(data.cases || []))
      .catch(() => {})
  }

  function onImageChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0] || null
    setImageFile(file)
    setImagePreviewUrl(file ? URL.createObjectURL(file) : '')
  }

  function clearImage() {
    setImageFile(null)
    setImagePreviewUrl('')
  }

  function clearCsv() {
    setCsvFile(null)
  }

  async function handleClearCases() {
    setErrorMsg('')
    setClearingCases(true)
    try {
      const res = await fetch('/api/cases', { method: 'DELETE' })
      await parseJsonResponse(res)
      setCases([])
      setActiveCase(null)
      setShowTechLogs(false)
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Could not clear history')
    } finally {
      setClearingCases(false)
    }
  }

  async function parseJsonResponse(res: Response) {
    const text = await res.text()
    if (!text) {
      throw new Error(`Empty response (HTTP ${res.status}). Make sure the backend server is running.`)
    }
    try {
      return JSON.parse(text)
    } catch {
      throw new Error(`Unexpected response (HTTP ${res.status}): ${text.slice(0, 160)}`)
    }
  }

  async function handleRunTriage(e: React.FormEvent) {
    e.preventDefault()
    setErrorMsg('')
    setShowTechLogs(false)
    setLoadingTriage(true)
    try {
      const form = new FormData()
      form.append('case_title', caseTitle || 'Untitled Payment Review')
      form.append('context_note', contextNote)
      if (imageFile) form.append('image', imageFile)
      if (csvFile) form.append('ledger_csv', csvFile)

      const res = await fetch('/api/triage', { method: 'POST', body: form })
      const data = await parseJsonResponse(res)
      if (!res.ok) throw new Error(data.detail || 'Screening failed')
      setActiveCase(data.case)
      refreshCases()
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Unexpected error')
    } finally {
      setLoadingTriage(false)
    }
  }

  async function handleRunSandboxAudit() {
    if (!activeCase) return
    setErrorMsg('')
    setLoadingSandbox(true)
    try {
      const res = await fetch(`/api/cases/${activeCase.id}/sandbox-audit`, {
        method: 'POST',
      })
      const data = await parseJsonResponse(res)
      if (!res.ok) throw new Error(data.detail || 'Deep audit failed')
      setActiveCase(data.case)
      refreshCases()
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Unexpected error')
    } finally {
      setLoadingSandbox(false)
    }
  }

  async function handleHumanDecision(decision: string) {
    if (!activeCase) return
    setErrorMsg('')
    setLoadingDecision(true)
    try {
      const res = await fetch(`/api/cases/${activeCase.id}/decide`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          decision,
          analyst_name: analystName,
          rationale: rationale || `Analyst confirmed: ${formatDecision(decision)}`,
        }),
      })
      const data = await parseJsonResponse(res)
      if (!res.ok) throw new Error(data.detail || 'Could not save decision')
      setActiveCase(data.case)
      setRationale('')
      refreshCases()
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Unexpected error')
    } finally {
      setLoadingDecision(false)
    }
  }

  const triage = activeCase?.triage || null
  const sandboxMetrics = useMemo(
    () => parseSandboxMetrics(activeCase?.sandbox?.output_text),
    [activeCase?.sandbox?.output_text]
  )
  const parsedBrief = useMemo(
    () => parseAnalystBrief(activeCase?.neon_brief),
    [activeCase?.neon_brief]
  )

  const fraudPct = triage ? Math.round(triage.is_fraud_or_tampered.probability * 100) : 0
  const riskTier: 'high' | 'medium' | 'low' =
    fraudPct >= 65 ? 'high' : fraudPct >= 30 ? 'medium' : 'low'

  const step1Done = Boolean(activeCase)
  const step2Done = Boolean(triage)
  const step3Done = Boolean(activeCase?.sandbox)
  const step4Done = Boolean(activeCase?.human_decision)

  const sortedPatterns = useMemo(() => {
    if (!triage?.fraud_pattern?.probabilities) return []
    return Object.entries(triage.fraud_pattern.probabilities)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 4)
  }, [triage])

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand">
          <div className="brand-mark">
            <ShieldCheck size={20} />
          </div>
          <div>
            <h1>FinShield</h1>
            <p>Payment Fraud Review & Risk Console</p>
          </div>
        </div>
        <span className={`status-badge ${apiKeyConfigured ? 'ok' : 'warn'}`}>
          {apiKeyConfigured ? (
            <>
              <CheckCircle2 size={14} /> AI Engine Connected
            </>
          ) : (
            <>
              <AlertTriangle size={14} /> API Key Missing
            </>
          )}
        </span>
      </header>

      {/* Clean 4-step workflow guide */}
      <nav className="stepper" aria-label="Review workflow progress">
        <div className={`step-item ${step1Done ? 'done' : 'active'}`}>
          <span className="step-num">1</span> Upload Payment
        </div>
        <div className={`step-item ${step2Done ? 'done' : step1Done ? 'active' : ''}`}>
          <span className="step-num">2</span> Instant Risk Check
        </div>
        <div className={`step-item ${step3Done ? 'done' : step2Done ? 'active' : ''}`}>
          <span className="step-num">3</span> Verify Ledger Math
        </div>
        <div className={`step-item ${step4Done ? 'done' : step3Done ? 'active' : ''}`}>
          <span className="step-num">4</span> Approve or Hold
        </div>
      </nav>

      {apiKeyConfigured === false && (
        <div className="warn-banner">
          <span>
            Add your Google AI Studio key to <code>finshield/backend/.env</code> to run live fraud checks.
          </span>
          <a href="https://aistudio.google.com/apikey" target="_blank" rel="noreferrer">
            Get API Key ↗
          </a>
        </div>
      )}

      {errorMsg && <div className="error-banner">{errorMsg}</div>}

      <div className="workspace-grid">
        {/* LEFT SIDEBAR: SIMPLE INPUT + HISTORY */}
        <aside>
          <section className="card">
            <div className="card-header">
              <h2 className="card-title">New Payment Review</h2>
              <span className="meta-chip">Step 1</span>
            </div>

            <form onSubmit={handleRunTriage}>
              <label className="field-label" style={{ marginTop: 0 }}>
                Payment Name
              </label>
              <input
                type="text"
                value={caseTitle}
                onChange={(e) => setCaseTitle(e.target.value)}
                placeholder="e.g. Nordic Supply Co — Wire Review"
                required
              />

              <label className="field-label">What happened? (Email or Alert Note)</label>
              <textarea
                value={contextNote}
                onChange={(e) => setContextNote(e.target.value)}
                placeholder="Paste the vendor email, payment request, or ops alert..."
                required
              />

              <div className="upload-stack">
                <div className={`upload-slot ${imageFile ? 'attached' : ''}`}>
                  <label className="upload-trigger">
                    <span className="upload-icon">
                      <Upload size={15} />
                    </span>
                    <span className="upload-text">
                      <span className="upload-title">Payment Receipt / Invoice</span>
                      <span className="upload-filename" title={imageFile?.name || ''}>
                        {imageFile ? imageFile.name : 'Click to upload PNG or JPG'}
                      </span>
                    </span>
                    <input type="file" accept="image/*" onChange={onImageChange} />
                  </label>
                  {imageFile && (
                    <button
                      type="button"
                      className="upload-clear"
                      onClick={clearImage}
                      aria-label="Remove receipt image"
                    >
                      <X size={14} />
                    </button>
                  )}
                </div>

                <div className={`upload-slot ${csvFile ? 'attached' : ''}`}>
                  <label className="upload-trigger">
                    <span className="upload-icon">
                      <FileSpreadsheet size={15} />
                    </span>
                    <span className="upload-text">
                      <span className="upload-title">Transaction Ledger (CSV)</span>
                      <span className="upload-filename" title={csvFile?.name || ''}>
                        {csvFile ? csvFile.name : 'Click to upload account CSV'}
                      </span>
                    </span>
                    <input
                      type="file"
                      accept=".csv,text/csv"
                      onChange={(e) => setCsvFile(e.target.files?.[0] || null)}
                    />
                  </label>
                  {csvFile && (
                    <button
                      type="button"
                      className="upload-clear"
                      onClick={clearCsv}
                      aria-label="Remove CSV file"
                    >
                      <X size={14} />
                    </button>
                  )}
                </div>
              </div>

              {imagePreviewUrl && (
                <img src={imagePreviewUrl} alt="Receipt preview" className="receipt-preview" />
              )}

              <button className="btn btn-primary" type="submit" disabled={loadingTriage}>
                <SearchCheck size={16} />
                {loadingTriage ? 'Checking receipt & alert...' : 'Check Payment Risk'}
              </button>
            </form>
          </section>

          <section className="card">
            <div className="card-header" style={{ marginBottom: recentExpanded ? 14 : 0 }}>
              <h2 className="card-title">
                Recent Reviews <span className="meta-chip">{cases.length}</span>
              </h2>
              <div className="history-controls">
                {cases.length > 0 && (
                  <button
                    type="button"
                    className="icon-action-btn danger"
                    onClick={handleClearCases}
                    disabled={clearingCases || loadingSandbox || loadingTriage}
                    aria-label="Clear all recent reviews"
                    title="Clear recent reviews"
                  >
                    <Trash2 size={13} />
                    <span>Clear</span>
                  </button>
                )}
                <button
                  type="button"
                  className="icon-action-btn"
                  onClick={() => setRecentExpanded((prev) => !prev)}
                  aria-expanded={recentExpanded}
                  aria-label={recentExpanded ? 'Minimize recent reviews' : 'Expand recent reviews'}
                  title={recentExpanded ? 'Minimize list' : 'Expand list'}
                >
                  {recentExpanded ? <ChevronUp size={15} /> : <ChevronDown size={15} />}
                </button>
              </div>
            </div>
            {recentExpanded &&
              (cases.length === 0 ? (
                <p style={{ margin: 0, fontSize: 13, color: 'var(--muted)' }}>
                  No payments checked yet.
                </p>
              ) : (
                <div className="history-list">
                  {cases.slice(0, 6).map((c) => {
                    const pct = c.triage
                      ? Math.round(c.triage.is_fraud_or_tampered.probability * 100)
                      : null
                    return (
                      <button
                        key={c.id}
                        type="button"
                        className={`history-item ${activeCase?.id === c.id ? 'active' : ''}`}
                        onClick={() => {
                          setActiveCase(c)
                          setShowTechLogs(false)
                        }}
                      >
                        <div>
                          <div className="history-title">{c.case_title}</div>
                          <div className="history-meta">
                            {c.id} • {formatDecision(c.human_decision)}
                          </div>
                        </div>
                        {pct !== null && (
                          <span
                            className="meta-chip"
                            style={{
                              background: pct >= 65 ? 'var(--danger-bg)' : 'var(--ok-bg)',
                              color: pct >= 65 ? 'var(--danger)' : 'var(--ok)',
                              flexShrink: 0,
                            }}
                          >
                            {pct}% risk
                          </span>
                        )}
                      </button>
                    )
                  })}
                </div>
              ))}
          </section>
        </aside>

        {/* RIGHT WORKSPACE: EXECUTIVE SUMMARY + SIMPLE DECISION */}
        <main>
          {!activeCase || !triage ? (
            <section className="card empty-state">
              <ShieldCheck size={38} color="#94a3b8" />
              <h3>Ready to screen a payment</h3>
              <p>
                Upload a payment receipt and transaction CSV on the left, paste the alert note, and
                click <strong>Check Payment Risk</strong> to start.
              </p>
            </section>
          ) : (
            <>
              {/* HERO RISK BANNER */}
              <section className={`verdict-banner ${riskTier}`}>
                <div>
                  <div className="verdict-eyebrow">
                    {riskTier === 'high'
                      ? 'High Fraud Risk Detected'
                      : riskTier === 'medium'
                        ? 'Needs Closer Inspection'
                        : 'Low Risk — Looks Consistent'}
                  </div>
                  <h2 className="verdict-headline">
                    {formatRoute(triage.route_to.choice)}
                    {sandboxMetrics.exposureAtRiskUsd
                      ? ` — ${formatCurrency(sandboxMetrics.exposureAtRiskUsd)} at Risk`
                      : ''}
                  </h2>
                  <p className="verdict-sub">
                    {parsedBrief.summaryVerdict ||
                      `Primary concern: ${formatPattern(triage.fraud_pattern.choice)}. Run the automated ledger check below to verify exact dollar exposure before deciding.`}
                  </p>
                </div>
                <div className="score-pill">
                  <div className="label">Fraud Risk Score</div>
                  <div
                    className="value"
                    style={{
                      color:
                        riskTier === 'high'
                          ? 'var(--danger)'
                          : riskTier === 'medium'
                            ? 'var(--warn)'
                            : 'var(--ok)',
                    }}
                  >
                    {fraudPct}%
                  </div>
                  <div className="label" style={{ marginTop: 2 }}>
                    {(triage.latency_ms / 1000).toFixed(1)}s check
                  </div>
                </div>
              </section>

              {/* STEP 2->3 CTA IF LEDGER AUDIT NOT RUN YET */}
              {!activeCase.sandbox && (
                <section className="card">
                  <div className="card-header">
                    <h2 className="card-title">
                      <Sparkles size={16} color="var(--accent)" /> Verify Transaction History
                    </h2>
                    <span className="meta-chip">Step 3</span>
                  </div>
                  <p style={{ margin: '0 0 14px', fontSize: 13, color: 'var(--text-secondary)' }}>
                    Check this vendor’s CSV ledger in an isolated sandbox to verify exact dollar
                    exposure, split-transfer patterns, rapid-fire bursts, and duplicate reference IDs.
                  </p>
                  <button
                    type="button"
                    className="btn btn-accent"
                    onClick={handleRunSandboxAudit}
                    disabled={loadingSandbox}
                  >
                    {loadingSandbox ? (
                      <>
                        <Clock size={15} /> Auditing transaction ledger (20–45s)...
                      </>
                    ) : (
                      <>Verify Ledger & Calculate Exposure</>
                    )}
                  </button>
                </section>
              )}

              {/* CLEAN EXECUTIVE KPI CARDS FROM SANDBOX */}
              {activeCase.sandbox && sandboxMetrics.hasStructuredData && (
                <section className="kpi-grid">
                  <div className={`kpi-card ${sandboxMetrics.exposureAtRiskUsd ? 'alert' : ''}`}>
                    <div className="kpi-label">Amount at Risk</div>
                    <div className="kpi-value">
                      {formatCurrency(sandboxMetrics.exposureAtRiskUsd ?? 0)}
                    </div>
                    <div className="kpi-sub">
                      {sandboxMetrics.exposureTxCount
                        ? `${sandboxMetrics.exposureTxCount} pending transfers`
                        : 'Verified by ledger audit'}
                    </div>
                  </div>

                  <div className={`kpi-card ${sandboxMetrics.burstCount ? 'alert' : ''}`}>
                    <div className="kpi-label">Transfer Speed</div>
                    <div className="kpi-value">
                      {sandboxMetrics.burstCount ? `${sandboxMetrics.burstCount} burst txns` : 'Normal'}
                    </div>
                    <div className="kpi-sub">
                      {sandboxMetrics.burstSpanSeconds
                        ? `Within ${formatDuration(sandboxMetrics.burstSpanSeconds)}`
                        : 'No rapid bursts found'}
                    </div>
                  </div>

                  <div className={`kpi-card ${sandboxMetrics.structuringCount ? 'alert' : ''}`}>
                    <div className="kpi-label">Split-Transfer Alerts</div>
                    <div className="kpi-value">
                      {sandboxMetrics.structuringCount
                        ? `${sandboxMetrics.structuringCount} under $10k`
                        : 'None'}
                    </div>
                    <div className="kpi-sub">
                      {sandboxMetrics.structuringCount
                        ? 'Possible limit-splitting'
                        : 'No structuring detected'}
                    </div>
                  </div>

                  <div
                    className={`kpi-card ${
                      sandboxMetrics.duplicateRefs.length + sandboxMetrics.accountChanges.length > 0
                        ? 'alert'
                        : ''
                    }`}
                  >
                    <div className="kpi-label">Account & Ref Checks</div>
                    <div className="kpi-value">
                      {sandboxMetrics.duplicateRefs.length + sandboxMetrics.accountChanges.length > 0
                        ? `${sandboxMetrics.duplicateRefs.length + sandboxMetrics.accountChanges.length} Flagged`
                        : 'All Clear'}
                    </div>
                    <div className="kpi-sub">
                      {sandboxMetrics.accountChanges[0]
                        ? `Acct ${sandboxMetrics.accountChanges[0].accounts.join(' → ')}`
                        : sandboxMetrics.duplicateRefs[0]
                          ? `Dup ref ${sandboxMetrics.duplicateRefs[0].refId}`
                          : 'Verified beneficiary'}
                    </div>
                  </div>
                </section>
              )}

              {/* PLAIN-ENGLISH WHY IT WAS FLAGGED */}
              <section className="card">
                <div className="card-header">
                  <h2 className="card-title">
                    <ShieldAlert size={16} /> Why This Payment Was Flagged
                  </h2>
                  <span className="meta-chip">{formatPattern(triage.fraud_pattern.choice)}</span>
                </div>

                {parsedBrief.keyReasons.length > 0 ? (
                  <ul className="finding-list">
                    {parsedBrief.keyReasons.map((reason, idx) => (
                      <li className="finding-item" key={idx}>
                        <span className={`finding-dot ${riskTier === 'low' ? 'ok' : ''}`} />
                        <span>{reason}</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <div className="signal-grid">
                    {sortedPatterns.map(([key, prob]) => (
                      <div key={key}>
                        <div className="signal-row-top">
                          <span>{formatPattern(key)}</span>
                          <span>{Math.round(prob * 100)}%</span>
                        </div>
                        <div className="signal-track">
                          <div
                            className={`signal-fill ${prob > 0.45 && key !== 'clean_legitimate' ? 'high' : ''}`}
                            style={{ width: `${Math.min(100, prob * 100)}%` }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              {/* STEP 4: SIMPLE HUMAN APPROVAL GATE */}
              <section
                className={`card decision-card ${loadingSandbox || loadingTriage ? 'decision-locked' : ''}`}
              >
                <div className="card-header">
                  <h2 className="card-title">
                    <Lock size={16} /> Final Decision (Human Required)
                  </h2>
                  <span className="meta-chip">
                    {loadingSandbox ? 'Locked • Auditing' : 'Step 4'}
                  </span>
                </div>

                {(loadingSandbox || loadingTriage) && (
                  <div className="lock-banner">
                    <Clock size={15} />
                    <span>
                      <strong>Decision controls locked:</strong> Wait for the ledger audit to
                      finish verifying exact numbers before approving or holding funds.
                    </span>
                  </div>
                )}

                {activeCase.human_decision && (
                  <div className="decision-signed">
                    <CheckCircle2 size={16} />
                    <span>
                      Signed: <strong>{formatDecision(activeCase.human_decision)}</strong> by{' '}
                      {activeCase.analyst_name}
                      {activeCase.analyst_rationale ? ` — “${activeCase.analyst_rationale}”` : ''}
                    </span>
                  </div>
                )}

                <p style={{ margin: '0 0 12px', fontSize: 13, color: 'var(--text-secondary)' }}>
                  FinShield never freezes accounts or moves funds on its own. Review the findings
                  above and choose how to proceed:
                </p>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 2fr', gap: 10 }}>
                  <div>
                    <label className="field-label" style={{ marginTop: 0 }}>
                      Your Name
                    </label>
                    <input
                      type="text"
                      value={analystName}
                      disabled={loadingDecision || loadingSandbox || loadingTriage}
                      onChange={(e) => setAnalystName(e.target.value)}
                    />
                  </div>
                  <div>
                    <label className="field-label" style={{ marginTop: 0 }}>
                      Decision Note (Optional)
                    </label>
                    <input
                      type="text"
                      value={rationale}
                      disabled={loadingDecision || loadingSandbox || loadingTriage}
                      onChange={(e) => setRationale(e.target.value)}
                      placeholder="e.g. Confirmed split transfers & new account suffix"
                    />
                  </div>
                </div>

                <div className="action-row">
                  <button
                    type="button"
                    className="btn btn-danger"
                    disabled={loadingDecision || loadingSandbox || loadingTriage}
                    onClick={() => handleHumanDecision('HOLD_AND_ESCALATE')}
                  >
                    Hold Payment & Escalate
                  </button>
                  <button
                    type="button"
                    className="btn btn-outline"
                    disabled={loadingDecision || loadingSandbox || loadingTriage}
                    onClick={() => handleHumanDecision('REQUEST_VERIFICATION')}
                  >
                    Call Vendor to Verify
                  </button>
                  <button
                    type="button"
                    className="btn btn-ok"
                    disabled={loadingDecision || loadingSandbox || loadingTriage}
                    onClick={() => handleHumanDecision('APPROVE_PAYMENT')}
                  >
                    Approve & Release
                  </button>
                </div>
              </section>

              {/* COLLAPSED TECHNICAL PROOF DRAWER (FOR AUDITORS / HACKATHON JUDGES) */}
              {activeCase.sandbox && (
                <section className="card">
                  <button
                    type="button"
                    className="drawer-toggle"
                    onClick={() => setShowTechLogs((prev) => !prev)}
                  >
                    <span>
                      Technical Audit Proof & Guardrail Code (Sandbox Env:{' '}
                      <code>{activeCase.sandbox.environment_id || 'remote'}</code> •{' '}
                      {(activeCase.sandbox.latency_ms / 1000).toFixed(1)}s)
                    </span>
                    {showTechLogs ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                  </button>

                  {showTechLogs && (
                    <div>
                      {parsedBrief.guardrailCode && (
                        <>
                          <label className="field-label">Recommended Automated Guardrail Rule</label>
                          <div className="code-box">{parsedBrief.guardrailCode}</div>
                        </>
                      )}
                      <label className="field-label">Raw Linux Sandbox Verification Output</label>
                      <div className="code-box">{activeCase.sandbox.output_text}</div>
                    </div>
                  )}
                </section>
              )}
            </>
          )}
        </main>
      </div>
    </div>
  )
}
