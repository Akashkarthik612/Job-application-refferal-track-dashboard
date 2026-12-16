# Job search dashboard

A live dashboard over the **Job Search tracker** Google Sheet. It has no database: the sheet is the only store.

```
Google Sheet ──(read-only service account)──> /api/sheet (Vercel function) ──> index.html
```

## How "live" works

- The page asks `/api/sheet` for the rows **every 30 seconds** while it is open, and again the moment you switch back to the tab. Press **Refresh** to read the sheet at once.
- Each read fetches the four tabs in one Google call (a few hundred rows, well under a second), then works out every number in the browser. So whatever Claude or you write in the sheet shows up on the dashboard within 30 seconds.
- Time ranges: **Today, 7 days, 1 month, 1 year, All time**. The page remembers your last choice.

## Tabs and columns it reads

It finds columns by their **header name**, so the order doesn't matter and extra columns are ignored. If a column is missing, its card tells you what to add.

**Applications** (existing tab)
| Column | Values |
|---|---|
| Date Applied | dd/mm/yyyy |
| Company Name, Role Title | text |
| Company Type | ESN, Big tech, Scale-up, Product, Startup, Consulting, Research… (spelling variants are grouped) |
| Status | Wishlist, Applied, Screening, Technical, System Design, Final Round, Offer, Rejected, Withdrawn, Closed (Technical and System Design count as interviews) |
| Region *(new)* | Paris / Île-de-France, Rest of France, Remote (EU), Germany, Other EU, Dubai / Middle East, Other |
| Channel *(new)* | Cold, Referral, Recruiter |
| Experience match, Stack match, Requirements match *(new)* | Yes / No |
| Sure shot *(new)* | formula: Yes when all three matches are Yes |
| Reply date, Interview date, Next step date *(new)* | dd/mm/yyyy |

**Networking** (existing tab): Date Contacted, Name, Company, Follow-Up Date, plus *(new)* Outreach type (Connection request / Referral ask / Follow-up / Message) and Referral answer (Waiting / Yes / No).

**Daily Log** *(new tab)*: Date, LinkedIn profile views, Connection requests sent, Referral asks, Referral yes. One row per day. When this tab exists, it is the source for connections, referral asks and profile views.

**Goals** *(new tab)*: Metric, Per weekday (Applications 8, Connection requests 10, Referral asks 2).

## Deploy on Render

A Node web service: build command `npm install`, start command `npm start`, health check `/healthz`. Set the same four environment variables listed below. On the free plan the service sleeps after 15 minutes without visits, so the first load after a break takes about 30 seconds.

## Deploy on Vercel (about 20 minutes, once)

1. **Google Cloud service account**
   1. Go to console.cloud.google.com, create a project, then enable **Google Sheets API** (APIs & Services → Library).
   2. IAM & Admin → Service Accounts → Create. No roles needed.
   3. On that account: Keys → Add key → JSON. A file downloads; keep it private.
2. **Share the sheet** with the service account's email (`…@….iam.gserviceaccount.com`) as **Viewer**. Nothing else needs to be shared, and the sheet stays private.
3. **Vercel**: push this folder to a private GitHub repo, then "Add New Project" in Vercel and import it (framework: Other). Under Settings → Environment Variables, add:
   | Name | Value |
   |---|---|
   | `SHEET_ID` | `1Mz1E2bJiGSeb0FrDaIiCazrUHjVOAR4cVDDPGx36rig` |
   | `GOOGLE_CLIENT_EMAIL` | `client_email` from the JSON key |
   | `GOOGLE_PRIVATE_KEY` | `private_key` from the JSON key (quotes and `\n` are fine) |

   Or, instead of those two, set `GOOGLE_SERVICE_ACCOUNT_JSON` to the whole downloaded JSON file, from `{` to `}`.
   | `DASHBOARD_KEY` | any passphrase; the page asks for it once per browser |
4. Deploy. Open the URL, type your passphrase, done.

`DASHBOARD_KEY` matters: without it, anyone who finds the URL can read your applications.

## Run locally

```
npm install
npx vercel dev        # uses the same env vars, from .env.local
```

## Files

- `public/index.html`: the page, with live refresh and rendering
- `public/metrics.js`: every number on the page, worked out from the raw rows
- `api/sheet.js`: reads the sheet with the service account
- `server.js`: small Node server for Render or any other host (Vercel doesn't need it)
