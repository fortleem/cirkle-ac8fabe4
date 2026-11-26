# Cirkle social and Mail parity

## What will change
- Add visible Friends, Saved, and cross-pillar Search pages, with navigation entries and working request/save/search interactions.
- Expand Mail with smart views, label management, contacts, commitment tracking, and counts while preserving the existing inbox and compose flow.
- Mount the new Cirkle and Mail API modules and apply migration 0021 to the local seeded database.
- Verify each new endpoint against seeded data and created records, then exercise the main screens and fix integration errors.

## Technical details
- Keep the existing React + Vite + Hono + SQLite/D1 structure; add focused screen files and register their routes in the current app shell.
- Use the project API client, current session user ID, and existing semantic design tokens.
- Add endpoint regression coverage beside the existing smoke tests; do not deploy to staging as credentials are not part of this request.
