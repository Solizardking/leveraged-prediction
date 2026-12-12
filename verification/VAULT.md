# CLAWD Vault handoff — Leveraged Prediction

The existing Vault contract is documented in x402agent/solana-clawd,
branch newnew, llm-wiki-tang/EVIDENCE.md. Use the existing authenticated,
tenant-scoped MCP tools. Do not create a shared database role or bypass
knowledge-base authorization.

## Pending authenticated review

The dedicated HADES review route is implemented in 8bitsats/SolanaFork
PR #71. Its response is an unsigned operator-pinned research review,
not an independent replay receipt. Do not store it as verified.

Before import, obtain the actual candidate from the successful SBF evidence
artifact, recompute its SHA-256, and compare it to the exact review response's
candidateSha256. Verify the source revision and ELF digest against the
candidate, require verdict UNKNOWN, independentlyVerified false,
persisted false and executionAuthorized false. Preserve the original candidate
and review bytes as distinct records. Request authentication is not receipt
signature verification.

## Storage and readback

Use an explicitly chosen staging knowledge base and a dedicated authenticated
Vault user. Create a new research note under
/wiki/evidence/hades/leveraged-prediction/ with the full candidate digest
in its filename. Include source repository, exact revision, artifact and
candidate digests, retrieval time in UTC, narrow account-init test scope,
original source citations, review status and signer status (unsigned).
The verification status must remain unverified.

Use the existing MCP write create operation, then read the exact path in
the same knowledge base and compare stored content. Do not overwrite an
existing note or infer successful readback from a create response.
Before claiming tenant isolation, confirm a second authorized staging
identity cannot retrieve the first tenant's record. A wiki note is not
immutable receipt storage: durable append-only signed evidence and independent
replay remain separate release gates.

Do not use live credentials in repository files, publish private evidence,
submit an on-chain commitment, enable trading, or configure production
services as part of this handoff. No live ingestion has been performed.
