# AI Journey Assistant for Fintech · Coding agent instructions

Read [PRD.md](PRD.md) before making changes. It defines the intended user experience, release scope, example messages and acceptance tests. This file tells you how to implement it. The repository may contain only design documents. Treat every feature as unimplemented until you inspect and test it.

**Product boundary** · Build a reusable assistant for existing fintech websites and apps. The host provides the product catalogue, permitted journeys and control semantics. Loan, card and account examples are replaceable test cases. Keep the SDK independent of the product category and institution.

## Start here

If the request is “start building,” implement **M0 only** first. Leave behind a working, repeatable demo. If the user names another task, use the relevant milestone and tests. Respect the host repository’s existing conventions, preserve unrelated changes and choose the smallest complete change that delivers the requested behaviour.

1. Inspect the tree, applicable instructions, package manifests, lockfiles and available test tools. Reuse existing packages before adding new ones.
2. If starting empty, use TypeScript in strict mode, a lightweight browser build, a plain HTML demo and a local mock transport. Prefer the existing package manager or npm if none exists. No provider keys, database, login or cloud dependency for M0.
3. Implement the smallest end-to-end path. Add tests, run them, inspect the host page and report what passed and what is still simulated.
4. Write setup and verification commands in a README. Keep the public API, message examples, test fixtures and docs aligned.

### First task you can execute

Build a public fintech comparison page with a **Product type** select and **Compare options** button. Use LOAN, ACCOUNT and CARD as replaceable category codes. The button only opens a local, read-only comparison view. Use placeholders for unavailable terms and avoid invented prices or real offers. Add a help launcher, a dismissible invitation, **Play guide**, **Stop**, text captions and a way to move the second control below the visible region. Make both controls usable with the widget closed. Do not send a real application.

- Export an initializer that returns open, stop, close and destroy methods. Repeated initialization for the same host must not create duplicates.
- Register both elements, filter for allowed metadata and publish a versioned screen snapshot. In the first fixture, assign e1 to Product type and e2 to Compare options. Keep IDs opaque to the logic.
- Connect the SDK to a fake transport with the same send, receive and close semantics as the future gateway. Read the M0 event order in PRD section 7. If provided, use the bundle’s fixtures/m0.json as a test input. Treat fixture metadata as test data only.
- On explicit Play, use two segments. Say “Choose a product type here.” Then say “Use Compare options to see the available choices.” Use browser speech if available and a deterministic caption fallback. The demo needs no microphone.
- Paint the ring when playback actually starts. Queue the second segment. A hidden or covered target receives no ring. Stop cancels both the active and queued segment. Highlighting never invokes a control.
- Add a fake playback clock so tests independently control message arrival, playback start, finish and cancellation. Test missing targets, a re-render, a delayed segment, scrolling, rapid Stop followed by Play and teardown.
- Deliver source, a runnable demo, tests and a README. Show how to run it and map results to T01–T03 and T13. Label it as a mock interaction.

**Done means** a developer can start with a clean checkout, install documented dependencies, run the demo, see the ring follow each caption, move a target off-screen and stop mid-turn without leaving a ring behind.

## Suggested layout for a new repository

| Path                            | Responsibility                                                                                    |
| ------------------------------- | ------------------------------------------------------------------------------------------------- |
| packages/protocol/              | Versioned JSON schemas, permitted operations, error codes, valid and invalid examples             |
| packages/web-sdk/src/core/      | Config, lifecycle, session, invitation triggers and isolated widget                               |
| packages/web-sdk/src/context/   | Approved discovery, element registry, revisions, visibility and host adapters                     |
| packages/web-sdk/src/voice/     | Consent, input gate, speech adapters, playback queue and interruption                             |
| packages/web-sdk/src/actions/   | Highlights, scroll, permitted navigation, form previews, application and verification             |
| packages/web-sdk/src/privacy/   | Field classification, egress filter, manual-only policy and redacted diagnostics                  |
| packages/web-sdk/src/transport/ | Mock and WebSocket adapters, sequencing, reconnect and cancellation                               |
| apps/demo/                      | Synthetic HTML host and later a reactive host                                                     |
| services/backend/               | Later FastAPI gateway, orchestrator, model adapters, catalogue retrieval, rules and session state |
| fixtures/ and tests/            | Synthetic scenarios, contract tests, browser tests and AI evaluation cases                        |

