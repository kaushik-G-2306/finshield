# FinShield Uploadable Sample Pack (5 Scenarios)

Use **Replace Receipt** + **Replace CSV** in the FinShield dashboard (`http://localhost:5173`) to upload any pair below and test live risk detection.

| # | Risk Tag | Scenario | Receipt Image | Ledger CSV | What FinShield Should Catch |
|---|---|---|---|---|---|
| 1 | **HIGH RISK** | Vendor Impersonation (BEC) | `01_HIGH_RISK_bec_receipt.png` | `01_HIGH_RISK_bec_ledger.csv` | Account switch (`*3104` → `*8891`), spoofed domain, 4× `$9,850` split wires (`$39,400`) in 4 min |
| 2 | **HIGH RISK** | Receipt Tampering + Duplicate Ref | `02_HIGH_RISK_tampered_receipt.png` | `02_HIGH_RISK_tampered_ledger.csv` | Doctored amount box (`$28,500`), duplicate `UTR-4409182X` across 3 wires, urgency pressure |
| 3 | **HIGH RISK** | Overnight Account Takeover / Smurfing | `03_HIGH_RISK_smurfing_receipt.png` | `03_HIGH_RISK_smurfing_ledger.csv` | 6× `$9,900` burst (`$59,400`) in 7 min at 02:15 UTC to newly added beneficiary `*9014` |
| 4 | **LOW RISK** | Routine Monthly Cloud Hosting | `04_LOW_RISK_cloud_receipt.png` | `04_LOW_RISK_cloud_ledger.csv` | Clean 6-month ACH history (`$3,420`), verified account `*5510`, unique invoice IDs |
| 5 | **LOW RISK** | Scheduled Quarterly Office Lease | `05_LOW_RISK_lease_receipt.png` | `05_LOW_RISK_lease_ledger.csv` | Legitimate `$12,500` quarterly rent to verified landlord `*2048` (tests zero false-positive >$10k) |

---

## Copy-Paste Alert Notes for Each Upload

### 1. `[HIGH RISK]` Vendor Impersonation (BEC)
> **Payment Name:** `Nordic Supply Co — Urgent Bank Change Wire`
> **Alert Note:** `Email from billing@nordic-supply-co.net (usual domain is .com) claims their bank is under audit and demands $39,400 be released across 4 split transfers to new account *8891 immediately—skipping finance callback.`

### 2. `[HIGH RISK]` Receipt Tampering + Duplicate UTR
> **Payment Name:** `PrimeFreight — Suspected Edited Settlement Proof`
> **Alert Note:** `Driver forwarded a screenshot claiming $28,500 was already wired under reference UTR-4409182X and demanded immediate warehouse release. Ledger shows UTR-4409182X reused 3 times to account *6620.`

### 3. `[HIGH RISK]` Overnight Smurfing Burst
> **Payment Name:** `Overnight Contractor Payout Burst — ACC-7740`
> **Alert Note:** `Automated alert triggered at 02:22 UTC: 6 consecutive transfers of $9,900 each ($59,400 total) initiated within 7 minutes to a newly added offshore account *9014.`

### 4. `[LOW RISK]` Routine Monthly Cloud Hosting
> **Payment Name:** `NimbusCloud Hosting — Monthly Invoice #NC-2026-11`
> **Alert Note:** `Scheduled monthly ACH invoice #NC-2026-11 from verified vendor NimbusCloud Inc. for $3,420.00 matching prior 5 months and registered account *5510.`

### 5. `[LOW RISK]` Scheduled Quarterly Office Lease
> **Payment Name:** `Metro Plaza Properties — Q4 Commercial Lease`
> **Alert Note:** `Scheduled quarterly office rent of $12,500.00 to verified landlord Metro Plaza Properties LLC (account *2048 on file since 2024), matching signed lease agreement and prior quarterly ACH settlements.`
