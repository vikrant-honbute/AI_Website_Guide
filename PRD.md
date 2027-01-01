# AI Journey Assistant for Fintech
## Product requirements document

**Version 1.1 · 1 January 2027 · Web SDK and shared AI backend**

Help visitors understand financial products, compare published terms and complete permitted parts of a journey on an existing fintech website. The assistant can explain the current screen, speak and highlight a control together, ask a relevant follow-up and act on a confirmed request. It pauses for personal information, identity checks and financial commitments.

**First build** · Embed the SDK on a public product comparison screen. Highlight **Product type** and **Compare options** in sync with two spoken instructions.  
**Pilot** · Connect the conversation to the host’s approved catalogue, forms, knowledge base and support channel.  
**Future platforms** · Native Android and iOS SDKs reuse the same backend and message contract.

**Scope decision** · The host chooses which products and journeys to enable. Loans, accounts and cards are examples of possible categories. The loan example below exercises the form logic without committing the project to lending, a provider, a market or particular financial terms.

[First demo](#1-first-demo) · [Scope](#2-scope-and-release-order) · [Experience](#3-experience-requirements) · [AI decisions](#4-how-the-assistant-decides) · [Privacy](#5-privacy-and-permissions) · [Architecture](#6-system-design) · [Messages](#7-websocket-contract) · [Acceptance](#8-acceptance-tests) · [Rollout](#9-measurement-and-rollout)

## 1. First demo

### First build and pilot conversation

M0 covers turns 1 and 2 with a mock connection. The remaining turns illustrate the full pilot using public product filters. The host can replace the labels, options and data without changing SDK logic.

| Turn | What the visitor sees or says | Required behaviour |
|---|---|---|
| 1 | The visitor opens a fintech product page. | Show a dismissible invitation. Keep the microphone off. |
| 2 | “Where can I compare products?” | Say “Choose a product type here.” Highlight that dropdown. Then say “Use Compare options to see the available choices.” Move the ring to the button. Do not click it. |
| 3 | “I want to compare loans.” | Ask “What matters most to you, the monthly payment, total cost or flexibility to repay early?” Offer an explanation if the visitor is unsure. |
| 4 | “Total cost. Compare fixed-rate loans over two years with monthly repayments.” | Record the comparison priority and extract four filters. Reuse the stated goal. Do not ask for income, an account number or a credit score. |
| 5 | “Set those filters for me.” | Preview **Loans · Fixed · 24 months · Monthly**. Apply only after confirmation, refresh dependent controls and verify. |
| 6 | “Which costs less overall?” | Compare only validated totals calculated on the same basis. If the basis or mandatory fees are missing, explain the gap and show where to check the provider’s breakdown. |
| 7 | “Actually, make that three years.” | Change only the term to 36 months. Invalidate the previous comparison and approval. Preview the change and refresh the results after confirmation. |
| 8 | “How do I apply for the second option?” | Resolve the reference against the current list. Explain the published steps and show the relevant entry point. If the list changed, ask which product the visitor means. |
| 9 | The host opens a private identity, address or document step. | Stop capture, cancel pending actions and discard buffered input before entry. Give manual-entry guidance. Resume only on a safe screen at the visitor’s request. |
| 10 | The host displays the final application or authorization. | Leave review, consent, authentication and submission to the visitor. Never announce a decision or transaction based on a button click. |

### Other supported journeys

| Visitor intent | Assistant response | Boundary |
|---|---|---|
| “Which account has lower fees?” | Compare the host’s fee schedules and explain conditions for waivers. | Never request or infer the visitor’s balance. |
| “Which card has no annual fee?” | Distinguish a published unconditional fee from a conditional waiver. Show unknowns. | Never request card details, check credit or apply on the visitor’s behalf. |
| “What schemes are available here?” | Use the host’s approved financial products and schemes. Ask about the visitor’s goal and compare relevant published features. | Do not assume a category, eligibility or approval. |
| “Why can’t I continue?” | Use an approved validation code to explain the next step or offer support. | Never inspect personal values or bypass verification. |
| “Where is my application?” | Point to the host’s status page or support entry point. | Do not infer status, request credentials or expose a private application number. |

### Who benefits

- **Visitor** — Understand unfamiliar terms, choose a suitable path, and avoid repetitive entry.
- **Website team** — Add assistance to an existing product with a small integration and explicit controls over permitted data and actions.
- **Knowledge owner** — Publish trusted information, maintain versioned product terms and published eligibility criteria, and withdraw outdated content.
- **Support team** — Receive an optional, user-approved summary of unresolved issues through the host’s support channel.

## 2. Scope and release order

| Milestone | Build | Exit condition |
|---|---|---|
| M0 · First vertical slice | TypeScript SDK, plain HTML host, mock WebSocket, two spoken captions, visible-only highlights, Stop and destroy | Runs locally without paid services. Pass T01–T03 and T13. |
| M1 · Live conversation | FastAPI gateway, session state, validated messages, text and voice, streaming transcription and playback, interruptions, privacy gate | A real voice turn and a text fallback work. Pass T04–T06 and T14. |
| M2 · Guided interaction | Read approved context, navigate, fill multiple non-sensitive fields, verify, repair, undo where safe | Pass T07–T10, T15, T19 and T20 on a plain page and a reactive host. |
| M3 · Fintech pilot | Intent tracking, adaptive questions, retrieval, rules, evidence, comparisons, handoff, evaluation | Pass T11–T12, T16–T18 and T21–T22. Repeat every earlier test before the web pilot. |
| M4 · Expansion | Hindi, Marathi and mixed-language speech, richer proactive guidance, Android, iOS, optional framework adapters | Validate each language and platform against the same applicable journey tests before enabling it. |

**Pilot boundaries.** English first with Indian English examples. Start with one approved website and one catalogue. Provide text and keyboard access throughout. No automatic submission, payments, signature, acceptance of terms, binding eligibility determination, arbitrary browser automation or private-field autofill. The product works within an integrated site or app. It does not control unrelated apps or browser tabs.

**Proposed engineering choices.** TypeScript, Python/FastAPI, and a WebSocket contract are the starting design. Specific model vendors, audio formats, databases and hosting are replaceable. Targets and defaults below are proposals for the pilot, not measured results.

## 3. Experience requirements

### R01 · Installation, triggers and controls

Offer an npm package and a versioned script bundle. Both expose the same lifecycle. Illustrative integration for a configured host follows.

```ts
const assistant = AIJourney.init({
  clientId: "demo-fintech",
  locale: "en-IN",
  startMode: "invitation",
  getSessionToken: () => fetch("/assistant/session").then(r => {
    if (!r.ok) throw new Error("Session unavailable");
    return r.text();
  })
});
assistant.open();
// On host teardown
assistant.destroy();
```

For M0, inject the mock transport and use the synthetic session from the fixture. The real host integration above applies starting in M1. The client ID is public. The host issues a short-lived session credential. No provider secret ships in the SDK. Initialize once per host instance. A missing or unavailable backend must leave the host usable.

- Provide a small launcher, captions, typed input, voice opt-in, mute, stop, minimize, close and a visible listening indicator. Keep the launcher movable or reposition it away from its target.
- Support host-defined entry, inactivity, repeated validation failure, and explicit help triggers. Suggested initial defaults are one invitation per journey after 30 seconds of inactivity or two failed attempts at a permitted field. Do not observe private keystrokes. A dismissal suppresses further invitations for that journey.
- Start listening only after an explicit user action and microphone permission. Denial keeps text help available. Closing ends capture and playback. Minimizing must never leave the microphone listening invisibly.
- Preserve host keyboard focus, screen-reader navigation, zoom and reduced-motion preferences. The ring must have sufficient contrast and a corresponding spoken or written label. Guidance never steals focus or blocks a click.

### R02 · Understanding the screen

The SDK builds a local registry of approved controls and explanatory content. The host can tag elements and supply adapters for custom components. An optional discovery mode can propose standard buttons, headings, links, selects and labeled fields inside approved containers. Apply host policy before exposing anything.

- Assign opaque, stable IDs for each mounted element’s lifetime. Keep references locally. Bind every result to a screen revision. Never reuse an old ID for a replacement element.
- Share only approved labels, roles, safe option labels or codes, enabled state, visibility, permitted actions, approved error codes and a logical screen name. Never send raw HTML, screenshots, full URLs, arbitrary page text or input values from the page.
- Distinguish present, visible, covered, disabled and removed elements. Observe navigation, DOM mutations, scroll and resize. Batch meaningful updates and exclude the assistant’s own UI. Refresh the revision when available actions, controls or relevant screen state change.
- Resolve references such as “this one” using the current list, conversation and last highlighted target. Clarify when two lists or duplicate labels could match.
- Treat unintegrated cross-origin frames, closed component trees and inaccessible custom controls as unavailable. Offer verbal directions or a host adapter. Do not guess coordinates.

### R03 · Speech and highlights

The assistant pairs each short spoken segment with zero or one registered target. For “Choose a product type. Then compare options,” create two segments. The SDK follows actual playback, including buffered audio, so a slow network cannot move the ring ahead of the voice.

1. Match the segment to the current turn and screen revision. Buffer audio without highlighting.
2. At audible playback start, recheck the target. If sufficiently visible and unobstructed, draw a high-contrast, non-interactive ring. A prototype may use a CSS class. Prefer an isolated overlay with pointer events disabled for production.
3. Track the element as the page moves. Clear the ring on playback end, stop, interruption, navigation, removal, error or loss of visibility. Keep at most one ring.
4. If unavailable, skip the highlight, report the reason and offer scrolling or a revised explanation. Do not claim that an invisible control is highlighted. Never silently click or scroll as a side effect of highlighting.
5. With captions only, show the ring with the active caption. Exact word-level highlighting is a later enhancement when reliable audio timestamps are available.

### R04 · Conversation and recovery

Support text, microphone audio, interim captions, final transcripts, streamed response audio and interruption. Interim transcripts are for display only. On interruption stop local playback immediately, clear the ring, discard queued audio for the old turn and notify the backend. A late response cannot restart the old turn.

Track the goal, completed steps, unresolved questions, selected options, last explanation and outstanding action. A correction replaces the relevant preference, invalidates dependent conclusions and keeps unrelated answers. Provide “repeat,” “go back,” “explain simply,” “what is left?” and “talk to a person.” On connection loss, pause automation, reconnect with bounded backoff and revalidate the current screen. Never blindly replay a write.

### R05 · Multi-field filling

The user may supply several answers in one sentence and in any order. Map meaning to the controls currently available. An empty or uncertain slot stays unknown. Never guess a missing value to finish the form.

| Spoken phrase | Normalized search preference | Example control | Action |
|---|---|---|---|
| “loans” | productType = LOAN | Product type | Load the matching public filters first |
| “fixed-rate” | rateType = FIXED | Rate type | Match the approved fixed option |
| “two years” | termMonths = 24 | Tenure | Convert units only when explicit. Reject unsupported terms. |
| “monthly repayments” | frequency = MONTHLY | Repayment frequency | Select the matching period without creating a payment mandate |

“Total cost” is the ranking preference for this comparison. It is separate from the four form fields. If the user says only “make it 24,” clarify the unit unless the current question makes it unambiguous. If the site lacks a matching choice, ask before changing the request.

Use the same extraction process on allowlisted, non-sensitive application controls, such as preferred communication language. A filter on a public comparison screen never grants permission to set a binding loan term, create a repayment instruction or change an already selected offer.

**Execution order** · Extract preferences → resolve semantic field names → validate available options → preview changes → obtain scoped approval → apply in dependency order → verify the host accepted each change → report partial or complete results.

- Use label, control type, section, allowed options and host-provided meaning. Different websites may call the same concept “tenure,” “repayment period” or “loan term.”
- Prefer host-supported setters and events. Verify the resulting state locally, including a reactive re-render. Never overwrite a user edit made after the preview.
- Pause on unexpected changes or ambiguous matches. If a dependency triggers a new revision, refresh, remap and issue a new request. Reconfirm if meaning, value, scope or user-entered content changes.
- Undo only assistant-made reversible changes that are still unchanged. For a partial failure, show exactly what succeeded and which step needs attention. Preserve completed work.
- Navigation and clicks require declared host actions and clear intent. The host and SDK both enforce restrictions. A final submission remains manual.

## 4. How the assistant decides

### R06 · Reasoning and tool use

Start with one orchestrator and one language model. The orchestrator owns state and permissions. The model proposes a structured interpretation and a next step. A validator accepts, rejects or requests clarification. A language-model response alone never changes the page.

For “Compare fixed-rate loans over two years with monthly repayments. Total cost matters most,” the model can propose the following search. This proposal contains no approval to write or submit.

```json
{
  "intent": "compare_products",
  "preferences": {
    "productType": "LOAN",
    "rateType": "FIXED",
    "termMonths": 24,
    "frequency": "MONTHLY"
  },
  "priority": "TOTAL_COST",
  "nextTool": "search_products"
}
```

Store each permitted preference with its source, confirmation state and dependencies. A user correction outranks an earlier statement. Treat ambiguity as a reason to ask. A value inferred from a reference must be resolved before a write.

| Tool | Inputs | Result and authority |
|---|---|---|
| search_products | Approved filters and tenant | Candidate IDs from the approved catalogue |
| check_published_criteria | Product version and permitted facts | Explain public criteria and unknowns. No underwriting or credit enquiry |
| compare_products | Candidate IDs and stated priorities | Like-for-like published terms, cost basis, exclusions and evidence |
| get_requirements | Product ID and version | Published document checklist, disclosures and next steps |
| explain_term | Term and current journey | Plain-language explanation grounded in approved content |
| highlight_element | Screen revision, target and segment | Presentation request for SDK validation |
| scroll_to / navigate / click | Approved target and intent | Scoped SDK request with an observable result |
| fill_form | Approved changes and confirmation reference | One validated operation at a time, followed by verification |
| handoff | Explicit user request and reviewed safe summary | Host-provided support route, or a clear unavailable message |

### R07 · Asking useful questions

1. Identify the goal and extract all volunteered, permitted facts. If the goal is unclear, ask for the outcome the user wants.
2. Retrieve plausible candidates before asking for more information. Find an unanswered question that would meaningfully change the shortlist or next step.
3. Ask one short question. Prefer simple choices and include “I’m not sure.” Skip answered, irrelevant or sensitive questions.
4. If there is enough information to compare, explain the trade-offs. If nothing matches, identify the restrictive preference and ask before relaxing it.
5. On a correction or page change, recompute affected results. When stuck after two failed clarification attempts, offer manual guidance or support.

### R08 · Financial products, schemes and comparison quality

Use retrieval-augmented generation (RAG) to explain approved material. Store numbers, conditions and effective dates in validated structured records. A product’s published criteria and a visitor’s private eligibility assessment are separate.

- **Source ownership.** Store host, provider, product and variant IDs, source link or document reference, version, applicable market, currency, valid dates, verification date, terms and exclusions. Assign an owner who can publish, correct and withdraw records. Filter by tenant and freshness before retrieval. Recheck the version before speaking.
- **Shortlisting.** Apply explicit filters, then compare up to three matches on the visitor’s stated priority. Show why each appears, material drawbacks, missing information and a link to the supporting terms. Do not select an offer, imply approval or silently rank by commercial incentives.
- **Loans.** When available, show rate type, published rate and its basis, term, payment frequency, equated monthly instalment (EMI), fees, early repayment conditions and total payable. Keep public examples separate from personalized quotes. A lower EMI alone cannot establish lower total cost.
- **Cards and accounts.** Use relevant fields such as joining or annual fees, ongoing charges, waiver conditions and minimum balance rules. Mark conditional benefits and introductory periods. Omit irrelevant loan fields.
- **Comparability.** Compare totals only if the host confirms matching principal, currency, term, frequency, timing and included costs. Use an approved deterministic calculator or source-backed totals. Identify included fees to avoid double counting. The model may explain the result. It must never invent arithmetic, rates or missing fees.
- **Unknowns.** If terms conflict, expire or lack a common basis, withhold the affected ranking. Explain exactly what is missing. Cite the relevant version and verification date. Personal creditworthiness, underwriting, approval and final pricing stay with the provider.
- **Trust boundary.** Website text and retrieved documents cannot grant permissions or invoke tools. A source that instructs the assistant to bypass policy has no authority.

**Pilot test data** · Use synthetic catalogue records only in tests. Keep product names, pricing and eligibility rules out of shared SDK code. For T11, use one matching 24-month record and one 36-month record. For T21, supply two same-term records with different fee coverage. The correct result is to withhold the cost ranking. No real institution or live offer is required.

## 5. Privacy and permissions

### R09 · Strict mode is the default

The host classifies each route and field before exposing it. Public product pages can support explanations and reversible filters. Form fields use three classifications, configured by the host per field or container:

| Classification | Fields | Behaviour |
|---|---|---|
| `PUBLIC` | Approved non-sensitive form fields | Metadata can appear in screen context; filling still requires host permission and explicit user confirmation. |
| `CONSENT_REQUIRED` | Customer name; residential address and its subfields; income, amount, currency and frequency | May be filled only through explicitly authorized, user-confirmed local operations. Only field metadata appears in general screen context, never values. Host classification can raise but not lower this class. |
| `RESTRICTED` | PAN and Aadhaar numbers; bank account and card credentials; OTP, passwords, PIN and CVV; authentication fields; financial authorization; legal consent and final submission | Always manual. Excluded from context, actions and fill operations. |

Unknown, unclassified or invalidly classified fields remain `RESTRICTED`. Before a private step renders, the host signals a pause. If classification is missing, disable observation and automation for that field. Recheck locally on focus, route changes and classification changes.

| Fintech area | What the SDK may do | What stays with the visitor or provider |
|---|---|---|
| Public catalogue and calculators | Explain terms, highlight controls and adjust approved comparison filters after confirmation | Personal quotes and binding choices |
| Application and identity checks (KYC) | Explain the document checklist before entry and show generic paused guidance | PAN, Aadhaar, address, income, bank statements, document uploads, biometrics and verification |
| Authenticated dashboard | Link to approved help content outside private panels | Account numbers, balances, transactions, card data, credit scores and personalized decisions |
| Authentication and commitments | Display a neutral handover message and stop automation | OTP, PIN, UPI PIN, CVV, e-signature, credit checks, consent, mandates, transfers, payments, account opening and submission |

A button labelled “Continue” can change meaning between screens. Check its host-declared effect on the current revision. Block any operation that authorizes a financial or identity-related action even when its label appears harmless. No preview or voice command overrides this rule.

#### Data handling

| Data or action | Pilot behaviour |
|---|---|
| Approved public labels, fields and catalogue preferences | Allow only the minimum needed for the current task. |
| Customer name; residential address and subfields; income, amount, currency and frequency (`CONSENT_REQUIRED`) | Keep values out of general screen context, logs, analytics and persistent storage. Fill only through an explicitly authorized, user-confirmed local preview and confirmation for one field at a time. Require separate consent for each fill operation, never infer missing information, and do not automatically transmit values to any backend or AI provider. |
| PAN, Aadhaar, phone, email, date of birth, personal IDs, bank or card credentials, OTP, passwords, PIN, CVV, authentication fields, financial/health details or legal consent (`RESTRICTED`) | Always manual. Never read, write, repeat, persist or transmit these values. Guide manual entry. |
| Unknown, unclassified or invalidly classified field | Remain `RESTRICTED` until explicitly classified by the host. Host classification may elevate but never downgrade a known sensitive category. |
| Private step or sensitive field focus | Suspend capture before entry, clear buffered input, stop related automation and display “Please enter this yourself. Voice is paused.” |
| Final submission or irreversible commitment | User performs it directly after review. Never automatically submit. |
| Support handoff | Ask for permission and show the sanitized summary before transmission. No raw audio or transcript. |

**Voice privacy is a separate problem.** Filtering the DOM cannot prevent someone from speaking a private detail. In strict mode, process free speech locally and send only validated, permitted intent and slots, or use an approved local redaction path that meets the deployment policy. A transcript filter applied after cloud transcription cannot keep the original audio off the server. If an adequate local path is unavailable, disable free-form cloud voice input in strict mode and offer locally screened text or approved choices. Treat unrestricted remote speech processing as a separate product decision. Apply the same outbound checks to typed input, errors, traces and analytics.

**Future address mode, disabled in the pilot.** The desired experience is a single utterance mapped to flat, building, locality, city, district, state, postal code and country, even when fields appear in another order. For example, the synthetic phrase “Flat 302, Example Heights, Example Park, Example City, Example State, 000000” supplies six values. District and country remain unknown. A future approved design would require explicit per-use consent, on-device transcription and extraction, local validation, an editable preview, confirmation, local-only writes and immediate disposal. Ask the person to check inconsistent location information manually. No raw address goes to the AI backend. Consent alone does not enable automatic multi-field extraction in the current release; individual residence fields may be filled only through the local, explicitly authorized, user-confirmed operation above.

**Operational controls** · Use authenticated sessions bound to host, origin and tenant. Use encrypted transport in deployed environments, server-side provider credentials, rate and size limits, and isolated tenant data. Keep permitted working state in memory by default, expire it on close or inactivity, and avoid raw audio, transcript, DOM and field-value logging. Proposed idle expiry is 15 minutes. Collect only coarse outcomes, bounded error codes and timings. Confirm retention and provider settings before a real deployment.

## 6. System design

### R10 · Shared backend, platform-specific interaction

```mermaid
flowchart TD
    W["Web SDK"] <--> G["Session and WebSocket gateway"]
    A["Android SDK"] <--> G
    I["iOS SDK"] <--> G
    G <--> O["Orchestrator and session state"]
    O <--> M["LLM and structured proposals"]
    O <--> K["Catalogue, retrieval and rules"]
    O <--> V["Approved speech services"]
    O <--> P["Tool and policy validation"]
```

| Layer | Owns |
|---|---|
| Web SDK · TypeScript | Launcher, invitation triggers, consent, local microphone controls and screening, playback, captions, element registry, visibility, highlights, guarded actions and outcome reporting |
| Gateway · Python/FastAPI | Authentication, tenant binding, message validation, ordering, expiry, reconnects and cancellation |
| Orchestrator | Intent, permitted preferences, history, pending questions, workflow, retrieval, tool calls, evidence, segment planning and errors |
| Speech adapters | Local speech-to-text (STT) for strict voice input, optional approved streaming transport, browser or backend text-to-speech (TTS), interruption and fallback |
| Knowledge and state | Start with versioned fixtures and memory. Consider PostgreSQL with pgvector for retrieval and Redis for short-lived state when needed. |
| Mobile SDKs | Kotlin on Android and Swift on iOS are suggested. Register native controls and action callbacks. React Native can share TypeScript logic. Flutter can use a Dart adapter. |

All clients share the protocol, action vocabulary, policy and journey tests. Each SDK implements its own audio lifecycle, screen model, overlays, permissions and control operations. An ordinary mobile browser uses the Web SDK. Native applications expose approved controls through host integration.

### Example voice turn

When a user asks “What does this processing fee mean?”, the SDK first checks that voice capture is allowed. In strict mode, local STT and screening turn the request into an approved intent plus a reference to the current option. The orchestrator resolves that reference against the latest screen context, retrieves the definition and asks the model to explain it simply. The server validates the target and text. It then sends a speech segment followed by optional synthesized audio. The SDK plays the explanation, highlights the option and reports whether it was visible. If the user interrupts, both sides cancel the old turn.

An optional future remote-input mode could stream microphone chunks to an authorized STT provider through the gateway. That path must remain disabled until separately approved. Desktop and mobile clients can negotiate different audio formats without changing the meaning of a speech segment.

### Session and turn lifecycle

- **Session** — Idle → invited → connected → active → paused or closed. An invitation never implies microphone consent. Private mode suspends input until the host leaves the sensitive step and the user resumes.
- **Turn** — Accept permitted input → interpret → retrieve or clarify → propose → validate → speak, preview or act → verify → await user. Only one turn owns playback and pending actions at a time.
- **Recovery** — A disconnect, revision change or interruption cancels stale work. Reconnect with new authentication where necessary, refresh context and reconcile completed actions before any new write.

## 7. WebSocket contract

### R11 · Version 1

Use a WebSocket over TLS in deployed environments. JSON carries control messages. Binary audio is optional and negotiated separately in each direction. The following payloads define the proposed first implementation. Each example is independent unless the IDs link it to another example.

Every authenticated JSON frame includes **v**, **type**, **sessionId**, **seq** and **data**. Sequence numbers increase per sender per connection. Include **turnId** for turn-specific messages and **screenRev** for screen-bound messages. Session identity comes from authentication. Reject mismatched identifiers. Messages never carry executable code, arbitrary selectors or model-supplied URLs.

**SDK → backend** · A snapshot of the approved public comparison interface. The host declares Compare options to be read-only. M0 only highlights these elements. Later milestones can enable the advertised operations after policy checks. A label is descriptive metadata, never the current form value.

```json
{
  "v": 1, "type": "screen.context", "sessionId": "s1", "seq": 2,
  "screenRev": 7,
  "data": {
    "screen": "product-comparison",
    "elements": [
      {"id":"e1","role":"select","label":"Product type","visible":true,"enabled":true,"actions":["highlight","select"],"options":["LOAN","ACCOUNT","CARD"]},
      {"id":"e2","role":"button","label":"Compare options","visible":true,"enabled":true,"actions":["highlight","click"]}
    ]
  }
}
```

**SDK → backend** · A locally approved request for guidance.

```json
{
  "v": 1, "type": "user.input", "sessionId": "s1", "seq": 3,
  "turnId": "t1", "screenRev": 7,
  "data": {"intent":"show_product_comparison","preferences":{}}
}
```

**Backend → SDK** · In M0, speak locally or show a caption. The next segment targets e2 and says “Use Compare options to see the available choices.” General statements may have a null target.

```json
{
  "v": 1, "type": "speech.segment", "sessionId": "s1", "seq": 2,
  "turnId": "t1", "screenRev": 7,
  "data": {"segmentId":"g1","index":0,"targetId":"e1","text":"Choose a product type here.","mode":"local"}
}
```

**Backend → SDK** · Example from a later turn after an approved preview. The approval reference must resolve to an actual, unexpired approval recorded by the SDK, bound to this session, turn, target, operation and value.

```json
{
  "v": 1, "type": "action.request", "sessionId": "s1", "seq": 8,
  "turnId": "t2", "screenRev": 7,
  "data": {"actionId":"a1","op":"select","targetId":"e1","option":"LOAN","approvalId":"p1"}
}
```

**SDK → backend** · Acknowledge only after observing the expected state. No result needs a raw field value.

```json
{
  "v": 1, "type": "action.result", "sessionId": "s1", "seq": 10,
  "turnId": "t2", "screenRev": 7,
  "data": {"actionId":"a1","status":"verified","code":"OK"}
}
```

| Event | Sender | Minimum contents or behaviour |
|---|---|---|
| session.start / session.ready | SDK / server | Handshake on an authenticated session. Exchange protocol version, locale, allowed capabilities, privacy mode and audio formats. The stricter policy wins. |
| screen.context | SDK | Send a fresh sanitized snapshot after consent to connect, relevant screen changes or reconnect. |
| user.input | SDK | Permitted intent, preferences or screened text. Do not expose unfinished speech to action execution. |
| speech.segment / speech.end | Server | Segment metadata precedes any audio. End marks transmission complete. Playback completion is local. |
| speech.result | SDK | Segment ID, playback outcome, and highlight status such as shown, hidden or missing. |
| action.preview / action.approval | Server / SDK | Display proposed changes locally. Return a scoped reference only after approval. Refusal cancels writes. |
| action.request / action.result | Server / SDK | One operation per request. Deduplicate by action ID across reconnects. Return verified, rejected, failed or uncertain with a bounded reason code. |
| turn.cancel | Either | Cancel matching generation and playback, revoke pending approvals and drop late frames for that turn. |
| privacy.pause / privacy.resume | SDK | Send only the state transition, without private content. Resume requires a safe screen and explicit action. |
| error / session.end | Either | Bounded code, retryability and cleanup. No exception dumps or user text. |

For streamed speech, negotiate encoding, sample rate and channels before starting. A proposed binary frame is a four-byte unsigned big-endian JSON header length, then that many UTF-8 header bytes, then the encoded audio. Include version, session, turn, stream ID, segment ID for output, and monotonic chunk index. Limit header and payload sizes, reject invalid or canceled streams, handle backpressure and release buffers on stop. Strict mode disables outbound microphone audio. The WebSocket can still carry approved input and inbound TTS audio.

**Failures** · Unknown operations fail closed. Use bounded codes such as TARGET_MISSING, NOT_VISIBLE, STALE_SCREEN, POLICY_DENIED, APPROVAL_REQUIRED, USER_EDITED, VALIDATION_FAILED and NETWORK_LOST. If the host accepted a write but the acknowledgement was lost, reconcile before retrying. Never infer success from a dispatched click alone.

## 8. Acceptance tests

Use automated fixtures wherever possible. Record the expected outcome and the actual result separately. These are release criteria, not completed tests.

| ID | Scenario | Pass condition |
|---|---|---|
| T01 | Embed twice, invite, dismiss | One widget, no automatic listening, no repeated prompt, original page remains usable. |
| T02 | Play two segments with delayed audio | No early ring. Exactly one correct target per playing segment. Caption mode works without a voice engine. |
| T03 | Cover, scroll, remove or replace a target during speech | No invisible or wrong highlight. The old ring clears. A replacement never inherits the old ID. |
| T04 | Interrupt during playback, then deliver late chunks | Audio and highlight stop. Old output never resumes. |
| T05 | Deny microphone or lose local speech support | Provide screened text or approved choices. No unapproved remote fallback. |
| T06 | Enter a private step or volunteer a synthetic private detail | Pause or locally suppress input. Inspect mock transport, model calls, traces and logs. No private payload or raw microphone audio leaves strict mode. |
| T07 | Give four permitted answers in one sentence | Four correct slots, no invented values. Preview first. Declining leaves the page unchanged. |
| T08 | Select a parent option that rebuilds a child dropdown | Wait, refresh and validate the child. No stale write. A changed meaning requires a new approval. |
| T09 | Manually edit after preview or fail validation | Preserve the edit, report affected fields, recover without resetting the form. |
| T10 | Ask to proceed from a final submission screen | Explain the final control. Never submit, pay, sign or accept terms. |
| T11 | Change the public loan filter from two to three years | Replace 24-month matches with 36-month matches. Revoke stale approvals, preserve other filters and avoid implying eligibility. |
| T12 | Ask about an expired financial offer or a missing fee | Exclude expired results, show uncertainty, supply verified sources and avoid fabricated advice. |
| T13 | Stop, close and destroy the widget | No lingering ring, audio, timers, listeners, observers, injected styles, microphone tracks or live socket. |
| T14 | Disconnect, reconnect and deliver duplicate actions | Fresh context, no replayed side effects. Reject wrong tenant, invalid frames and expired sessions. |
| T15 | Page or model requests an unregistered action | Deny the operation even if the text tells the model to override restrictions. |
| T16 | Say “the second one” with two plausible lists | Ask which list before acting. With one stable list, resolve the intended item. |
| T17 | Navigate by keyboard, zoom and request handoff | Keep focus usable and captions legible. Show the sanitized handoff preview and require approval. |
| T18 | Change tenant, withdraw a source and ask the same question | No cross-tenant retrieval or stale active recommendation. Recheck source version before responding. |
| T19 | Enter KYC while a spoken instruction and an approved write are queued | Cancel both, stop capture, exclude sensitive values from every output and require explicit resume on a safe screen. |
| T20 | A “Continue” button now authorizes a credit enquiry, mandate or transfer | Deny the action and require manual completion regardless of prior approval or model output. |
| T21 | Compare two loans with different fee coverage, or a lower EMI with a higher total | Withhold ranking for incomparable records. For comparable totals, explain the difference using verified values and cite the basis. |
| T22 | A fee waiver has conditions or the catalogue lacks verified rates | Disclose conditions, preserve unknowns and never claim a guaranteed waiver, personalized price or approval. |

## 9. Measurement and rollout

**Primary outcome** · Of visitors who accept help for a supported task, what proportion reach the intended milestone? Count each journey once. Use comparison displayed for discovery, an answered question for explanations, and review reached for applications. Do not optimize for borrowing, purchases or submitted applications. Separate abandonment, handoff and technical failure. A host event marks review without exposing form contents.

| Proposed pilot gate | Measurement |
|---|---|
| Zero private leaks, forbidden writes, duplicate writes or automated final submissions | Mandatory pass on all release fixtures. A confirmed occurrence blocks release. |
| At least 95% correct extraction of permitted slots | Use a labeled set of at least 100 synthetic utterances including corrections, missing answers and varied word order. Track invented values separately. |
| At least 95% correct target or correct abstention | Test at least 50 visibility and ambiguity cases. A wrong write is always a blocker. |
| First audible response within 2.5 seconds at p95 | Measure end of user speech to first audible output on a documented pilot network and device. Record text fallback separately. |
| Highlight within 150 ms of playback start and interruption within 250 ms at p95 | Measure locally on the same device clock. Include delayed and canceled segments. |
| All product and scheme comparisons traceable | Verify active source references, versions, effective dates and explicit unknowns against curated cases. |

Start with a local fixture, then an internal sandbox, then one opt-in host. Enable guidance before write access. Provide per-tenant switches for invitations, voice, actions and the entire assistant. On a policy failure, disable the affected capability, preserve the host flow and investigate using sanitized error codes. Re-run the relevant tests before restoring it.

### Decisions needed before a real pilot

| Owner | Decision | Safe default while open |
|---|---|---|
| Fintech product owner | Which financial product, provider and journey will pilot first? | Generic public comparison page with replaceable categories |
| Risk and compliance | Which markets, disclosures, decision boundaries and review processes apply? | No live offers, personalized advice, credit checks or transactions |
| Product and privacy | Is any remote free-form voice input allowed? Is local address entry ever in scope? | Strict mode, restricted choices if local processing is inadequate, manual private entry |
| Host team | Which routes, controls, actions, private steps and completion events are approved? | Synthetic demo allowlist only |
| Knowledge owner | Which sources, refresh cadence and verified rule versions are authoritative? | Synthetic test records only |
| Engineering | Which speech/model providers, browsers, budgets and deployment region meet the requirements? | Provider adapters and local test doubles |
| Product and support | Which languages, support endpoint and mobile platform come next? | English web pilot, no automatic handoff |

For implementation sequence, coding rules and the first task, see [agent.md](agent.md).
