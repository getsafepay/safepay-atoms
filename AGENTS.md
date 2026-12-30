# safepay-atoms

`@sfpy/atoms`: the npm package merchants embed. It ships React components and web components
(`CardCapture`, `PayerAuthentication`) that render the Safepay drops iframes (`/cardlink`,
`/authlink` in the safepay-drops repo) and talk to them over `postMessage`. The README is the
public API doc.

## Commands (pnpm)

- `pnpm build`: tsup (web components, React) plus postcss for styles. This is what CI and releases use.
- `pnpm test`: vitest unit tests (`src/**/*.test.{ts,tsx}`).
- `pnpm test:e2e`: Playwright. Projects: `atoms` (web components, `tests/e2e/atoms.spec.ts`) and
  `react` (`react-atoms.spec.ts`). Pick one with `--project=atoms|react`.
- `pnpm check` (`tsc --noEmit`) reports many existing strict-mode errors in files nobody touched. Don't
  use it as a gate; look only at errors in files you changed.
- `pnpm format` / `format:check`: prettier on `src/`.

## Layout

- `src/atoms/*Iframe/`: the React components. `index.tsx` is the component and its props, `iframe.tsx` is the
  wrapper that renders the `<iframe>` and handles the `postMessage` traffic to the drop, `types.ts` holds
  the public types.
- `src/elements/*Atom/`: web-component wrappers. Props are kebab-case HTML attributes.
- `tests/host/`: host page used by the e2e tests. `examples/`: demo HTML.

Every prop must exist on both surfaces (React and web component), and be documented in the README.

## Tests

Live regression tests are skipped unless `USE_REAL_DROPS=1`. They create a customer and tracker on a
real Safepay API and need `X_SFPY_MERCHANT_SECRET` and `SFPY_MERCHANT_API_KEY` (merchant credentials)
plus `DROPS_ENV` (`sandbox` by default; CI uses `development`). The Mastercard 3DS cases are
occasionally flaky on the dev environment, so re-run a failed live job once before investigating.
`creds.env` is gitignored: never read, print or commit it.

## Releases (npm)

Creating a GitHub Release runs `.github/workflows/npm-publish.yml`. It publishes to npm immediately and
a published version cannot be replaced, so confirm before creating one.

- Stable (not a pre-release): tag must equal `package.json` version, e.g. `v0.4.0`. Goes to npm `latest`.
- Pre-release with `sandbox` or `dev` in the tag, e.g. `v0.4.0-dev.0`, `v0.4.0-sandbox.0`: the version
  comes from the tag, and it goes to the `dev` or `sandbox` npm tag.
- Release `--target` needs the full 40-character SHA.
- `npm view` caches dist-tags for a few minutes; use `npm dist-tag ls @sfpy/atoms`.

## Telemetry

CardCapture startup timeouts are reported to Better Stack. The RUM token is public and baked in at build
time from the GitHub Actions repository variable `BETTER_STACK_CHECKOUT_RUM_TOKEN` (a variable, not a
secret) via the `__SFPY_BETTER_STACK_RUM_TOKEN__` define in `tsup.components.config.ts`. With no token the
telemetry does nothing.

## Pull requests

Keep the PR description accurate when scope changes, and update the README when a prop changes.
