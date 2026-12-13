

## Run Proofline 

Proofline turns PayPal payments into dispute-ready proof for freelancers: verified payments, hashed evidence with tracked provenance, client acknowledgments, and an AI investigator whose PayPal actions need human approval. The sections below this one describe the underlying PayPal data pages.

### Run locally

Requires Node.js 20.9 or later (Node 22 recommended) and a free PayPal Sandbox REST app ([developer.paypal.com](https://developer.paypal.com/dashboard/applications/sandbox)).

```bash
npm install
cp env.example .env.local   # fill in at least PAYPAL_CLIENT_ID and PAYPAL_SECRET
npm run seed                # creates data/proofline.db with six sample projects (wipes existing data)
npm run dev                 # http://localhost:3000
```

Open `/projects` for the project list and `/dashboard` for the AG Studio dashboard. The SQLite database and uploaded evidence live in `data/` (git-ignored). If you pull a version with a changed schema, delete `data/` and run `npm run seed` again.

| Variable | Needed for |
|---|---|
| `PAYPAL_CLIENT_ID`, `PAYPAL_SECRET` | Every PayPal call (Sandbox app credentials). Enable Invoicing, Transaction search and Customer disputes on the app. |
| `PAYPAL_WEBHOOK_ID` | Verifying PayPal webhooks (see below). Without it, webhook events are ignored. |
| `AG_STUDIO` | AG Studio licence key for `/dashboard`. |
| `AG_STUDIO_OPENAI_API_KEY` or `GEMINI_API_KEY` + `GEMINI_MODEL` | The AI features. |

### Verified payments via webhooks

PayPal can only call a public URL, so register one for your Sandbox app (Apps & Credentials, Sandbox, your app, Webhooks, Add Webhook):

- URL: `https://<your-host>/api/webhooks/paypal` (locally, use a tunnel such as `cloudflared tunnel --url http://localhost:3000`)
- Events: `PAYMENT.CAPTURE.COMPLETED`, `PAYMENT.CAPTURE.PENDING`, `CUSTOMER.DISPUTE.CREATED`, `CUSTOMER.DISPUTE.UPDATED`

Copy the Webhook ID PayPal shows into `PAYPAL_WEBHOOK_ID` and restart. Every event's signature is verified with PayPal before anything is stored or applied, and each event id is stored once, so retries are harmless. Test payments with a Sandbox personal (buyer) account from the same developer dashboard.

### Demo access

Proofline serves one seller, so it has no user accounts. [`proxy.ts`](proxy.ts) puts a shared demo password (HTTP Basic auth, `DEMO_USER` / `DEMO_PASSWORD`) in front of every page and API. Left open, because each brings its own proof: the PayPal webhook (signature verified with PayPal), the cron endpoint (`CRON_SECRET`), buyer delivery links (capability tokens, stored only as hashes), PayPal's checkout return, and `/api/health`. In production a missing `DEMO_PASSWORD` makes the gated routes answer 503; in development an unset password turns the gate off.

This is an access gate for a demo, not multi-tenant authorization. Serving several sellers would need real sign-in (for example Log in with PayPal), a seller id on every row, and every query scoped to the signed-in seller.

### Deploy on Render

[`render.yaml`](render.yaml) is a Render Blueprint: **New, Blueprint, select this repo**, fill in the secrets, deploy. It attaches a persistent disk at `/var/data` and sets `PROOFLINE_DATA_DIR` to it. The disk matters: without one, Render's filesystem is wiped on every deploy and the database goes with it. Persistent disks require a paid instance type. After the first deploy:

1. In the service's Shell, run `npm run seed` once to create the sample projects. Don't run it again unless you want to wipe the data.
2. Register the webhook above with your `https://<service>.onrender.com/api/webhooks/paypal` URL, put the ID in `PAYPAL_WEBHOOK_ID`, and redeploy.

# PayPal SDK data pages

A Next.js app that reads PayPal sandbox data over the [PayPal REST API](https://developer.paypal.com/api/rest/) and shows it two ways:

- **Endpoint pages**: one [AG Grid](https://www.ag-grid.com/react-data-grid/) per PayPal endpoint the demo calls, showing what each returns.
- **Dashboard** (`/dashboard`): an [AG Studio](https://www.ag-grid.com/studio/) report over all of that data, joined together, which you can edit and save in the browser.

## Run locally

Requires Node.js 20.9 or later and a PayPal sandbox REST app ([developer.paypal.com](https://developer.paypal.com/dashboard/applications/sandbox)). The transactions and balances pages also need the app's **Transaction search** feature enabled.

```bash
npm install
cp env.example .env.local   # then fill in the values
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). Next.js only loads the dotted `.env.local`; it is git-ignored, so credentials stay out of the repo.

Other scripts: `npm run build` (production build), `npm run start` (serve the build), `npm run lint`.

### AG Studio licence (optional)

Set `AG_STUDIO` in `.env.local` to your AG Studio licence key. The dashboard passes it to `AgStudioProvider`.

### AI assistant (optional)

The AG Studio dashboard at `/dashboard` has an AI assistant backed by OpenAI. The key is taken from the first of these that is set; with neither, the assistant is hidden:

1. `AG_STUDIO_OPENAI_API_KEY`, specific to this app. Put it in `.env.local` to choose the key for this demo.
2. `OPENAI_API_KEY`, the name OpenAI's own tools use. If you already export one (e.g. in `~/.zshrc`), the demo uses it with no setup, and spends against it.

A separate name is needed because Next.js prefers variables already in the environment over `.env.local`, so a globally exported `OPENAI_API_KEY` can't be overridden per project. The server logs which variable it used (never the key) the first time the assistant is configured.

`OPENAI_MODELS` lists the model ids the assistant may use, comma-separated, first one the default (`gpt-5.4-mini` when unset); with two or more, the chat offers a model picker.

The key never reaches the browser. Studio's adapter ([`openai-adapter.ts`](app/dashboard/studio/openai-adapter.ts), copied from the AG Studio docs) runs client-side and posts to this app's own [`/api/ai/responses`](app/api/ai/responses/route.ts), which adds the key, only allows the configured models, caps output tokens, and streams OpenAI's reply back.

In production `.env.local` isn't deployed: set the variable in your host's environment (e.g. Vercel project settings, `docker run --env-file`, or a secrets manager), as with the PayPal credentials. The route is behind the demo password (below) and allows 30 requests per minute per client, counted in memory, so it suits a single instance.

## How it works

```
lib/paypal.ts            Every PayPal call: OAuth token, paging, retries, response types
lib/dashboard-data.ts    Turns those responses into the dashboard's related tables
app/(endpoints)/         One page per endpoint, each rendering an AG Grid
app/dashboard/           The AG Studio dashboard
app/api/ai/responses/    Server-side proxy for the dashboard's AI assistant
```

[`lib/paypal.ts`](lib/paypal.ts) calls the REST API with plain `fetch`, no SDK. It gets an OAuth access token with the client-credentials grant and caches it until just before it expires. It follows `page`/`total_pages` paging, and retries on 401, 429 and 5xx responses. Its types are hand-written for the fields this demo reads, in the API's own snake_case.

Every page is a server component that calls `await connection()`, so it renders per request with live data instead of being prerendered at build time. PayPal credentials never leave the server.

## Endpoint pages

Each page in [`app/(endpoints)`](app/(endpoints)) calls one function in `lib/paypal.ts`, maps the response to flat rows, and passes them with plain column definitions to the shared [`DataGrid`](app/(endpoints)/data-grid.tsx). The page header shows the REST calls behind it.

| Page | `lib/paypal.ts` function | REST calls |
|---|---|---|
| [`/products`](app/(endpoints)/products/page.tsx) | `listProducts()` | `GET /v1/catalogs/products`, then `GET /v1/catalogs/products/{id}` per product |
| [`/plans`](app/(endpoints)/plans/page.tsx) | `listPlans()` | `GET /v1/billing/plans`, then `GET /v1/billing/plans/{id}` per plan |
| [`/invoices`](app/(endpoints)/invoices/page.tsx) | `listInvoices()` | `GET /v2/invoicing/invoices`, then `GET /v2/invoicing/invoices/{id}` per invoice |
| [`/transactions`](app/(endpoints)/transactions/page.tsx) | `searchTransactions(start, end)` | `GET /v1/reporting/transactions` |
| [`/balances`](app/(endpoints)/balances/page.tsx) | `getBalances()` | `GET /v1/reporting/balances` |

Things worth knowing about these endpoints:

- **List endpoints return summaries.** Products have no type or category, plans no billing cycles, and invoices no line items, payments or refunds. So each record is fetched again in full, which is why these pages take a second or two.
- **Billing plans keep their price in `billing_cycles`.** There is an optional `TRIAL` cycle, then the `REGULAR` cycle; `total_cycles: 0` means it bills until cancelled.
- **Transaction Search covers at most 31 days per request** and rejects fractional seconds in dates. New activity can take up to three hours to appear. `fields=all` adds `payer_info` to each `transaction_info`. Event codes are [PayPal T-codes](https://developer.paypal.com/docs/transaction-search/transaction-event-codes/) (`T0001` = payout); status is `S` success, `P` pending, `D` denied, `V` reversed or `F` partially refunded.
- **Amounts are decimal strings with a currency**, e.g. `{ "value": "2.99", "currency_code": "USD" }`. `amountOf()` turns them into numbers, and the grid formats money columns in each row's currency.

### The grid

Pages are server components, so the column definitions they pass to the grid must be plain data, with no functions. Money columns use the `type: 'money'` column type, defined in `data-grid.tsx`, which formats the value in the row's `currency`. Date columns use AG Grid's built-in `cellDataType: 'dateString'` or `'dateTimeString'`. Every column can be sorted and filtered, and the search box filters across all columns.

## Dashboard

[`/dashboard`](app/dashboard/page.tsx) fetches all five endpoints at once. [`lib/dashboard-data.ts`](lib/dashboard-data.ts) turns them into related tables: customers, invoices, invoice line items, invoice payments, products, plans, transactions, payouts and balances. AG Studio's data sources, relationships, theme, default report and AI assistant are configured in [`app/dashboard/studio`](app/dashboard/studio). Reports you create or edit are saved in the browser's localStorage.
