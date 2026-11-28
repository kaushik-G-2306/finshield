import React, { useEffect, useState } from 'react'
import {
  ShieldAlert,
  Cpu,
  Terminal,
  CheckCircle2,
  AlertTriangle,
  Lock,
  Upload,
  Sparkles,
  FileSpreadsheet,
} from 'lucide-react'

interface SampleCase {
  id: string
  title: string
  risk_preview: string
  context_note: string
  image_file: string
  csv_file: string
}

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
  const [samples, setSamples] = useState<SampleCase[]>([])
  const [selectedSampleId, setSelectedSampleId] = useState<string>('')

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

  const [analystName, setAnalystName] = useState('Kaushik G (Fraud Ops Analyst)')
  const [rationale, setRationale] = useState('')

  useEffect(() => {
    fetch('/api/health')
      .then((r) => r.json())
      .then((data) => setApiKeyConfigured(Boolean(data.api_key_configured)))
      .catch(() => setApiKeyConfigured(false))

    fetch('/api/samples')
      .then((r) => r.json())
      .then((data) => {
        const list: SampleCase[] = data.samples || []
        setSamples(list)
        if (list.length > 0) {
          applySample(list[0])
        }
      })
      .catch(() => {})

    refreshCases()
  }, [])

  function refreshCases() {
    fetch('/api/cases')
      .then((r) => r.json())
      .then((data) => setCases(data.cases || []))
      .catch(() => {})
  }

  function applySample(sample: SampleCase) {
    setSelectedSampleId(sample.id)
    setCaseTitle(sample.title)
    setContextNote(sample.context_note)
    setImageFile(null)
    setCsvFile(null)
    setImagePreviewUrl(`/api/samples/${sample.id}/image`)
    setErrorMsg('')
  }

  function onImageChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0] || null
    setImageFile(file)
    setSelectedSampleId('')
    if (file) {
      setImagePreviewUrl(URL.createObjectURL(file))
    }
  }

  async function handleRunTriage(e: React.FormEvent) {
    e.preventDefault()
    setErrorMsg('')
    setLoadingTriage(true)
    try {
      const form = new FormData()
      form.append('case_title', caseTitle || 'Untitled Payment Review')
      form.append('context_note', contextNote)
      if (selectedSampleId) form.append('sample_id', selectedSampleId)
      if (imageFile) form.append('image', imageFile)
      if (csvFile) form.append('ledger_csv', csvFile)

      const res = await fetch('/api/triage', { method: 'POST', body: form })
      const data = await res.json()
      if (!res.ok) throw new Error(data.detail || 'Triage failed')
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
      const data = await res.json()
      if (!res.ok) throw new Error(data.detail || 'Sandbox audit failed')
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
          rationale: rationale || `Analyst signed off: ${decision}`,
        }),
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.detail || 'Decision recording failed')
      setActiveCase(data.case)
      setRationale('')
      refreshCases()
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Unexpected error')
    } finally {
      setLoadingDecision(false)
    }
  }

  const triage = activeCase?.triage

  return (
    <div className="app-shell">
      <header className="topbar">
        <div className="brand">
          <div className="brand-icon">
            <ShieldAlert size={22} />
          </div>
          <div>
            <h1>FinShield</h1>
            <p>Gemini 4 Multimodal Fraud Triage • Sandboxed Risk Modeling • Human-in-the-Loop</p>
          </div>
        </div>
        <div className="status-pills">
          <span className="pill">
            <Cpu size={14} /> Decisions API + Managed Sandbox + Neon
          </span>
          <span className={`pill ${apiKeyConfigured ? 'ok' : 'warn'}`}>
            {apiKeyConfigured ? (
              <>
                <CheckCircle2 size={14} /> GEMINI_API_KEY Ready
              </>
            ) : (
              <>
                <AlertTriangle size={14} /> Set GEMINI_API_KEY in .env
              </>
            )}
          </span>
        </div>
      </header>

      {apiKeyConfigured === false && (
        <div className="banner-warn">
          <span>
            <strong>API Key Required for Live Execution:</strong> Add your key to{' '}
            <code>finshield/backend/.env</code> and restart the backend. No mocked outputs are used.
          </span>
          <a href="https://aistudio.google.com/apikey" target="_blank" rel="noreferrer">
            Get Key in Google AI Studio ↗
          </a>
        </div>
      )}

      {errorMsg && <div className="error-box">{errorMsg}</div>}

      <div className="main-grid">
        {/* LEFT COLUMN: EVIDENCE INTAKE */}
        <section className="card">
          <div className="card-header">
            <h2 className="card-title">
              <Upload size={16} /> 1. Evidence Intake
            </h2>
            <span className="tag">Finance Track</span>
          </div>

          <div className="sample-grid">
            {samples.map((s) => (
              <button
                key={s.id}
                type="button"
                className={`sample-btn ${selectedSampleId === s.id ? 'active' : ''}`}
                onClick={() => applySample(s)}
              >
                <strong>{s.risk_preview}</strong>
                <small>{s.csv_file}</small>
              </button>
            ))}
          </div>

          <form onSubmit={handleRunTriage}>
            <label className="field-label">Case Title</label>
            <input
              type="text"
              value={caseTitle}
              onChange={(e) => setCaseTitle(e.target.value)}
              placeholder="e.g. Urgent Vendor Wire — Apex Logistics"
              required
            />

            <label className="field-label">Payment Context / Email / Alert Note</label>
            <textarea
              value={contextNote}
              onChange={(e) => setContextNote(e.target.value)}
              placeholder="Paste payment alert, vendor email, or ops note..."
              required
            />

            <label className="field-label">Payment Proof / Invoice Image (Optional override)</label>
            <input type="file" accept="image/*" onChange={onImageChange} />

            {imagePreviewUrl && (
              <img src={imagePreviewUrl} alt="Payment evidence preview" className="preview-img" />
            )}

            <label className="field-label">
              <FileSpreadsheet size={13} style={{ verticalAlign: 'middle' }} /> Account Ledger CSV
              (Optional override)
            </label>
            <input
              type="file"
              accept=".csv,text/csv"
              onChange={(e) => setCsvFile(e.target.files?.[0] || null)}
            />

            <button className="btn btn-primary" type="submit" disabled={loadingTriage}>
              <Sparkles size={16} />
              {loadingTriage
                ? 'Running Gemini Decision 1...'
                : 'Stage 1: Run Calibrated Decisions Triage'}
            </button>
          </form>
        </section>

        {/* RIGHT COLUMN: LIVE 3-STAGE PIPELINE */}
        <div>
          {/* STAGE 1: DECISIONS API */}
          <section className="card">
            <div className="card-header">
              <h2 className="card-title">
                <ShieldAlert size={16} /> Stage 1: Gemini Decisions API Gate
              </h2>
              <span className="tag">
                {triage ? `${triage.model} • ${triage.latency_ms} ms` : 'gemini-decision-1'}
              </span>
            </div>

            {!triage ? (
              <p style={{ color: 'var(--muted)', fontSize: 13, margin: 0 }}>
                Submit a sample or custom payment case on the left to score fraud probability,
                tampering pattern, and risk severity in one calibrated forward pass (0 output
                tokens).
              </p>
            ) : (
              <>
                <div className="metrics-row">
                  <div className="metric-box">
                    <div className="k">Fraud Probability</div>
                    <div
                      className="v"
                      style={{
                        color:
                          triage.is_fraud_or_tampered.probability > 0.5
                            ? 'var(--danger)'
                            : 'var(--ok)',
                      }}
                    >
                      {(triage.is_fraud_or_tampered.probability * 100).toFixed(1)}%
                    </div>
                    <div className="sub">
                      Conf: {(triage.is_fraud_or_tampered.confidence * 100).toFixed(0)}%
                    </div>
                  </div>
                  <div className="metric-box">
                    <div className="k">Pattern</div>
                    <div className="v" style={{ fontSize: 14 }}>
                      {triage.fraud_pattern.choice}
                    </div>
                    <div className="sub">
                      Conf: {(triage.fraud_pattern.confidence * 100).toFixed(0)}%
                    </div>
                  </div>
                  <div className="metric-box">
                    <div className="k">Rubric Severity</div>
                    <div className="v">{triage.risk_severity.score.toFixed(2)}</div>
                    <div className="sub">Ordered 3-level score</div>
                  </div>
                  <div className="metric-box">
                    <div className="k">Calibrated Route</div>
                    <div className="v" style={{ fontSize: 14, color: 'var(--warn)' }}>
                      {triage.route_to.choice}
                    </div>
                    <div className="sub">
                      {triage.needs_escalation ? 'Escalation Triggered' : 'Low Risk'}
                    </div>
                  </div>
                </div>

                {Object.keys(triage.fraud_pattern.probabilities || {}).length > 0 && (
                  <div style={{ marginBottom: 14 }}>
                    {Object.entries(triage.fraud_pattern.probabilities).map(([key, prob]) => (
                      <div className="prob-bar-row" key={key}>
                        <div className="prob-bar-label">
                          <span>{key}</span>
                          <span>{(prob * 100).toFixed(1)}%</span>
                        </div>
                        <div className="prob-track">
                          <div
                            className="prob-fill"
                            style={{ width: `${Math.min(100, prob * 100)}%` }}
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                <button
                  type="button"
                  className="btn btn-sandbox"
                  onClick={handleRunSandboxAudit}
                  disabled={loadingSandbox}
                >
                  <Terminal size={16} />
                  {loadingSandbox
                    ? 'Executing Python Risk Audit in Linux Sandbox + Neon Brief...'
                    : 'Stage 2 & 3: Run Linux Sandbox Risk Audit + Gemini 4 Neon Brief'}
                </button>
              </>
            )}
          </section>

          {/* STAGE 2 & 3: MANAGED SANDBOX + NEON BRIEF */}
          {activeCase?.sandbox && (
            <section className="card">
              <div className="card-header">
                <h2 className="card-title">
                  <Terminal size={16} /> Stage 2: Antigravity Linux Sandbox Execution
                </h2>
                <span className="tag">
                  Env: {activeCase.sandbox.environment_id || 'remote'} •{' '}
                  {(activeCase.sandbox.latency_ms / 1000).toFixed(1)}s
                </span>
              </div>
              <div className="terminal-box">{activeCase.sandbox.output_text}</div>

              {activeCase.neon_brief && (
                <>
                  <div className="card-header" style={{ marginTop: 18 }}>
                    <h2 className="card-title">
                      <Sparkles size={16} /> Stage 3: Gemini 4 Neon Risk Brief (High Thinking)
                    </h2>
                    <span className="tag">gemini-4-neon</span>
                  </div>
                  <div className="brief-box">{activeCase.neon_brief}</div>
                </>
              )}
            </section>
          )}

          {/* STAGE 4: HUMAN-IN-THE-LOOP FINANCIAL CONTROL GATE */}
          {activeCase && (
            <section className="card hitl-card">
              <div className="card-header">
                <h2 className="card-title">
                  <Lock size={16} /> Stage 4: Human-in-the-Loop Financial Control Gate
                </h2>
                <span className="pill warn">{activeCase.status}</span>
              </div>
              <p style={{ margin: '0 0 10px', fontSize: 13, color: 'var(--muted)' }}>
                FinShield never auto-freezes accounts or releases funds. Review the calibrated
                probabilities and sandbox-verified exposure before signing your decision.
              </p>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 2fr', gap: 10 }}>
                <div>
                  <label className="field-label" style={{ marginTop: 0 }}>
                    Analyst Name
                  </label>
                  <input
                    type="text"
                    value={analystName}
                    onChange={(e) => setAnalystName(e.target.value)}
                  />
                </div>
                <div>
                  <label className="field-label" style={{ marginTop: 0 }}>
                    Audit Rationale
                  </label>
                  <input
                    type="text"
                    value={rationale}
                    onChange={(e) => setRationale(e.target.value)}
                    placeholder="e.g. Verified 5x $9,780 structuring burst + altered account *9908"
                  />
                </div>
              </div>

              <div className="hitl-actions">
                <button
                  type="button"
                  className="btn btn-danger"
                  disabled={loadingDecision}
                  onClick={() => handleHumanDecision('HOLD_AND_ESCALATE')}
                >
                  Hold Funds & Escalate SAR
                </button>
                <button
                  type="button"
                  className="btn btn-warn"
                  disabled={loadingDecision}
                  onClick={() => handleHumanDecision('REQUEST_VERIFICATION')}
                >
                  Request Callback Verification
                </button>
                <button
                  type="button"
                  className="btn btn-ok"
                  disabled={loadingDecision}
                  onClick={() => handleHumanDecision('APPROVE_PAYMENT')}
                >
                  Approve & Release Payment
                </button>
              </div>
            </section>
          )}

          {/* AUDIT TRAIL */}
          <section className="card">
            <div className="card-header">
              <h2 className="card-title">Signed Compliance Audit Trail (SQLite)</h2>
              <span className="tag">{cases.length} cases</span>
            </div>
            {cases.length === 0 ? (
              <p style={{ margin: 0, fontSize: 13, color: 'var(--muted)' }}>
                No cases triaged yet. Run Stage 1 to start your live audit log.
              </p>
            ) : (
              <table className="audit-table">
                <thead>
                  <tr>
                    <th>Case ID</th>
                    <th>Title</th>
                    <th>Fraud Prob</th>
                    <th>Status / Human Sign-off</th>
                  </tr>
                </thead>
                <tbody>
                  {cases.map((c) => (
                    <tr
                      key={c.id}
                      style={{ cursor: 'pointer' }}
                      onClick={() => setActiveCase(c)}
                    >
                      <td>
                        <code>{c.id}</code>
                      </td>
                      <td>{c.case_title}</td>
                      <td>
                        {c.triage
                          ? `${(c.triage.is_fraud_or_tampered.probability * 100).toFixed(0)}%`
                          : '—'}
                      </td>
                      <td>
                        <strong>{c.human_decision || c.status}</strong>
                        {c.analyst_name ? ` (${c.analyst_name})` : ''}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>
        </div>
      </div>
    </div>
  )
}
