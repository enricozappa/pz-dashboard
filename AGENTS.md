# Project instructions

Read [PROJECT_SPEC.md](PROJECT_SPEC.md) in full before implementation. It governs architecture, scope, privacy, and phase gates. Record evidence and unresolved questions in English.

Phase 0 is a standalone TypeScript terminal probe. Use only the approved initial dependencies. Obtain explicit maintainer approval for live operations and review the findings before Phase 1.

The target is one npm workspace repository with a React/Vite client, standalone Express service, shared public Zod contracts, and a single backend process. Follow the transfer-mode decision in section 6.1. Keep FTP credentials, serialized file-queue access, secrets, and in-memory caching on the backend. Publish only sanitized observations about connected characters. Distinguish unavailable, stale, and confirmed empty data.

Use strict TypeScript. Later phases use ESLint and Vitest and exclude Prettier. Seek approval for dependency, architecture, phase, or public-field changes.
