# Shared domain code

This folder contains finance and validation logic used by both the web and mobile apps. Modules must remain independent of React, React Native, browser globals, and native APIs.

Tests live in `shared/__tests__/` and use the same base filename as the module they cover. Platform-specific storage or UI belongs in `src/` or `mobile/src/`; only deterministic cross-platform rules belong here.
