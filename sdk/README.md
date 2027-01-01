# AI Journey Assistant Web SDK

Framework-independent TypeScript SDK for the AI Journey Assistant.

## Install and initialize

```ts
import { AIJourney } from 'ai-journey-sdk';

const assistant = AIJourney.init({
  clientId: 'fintech_001',
  locale: 'en-IN',
  debug: false,
  widget: {
    position: 'bottom-right',
    primaryColor: '#2563EB',
    userWaveColor: '#10B981',
    aiWaveColor: '#3B82F6',
    theme: 'light',
  },
});

assistant.open();
assistant.close();
assistant.stop();
assistant.destroy();
```

`clientId` is required and must be a non-empty string. `locale` defaults to `en-IN` and `debug` defaults to `false`. The resolved configuration is copied and frozen. Repeating initialization with the same resolved configuration returns the active instance; conflicting configuration throws. Call `destroy()` before initializing a different configuration.

The optional widget config supports `bottom-right` or `bottom-left`, a light or dark theme, and hexadecimal brand colors. Importing the package does not touch the DOM; `init()` mounts a small launcher in an isolated Shadow DOM. It does not activate voice capture.

The lifecycle states are `ready`, `open`, `closed`, and `destroyed`. An instance can be reopened after `close()`, but not after `destroy()`. `stop()` resets the interaction state to idle. The current SDK does not capture audio or play speech.

Voice integrations can update the widget without depending on its implementation:

```ts
assistant.setInteractionState('speaking');
assistant.setWaveformAmplitudes(normalizedAmplitudes);
assistant.setMicrophoneMuted(true);

const unsubscribeMute = assistant.onMicrophoneMuteChange((muted) => {
  // Connect this signal to a future voice engine.
});
assistant.onInteractionStateChange((state) => {
  // Observe visual interaction state separately from SDK lifecycle.
});
assistant.onLifecycleStateChange((state) => {
  // Observe ready/open/closed/destroyed.
});
```

The interaction state (`idle`, `connecting`, `listening`, `processing`, `speaking`, `disconnected`, or `error`) is separate from the SDK lifecycle. Waveform amplitudes accept one or more finite values between 0 and 1 and are resampled to 20 bars. These APIs update UI state only; this SDK version does not capture microphone audio or play speech.

## Approved screen context

`assistant.getScreenContext()` extracts a fresh, local snapshot on demand. Mark host-owned public content with `data-ai-journey-scope="public"`; mark private subtrees with `data-ai-journey-scope="private"` or `data-ai-journey-private`, which always overrides public scope. Use `data-ai-journey-exclude` for SDK and developer UI. Explicit `data-ai-journey-actions` values (`activate`, `focus`, `select`, `toggle`, `fill`) are reported as permitted-action metadata; actions execute only through the dedicated APIs documented below.

The extractor does not read form values, URLs, raw HTML, storage, or transmit data. Host-provided labels and page title metadata use `data-ai-journey-label` and `<meta name="ai-journey-page-title" content="...">`.

Form fields use three privacy classifications:

- `PUBLIC`: approved non-sensitive fields. Mark them with `data-ai-journey-field-classification="PUBLIC"` on the field or a containing group. Their metadata appears in context with `fieldClassification: 'PUBLIC'`.
- `CONSENT_REQUIRED`: customer name; residential address and its subfields; income, amount, currency and frequency. Mark them with `CONSENT_REQUIRED` or let the SDK infer the category from approved labels and field metadata. Only metadata appears in context, with `fieldClassification: 'CONSENT_REQUIRED'`.
- `RESTRICTED`: PAN and Aadhaar numbers; bank account and card credentials; OTP, passwords, PIN and CVV; authentication fields; financial authorization; legal consent and final submission. Unknown, unclassified or invalidly classified fields are also `RESTRICTED`. Existing `data-ai-journey-sensitive` markers remain restricted. Restricted fields are excluded from context and action APIs.

