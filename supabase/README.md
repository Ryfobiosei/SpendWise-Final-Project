# Supabase backend

- `migrations/`: ordered, versioned database changes.
- `functions/`: deployed Edge Functions. Each function owns its entry point and nearby testable handler when needed.
- `manual/`: SQL intended for deliberate execution in the Supabase SQL Editor.
- `tests/`: backend integration and behavior checks.
- `config.toml`: local and deployment configuration.

Add permanent schema changes as a new migration. Use `manual/` only for documented operational setup that cannot safely be represented as a normal migration. Never place provider keys or service-role credentials in this folder.
