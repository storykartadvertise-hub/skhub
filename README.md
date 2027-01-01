# SK Hub - Creative Advertising & Digital Marketing Workspace

Welcome to **SK Hub**, a centralized open-source repository designed for creative advertising, high-converting digital marketing workflows, and social media campaign assets. 

This project is built to empower freelance graphic designers, performance marketers, and small agencies by providing them with battle-tested frameworks and creative assets.

## 🚀 Features & Assets
- **Meta Ads Frameworks:** Structural templates for A/B testing, budget optimization, and audience targeting.
- **AI Prompt Engineering:** Highly structured prompt architectures for generating commercial-grade visual concepts and video elements.
- **Copywriting Structures:** Conversion-oriented copy frameworks tailored for distinct consumer segments.

## 🤝 Open Source Contribution
We welcome contributions from the creative community. Whether it's a new prompt structure, a design layout, or a marketing workflow, feel free to submit a pull request!

## 📞 Connect with Us
This repository is maintained and led by professional digital marketing experts.
- **Reference Work & Portfolio:** Check out our work on Instagram [@story.kart](https://instagram.com/story.kart)
- **Business Queries:** Reach out via WhatsApp at **+91 9746579243**

## Run locally

SK Hub is currently a static HTML application. The main entry point is `index.html`; there is no Node.js build step or `npm install` requirement in the current repository.

### 1. Clone the repository

```bash
git clone https://github.com/storykartadvertise-hub/skhub.git
cd skhub
```

If the repository is already cloned, open the existing `skhub` folder instead of cloning it again.

### 2. Start a local web server

With Python 3 installed, run this command from the repository root:

```bash
python -m http.server 8000
```

Then open [http://localhost:8000](http://localhost:8000) in your browser. Stop the server with `Ctrl+C`.

Alternatively, open the folder in VS Code and use a trusted local development server extension.

### 3. Notes

- The current page loads Tailwind CSS and Google Fonts from external CDNs, so an internet connection is needed for those assets.
- Test the video prompt builder, image prompt builder, tab navigation, clipboard buttons, and ROAS calculator after changing the page.
- For the ROAS calculator, verify zero ad spend, zero conversions, and zero clicks; metrics should not be interpreted as profit.
- Do not put API keys, passwords, tokens, or private client data in this public repository.

## Suggested development workflow

1. Create a feature branch from the updated `main` branch.
2. Keep changes focused and test the affected flows locally.
3. Open a pull request describing the change, validation performed, and any known limitations.
4. Review the diff and checks before merging into `main`.
5. Confirm the published GitHub Pages site after changes are merged.

## Monthly Report & Invoice Generator

Open `reports.html` directly in desktop Chrome or Edge, or follow **Monthly Report & Invoice** from the SK Hub navigation. Manual uploads work without a server, CDN or login. Automatic invoice retrieval requires the private connector described below. It processes sensitive documents on its own page without loading the main page's third-party scripts.

1. Choose **Upload PDF** for an approved report, or **Build report** to enter a monthly total or ad sets. Use **CSV template** for the required columns. Import plain INR decimal amounts, whole conversation counts and no totals row. Use one month and one reporting level. Enter unique reach separately.
2. **Build report** uses the StoryKart A4 design by default. The opening pages cover performance, the Ads Manager snapshot and next-month plan, then delivery and billing. Use one action per line (e.g. `Sales tracking: Review qualified enquiries.`). Longer entries and ad sets after the first two continue on extra pages before the invoice. Reach and Impressions columns are optional in the CSV. Enter unique monthly reach separately.
   - The optional billing section takes a prepaid **before-tax** budget, ad tax rate, previous balance and agency fee. Use zero for an explicit zero. The ad balance deducts the prepaid amount and its rounded tax from actual spend and its rounded tax. Review any credit and the total against Zoho. With no billing values, page 3 defers to the invoice.
   - Set next month’s proposed budget and rate separately. They do not change this month’s balance. Connecting Zoho only supplies client and invoice data. The builder never updates Zoho.
3. Export an unlocked static invoice from Zoho and select it in the second field. Confirm the client, month and totals yourself. Uploaded PDFs are not matched to client names automatically. For uploaded reports, client and month affect the filename only.
4. Click **Preview**, then **Export PDF**. If the browser has no embedded PDF viewer, export directly and inspect the download. Every report page precedes all invoice pages in their original order. Each PDF may be up to 40 MB. Use trusted documents only.

The output is a new PDF containing copies of the pages, not a signed original. Keep source files for record keeping. Internal page links, snapshot zoom and local GoTo bookmarks are remapped separately for each document. The combined outline is flat. PDF viewers may ignore zoom. Signatures, embedded files and forms may not transfer. Some signed, encrypted or malformed files are rejected. The built-in fonts render Latin text directly. Other scripts depend on local system fonts and are rendered as images where needed.

No automatic sync or email. **Save a copy in this browser** is optional. Finished PDFs in Saved PDFs are accessible to people using the same browser profile. Clearing site data can remove them. Storage on local file URLs depends on browser settings.

### Development

The prebundled PDF code uses pdf-lib 1.17.1 with license notices in `vendor/LICENSES.txt`. The module uses classic scripts to support offline opening. The blank A4 master in `report-master.js` contains the primary agency logo and subset fonts (see `vendor/REPORT-FONTS.txt`). Layout code lives in `storykart-report.js`. Other files include `reports.html`, `reports.css`, `reports.js`, `report-pdf.js`, `vendor/` and both report tests. The entry link is in `index.html`. Run `npm run test:unit` with Node 24. For the browser suite, install dependencies with `npm ci`, run `npx playwright install chromium`, then `npm run test:browser`.

## Connect Zoho Invoice

The public page still works with manual uploads. Automatic invoice selection uses a small private service on the same computer. Zoho Invoice requires server-to-server API requests. The report stays in the browser and the service only reads Zoho contacts and invoices.

1. Download the main branch ZIP, extract it and install Node.js 22 or later from https://nodejs.org/ if needed. On Windows double-click `Start-SK-Hub.cmd`. On macOS or Linux run `node connector/server.js` from the extracted folder. No package install is required.
2. Open http://127.0.0.1:47831/ on the same computer. In the Zoho API Console for your account region, register a **Server-based Application** once. Set the homepage to `https://storykartadvertise-hub.github.io/skhub/` and the authorized redirect URI to `http://127.0.0.1:47831/oauth/callback`. Use the exact URL, including the port.
3. Enter your organization ID, region, client ID and secret only in the local setup window. Authorize Zoho on its own site. The connector requests ZohoInvoice.contacts.READ and ZohoInvoice.invoices.READ. Never commit secrets or paste them in a chat.
4. Click **Open connected SK Hub**. To use an existing live SK Hub report instead, choose **Get a code** in the connector and enter it under **Connect Zoho** on the live page. The one-time pairing code expires after two minutes. The live page may need local network permission. If unavailable, use the local page.
5. Choose the Zoho client and reporting month. Matching uses the customer ID and invoice issue date. For invoices issued later choose **Following month** or a custom month. Drafts, voids and unknown statuses are excluded. A single matching invoice attaches automatically. Choose a number when several match. Check the displayed invoice number and preview the report before exporting.
6. Use **Disconnect Zoho** or stop the connector when finished. OAuth tokens and app credentials are held only in memory for up to eight hours. Enter the settings again when starting a new session. Disconnect ends this connector session. To revoke the app grant, use Zoho Accounts. Local and hosted report histories are separate.

The service listens only on 127.0.0.1 and is for a single trusted computer. Keep the terminal open while using it. Do not expose it on the internet. The local address serves only the report assets. The online integration never receives your OAuth secret or Zoho tokens. Session access on the public site is confined to the paired tab. No invoices are created, edited or sent.
