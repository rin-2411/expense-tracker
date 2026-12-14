# Cashflow

Cashflow is an in-house, browser-based cash-flow system for a small
owner-operated middleman/supplier business. It is designed for MYR (Malaysian
Ringgit) and desktop browser use.

## Project purpose and scope

The system provides one place to record and understand business cash flow:

- Track cash and bank accounts.
- Record income and expenses.
- Manage customers, suppliers, and supplier products.
- Track product stock-in and stock-out movements with per-product units.
- Create customer invoices and supplier bills.
- Record full and partial payments.
- Track recurring income and expenses.
- Forecast expected cash flow.
- Review financial reports and export report data as CSV.
- Import/export and backup workflows can be added as the project continues.

The current scope intentionally excludes mobile apps, payroll, tax filing,
bank synchronization, multiple currencies, online payments, automatic stock
updates from invoices or bills, and multi-user permissions.

## Completed features

- Dashboard with cash balance, income, expenses, expected payments, charts, and recent transactions.
- Transaction management with search, filters, sorting, pagination, details, editing, deletion, and duplication.
- Income and expense categories, customer/supplier links, references, and dates.
- Cash and bank account management with opening balances, manual adjustments, and linked activity.
- Customer and supplier records with search, details, balances, and transaction history.
- Supplier product catalog, purchase activity, and manual stock movement history.
- Product stock balances calculated from an append-only movement ledger; stock-outs cannot exceed available quantities.
- Customer invoices and supplier bills with manual document numbers.
- Invoice/bill status calculation: draft, unpaid, partially paid, paid, and overdue.
- Full and partial payments with overpayment protection and matching account-linked transactions.
- Recurring transaction creation, pause/resume, and deletion.
- Thirty-day cash-flow forecast with receivables, payables, recurring items, and manual inputs.
- Income, expense, and expense-by-category reports with CSV export and printing.
- PostgreSQL persistence through Prisma with account-linked transaction balances and audit logs.
- Consistent date-only handling for transactions, invoices, and payments across time zones.
- Browser `localStorage` fallback when the API or PostgreSQL database is unavailable.
- Visible database-unavailable warning when the application is using the fallback.

## Technology stack

- Next.js App Router
- React
- TypeScript
- PostgreSQL 17
- Prisma 6
- Docker Compose for local PostgreSQL
- Oxlint

## Setup on a new computer

Install Git, Node.js 22.6 or newer, and Docker Desktop. Clone the repository,
open the project folder in VS Code, and install the dependencies:

```powershell
git clone https://github.com/rin-2411/expense-tracker.git
cd expense-tracker
npm.cmd install
```

Create the local environment file:

```powershell
Copy-Item .env.example .env
```

Start PostgreSQL and apply the database migrations:

```powershell
docker compose up -d
npm.cmd run db:migrate
```

Start the development server:

```powershell
npm.cmd run dev
```

Open [http://localhost:3000](http://localhost:3000).

## Continue working on another device

The GitHub repository stores the project code. Commit and push your work from
the current device:

```powershell
git add -A
git status
git commit -m "Describe your changes"
git push origin main
```

Check `git status` before committing and make sure `.env` is not listed. The
local `.env` contains machine-specific database settings and must not be pushed.
The checked-in `.env.example` contains only the local Docker development
connection string.

On the other device, clone the repository the first time using the setup steps
above. For later updates, open the project folder and run:

```powershell
git pull --ff-only origin main
npm.cmd install
npm.cmd run db:migrate
npm.cmd run dev
```

Each device's Docker database is separate. GitHub syncs code, not business
records. To use the same records on multiple devices, configure both devices'
`.env` files to use the same hosted PostgreSQL database. Never commit or share
the hosted database connection string. Local browser `localStorage` data also
stays in that browser and is not synced to PostgreSQL automatically.

## Database configuration

### Option 1: PostgreSQL with Docker Compose

Docker Desktop is the simplest local PostgreSQL option. From the project
folder, start the database:

```powershell
docker compose up -d
```

The included `docker-compose.yml` creates:

- Database: `cashflow`
- User: `cashflow`
- Password: `cashflow_dev`
- Host port: `5432`

The matching connection string is already provided in `.env.example`:

```env
DATABASE_URL="postgresql://cashflow:cashflow_dev@localhost:5432/cashflow?schema=public"
```

Apply the committed Prisma migrations:

```powershell
npm.cmd run db:migrate
```

To stop the database container without deleting its data:

```powershell
docker compose stop
```

### Option 2: Locally installed PostgreSQL

Install PostgreSQL and create a database, user, and password that match the
connection string in `.env`, or update `DATABASE_URL` to match your local
configuration. Then apply the migrations:

```powershell
npm.cmd run db:migrate
```

Do not commit `.env`. It is ignored by Git; commit only changes to
`.env.example` when the required configuration changes.

If PostgreSQL is not running or `DATABASE_URL` is unavailable, the application
continues using browser storage. That fallback is useful for local
experimentation, but PostgreSQL is required for shared persistence across
devices.

## Inventory tracking

Open **Purchases & suppliers**, add a product, and specify its stock unit
(for example, `bottle`, `kg`, or `carton`). Use **Stock in** when goods arrive
and **Stock out** when goods leave; each movement records a date, reason, and
optional reference. Current stock is calculated from movement history, and a
stock-out larger than the available quantity is rejected. Customer invoices
and supplier bills do not change stock automatically.

If the supplier and products are still browser-local, use **Save supplier &
products to database** in the product catalog. This imports the supplier,
products, and their stock movement history together. After import, edits are
saved to PostgreSQL. If a browser retries an import with changed local data,
the app reports a conflict rather than overwriting either copy.

## Validation commands

Run the unit tests, linter, and production build before sharing changes:

```powershell
npm.cmd test
npm.cmd run lint
npm.cmd run build
```

## Next planned step

Connect manual stock movements to supplier bills and customer invoices after
defining how draft, edited, and cancelled documents should affect stock.

## Important limitations

- Authentication and multi-user permissions are not implemented.
- Existing transactions may have a null `accountId`; no automatic backfill has
  been run for legacy records.
- Transfers between accounts are not implemented.
- Loan management, attachments, Excel export, and a full audit-log viewer are
  not implemented.
- Existing browser-local data is not automatically migrated to PostgreSQL.
