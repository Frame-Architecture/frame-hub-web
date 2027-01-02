# Frame Hub

Frame's project, proposal, contact and billing hub. Hosted on Vercel, data in Supabase, sign-in with Microsoft 365.

| File | What it is |
|---|---|
| `app/index.html` | The Hub page |
| `app/adapter.js` | Connects the page to sign-in and the database |
| `supabase/01_hub_schema.sql` | Database tables and access rules |
| `supabase/05_history.sql` | Edit history table: every save records who changed which fields (admins can read it) |
| `build.mjs` | Builds the site; Vercel runs it on every push to `main` |

**Never commit** client data, fees, staff lists, passwords or keys. `local/` is ignored for that reason.

## Setup

1. **Supabase, SQL editor:** run `01_hub_schema.sql`, then the staff list (`local/02_members.sql`, not in this repository).
2. **Supabase, API settings:** add `hub` to the exposed schemas. Leave the existing ones in place.
3. **Microsoft Entra:** register an app named Frame Hub, **this organization only** (single tenant). Redirect address: `https://<project>.supabase.co/auth/v1/callback`.
4. **Supabase, Auth providers:** turn on Azure with that app's ID and secret, and set the Azure Tenant URL to Frame's own tenant, not `common`.
5. **Supabase, Auth URL settings:** add the Hub's web address to the redirect list. Leave the Site URL alone; the other app uses it.
6. **Vercel:** import this repository and set `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` (never the secret key).

## Shared Supabase project

Another app uses the same project. Hub data sits in its own `hub` schema and that app's keys are given no access to it. Anyone with dashboard access to the project can still see everything.

## Not connected yet

AI note reading, Outlook and SharePoint lookups. The page hides or explains these until they are rebuilt.
