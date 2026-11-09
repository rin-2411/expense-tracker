# Cashflow

Cashflow is an in-house, browser-based cash-flow system for a small
owner-operated middleman/supplier business. It is designed for MYR (Malaysian
Ringgit) and desktop browser use.

## Project purpose and scope

The system provides one place to record and understand business cash flow:

- Track cash and bank accounts.
- Record income and expenses.
- Manage customers, suppliers, and supplier products.
- Create customer invoices and supplier bills.
- Record full and partial payments.
- Track recurring income and expenses.
- Forecast expected cash flow.
- Review financial reports and export report data as CSV.
- Import/export and backup workflows can be added as the project continues.

The current scope intentionally excludes mobile apps, payroll, tax filing,
bank synchronization, multiple currencies, online payments, inventory
management, and multi-user permissions.

## Completed features

- Dashboard with cash balance, income, expenses, expected payments, charts, and recent transactions.
- Transaction management with search, filters, sorting, pagination, details, editing, deletion, and duplication.
- Income and expense categories, customer/supplier links, references, and dates.
- Cash and bank account management with opening balances, manual adjustments, and linked activity.
- Customer and supplier records with search, details, balances, and transaction history.
- Supplier product catalog and purchase activity.
- Customer invoices and supplier bills with manual document numbers.
- Invoice/bill status calculation: draft, unpaid, partially paid, paid, and overdue.
- Full and partial payment recording with overpayment protection.
- Recurring transaction creation, pause/resume, and deletion.
- Thirty-day cash-flow forecast with receivables, payables, recurring items, and manual inputs.
- Income, expense, and expense-by-category reports with CSV export and printing.
- PostgreSQL persistence through Prisma with audit-log creation for transaction changes.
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

Clone the repository, open the project folder in VS Code, and install the
dependencies:

```powershell
git clone https://github.com/rin-2411/expense-tracker.git
cd expense-tracker
npm.cmd install
```

Create the local environment file:

```powershell
Copy-Item .env.example .env
```

Start the development server:

```powershell
npm.cmd run dev
```

Open [http://localhost:3000](http://localhost:3000).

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

## Validation commands

Run the linter and production build before sharing changes:

```powershell
npm.cmd run lint
npm.cmd run build
```

## Next planned step

Start PostgreSQL, apply both committed Prisma migrations, and test the account,
transaction, invoice, payment, and report workflows against the real database.
After that, the next quality work is to add automated tests for money
calculations, invoice statuses, payment limits, and forecast calculations.

## Important limitations

- Authentication and multi-user permissions are not implemented.
- Account transactions still retain a legacy account-name field while optional
  account IDs are being integrated.
- Transfers between accounts are not implemented.
- Loan management, attachments, Excel export, and a full audit-log viewer are
  not implemented.
- Existing browser-local data is not automatically migrated to PostgreSQL.
