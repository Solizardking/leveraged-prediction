# AXIOM candidate handoff

This local adapter prepares an untrusted evidence candidate following the
evidence classes and trust boundaries in CLAWD AXIOM's VERIFY.md. It does not
implement a deployed AXIOM API or submit data to any external service.

```sh
python3 verification/test_axiom_candidate.py
python3 verification/axiom_candidate.py /path/to/sbf-evidence > candidate.json
```

The adapter recomputes the fixed manifest and ELF digest, checks the report
scope and required observations, and labels the candidate TESTED with verdict
UNKNOWN until an independently authenticated checker verifies it. The source
commit and lockfile digest are reported values, not independently verified
associations. Synthetic tests exercise structural consistency only.

For AXIOM/HADES acceptance, an independent reviewer must fetch the exact
authorized revision, verify the expected test specification and environment,
rebuild/replay in isolation, authenticate its receipt and bind the exact
evidence digest. A matching digest alone is not proof. Do not promote this
candidate to MODEL_PROVED or ARTIFACT_BOUND, or use it for trade authorization.

No endpoint, credential, signing action, live deployment or paid verification
job is configured here. The next integration step is to establish the actual
authenticated receipt interface with the operator.
