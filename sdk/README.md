# AI Journey Assistant Web SDK

Framework-independent TypeScript SDK for the AI Journey Assistant.

## Install and initialize

```ts
import { AIJourney } from 'ai-journey-sdk';

const assistant = AIJourney.init({
  clientId: 'fintech_001',
  locale: 'en-IN',
  debug: false,
});

assistant.open();
assistant.close();
assistant.stop();
assistant.destroy();
```

`clientId` is required and must be a non-empty string. `locale` defaults to `en-IN` and `debug` defaults to `false`. The resolved configuration is copied and frozen. Repeating initialization with the same resolved configuration returns the active instance; conflicting configuration throws. Call `destroy()` before initializing a different configuration.

The lifecycle states are `ready`, `open`, `closed`, and `destroyed`. An instance can be reopened after `close()`, but not after `destroy()`. `stop()` is currently idle because activity modules are not implemented yet.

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

## Package outputs

- `import { version } from 'ai-journey-sdk'` uses the tree-shakeable ES module.
- The package also exports `AIJourney` and `version`.
- Load `dist/ai-journey-sdk.iife.js` as a browser script to expose `AIJourney.init()` and `AIJourney.version`.
- `ai-journey-sdk/iife` is the package export for the IIFE bundle.

The IIFE is an explicit browser-script entry. Importing the package root does not load it or modify the host page.
