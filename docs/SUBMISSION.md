# Supervisor submission

## Create a clean source archive

From the repository root, choose a new folder outside the repository:

```sh
npm run package:submission -- /absolute/path/to/SpendWise-submission
```

The command checks repository hygiene, copies the current source and writes both the folder and a `.tar.gz` archive. A `SUBMISSION-MANIFEST.json` lists every copied source file with its size and SHA-256 checksum. The archive includes current tracked and non-ignored new files, so a commit is not required to include recent fixes. Deleted files are skipped.

Included: web/mobile source, shared rules, tests, database migrations/functions, configuration templates, lockfiles, required assets and setup documentation.

Excluded: `.git`, local environment files, signing credentials, dependencies, Python virtual environments, runtime logs, generated native projects, compiled exports and build caches. These may remain on the development machine to support ongoing testing; submit the generated archive rather than compressing the entire working directory.

## Setup and limitations

Follow the root README to install dependencies and configure a separate backend. The external document-reader model and its private environment are not included. Local runtime settings and user records are not part of the source archive. Historical migrations remain necessary for compatible database setup.

The verification record is in [testing/VERIFICATION.md](testing/VERIFICATION.md). Physical iPhone/Android testing, platform signing, hosted model availability and production environment configuration require separate verification. A passing source test suite is not a claim of store approval or unrestricted bank-statement support.

## Cleanup scope

Removed from the working codebase: superseded handoff Word documents, exploratory feature ideas, design concept/prompt artifacts, an unused SVG favicon, and Finder metadata. Current documentation, tests, migrations, platform adapters, fallback icons, fonts and licence files are retained. A static local-import audit found no orphaned application modules; platform-specific implementations are intentionally kept.
