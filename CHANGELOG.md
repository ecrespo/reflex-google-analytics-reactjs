# Changelog

## 0.1.1 - 2026-12-28

Security, validation, bridge robustness, and CI hardening.

- **Security & validation**:
  - Validate `gtag_url` in both Python config and the JSX bridge (HTTPS without credentials or safe same-origin relative path) and validate CSP `nonce` format.
  - Enforce strict typing on list/dict configuration fields.
  - Escape `<` in serialized action script payloads and reject non-finite numbers (`NaN`/`Infinity`).
  - Validate required non-empty inputs in `gtag()`, `get_field()`, `update_consent()`, `purchase()`, and `refund()`.
- **JSX bridge hardening**:
  - Guard `toJsonSafe()` against circular references, `BigInt`, `Symbol`, invalid `Date`, and non-finite numbers.
  - Defensively normalize and deduplicate tracker configurations, cap the pre-init pending command queue (`MAX_PENDING_COMMANDS`), and preserve filtered page paths/locations safely.
- **Tests, dependencies & CI**:
  - Add regression tests covering config/action validation, script escaping, and bridge/component compilation safeguards.
  - Refresh `uv.lock`, add weekly Dependabot updates for `uv`, bump `ruff-pre-commit` to `v0.17.8`, adopt Node.js 26 Active LTS (`actions/setup-node` `v7.2.0`), add a `pip-audit` dependency audit job, pin CI tool versions, and set explicit job timeouts.

## 0.1.0 - 2026-10-24

First release.

- `GoogleAnalytics` component (`google_analytics`) wrapping react-ga4 3.0.1 through a shared JSX bridge.
- `install(app)` mounts the component once in `app.extra_app_wraps`.
- `GoogleAnalyticsConfig` and `load_config()`: `google_analytics.toml`, `[tool.reflex-google-analytics]` in
  `pyproject.toml` or JSON, validated, with `GOOGLE_ANALYTICS_*` environment overrides.
- Automatic page views on React Router navigation, with `exclude_paths`, `include_search` and `include_hash`;
  `page_location` honours the same filters, so query strings are never leaked through the full URL.
- Consent mode v2: defaults, a State-bindable `consent` prop, `grant_consent`, `deny_consent`, `update_consent`.
- Actions: `event`, `page_view`, `set_params`, `set_user_id`, `set_user_properties`, `opt_out`, `opt_in`,
  `get_client_id`, `get_field`, `get_status`, `gtag`, recommended and ecommerce events with a typed `Item`.
- `test_mode`, `only_in_production`, `respect_do_not_track`, and the `on_ready`, `on_page_view` and
  `on_command` triggers.
- Demo app with six pages and a live gtag command log.
- pre-commit hooks, CI workflow and PyPI Trusted Publishing workflow.