Host classification is explicit and may be inherited from the nearest containing element. It can elevate a field to a stricter class but cannot downgrade a known `CONSENT_REQUIRED` or `RESTRICTED` field. Personal values never appear in general screen context, logs, analytics or persistent storage. Personal field processing stays local: the SDK does not send it to a backend or AI provider and never infers missing personal information.

Limits default to 100 elements, 200 characters per text item, and 25 options per control; configure them with `screenContext: { maxElements, maxTextLength, maxOptionsPerElement }`. The returned `truncated` flag reports when a limit clipped the snapshot.

```ts
const context = assistant.getScreenContext();

assistant.startObserving();
const unsubscribe = assistant.on('screen:changed', ({ screenRev, context }) => {
  // Use the sanitized snapshot and its monotonically increasing revision.
});
assistant.refreshContext(); // Call after a host-router transition.
assistant.stopObserving();
unsubscribe();
```

## Consent-gated local field fill

Field filling is local and applies one field at a time. A fillable field must also advertise `data-ai-journey-actions="fill"`.

```ts
const preview = assistant.previewFieldFill({
  targetId: field.id,
  screenRev: context.screenRev,
  value: explicitValueFromUser,
});

if (preview.status === 'ready') {
  const result = assistant.confirmFieldFill({
    previewId: preview.previewId,
    userConfirmed: true,
    ...(preview.requiresConsent ? { consentGranted: true } : {}),
  });
}
```

`previewFieldFill()` validates the current target, revision, host permission and explicit value without touching the DOM. It stores the value in memory only and never infers missing personal information. `confirmFieldFill()` requires `userConfirmed: true`; `CONSENT_REQUIRED` fields additionally require `consentGranted: true`. Previews are single-use, expire, reject stale revisions or newer user edits, and are cleared by `stop()`, `close()` and `destroy()`. Results contain only IDs, classification, status and bounded reason codes; values are never returned, logged, persisted or transmitted. Only `PUBLIC` and `CONSENT_REQUIRED` fields can be filled.

## Multi-field form proposals

`proposeFormChanges()` validates an ordered, typed set of `fill`, `select`, `check` and `uncheck` changes against the current screen revision, permissions, classifications and dependencies. Use `dependsOn` for controls whose options are rebuilt by a parent field. Field changes may add optional `dependsOn` arrays; values are never included in context, results, logs, storage or network traffic.

```ts
const proposal = assistant.proposeFormChanges({
  proposalId: 'profile-1',
  screenRev: context.screenRev,
  changes: [
    { targetId: categoryId, operation: 'select', value: 'CARD' },
    {
      targetId: variantId,
      operation: 'select',
      value: 'CLASSIC',
      dependsOn: [categoryId],
    },
    { targetId: languageId, operation: 'fill', value: 'EN' },
    { targetId: paperlessId, operation: 'check' },
    { targetId: nameId, operation: 'fill', value: explicitName },
  ],
});

if (proposal.status === 'ready') {
  const result = await assistant.confirmFormProposal({
    proposalId: proposal.proposalId,
    userConfirmed: true,
    consentGranted: true,
  });
}
```

A ready proposal opens an editable, removable confirmation panel above the assistant launcher inside the widget Shadow DOM. Editing or removing a field invalidates prior consent and approval; the panel stays open until the visitor confirms or cancels. `confirmFormProposal()` requires `userConfirmed: true`, and `consentGranted: true` when any field is `CONSENT_REQUIRED`. It applies one field at a time in dependency order, waits a bounded time for dynamic dependent options, verifies each local change, preserves independent successes on partial failure and never overwrites a newer host edit. Only `PUBLIC` and `CONSENT_REQUIRED` targets are fillable.

