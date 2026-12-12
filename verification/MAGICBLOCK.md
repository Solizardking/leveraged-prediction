# Local MagicBlock accounting verification

The exact accounting checks in PR #20 extend the existing opt-in local full-flow
suite. They cover the two existing successful direction fixtures, not every
settlement transition.

For evidence-grade runs, provision the reviewed Anchor/SBF and MagicBlock
toolchain, locked pnpm dependencies, and two independently sourced fixture ELFs.
Obtain expected SHA-256 values from a trusted reviewer. Set:

- LOCAL_E2E_PINNED=1
- LOCAL_ORACLE_FIXTURE: absolute path to reviewed ephemeral oracle ELF
- LOCAL_ORACLE_SHA256: approved lowercase SHA-256
- LOCAL_SESSION_KEYS_FIXTURE: absolute path to reviewed session keys ELF
- LOCAL_SESSION_KEYS_SHA256: approved lowercase SHA-256

Run pnpm install --frozen-lockfile, then pnpm test:e2e:local on a disposable
local runner with no production wallet or database credentials. Keep
DATABASE_URL unset unless an isolated test database has been provisioned.
Pinned mode validates both fixtures and uses local copies rather than a
mutable devnet program dump. The runner logs fixture and program hashes.
Toolchain identity and the source revision must be recorded separately.
This is not an egress sandbox: the operator must isolate the runner and
control any dependency acquisition. No actual MagicBlock execution or
settlement certification is asserted by this document.
