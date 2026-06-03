# Focus Faster — Marketing Landing Page Plan

## Overview

A single-page dark marketing site at `/` that communicates Focus Faster's value proposition. The existing app moves to `/app`. The landing page uses the app's real design language — same colors, same surfaces, same restraint. The hero features a live recreation of the overlay's signature sine-wave border animation. No pricing. A waitlist email capture is the only CTA.

The sign-in button sits in the upper-right nav. After signing in, users land at `/app/dashboard` and the full app works exactly as it does today.

---

## Routing Changes

### Current → New

| Path | Current | New |
|------|---------|-----|
| `/` | Dashboard (AuthGuard) | **Landing page** (public) |
| `/app` | — | Redirect → `/app/dashboard` |
| `/app/dashboard` | — | **Dashboard** (AuthGuard + AppShell) |
| `/app/settings` | — | **Settings** (AuthGuard + AppShell) |
| `/app/reports` | — | **Reports** (AuthGuard + AppShell) |
| `/login` | Login | Login (redirect target changes: `/` → `/app/dashboard`) |
| `/register` | Register | Register (redirect target changes: `/` → `/app/dashboard`) |

### Files Modified

| File | Change |
|------|--------|
| `web/src/App.tsx` | New route structure. Landing at `/`, app pages under `/app/*`. Remove top-level `isLoading` gate (AuthGuard handles it). |
| `web/src/pages/Login.tsx` | Line 22: `navigate('/')` → `navigate('/app/dashboard')` |
| `web/src/pages/Register.tsx` | Line 23: `navigate('/')` → `navigate('/app/dashboard')` |
| `web/src/index.css` | Move `overflow: hidden` from `html,body,#root` to `.app-shell` class. Add landing-specific tokens. |
| `web/index.html` | Remove hardcoded `class="dark"` from `<html>` (App.tsx already applies it dynamically) |

### New AppShell Wrapper

A thin `<div className="app-shell">` wrapper around all `/app/*` routes that applies `height: 100%; overflow: hidden` — scoping the scroll lock to the app while letting the landing page scroll freely.

### Auth Flow (unchanged behavior)

1. Unauthenticated user hits `/` → sees landing page
2. Clicks "Sign in" → goes to `/login`
3. Logs in → redirected to `/app/dashboard`
4. AuthGuard still redirects unauthenticated users to `/login` for any `/app/*` route
5. Authenticated user on landing page sees "Go to app" instead of "Sign in"

---

## Design System

The landing page draws exclusively from the app's existing visual vocabulary.

### Colors (existing tokens, no additions)

| Role | Token / Value |
|------|---------------|
| Page background | `#0a0a0c` |
| Surface | `bg-white/[0.03]` with `border border-white/[0.06]` |
| Text primary | `#e2e8f0` (`text-text-primary`) |
| Text secondary | `#94a3b8` (`text-text-secondary`) |
| Text muted | `#64748b` (`text-text-muted`) |
| Accent blue | `#7dd3fc` (`text-accent-blue`) — primary CTA, links |
| Accent violet | `#c4b5fd` — secondary accent |
| Accent emerald | `#86efac` — success/completion states |
| Accent rose | `#fda4af` — recording states |
| Accent amber | `#fcd34d` — warning states |
| Borders | `border-white/5` to `border-white/10` |
| Frosted glass | `rgba(10, 10, 12, 0.82)` + `backdrop-blur` |

### Typography

- System font only (San Francisco on macOS). No custom fonts.
- Headline: `clamp(2rem, 1rem + 3vw, 3.5rem)`, weight 600, `#e2e8f0`, letter-spacing -0.02em
- Subheadline: `clamp(0.875rem, 0.8rem + 0.4vw, 1.125rem)`, `#94a3b8`
- Body: `text-sm` (14px), `#94a3b8`
- Labels: `text-[10px] uppercase tracking-wider text-text-muted font-medium` (matches app labels)

### Buttons (match existing app patterns)

