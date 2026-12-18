# Agent Instructions

- Treat `docs/PRODUCT-SPECIFICATION.md` and `docs/ARCHITECTURE.md` as the product and technical source of truth.
- Read `CLAUDE.md` before implementation.
- Keep public code and private adventure content strictly separated.
- Make small, testable changes.
- Validate input at system boundaries.
- Keep server-side state authoritative.
- Do not add features outside the approved milestone.
- Do not expose private scenario graphs or unreleased content to the browser.
- Never commit secrets, private assets, or production content. The only exception is the dragon drawing described in `CONTENT-NOTICE.md`.
- Run tests and report exact outcomes.
- Ask before destructive or externally visible actions.
