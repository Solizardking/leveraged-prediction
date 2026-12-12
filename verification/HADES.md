# HADES handoff — research evidence only

The first successful local SBF account smoke workflow is GitHub Actions run
49039708237, source revision 77ca16c6b101c1d1f328ca98e2dd0a4514b42533.
GitHub reports artifact 16645120106, archive SHA-256
79b31c183907592373a925a34b65fe943fb717a8279bcbd9edc2d7389d7e9c84.
This is provider-reported archive metadata, not an independently checked ELF
digest. The archive has a 14-day retention period.

Future successful SBF workflows package axiom-candidate.json and its separate
checksum alongside the original SHA256SUMS bundle. The candidate remains
TESTED/UNKNOWN; it is not a signed receipt. The original manifest is unchanged.

Independent review requires an operator-approved exact revision and test
specification, independent isolated rebuild and execution, authenticated checker
identity, exact digest binding, and a durable readback of the resulting receipt.
No promotion to ARTIFACT_BOUND is implied. The HADES portal's existing
LetterP-only review endpoint is not a generic evidence intake API. Do not send
this candidate to that endpoint or reuse its credentials. A separately scoped
interface and operator-approved storage are prerequisites to live ingestion.

No execution authority, custody operations, signing or deployment is implied.
