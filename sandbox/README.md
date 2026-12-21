# Crestmout checkout sandbox

This branch serves the 2.2 design on an isolated workers.dev host. The build reuses the existing scene from crestmont-studio.html. The production homepage, portal and DNS stay untouched. This is a test environment. Use only sample contact details. The search and design demos use their offline fallbacks here.

## Deployment

From the root with Node 24 and a Cloudflare account, run:

```sh
npm install
npx wrangler login
npm run deploy
```

Check the selected Cloudflare account before deployment and use a new Worker name if crestmout-sandbox is already in use. The deploy script builds the static site, runs the tests and deploys the staging Worker. Wrangler auto-provisions a dedicated D1 binding named DB. Preserve its ID in the local Wrangler configuration for subsequent deployments. No access to the production customer database is required.

Visit /api/config on the deployed Worker. This initializes the sandbox tables and should return test true and checkout false. Submit a sample inquiry twice, then check sandbox_orders from the authenticated Cloudflare D1 console. There is no public list of customers. Test inquiries are stored only in D1.

## Stripe sandbox

Use a dedicated Stripe sandbox. The account owner should register an HTTPS webhook at the Worker's /api/webhook URL. Select checkout.session.completed, checkout.session.async_payment_succeeded, checkout.session.async_payment_failed, checkout.session.expired, invoice.paid, invoice.payment_failed, customer.subscription.updated, customer.subscription.deleted and charge.refunded. Use the sandbox signing secret for this endpoint.

Add the following through private prompts on the deployment machine. ORIGIN is the exact HTTPS Worker origin without a trailing slash. Never put credentials in source control, the browser app or chat.

```sh
npx wrangler secret put ORIGIN --config sandbox/wrangler.jsonc
npx wrangler secret put STRIPE_WEBHOOK_SECRET --config sandbox/wrangler.jsonc
npx wrangler secret put STRIPE_SECRET --config sandbox/wrangler.jsonc
```

Only sandbox API keys are accepted. The configuration endpoint reports key presence and origin matching. Complete a test checkout and confirm delivery of a signed event before relying on the integration. Verify a declined payment, an abandoned session, a duplicate event and a renewal. Stripe handles card entry. A browser redirect cannot mark an order paid.

Prices are USD 200 once, USD 150 setup plus USD 30 for the first month at checkout and USD 30 monthly afterwards, or USD 350 once. Order status tracks initial payment only. Review subsequent payment, refund and subscription events in Stripe and sandbox_events. No automatic fulfillment, email delivery, live payments or payouts are enabled.
