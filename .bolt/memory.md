# Project memory

## Product intent & audience

- "Mini Cookies" Agency Admin Portal + Creator (Model) Portal — internal admin tool plus creator-facing portal for a talent/creator agency; not public-facing.
- All 9 Admin sections complete: Dashboard, Statistics, Payouts, Schedule, Staff, Onboarding, Competitions, Library, Tasks.
- Model Portal complete: onboarding, streaming, off-platform, subscriptions, settings, competitions, credentials, library, meetings, stream ideas, scripts & PPV flows.
- `/model-overview` is the per-creator admin summary page: shows every item/setting/note/payout/upload a model enters anywhere in the Model Portal, with live sync (saves, cross-tab `storage` events, window focus) and a collapsible Raw Model Record Inspector.
- `/model/credentials` ("Credentials Vault"): masked entries with Show/Hide/Copy; never store actual secrets.
- Onboarding (6 steps, "Welcome to Mini Cookies!" + live progress bar) flows data into Model Settings, streaming Vault, admin Schedule, roster badge; all surfaced on `/model-overview`.
- Strictly no fabricated data — records start zero/empty; derived figures from real data only.
- Model Portal is entered via Admin "Viewing as" creator selector — no separate model login.

## Brand personality & voice

- Minimalist, modern dark-mode SaaS aesthetic; crisp and understated.
- Wordmark "Mini Cookies." with trailing period accented in pink.

## Visual design & UX direction

- Palette: pure black (#000000) canvas; cards #0A0A0A / #111111 with thin borders; pink (#FF1493) accent for active states, primary actions, pills, progress bars, badges; white primary text; gray (#888888) secondary. Do not alter the design system.
- **Model Portal UX standard:** mobile-first, single-column centered, generous padding; body 16–18px, headings 22–26px bold; controls ≥48–56px; no dense tables/tiny text.
- **Quick Links tile pattern:** header + 2-col mobile / 3-col desktop grid of dark tiles with rounded colored icon badges, bold title, 1-line subtitle; sub-views open with `← Back`.
- Top header: Menu toggle + wordmark left; `Admin`/`Model` switcher pill + Logout right. Shared left drawer with pink active highlight; hosts Snapshot Export/Import/Reset.
- Admin page pattern: pink primary + secondary config action → filter bar → KPI row → breakdown/ledger cards → detail drawer/modal. `/model-overview` uses card-grid UI with accordion sections + jump pills + Expand/Collapse All.
- Platform rosters: Streaming = Stripchat, Chaturbate, MyFreeCams + 2 optional; Off-Platform = WhatsApp, Telegram, Snapchat + 2; Subscription = OnlyFans, Fansly + 2; optional names via `minicookies_platform_config`.
- `/model/subscriptions`: 6 tiles (Subscription Vault, Scripts & PPV Flows, Custom Fan Orders, Feed & Promo Ideas, Page Notes & Rules, My Ideas). `/model/settings`: 5 tiles with big pink save buttons + saved-confirmation.

## Decisions, constraints & rationale

- Stack: Vite + React, Tailwind, lucide-react, `@/` alias (per `.bolt/prompt`); React Router; `/` → `/dashboard`; route-based role gating.
- **Repo-backed JSON snapshot system:** `src/data/projectSnapshot.json` is primary baseline for all non-media data. Zero Supabase/network/`.env`. Session updates mirrored to `localStorage` (`minicookies_*`, per-creator); "Reset to Repo Snapshot" clears session changes. Shared snapshot store (`getSnapshot()` with `.kv`/`.tables`) used everywhere.
- Null-safe helpers (`safeTrim`, `safeArr`, `safeObj`, `[]`/`{}` fallbacks) required for all field access.
- **Unified vault collector** aggregates uploads from all three vaults for `/model-overview`'s Content Vault (category→platform→folder grouping, counts, per-item/per-folder downloads); new features must register items with it.
- Download helper: real file for valid data/live URLs; expired session blob URLs fall back to clean `.json` metadata record, zero crashes. Uploads >2.5 MB stay session-only previews via `URL.createObjectURL`.
- **Payout sync:** `/model/settings` writes payout details in the exact shape `ModelStatistics.tsx` and `/model-overview` read; save gated on required fields.
- Dashboard locked; roster (Sara, Amy) drives creator selectors. Never modify completed pages — add features via new files + drawer/router updates.
- **Per-model platform scoping:** model-facing platform lists show only the 8 stock platforms + optional platforms assigned to that model (per-model roster helper); "Viewing as" switch instantly re-scopes.
- **Activity status badges** (No activity / Active / In Setup / Paused) editable from hub pages; inner rows read-only for the model; sync live to `/model-overview` and Earnings.
- **Stream Ideas:** three fixed categories (Room Themes, Tip Menu & Goals, Interactive Toy Prompts); per-model persistence in `minicookies_stream_ideas` + snapshot; model ideas tagged `Model Idea` vs `Agency Idea`; no defaults seeded.
- **OnlyFans & Subscriptions accordion on `/model-overview`:** single collapsible section (header count + latest update time) with four admin-editor subsections, each with Custom / General Note composer (custom tag rendered as pink pill with exact custom text): Scripts & PPV Flows (5 fixed categories, `minicookies_scripts_ppv`), Feed & Promo Ideas (Wall Posts, Stories, Daily Uploads, Trending Content), Custom Fan Orders / Content Requests, Platform Notes & Rules / Updates. Model side read-only.
- **Off-Platform architecture (finalized):** single reusable admin template on `/model-overview`, not per-app grids. Three fixed categories — Custom Requests, Scripts, App Promo Content — each with per-entry platform pill selector (all apps assigned to the model; selection auto-follows roster changes). Saved rows show pink platform badge, type, optional title, content, timestamp; click-to-confirm delete; edit supported. Persistence keyed by (model, app, category) in localStorage + snapshot. Old per-app editor card removed; legacy briefs migrated as notes.
- **`/model/off-platform` (rewritten, typecheck + build pass):** three read-only folders — Custom Requests, Scripts, App Promo Content — replacing old Agency Briefs / My Ideas folders. Shows exactly what admin wrote per model+category, live-syncing, no edit/delete/copy controls. Pink platform badge per item; per-app filter pills (All Apps / per app) when model has multiple apps. Styling per Model Portal UX standard; no admin files touched.
- Verify changes with typecheck + build before declaring done; disk state may lag prior session edits — re-read files before surgical edits.

## Open questions & assumptions

- Legacy off-platform briefs migrated as notes during the per-app phase: confirm whether any residual legacy entries need remapping into the (model, app, category) template structure.
- Assume no authentication beyond route-based role gating is needed (per current single-device/localStorage architecture).