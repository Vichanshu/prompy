# Prompy

Start every task by reading `context/README.md`, then `context/rules.md` and
`context/security.md`. The app lives in `prompy/`; also read `prompy/AGENTS.md`
before writing Next.js code.

## Standing task: keep `context/` current

Every pull request that lands or records a change (a feature, a fix, a
migration, a rule or preference, a deploy or config change, a roadmap status
change) must update the matching files in `context/` in the same PR, fill in the
"Context folder" section of the PR template, and say in the PR description which
files were updated. The table in `context/README.md` says which file covers what.
Never put secrets, tokens, connection strings or personal emails in `context/`.