Create directories when they have working code. Keep the SDK independent of React and any specific website. A website-specific selector belongs in a host adapter. Future Android and iOS implementations reuse contracts and test cases, with native control registration.

## Rules that apply to every milestone

### Privacy and authority

- Default to a deny-by-default host allowlist. Never read private control values for context. Do not request, echo, store or autofill addresses, personal identifiers, credentials, OTPs or payment details. Unknown fields stay manual. Only host-approved public product preferences can leave the device as filters. Personal financial circumstances and private application values stay private.
- The address example in the PRD describes a deferred capability. Do not implement a bypass, hidden option or automatic activation. A user volunteering an address is not permission to process it.
- Invitations never start capture. Require explicit voice activation and browser consent. Suspend capture and clear buffers on private steps, private focus, close and teardown. Resume only on a safe screen and explicit user action.
- Strict input uses approved structured choices or locally validated processing. If safe screening is unavailable, fall back to restricted choices. Do not forward raw audio to cloud STT or arbitrary free text to the model. Test outbound frames, model payloads, telemetry and crash reports using synthetic private markers.
- Never include secrets in shipped code. Bind server-side credentials and permissions to the authenticated tenant. Use scoped, short-lived session credentials, encrypted transport outside local development, bounded queues and validated payload sizes.
- Treat model output, retrieved text, DOM content and socket data as untrusted. Render plain text safely. Never execute generated code, navigate to a generated URL, or accept arbitrary selectors or function names.
- Never submit an application, pay, sign, accept terms or make a binding decision for the visitor. A model message cannot authorize a write. Check policy on the backend and again on the device.

### Fintech decisions and action boundaries

- Classify effects by the host’s approved action mapping for the current screen. A label such as “Next” or “Continue” never grants permission. Deny unknown effects. Keep KYC, document upload, credit checks, account opening, offers, e-signatures, mandates, transfers, payments, trades and final submissions outside executable tools.
- On a private route transition, cancel audio, capture, pending approvals and queued writes before entry. Exclude PAN, Aadhaar, KYC media, account or card data, balances, income, payment credentials and personal quotes from all model input, output and logs. Resume only after explicit action on a safe screen.
- For M2, parse “fixed-rate loans over two years with monthly repayments” into LOAN, FIXED, 24 months and MONTHLY. Treat “total cost” as a ranking preference. Confirm before applying filters. A change to three years invalidates previous totals and approvals. Never reuse a public filter as authorization to select an offer.
- For M3, use the host’s versioned product and scheme records. Preserve published terms, effective dates, fee conditions and calculation basis. Use deterministic, approved calculations. Never invent a rate or rank by incomplete costs. Distinguish a monthly instalment from total payable, or a conditional waiver from an unconditional one.
- Explain why public options match the visitor’s priorities. Ask one relevant question when it will change the shortlist. Never infer creditworthiness, advise the visitor to borrow, promise approval or rank by undisclosed incentives. Send unanswered questions to the approved support path with the visitor’s consent.

### Browser behaviour

- Keep the registry and raw element references local. Use stable IDs per mounted element. Do not derive production IDs from array indices. Recheck identity, screen revision, connection, visibility and appropriate permissions at execution time.
- Keep the widget isolated. Avoid global CSS resets, host layout shifts, focus theft and continuous full DOM scans. Remove all listeners, observers, timers, styles, audio tracks and sockets on destroy.
- Prefer a single pointer-transparent overlay. Reposition it on scroll, resize and layout changes. Hide it on obstruction, removal or interruption. Skip unavailable targets and return a reason. Do not silently scroll as part of a highlight.
- Tie every callback to the current session, turn and segment. Increment a cancellation generation on interruption. Ignore callbacks from previous generations, including a late end event that could clear a newer ring.
- Keep message arrival separate from audio playback. A server speech.end means transmission finished. Clear the ring when the local player drains or is canceled. Use a deliberately delayed fake player in tests.

