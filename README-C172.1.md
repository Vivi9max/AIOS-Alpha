# C172.1 — AI Content Factory Project Foundation

## 1. Delivered

- Public customer workspace: `/content-factory`
- Customer project API: `/api/content-factory/projects`
- Founder project overview API: `/api/founder/content-factory`
- HMAC-signed anonymous browser session
- HTTP-only customer session cookie
- Owner-scoped project listing and deletion
- Redis-only project persistence
- Fail-closed behavior when Redis is unavailable
- Founder authentication through the existing Founder auth module
- Static verification command

## 2. Customer session limitation

This version does not implement:

- Customer registration
- Password login
- Email or phone verification
- Cross-device account recovery

The current implementation creates a signed anonymous browser session.

Clearing the browser cookie, switching browsers, or switching devices can make existing projects inaccessible.

Do not describe this as a full customer account system.

## 3. Required environment variables

Configure these variables in Vercel:

### CONTENT_FACTORY_SESSION_SECRET

A high-entropy random secret containing at least 32 characters.

Use a dedicated secret. Do not reuse FOUNDER_ACCESS_KEY.

### UPSTASH_REDIS_REST_URL

Existing Upstash Redis REST endpoint.

### UPSTASH_REDIS_REST_TOKEN

Matching Upstash Redis REST token.

### FOUNDER_ACCESS_KEY

Existing Founder access key.

Never expose this value to the customer browser.

### AIOS_WORKSPACE_ID

Optional. Uses the existing server-storage workspace namespace.

## 4. Storage behavior

Customer project data requires Redis.

If Redis is missing or unhealthy, customer project APIs return an error.

The module must not silently fall back to memory storage.

## 5. Files

Create:

- app/content-factory/page.tsx
- lib/content-factory/types.ts
- lib/content-factory/auth.ts
- lib/content-factory/store.ts
- app/api/content-factory/projects/route.ts
- app/api/founder/content-factory/route.ts
- scripts/verify-content-factory-c172-1.mjs
- README-C172.1.md

Overwrite:

- proxy.ts
- package.json

## 6. Validation

Run:

1. npm run verify:content-factory
2. npm run typecheck
3. npm run build

Deploy to Preview before production.

Test:

1. Open /content-factory.
2. Create a draft project.
3. Refresh the page.
4. Confirm the project remains available.
5. Submit a second project.
6. Confirm its status is submitted.
7. Delete a project.
8. Confirm another browser session cannot access the first session's projects.
9. Call the Founder API without credentials and confirm it returns 401.
10. Call the Founder API with valid Founder credentials.
11. Confirm Redis health is successful.

## 7. Explicitly not included

- Real customer account system
- AI script and storyboard execution
- Paid image generation
- Paid video generation
- Voice generation
- Timeline rendering
- MP4 export
- Customer asset uploads
- Delivery storage
- Checkout and payment
- Subscription management
- Automatic social publishing

This is source delivery only.

No GitHub commit or deployment is performed by this package.