Results contain IDs, classifications, statuses and bounded reason codes only. `completed`, `partial`, `failed` and `cancelled` summaries report exactly which fields succeeded. `cancelFormProposal()` cancels the pending panel, while `stop()`, `close()` and `destroy()` cancel and clear pending proposals. `undoFormProposal({ proposalId })` reverts only assistant-made reversible changes that began empty and are still unchanged; newer user edits are left untouched. Consent-required values remain local, and the panel clears its field inputs when execution finishes.

## Highlighting approved elements

Highlighting requires an element from the latest screen context with at least one host-approved action. It draws a transparent, click-through overlay without changing the target element. Hidden, obstructed, off-screen, stale, and unauthorized targets are rejected.

```ts
const context = assistant.getScreenContext();
const target = context.elements.find((element) =>
  element.permittedActions.includes('activate'),
);

if (target) {
  const result = assistant.highlight(target.id, {
    screenRev: context.screenRev,
    color: '#8B5CF6',
    padding: 4,
    borderRadius: 12,
  });
  if (!result.success) {
    console.warn(`Highlight unavailable: ${result.reason}`);
  }
}

assistant.clearHighlight();
```

Only one target can be highlighted at a time. Highlights are cleared by `clearHighlight()`, `stop()`, `close()`, and `destroy()`. The SDK does not scroll to, focus, or activate the target.

## Action execution

`assistant.executeAction()` runs one approved operation at a time and returns a sanitized result. Requests use opaque target IDs from the latest screen context and the current `screenRev`. Reusing an `actionId` with an identical payload returns the cached result; reusing it with a different payload is rejected.

```ts
const result = await assistant.executeAction({
  actionId: 'a1',
  op: 'click',
  targetId: 'e5',
  screenRev: 3,
});

await assistant.executeAction({
  actionId: 'a2',
  op: 'highlight',
  targetId: 'e1',
  screenRev: 3,
});
await assistant.executeAction({
  actionId: 'a3',
  op: 'scroll',
  targetId: 'e1',
  screenRev: 3,
});
await assistant.executeAction({ actionId: 'a4', op: 'clearHighlight' });
```

Supported operations are `highlight`, `clearHighlight`, `scroll` and `click`. Requests accept no selectors, URLs, callbacks or arbitrary effects. Clicking requires `data-ai-journey-actions="activate"` and a host-declared `data-ai-journey-click-effect` value of `read-only`, `accordion` or `navigation`. Restricted financial, identity and commitment actions are rejected by default, and accordion clicks are verified only when observable state changes. Results include `actionId`, `operation`, `targetId`, `status` (`executed`, `verified`, `rejected`, `failed` or `uncertain`) and a bounded reason code. `stop()`, `close()` and `destroy()` cancel pending work.

For a browser script, load `dist/ai-journey-sdk.iife.js` and call:

```js
const assistant = window.AIJourney.init({
  clientId: 'fintech_001',
});
```

## Development

Run these commands from `sdk/`:

```sh
npm install
npm run typecheck
npm run lint
npm run test
npm run build
```

`npm run build` creates an ES module, a standalone IIFE bundle, and TypeScript declarations in `dist/`.

Run the standalone local demo with `npm run demo`, then open `http://127.0.0.1:5173/demo/`. Its developer controls and mock amplitude generator are not part of the production SDK bundle. The Action executor controls demonstrate scroll, click, accordion, highlight, clear and rejected restricted requests with sanitized results. The Multi-field form proposals controls demonstrate a synthetic preference form, consent-required name/address/income fields, a dependent variant dropdown, partial failure and safe undo in the editable confirmation panel. The page clearly labels all voice states as simulated; it does not request microphone permission, capture audio, or contact a service.

## Package outputs

- `import { version } from 'ai-journey-sdk'` uses the tree-shakeable ES module.
- The package also exports `AIJourney` and `version`.
- Load `dist/ai-journey-sdk.iife.js` as a browser script to expose `AIJourney.init()` and `AIJourney.version`.
- `ai-journey-sdk/iife` is the package export for the IIFE bundle.

The IIFE is an explicit browser-script entry. Importing the package root does not load it or modify the host page.
