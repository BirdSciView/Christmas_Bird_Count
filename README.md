# Christmas Bird Count web app

A mobile-first web application for collecting Christmas Bird Count submissions, reviewing records, and publishing circle results.

## Current status

**Phase 1 prototype.** The current site is a front-end demonstration using sample figures only. The participant form does not save or transmit data. The compiler screen is not authenticated and is not connected to a database. Do not use this prototype for live count submissions.

## Interfaces

- `/#/submit` — participant submission preview
- `/#/admin` — compiler workspace preview
- `/#/results` — public results preview

The hash-based routes work on static hosting such as GitHub Pages without server-side routing.

## Deploy with GitHub Pages

1. Open this repository's **Settings → Pages**.
2. Under **Build and deployment**, choose **Deploy from a branch**.
3. Select branch **main** and folder **/(root)**, then save.
4. Wait for GitHub Pages to publish the site. The URL will appear in the Pages settings.

## Planned architecture

- **Frontend:** static, mobile-first site hosted on GitHub Pages.
- **Backend:** Supabase PostgreSQL, authentication, and server-side functions.
- **Security:** no Supabase service-role key or eBird secret in browser code. Public pages will read only approved summaries. Compiler actions will require authenticated admin access.
- **Data integrity:** preserve original submissions and source checklist references; flag possible duplicates and overlaps for review; retain an audit trail; keep count-day, count-week, and presence-only records distinct; calculate feeder counts as maximum simultaneous birds rather than summing repeated visits.
- **Historical structure:** area and subarea assignments are versioned by count year so future edits do not rewrite past results.

## Planned next steps

1. Design the Supabase schema and row-level security policies.
2. Add participant authentication or invitation codes and database-backed drafts.
3. Add CSV and manual observation entry, effort, feeder, nocturnal, and weather reporting.
4. Add compiler review, species reconciliation, duplicate warnings, approvals, and audit history.
5. Add supported eBird import workflows with participant confirmation and compiler approval.
6. Publish public results and historical comparisons.

## Local preview

Open `index.html` in a browser, or serve the repository directory with any simple static web server.