- Primary: `bg-accent-blue/20 text-accent-blue hover:bg-accent-blue/30 rounded-lg px-4 py-2 text-sm font-medium transition-colors`
- Ghost: `text-text-muted hover:text-text-secondary text-sm transition-colors`
- No filled/white/gradient buttons (the app doesn't use them)

### Cards

`bg-white/[0.03] border border-white/[0.06] backdrop-blur-sm rounded-xl` — the exact treatment from the app's frosted glass surfaces.

---

## Animation System

All effects are derived from what the app actually does. No animation libraries.

### Permitted Animations

| Effect | Properties | Duration | Easing |
|--------|-----------|----------|--------|
| Hero entry | opacity, translateY(8px) | 600ms | `cubic-bezier(0.16, 1, 0.3, 1)` (expo-out) |
| Scroll reveal | opacity, translateY(6px) | 500ms | expo-out |
| Hover | background-color or color | 150ms | ease |
| State crossfade | opacity | 200ms | ease-out |
| Recording dot | animate-pulse | 2s | ease-in-out (CSS built-in) |
| Recording halo | animate-ping | 1s | cubic-bezier(0,0,0.2,1) (CSS built-in) |
| Processing spinner | animate-spin | 1s | linear |
| Perimeter wave | Canvas path displacement | rAF loop | N/A (continuous) |

### What NOT to Do

These contradict the app's actual design language:
- No gradient text, text glow, or text shadow
- No gradient mesh backgrounds, aurora effects, or blob shapes
- No particles, noise, or grain textures
- No parallax scrolling
- No spring/bounce easing on content (reserved for voice button only)
- No staggered list animations
- No typewriter effects or animated counters
- No scale transforms on hover (except the one `hover:scale-[1.02]` from the app)
- No colored shadows
- No GSAP, Framer Motion, Lottie, or Three.js
- No custom fonts or display typefaces
- No scroll-jacking or scroll snapping

### Scroll Reveals (IntersectionObserver)

```css
.scroll-reveal {
  opacity: 0;
  transform: translateY(6px);
  transition: opacity 500ms cubic-bezier(0.16, 1, 0.3, 1),
              transform 500ms cubic-bezier(0.16, 1, 0.3, 1);
}
.scroll-reveal.visible {
  opacity: 1;
  transform: translateY(0);
}
```

Fire once per element. 6px travel (not 20-40px like marketing sites). The app's visual language is micro-movement.

### Reduced Motion

```css
@media (prefers-reduced-motion: reduce) {
  .scroll-reveal { opacity: 1; transform: none; }
  .hero-content { opacity: 1; transform: none; animation: none; }
}
```

Canvas sine-wave renders as a static rounded rectangle (energy=0) when reduced motion is preferred.

---

## Page Sections

### Navigation Bar

Fixed at top. `backdrop-blur` frosted glass. Fades in from transparent after scrolling past hero.

| Left | Right |
|------|-------|
| "Focus" wordmark — system font, 18px semibold, white, with a 6px emerald dot to the left (matches the task-active indicator in the overlay) | Small ghost "Sign in" button (`text-[13px] text-white/50 hover:text-white/70`). When authenticated: "Go to app →" linking to `/app/dashboard` |

No hamburger menu. No section links. The page is short enough that scroll is the navigation.

**Behavior:**
- `position: fixed`, full width, 56px tall, z-50
- Background: transparent until scrolled ~100px, then `rgba(10, 10, 12, 0.80)` + `backdrop-blur-xl`
- Horizontal padding: `max(24px, 5vw)`

---

### Section 1: Hero (100vh)

**Purpose:** Instant visual hook. Show the product. Communicate the core promise.

**Headline:**
> Log your work with your voice. Stay accountable to yourself.

**Subheadline:**
> Focus is a macOS menu bar app that lets you voice-log what you're working on in seconds. AI handles the rest.

**Visual:** A centered, pixel-perfect HTML/CSS recreation of the overlay card in its idle state (task title with emerald dot, 3 sub-steps, last log entry, record button). The card has the **live sine-wave border animation** running at low breathing energy — ported directly from `src/overlay/Overlay.tsx` lines 57-134.

The animation uses a synthetic energy oscillation instead of real audio:
```js
const energy = 0.3 + 0.2 * Math.sin(Date.now() * 0.001) + 0.1 * Math.sin(Date.now() * 0.0017);
```

**Below the mockup:** Email input + "Get early access" button (single row). Input uses the app's input styling (`bg-slate-800/50 border border-white/5 rounded-md`). Button matches the app's primary button pattern.

**Background:** `#0a0a0c` flat. One subtle radial gradient behind the mockup: `rgba(125, 211, 252, 0.03)` at 600px radius — barely perceptible ambient light, simulating the frosted glass picking up desktop luminance.

**Entry animation:** Headline fades in + translateY(8px) over 600ms expo-out on mount. Subheadline follows at 100ms delay. Mockup follows at 300ms delay. Faint scroll indicator (thin chevron, pulsing opacity 0.2-0.5) at bottom of viewport.

---

### Section 2: How It Works — Scrollytelling (~300vh scroll, sticky visual)

**Purpose:** Walk through the 3-second voice logging loop. This is where the product clicks.

**Headline:**
> Three seconds. That's it.

**Subheadline:**
> Press a shortcut. Speak. Get back to work. Focus handles everything else.

**Layout:** Left column (~45%) has text cards that scroll. Right column (~45%) has a sticky overlay mockup that transitions between states as the user scrolls.

**Four scroll-triggered states:**

**Step 1 — Idle**
> **Press ⌘⇧Space from any app**
> The overlay appears instantly over whatever you're doing. No window switching. No context loss.

*Mockup: idle state with task, sub-steps, record button*

**Step 2 — Recording**
> **Speak naturally for a few seconds**
> "Just finished the API integration, moving on to writing tests." That's all it takes.

*Mockup: pulsing red dot, "Listening..." text, sine-wave border at high energy*

**Step 3 — Processing**
> **AI cleans up and connects the dots**
> Your filler words disappear. Sub-steps get checked off. Next steps get suggested. You never asked for any of it.

*Mockup: spinner, "Processing..." text*

**Step 4 — Done**
> **Back to work in under 3 seconds**
> The overlay dismisses itself. Your log entry is saved. Your accountability trail grows automatically.

*Mockup: cleaned transcript in emerald, suggested sub-steps appearing, then overlay fading*

**Implementation:** Scroll position drives state via a `useScrollProgress` hook + IntersectionObserver. Text cards fade in/out as they enter/leave. Overlay crossfades between states (200ms opacity transition). No scroll-jacking — natural browser scroll.

**Mobile (<768px):** Stacked layout. Each step is its own block with text above, mockup below. No sticky behavior.

---

### Section 3: Voice Commands (~70vh)

**Purpose:** The "whoa" moment — voice controls the entire app, not just logging.

**Headline:**
> Your voice runs the whole app.

**Subheadline:**
> Create tasks. Move things around. Mark work complete. All without touching your keyboard.

**Visual:** 4-5 voice command examples in frosted glass cards. Each shows a quoted voice input and its result:

| Voice input (italic, `text-text-secondary`) | Result (`text-accent-green`) |
|---|---|
| "Create a new task called design the pricing page" | Task created with sub-steps |
| "Mark submit the 1065 as done" | Sub-step completed ✓ |
| "Add a step: review the privacy policy" | Sub-step added |
| "Move the design task to the Side Project group" | Task moved |

Cards arranged in a staggered 2-column grid (left column offset ~24px higher). Each card: `bg-white/[0.03] border border-white/[0.06] rounded-xl p-5` with a small rose-tinted mic icon.

---

### Section 4: AI Behind It (~80vh)

**Purpose:** Show the AI working silently. Focus on outcomes, not technology.

**Headline:**
> AI that works while you work.

**Subheadline:**
> Every voice log triggers a chain of intelligence you never have to think about.

**Layout:** Two-column editorial. Left has 3 feature blocks stacked. Right has a "before/after" card.

**Left column blocks:**

**1. Transcript cleanup**
> **Cleans your words, keeps your meaning**
> "Um, so I just finished the, uh, the API thing" becomes "Finished the API integration." No effort required.

**2. Completion detection**
> **Knows what you finished**
> When you say "just submitted the 1065," Focus recognizes it matches your sub-step and offers to check it off. It never auto-completes — you always confirm.

**3. Next step suggestions**
> **Suggests what comes next**
> Based on your task and what you just said, Focus suggests 1-2 concrete next steps. Accept with a tap or ignore.

**Right column:** A frosted glass card with two halves:
- Top: "Raw" label, messy filler-word transcript in `text-white/30`
- Thin animated sweep line (left-to-right once on enter)
- Bottom: "Cleaned" label, polished transcript in `text-accent-green`, with ghost sub-step suggestions below

---

### Section 5: Feature Grid (~60vh) — Bento-style

**Purpose:** Quick-hit feature highlights. Breadth without bloat.

**Headline:**
> Everything else you'd want to know.

Six cards in a mixed-size grid:

| Size | Title | Description |
|------|-------|-------------|
| 2-col | **Menu bar native** | Lives in your menu bar. No dock icon. No window clutter. Overlays appear and disappear in milliseconds. |
| 1-col | **Append-only log** | Your work log can't be edited or deleted. Real accountability, not performative tracking. |
| 1-col | **Session summaries** | End a work session and get an AI-written narrative of what you accomplished and what's next. |
| 1-col | **Global shortcuts** | ⌘⇧Space to log. ⌘⇧L for the full window. Works from any app, any time. |
| 1-col | **Local-first** | Your data stays on your machine in SQLite. Cloud sync is optional. No account required for desktop. |
| 2-col | **iOS with Action Button** | Coming soon — press your iPhone's Action Button to voice-log instantly. Dynamic Island shows your current task. |

Grid: 4 columns desktop, 2 tablet, 1 mobile. Cards use frosted glass with faint per-card accent borders cycling the palette. Fade in on scroll enter.

---

### Section 6: Early Access CTA (~50vh)

**Purpose:** Convert interest to action.

**Headline:**
> Stop losing track of your day.

**Subheadline:**
> Focus is in private beta for macOS. Leave your email and we'll let you know when it's ready.

Larger email capture form (max-width 480px). Below it, a single honest line:

> "Built by one person who kept forgetting what they worked on."

`text-white/30 text-[13px] italic` — human and disarming, not a fake testimonial.

Maximum negative space. The emptiness communicates confidence.

---

### Footer

Compact, 80px, `border-t border-white/[0.04]`.

| Left | Right |
|------|-------|
| "Focus" wordmark (same as nav) | "© 2025 Focus" in `text-white/20` |

No links, no social icons, no sitemap. Pre-launch — there's nothing else to link to.

---

## New Files

All under `web/src/`:

| File | Purpose |
|------|---------|
| `pages/Landing.tsx` | Root page component, composes all sections |
| `components/landing/LandingNav.tsx` | Fixed frosted nav with scroll-aware background |
| `components/landing/HeroSection.tsx` | Hero with animated overlay mockup |
| `components/landing/OverlayMockup.tsx` | HTML/CSS overlay card with ported sine-wave canvas animation |
| `components/landing/HowItWorks.tsx` | Scrollytelling sticky section |
| `components/landing/VoiceCommands.tsx` | Voice command cards |
| `components/landing/AISection.tsx` | Two-column AI features |
| `components/landing/FeatureGrid.tsx` | Bento grid |
| `components/landing/CTASection.tsx` | Closing email capture |
| `components/landing/LandingFooter.tsx` | Minimal footer |
| `components/landing/EmailCapture.tsx` | Reusable email input + button (used in hero and CTA) |
| `components/landing/SectionReveal.tsx` | Wrapper with IntersectionObserver fade-in |
| `components/AppShell.tsx` | Thin div wrapper applying overflow:hidden for app routes |
| `hooks/useScrollProgress.ts` | Scroll position tracking for scrollytelling |
| `hooks/useInView.ts` | IntersectionObserver hook |

## Dependencies

**None added.** The existing stack (React 19, React Router 7, Tailwind 4, Vite) handles everything. Scroll behavior uses native IntersectionObserver. The sine-wave is ported canvas code.

## Email Capture Backend

The waitlist needs a backend endpoint. Two options:

1. **Supabase table + direct insert** — A `waitlist` table with an RLS policy allowing anonymous inserts (insert-only, no read). The frontend calls `supabase.from('waitlist').insert({ email })` directly.
2. **Edge Function** — A `waitlist` Edge Function that validates the email and inserts.

Option 1 is simpler and sufficient for a waitlist. Requires one migration file.

---

## Implementation Phases

### Phase 1: Routing + Structure
1. Create `AppShell.tsx` wrapper
2. Modify `index.css` — scope overflow:hidden to `.app-shell`
3. Modify `App.tsx` — new route structure
4. Modify `Login.tsx` + `Register.tsx` — redirect to `/app/dashboard`
5. Remove `class="dark"` from `index.html`
6. Create empty `Landing.tsx` shell
7. **Verify:** App still works at `/app/dashboard`, login/register flow intact

### Phase 2: Landing Skeleton + Nav
1. Build `SectionReveal.tsx` (IntersectionObserver wrapper)
2. Build `LandingNav.tsx`
3. Build `LandingFooter.tsx`
4. Build `Landing.tsx` with section shells and real copy
5. **Verify:** Landing page scrolls, nav works, sign-in links to `/login`

### Phase 3: Hero + Overlay Mockup
1. Port sine-wave animation to `OverlayMockup.tsx`
2. Build `HeroSection.tsx` with mockup + headline + entry animation
3. Build `EmailCapture.tsx`
4. **Verify:** Hero loads with breathing wave animation, email input works

### Phase 4: Scrollytelling
1. Build `useScrollProgress.ts` hook
2. Build `HowItWorks.tsx` with sticky + state transitions
3. **Verify:** Overlay mockup transitions through 4 states on scroll

### Phase 5: Remaining Sections
1. Build `VoiceCommands.tsx`
2. Build `AISection.tsx`
3. Build `FeatureGrid.tsx`
4. Build `CTASection.tsx`
5. **Verify:** All sections render, scroll reveals work, mobile responsive

### Phase 6: Email Backend + Polish
1. Create Supabase migration for `waitlist` table
2. Wire `EmailCapture.tsx` to Supabase
3. Animation timing polish
4. Mobile breakpoint QA
5. Lighthouse performance check

---

## Risk Assessment

| Risk | Severity | Mitigation |
|------|----------|------------|
| App shell overflow breaks when moved to `.app-shell` class | HIGH | Test Dashboard, Reports, Settings at multiple viewports before proceeding to landing content |
| `navigate('/')` exists in call sites beyond Login/Register | MEDIUM | `grep -r "navigate.*'/'" web/src/` before changing routes |
| Auth loading gate removal causes flash | MEDIUM | AuthGuard already handles loading state — verify no code path depends on App-level gate |
| Supabase email confirmation redirects to `/` (landing) instead of app | LOW | Update redirect URL in Supabase dashboard to `/app/dashboard` |
| `vercel.json` SPA rewrite needs changes | NONE | Current catch-all rewrite still works — React Router handles all paths |

---

## Emotional Arc

| Section | The visitor thinks... |
|---------|----------------------|
| Hero | "This looks different. What is this?" |
| How It Works | "Wait, it's that fast? Three seconds?" |
| Voice Commands | "I can control the whole app with my voice?" |
| AI Behind It | "It does all this silently? That's clever." |
| Feature Grid | "Local-first, iOS coming... this is real." |
| CTA | "I want this." |