### Actions and reasoning

- For each new intent, update permitted slots, invalidate dependencies after corrections and ask at most one useful question per turn. Never invent a missing value. Never write from interim transcripts.
- Require a validated preview and scoped approval for autofill. Reject ambiguous targets and stale requests. Apply one field at a time, wait for dependent options, then verify locally. Never overwrite a newer user edit. A disconnected session must reconcile before retrying.
- Deduplicate action IDs. If a result is uncertain, report uncertainty and request fresh state. Never report success just because a click was dispatched.
- Retrieve only tenant-approved, active sources. Use versioned rules for published criteria and expose unknown conditions. Distinguish a preference match from verified eligibility. Never fabricate deadlines, benefits or source links.
- Prefer one orchestrator with typed tools. Keep model, STT, TTS, retrieval, audio and transport providers behind replaceable interfaces. Use test doubles by default in continuous integration.

## Verification and handoff

For a new npm workspace, establish scripts named **dev**, **typecheck**, **lint**, **test**, **test:e2e** and **build**. These are target commands to create during setup. If the repository already has equivalents, use and document them.

```sh
npm ci
npm run typecheck
npm run lint
npm test
npm run test:e2e
npm run build
npm run dev
```

Use npm install for initial setup if a lockfile does not exist, then commit the lockfile with the implementation when a commit is requested. Keep browser test doubles separate from manual verification with a real device voice. For Python changes, run the project’s configured checks and pytest. Test protocol fixtures with both Python and TypeScript once the backend exists.

| Change                                         | Minimum regression coverage               |
| ---------------------------------------------- | ----------------------------------------- |
| Widget, context, playback                      | T01–T04, T13 and keyboard checks from T17 |
| Microphone, session, storage, model or logging | T05–T06, T14–T15, T18 and T19             |
| Form, navigation or action policy              | T07–T10, T14–T16 and T19–T20              |
| Catalogue, dialogue or recommendations         | T11–T12, T16–T18 and T21–T22              |

Before reporting completion, list changed files, working behaviour, exact checks run, remaining limitations and the next unimplemented milestone. State clearly if only mocks ran. Do not claim production readiness from synthetic tests. Avoid adding unrelated features while fixing a failing test.

## Development Efficiency and Token Management

- Work incrementally on the requested step only.
- Preserve existing working functionality.
- Inspect only relevant source files.
- Read applicable project instructions and
  relevant PRD sections as needed.
- Avoid repeatedly reading unchanged files.
- Avoid unnecessary planning and exploration.
- Do not print complete files or large logs.
- Prefer targeted searches and small code changes.
- Reuse existing utilities and dependencies.
- Avoid premature abstractions.
- Do not implement future milestones.
- Do not create unnecessary documentation.
- Keep progress updates concise.

## Testing Strategy

- Use focused tests for incremental changes.
- Group related scenarios using shared fixtures.
- Avoid duplicating existing test coverage.
- Run affected tests during development.
- Run the full regression suite at milestone
  completion, before releases or when shared
  functionality is significantly changed.
- Use browser testing where browser behaviour
  genuinely needs verification.
- Avoid unnecessary screenshots and repeated
  browser sessions.
- Do not repeat successful checks unnecessarily.
- Use concise test reporters where available.
- Preserve privacy, security and data isolation
  testing even during incremental development.
- Never skip relevant failing tests to save tokens.

## Response Guidelines

- Do not provide lengthy explanations unless asked.
- Do not reproduce generated source code in chat.
- Summarize implementation in under 150 words.
- Mention changed files, verification results
  and unresolved issues.
