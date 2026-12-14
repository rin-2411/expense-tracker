"use client";

import { useEffect, useMemo, useState } from "react";
import type { FormEvent } from "react";
import {
  calculateForecastBalance,
  calculateStockOnHand,
  isStockOutAllowed,
  isValidStockQuantity,
} from "@/lib/finance";
import { addDaysToDateOnly, todayInMalaysia } from "@/lib/date-only";

type TransactionType = "Income" | "Expense";

type Transaction = {
  id: number | string;
  description: string;
  category: string;
  account: string;
  accountId?: string | null;
  amount: number;
  type: TransactionType;
  date: string;
  customerOrSupplier?: string;
  reference?: string;
};

type Supplier = {
  id: string;
  name: string;
  kind: "SUPPLIER";
  contactPerson?: string | null;
  phone?: string | null;
  address?: string | null;
  notes?: string | null;
  products: Product[];
};

type Product = {
  id: string;
  name: string;
  supplierId: string;
  unit: string;
  stockOnHand: number;
};

type StockMovement = {
  id: string;
  productId: string;
  type: "IN" | "OUT";
  quantity: number;
  movementDate: string;
  reason: string;
  reference?: string | null;
  product?: Pick<Product, "id" | "name" | "unit">;
};

type BusinessAccount = {
  id: string;
  name: string;
  type: "CASH" | "BANK";
  bankName?: string | null;
  openingBalance: number;
  manualAdjustment: number;
  currentBalance: number;
  currency: "MYR";
  notes?: string | null;
};

type Customer = {
  id: string;
  name: string;
  kind: "CUSTOMER";
  contactPerson?: string | null;
  phone?: string | null;
  address?: string | null;
  notes?: string | null;
};

type CustomerInvoice = {
  id: string;
  documentNumber: string;
  contactId: string;
  issueDate: string;
  dueDate: string | null;
  totalAmount: number;
  paidAmount: number;
  remainingAmount: number;
  status: "DRAFT" | "UNPAID" | "PARTIALLY_PAID" | "PAID" | "OVERDUE";
  payments: Array<{
    id: string;
    amount: number;
    paymentDate: string;
    account: string;
  }>;
};

type InvoiceDocument = {
  id: string;
  documentNumber: string;
  type: "CUSTOMER_INVOICE" | "SUPPLIER_BILL";
  contact: { id: string; name: string; kind: string };
  issueDate: string;
  dueDate: string | null;
  subtotal: number;
  totalAmount: number;
  paidAmount: number;
  remainingAmount: number;
  status: "DRAFT" | "UNPAID" | "PARTIALLY_PAID" | "PAID" | "OVERDUE";
  notes?: string | null;
  lines: Array<{
    id: string;
    description: string;
    quantity: number;
    unitPrice: number;
    lineTotal: number;
    product?: { name: string } | null;
  }>;
  payments: Array<{
    id: string;
    amount: number;
    paymentDate: string;
    account: string;
  }>;
};

type RecurringItem = {
  id: string;
  description: string;
  type: TransactionType;
  amount: number;
  frequency: "Weekly" | "Monthly";
  nextDate: string;
  endDate?: string;
  paused: boolean;
};

type ForecastWorkspaceProps = {
  transactions: Transaction[];
  documents: InvoiceDocument[];
};

function ForecastWorkspace({
  transactions,
  documents,
}: ForecastWorkspaceProps) {
  const [recurringItems, setRecurringItems] = useState<RecurringItem[]>([]);
  const [cashBalance, setCashBalance] = useState("");
  const [manualIncome, setManualIncome] = useState("");
  const [manualExpenses, setManualExpenses] = useState("");
  const [hasCalculated, setHasCalculated] = useState(false);
  const [showRecurringForm, setShowRecurringForm] = useState(false);
  const [reportTab, setReportTab] = useState<"forecast" | "reports">(
    "forecast",
  );
  const recurringStorageKey = "cashflow.recurring";

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(recurringStorageKey);
      if (saved) {
        const parsed: unknown = JSON.parse(saved);
        if (Array.isArray(parsed)) setRecurringItems(parsed);
      }
    } catch (error) {
      console.error("Unable to load recurring transactions.", error);
    }
  }, []);

  useEffect(() => {
    try {
      window.localStorage.setItem(
        recurringStorageKey,
        JSON.stringify(recurringItems),
      );
    } catch (error) {
      console.error("Unable to save recurring transactions.", error);
    }
  }, [recurringItems]);

  const income = transactions
    .filter((item) => item.type === "Income")
    .reduce((sum, item) => sum + item.amount, 0);
  const expenses = transactions
    .filter((item) => item.type === "Expense")
    .reduce((sum, item) => sum + item.amount, 0);
  const receivables = documents
    .filter((item) => item.type === "CUSTOMER_INVOICE")
    .reduce((sum, item) => sum + item.remainingAmount, 0);
  const payables = documents
    .filter((item) => item.type === "SUPPLIER_BILL")
    .reduce((sum, item) => sum + item.remainingAmount, 0);
  const recurringIncome = recurringItems
    .filter((item) => !item.paused && item.type === "Income")
    .reduce((sum, item) => sum + item.amount, 0);
  const recurringExpenses = recurringItems
    .filter((item) => !item.paused && item.type === "Expense")
    .reduce((sum, item) => sum + item.amount, 0);
  const forecastBalance = calculateForecastBalance({
    startingBalance: Number(cashBalance),
    receivables,
    recurringIncome,
    manualIncome: Number(manualIncome || 0),
    payables,
    recurringExpenses,
    manualExpenses: Number(manualExpenses || 0),
  });
  const categoryTotals = [...new Set(transactions.map((item) => item.category))]
    .map((category) => ({
      category,
      amount: transactions
        .filter((item) => item.category === category && item.type === "Expense")
        .reduce((sum, item) => sum + item.amount, 0),
    }))
    .sort((a, b) => b.amount - a.amount);

  const addRecurring = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const amount = Number(data.get("amount"));
    if (!amount || amount <= 0) return;
    setRecurringItems((items) => [
      {
        id: `recurring-${Date.now()}`,
        description: String(data.get("description")).trim(),
        type: data.get("type") as TransactionType,
        amount,
        frequency: data.get("frequency") as RecurringItem["frequency"],
        nextDate: String(data.get("nextDate")),
        endDate: String(data.get("endDate") || ""),
        paused: false,
      },
      ...items,
    ]);
    setShowRecurringForm(false);
  };

  const exportCsv = () => {
    const rows = [
      ["Category", "Amount"],
      ...categoryTotals.map((item) => [item.category, String(item.amount)]),
    ];
    const csv = rows
      .map((row) =>
        row.map((cell) => `"${cell.replaceAll('"', '""')}"`).join(","),
      )
      .join("\n");
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    link.download = "cashflow-report.csv";
    link.click();
    URL.revokeObjectURL(link.href);
  };

  return (
    <section className="forecast-page">
      <div className="report-tabs">
        <button
          className={
            reportTab === "forecast" ? "report-tab active" : "report-tab"
          }
          onClick={() => setReportTab("forecast")}
        >
          30-day cash-flow forecast
        </button>
        <button
          className={
            reportTab === "reports" ? "report-tab active" : "report-tab"
          }
          onClick={() => setReportTab("reports")}
        >
          Reports
        </button>
      </div>
      {reportTab === "forecast" ? (
        <>
          <div className="panel forecast-input-card">
            <div className="panel-header">
              <div>
                <h3>Forecast inputs</h3>
                <p className="muted">
                  All inputs are required before calculating the 30-day
                  projection.
                </p>
              </div>
              <span className="forecast-badge">30 days</span>
            </div>
            <div className="forecast-form-grid">
              <label>
                Current cash balance
                <input
                  type="number"
                  min="0"
                  value={cashBalance}
                  onChange={(event) => {
                    setCashBalance(event.target.value);
                    setHasCalculated(false);
                  }}
                  placeholder="RM 0"
                />
              </label>
              <label>
                Manual expected income
                <input
                  type="number"
                  min="0"
                  value={manualIncome}
                  onChange={(event) => {
                    setManualIncome(event.target.value);
                    setHasCalculated(false);
                  }}
                  placeholder="RM 0"
                />
              </label>
              <label>
                Manual expected expenses
                <input
                  type="number"
                  min="0"
                  value={manualExpenses}
                  onChange={(event) => {
                    setManualExpenses(event.target.value);
                    setHasCalculated(false);
                  }}
                  placeholder="RM 0"
                />
              </label>
              <button
                className="primary-button forecast-calculate"
                disabled={
                  !cashBalance || manualIncome === "" || manualExpenses === ""
                }
                onClick={() => setHasCalculated(true)}
              >
                Calculate forecast
              </button>
            </div>
            <div className="forecast-assumptions">
              <span>＋ Receivables: {formatAmount(receivables)}</span>
              <span>− Payables: {formatAmount(payables)}</span>
              <span>＋ Recurring income: {formatAmount(recurringIncome)}</span>
              <span>
                − Recurring expenses: {formatAmount(recurringExpenses)}
              </span>
            </div>
          </div>
          {hasCalculated ? (
            <div className="forecast-result-grid">
              <article className="panel">
                <span className="muted">Projected ending balance</span>
                <strong
                  className={
                    forecastBalance >= 0 ? "amount-income" : "amount-expense"
                  }
                >
                  {formatAmount(forecastBalance)}
                </strong>
                <p className="muted">
                  Starting balance plus known 30-day activity
                </p>
              </article>
              <article className="panel">
                <span className="muted">Expected net movement</span>
                <strong>
                  {formatAmount(forecastBalance - Number(cashBalance))}
                </strong>
                <p className="muted">
                  Includes invoices, recurring items, and manual inputs
                </p>
              </article>
              <article className="panel">
                <span className="muted">Forecast status</span>
                <strong
                  className={
                    forecastBalance >= 0 ? "amount-income" : "amount-expense"
                  }
                >
                  {forecastBalance >= 0 ? "Positive" : "Shortfall"}
                </strong>
                <p className="muted">
                  {forecastBalance >= 0
                    ? "Cash remains above zero."
                    : "Review expected expenses."}
                </p>
              </article>
            </div>
          ) : (
            <div className="empty-state panel">
              <strong>Complete all forecast inputs</strong>
              <p>
                Enter current cash, expected income, and expected expenses to
                calculate the forecast.
              </p>
            </div>
          )}
          <div className="panel recurring-card">
            <div className="panel-header">
              <div>
                <h3>Recurring transactions</h3>
                <p className="muted">
                  Included in future cash-flow calculations
                </p>
              </div>
              <button
                className="outline-button"
                onClick={() => setShowRecurringForm(true)}
              >
                ＋ Add recurring item
              </button>
            </div>
            {recurringItems.length ? (
              recurringItems.map((item) => (
                <div className="recurring-row" key={item.id}>
                  <span
                    className={`transaction-dot ${item.type.toLowerCase()}`}
                  >
                    {item.type === "Income" ? "↓" : "↑"}
                  </span>
                  <strong>{item.description}</strong>
                  <span className="muted">
                    {item.frequency} · next {formatDate(item.nextDate)}
                  </span>
                  <strong>{formatAmount(item.amount)}</strong>
                  <button
                    className="text-button"
                    onClick={() =>
                      setRecurringItems((items) =>
                        items.map((current) =>
                          current.id === item.id
                            ? { ...current, paused: !current.paused }
                            : current,
                        ),
                      )
                    }
                  >
                    {item.paused ? "Resume" : "Pause"}
                  </button>
                  <button
                    className="delete-action"
                    onClick={() =>
                      setRecurringItems((items) =>
                        items.filter((current) => current.id !== item.id),
                      )
                    }
                  >
                    Delete
                  </button>
                </div>
              ))
            ) : (
              <div className="empty-state">
                <strong>No recurring transactions</strong>
                <p>
                  Add recurring income or expenses to include them in forecasts.
                </p>
              </div>
            )}
          </div>
        </>
      ) : (
        <>
          <div className="report-actions">
            <button className="outline-button" onClick={exportCsv}>
              Export CSV
            </button>
            <button className="outline-button" onClick={() => window.print()}>
              Print report
            </button>
          </div>
          <div className="report-summary-grid">
            <article className="panel">
              <span className="muted">Income</span>
              <strong className="amount-income">{formatAmount(income)}</strong>
            </article>
            <article className="panel">
              <span className="muted">Expenses</span>
              <strong className="amount-expense">
                {formatAmount(expenses)}
              </strong>
            </article>
            <article className="panel">
              <span className="muted">Net movement</span>
              <strong>{formatAmount(income - expenses)}</strong>
            </article>
          </div>
          <div className="panel category-report">
            <div className="panel-header">
              <div>
                <h3>Expense by category</h3>
                <p className="muted">Current transaction totals</p>
              </div>
            </div>
            {categoryTotals.map((item) => (
              <div className="category-report-row" key={item.category}>
                <span>{item.category}</span>
                <div className="category-bar">
                  <i
                    style={{
                      width: `${expenses ? (item.amount / expenses) * 100 : 0}%`,
                    }}
                  />
                </div>
                <strong>{formatAmount(item.amount)}</strong>
              </div>
            ))}
          </div>
        </>
      )}
      {showRecurringForm && (
        <div
          className="modal-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget)
              setShowRecurringForm(false);
          }}
        >
          <form className="modal" onSubmit={addRecurring}>
            <div className="modal-header">
              <div>
                <p className="eyebrow">RECURRING TRANSACTION</p>
                <h2>Add recurring item</h2>
              </div>
              <button
                type="button"
                className="close-button"
                onClick={() => setShowRecurringForm(false)}
              >
                ×
              </button>
            </div>
            <label>
              Description
              <input
                name="description"
                placeholder="e.g. Monthly warehouse rent"
                required
              />
            </label>
            <div className="form-grid">
              <label>
                Type
                <select name="type">
                  <option>Income</option>
                  <option>Expense</option>
                </select>
              </label>
              <label>
                Amount (MYR)
                <input
                  name="amount"
                  type="number"
                  min="0.01"
                  step="0.01"
                  required
                />
              </label>
            </div>
            <div className="form-grid">
              <label>
                Frequency
                <select name="frequency">
                  <option>Monthly</option>
                  <option>Weekly</option>
                </select>
              </label>
              <label>
                Next date
                <input
                  name="nextDate"
                  type="date"
                  defaultValue="2026-11-17"
                  required
                />
              </label>
            </div>
            <label>
              End date
              <input name="endDate" type="date" />
            </label>
            <div className="modal-actions">
              <button
                type="button"
                className="outline-button"
                onClick={() => setShowRecurringForm(false)}
              >
                Cancel
              </button>
              <button className="primary-button">Save recurring item</button>
            </div>
          </form>
        </div>
      )}
    </section>
  );
}
const initialSupplier: Supplier = {
  id: "local-supplier-1",
  name: "Prima Foods Supply",
  kind: "SUPPLIER",
  contactPerson: "Nur Aisyah",
  phone: "+60 12-345 6789",
  address: "Shah Alam, Selangor",
  notes: "Main supplier for food and beverage products.",
  products: [
    {
      id: "local-product-1",
      name: "Premium Cooking Oil 5L",
      supplierId: "local-supplier-1",
      unit: "bottle",
      stockOnHand: 0,
    },
    {
      id: "local-product-2",
      name: "White Rice 10kg",
      supplierId: "local-supplier-1",
      unit: "bag",
      stockOnHand: 0,
    },
  ],
};

const currency = new Intl.NumberFormat("en-MY", {
  style: "currency",
  currency: "MYR",
  maximumFractionDigits: 0,
});

const formatAmount = (amount: number) =>
  currency.format(amount).replace("MYR", "RM");
const formatDate = (date: string) => {
  const parsedDate = new Date(`${date}T00:00:00`);
  return Number.isNaN(parsedDate.getTime())
    ? date
    : parsedDate.toLocaleDateString("en-MY", {
        day: "2-digit",
        month: "short",
        year: "numeric",
      });
};
const transactionsStorageKey = "cashflow.transactions";
const supplierStorageKey = "cashflow.supplier";
const stockMovementsStorageKey = "cashflow.stock-movements";
const accountsStorageKey = "cashflow.accounts";
const customersStorageKey = "cashflow.customers";
const invoicesStorageKey = "cashflow.customer-invoices";

const isTransaction = (value: unknown): value is Transaction => {
  if (!value || typeof value !== "object") return false;
  const transaction = value as Partial<Transaction>;
  return (
    (typeof transaction.id === "number" ||
      typeof transaction.id === "string") &&
    typeof transaction.description === "string" &&
    typeof transaction.category === "string" &&
    typeof transaction.account === "string" &&
    (transaction.accountId === undefined ||
      transaction.accountId === null ||
      typeof transaction.accountId === "string") &&
    typeof transaction.amount === "number" &&
    (transaction.type === "Income" || transaction.type === "Expense") &&
    typeof transaction.date === "string" &&
    (transaction.customerOrSupplier === undefined ||
      typeof transaction.customerOrSupplier === "string") &&
    (transaction.reference === undefined ||
      typeof transaction.reference === "string")
  );
};

const toTransaction = (value: unknown): Transaction | null => {
  if (!value || typeof value !== "object") return null;
  const item = value as Record<string, unknown>;
  const transaction = {
    ...item,
    type:
      item.type === "INCOME"
        ? "Income"
        : item.type === "EXPENSE"
          ? "Expense"
          : item.type,
  };
  return isTransaction(transaction) ? transaction : null;
};

const transactionPayload = (transaction: Omit<Transaction, "id">) => ({
  ...transaction,
  type: transaction.type,
});

const isSupplier = (value: unknown): value is Supplier => {
  if (!value || typeof value !== "object") return false;
  const supplier = value as Partial<Supplier>;
  return (
    typeof supplier.id === "string" &&
    typeof supplier.name === "string" &&
    supplier.kind === "SUPPLIER" &&
    Array.isArray(supplier.products)
  );
};

const normalizeSupplier = (supplier: Supplier): Supplier => ({
  ...supplier,
  products: supplier.products.map((product) => ({
    ...product,
    unit:
      typeof product.unit === "string" && product.unit.trim()
        ? product.unit
        : "unit",
    stockOnHand: Number.isFinite(product.stockOnHand) ? product.stockOnHand : 0,
  })),
});

const isStockMovement = (value: unknown): value is StockMovement => {
  if (!value || typeof value !== "object") return false;
  const movement = value as Partial<StockMovement>;
  return (
    typeof movement.id === "string" &&
    typeof movement.productId === "string" &&
    (movement.type === "IN" || movement.type === "OUT") &&
    typeof movement.quantity === "number" &&
    typeof movement.movementDate === "string" &&
    typeof movement.reason === "string" &&
    (movement.reference === undefined ||
      movement.reference === null ||
      typeof movement.reference === "string")
  );
};

const loadLocalStockMovements = (): StockMovement[] => {
  if (typeof window === "undefined") return [];
  try {
    const savedMovements = window.localStorage.getItem(
      stockMovementsStorageKey,
    );
    if (!savedMovements) return [];
    const parsed: unknown = JSON.parse(savedMovements);
    return Array.isArray(parsed) ? parsed.filter(isStockMovement) : [];
  } catch (error) {
    console.error("Unable to load saved stock movements.", error);
    return [];
  }
};

const isCustomer = (value: unknown): value is Customer => {
  if (!value || typeof value !== "object") return false;
  const customer = value as Partial<Customer>;
  return (
    typeof customer.id === "string" &&
    typeof customer.name === "string" &&
    customer.kind === "CUSTOMER"
  );
};

const isCustomerInvoice = (value: unknown): value is CustomerInvoice => {
  if (!value || typeof value !== "object") return false;
  const invoice = value as Partial<CustomerInvoice>;
  return (
    typeof invoice.id === "string" &&
    typeof invoice.documentNumber === "string" &&
    typeof invoice.contactId === "string" &&
    typeof invoice.totalAmount === "number" &&
    typeof invoice.remainingAmount === "number" &&
    Array.isArray(invoice.payments)
  );
};

const isInvoiceDocument = (value: unknown): value is InvoiceDocument => {
  if (!value || typeof value !== "object") return false;
  const invoice = value as Partial<InvoiceDocument>;
  return (
    typeof invoice.id === "string" &&
    typeof invoice.documentNumber === "string" &&
    typeof invoice.type === "string" &&
    typeof invoice.totalAmount === "number" &&
    typeof invoice.remainingAmount === "number" &&
    Array.isArray(invoice.lines)
  );
};

type DocumentWorkspaceProps = {
  documents: InvoiceDocument[];
  contacts: Array<{ id: string; name: string; kind: string }>;
  accounts: BusinessAccount[];
  onDocumentsChange: (documents: InvoiceDocument[]) => void;
  onTransactionAdded: (transaction: Transaction) => void;
};

function DocumentWorkspace({
  documents,
  contacts,
  accounts,
  onDocumentsChange,
  onTransactionAdded,
}: DocumentWorkspaceProps) {
  const [documentType, setDocumentType] = useState<
    "CUSTOMER_INVOICE" | "SUPPLIER_BILL"
  >("CUSTOMER_INVOICE");
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("All");
  const [sortOrder, setSortOrder] = useState("newest");
  const [showForm, setShowForm] = useState(false);
  const [details, setDetails] = useState<InvoiceDocument | null>(null);
  const [paymentDocument, setPaymentDocument] =
    useState<InvoiceDocument | null>(null);

  const filtered = documents
    .filter((document) => document.type === documentType)
    .filter(
      (document) =>
        !search ||
        `${document.documentNumber} ${document.contact.name}`
          .toLowerCase()
          .includes(search.toLowerCase()),
    )
    .filter((document) => status === "All" || document.status === status)
    .sort((a, b) =>
      sortOrder === "oldest"
        ? a.issueDate.localeCompare(b.issueDate)
        : b.issueDate.localeCompare(a.issueDate),
    );

  const saveDocument = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const amount = Number(data.get("amount"));
    const contactId = String(data.get("contactId"));
    const issueDate = String(data.get("issueDate"));
    const dueDate = String(data.get("dueDate"));
    const draft = {
      documentNumber: String(data.get("documentNumber")).trim(),
      type: documentType,
      contactId,
      issueDate,
      dueDate,
      totalAmount: amount,
      lines: [
        {
          description: String(data.get("description")).trim(),
          quantity: 1,
          unitPrice: amount,
        },
      ],
    };
    if (
      !draft.documentNumber ||
      !contactId ||
      !draft.lines[0].description ||
      amount <= 0
    )
      return;
    try {
      const response = await fetch("/api/invoices", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(draft),
      });
      if (!response.ok) throw new Error("Document creation failed.");
      onDocumentsChange([
        (await response.json()) as InvoiceDocument,
        ...documents,
      ]);
    } catch (error) {
      console.error("Unable to save document to the database.", error);
    }
    setShowForm(false);
  };

  const duplicateDocument = async (document: InvoiceDocument) => {
    const copy = {
      ...document,
      documentNumber: `${document.documentNumber}-COPY`,
      status: "UNPAID" as const,
      paidAmount: 0,
      remainingAmount: document.totalAmount,
      payments: [],
    };
    try {
      const response = await fetch("/api/invoices", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          documentNumber: copy.documentNumber,
          type: copy.type,
          contactId: copy.contact.id,
          issueDate: copy.issueDate,
          dueDate: copy.dueDate,
          totalAmount: copy.totalAmount,
          lines: copy.lines.map((line) => ({
            description: line.description,
            quantity: line.quantity,
            unitPrice: line.unitPrice,
          })),
        }),
      });
      if (!response.ok) throw new Error("Document duplication failed.");
      onDocumentsChange([
        (await response.json()) as InvoiceDocument,
        ...documents,
      ]);
    } catch (error) {
      console.error("Unable to duplicate document.", error);
    }
  };

  const recordPayment = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!paymentDocument) return;
    const data = new FormData(event.currentTarget);
    const amount = Number(data.get("amount"));
    const accountId = String(data.get("account") || "");
    const account = accounts.find((item) => item.id === accountId);
    if (amount <= 0 || amount > paymentDocument.remainingAmount) return;
    if (!account) return;
    try {
      const response = await fetch("/api/payments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          invoiceId: paymentDocument.id,
          type:
            paymentDocument.type === "CUSTOMER_INVOICE"
              ? "CUSTOMER_PAYMENT"
              : "SUPPLIER_PAYMENT",
          amount,
          paymentDate: String(data.get("paymentDate")),
          account: account.name,
          accountId: account.id,
        }),
      });
      if (!response.ok) throw new Error("Payment failed.");
      const result =
        (await response.json()) as InvoiceDocument["payments"][number] & {
          transaction?: unknown;
        };
      const payment = result;
      const transaction = toTransaction(result.transaction);
      if (transaction) onTransactionAdded(transaction);
      const paidAmount = paymentDocument.paidAmount + amount;
      onDocumentsChange(
        documents.map((item) =>
          item.id === paymentDocument.id
            ? {
                ...item,
                paidAmount,
                remainingAmount: item.totalAmount - paidAmount,
                status:
                  paidAmount === item.totalAmount ? "PAID" : "PARTIALLY_PAID",
                payments: [...item.payments, payment],
              }
            : item,
        ),
      );
    } catch (error) {
      console.error("Unable to record payment.", error);
    }
    setPaymentDocument(null);
  };

  return (
    <section className="documents-page">
      <div className="document-tabs">
        <button
          className={
            documentType === "CUSTOMER_INVOICE"
              ? "document-tab active"
              : "document-tab"
          }
          onClick={() => setDocumentType("CUSTOMER_INVOICE")}
        >
          Customer invoices
        </button>
        <button
          className={
            documentType === "SUPPLIER_BILL"
              ? "document-tab active"
              : "document-tab"
          }
          onClick={() => setDocumentType("SUPPLIER_BILL")}
        >
          Supplier bills
        </button>
      </div>
      <div className="document-toolbar">
        <div className="search-field">
          <span>⌕</span>
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search document or contact..."
            aria-label="Search documents"
          />
        </div>
        <select
          value={status}
          onChange={(event) => setStatus(event.target.value)}
        >
          <option>All</option>
          <option>UNPAID</option>
          <option>PARTIALLY_PAID</option>
          <option>PAID</option>
          <option>OVERDUE</option>
        </select>
        <select
          value={sortOrder}
          onChange={(event) => setSortOrder(event.target.value)}
        >
          <option value="newest">Newest first</option>
          <option value="oldest">Oldest first</option>
        </select>
        <button className="primary-button" onClick={() => setShowForm(true)}>
          ＋ Add {documentType === "CUSTOMER_INVOICE" ? "invoice" : "bill"}
        </button>
      </div>
      <div className="document-summary">
        <span>{filtered.length} documents</span>
        <strong>
          Total{" "}
          {formatAmount(
            filtered.reduce((sum, item) => sum + item.totalAmount, 0),
          )}
        </strong>
        <strong className="amount-expense">
          Outstanding{" "}
          {formatAmount(
            filtered.reduce((sum, item) => sum + item.remainingAmount, 0),
          )}
        </strong>
      </div>
      <div className="panel document-list-card">
        {filtered.length ? (
          filtered.map((document) => (
            <div className="document-row" key={document.id}>
              <button
                className="link-button document-number"
                onClick={() => setDetails(document)}
              >
                <strong>{document.documentNumber}</strong>
                <small>{document.contact.name}</small>
              </button>
              <span className="muted">{formatDate(document.issueDate)}</span>
              <span className={`status-pill ${document.status.toLowerCase()}`}>
                {document.status.replace("_", " ")}
              </span>
              <strong>{formatAmount(document.totalAmount)}</strong>
              <span className="amount-expense">
                Due {formatAmount(document.remainingAmount)}
              </span>
              <span className="row-actions">
                <button onClick={() => setDetails(document)}>View</button>
                <button
                  onClick={() => setPaymentDocument(document)}
                  disabled={!document.remainingAmount}
                >
                  Pay
                </button>
                <button onClick={() => void duplicateDocument(document)}>
                  Copy
                </button>
                <button onClick={() => window.print()}>Print</button>
              </span>
            </div>
          ))
        ) : (
          <div className="empty-state">
            <strong>No documents found</strong>
            <p>Try changing your filters or add a new document.</p>
          </div>
        )}
      </div>
      {showForm && (
        <div
          className="modal-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setShowForm(false);
          }}
        >
          <form className="modal" onSubmit={saveDocument}>
            <div className="modal-header">
              <div>
                <p className="eyebrow">
                  {documentType === "CUSTOMER_INVOICE"
                    ? "CUSTOMER INVOICE"
                    : "SUPPLIER BILL"}
                </p>
                <h2>Add document</h2>
              </div>
              <button
                type="button"
                className="close-button"
                onClick={() => setShowForm(false)}
              >
                ×
              </button>
            </div>
            <label>
              Document number
              <input
                name="documentNumber"
                placeholder={
                  documentType === "CUSTOMER_INVOICE" ? "INV-0001" : "BILL-0001"
                }
                required
              />
            </label>
            <label>
              {documentType === "CUSTOMER_INVOICE" ? "Customer" : "Supplier"}
              <select name="contactId" required>
                <option value="">Select contact</option>
                {contacts
                  .filter(
                    (contact) =>
                      contact.kind ===
                      (documentType === "CUSTOMER_INVOICE"
                        ? "CUSTOMER"
                        : "SUPPLIER"),
                  )
                  .map((contact) => (
                    <option value={contact.id} key={contact.id}>
                      {contact.name}
                    </option>
                  ))}
              </select>
            </label>
            <div className="form-grid">
              <label>
                Issue date
                <input
                  name="issueDate"
                  type="date"
                  defaultValue="2026-11-10"
                  required
                />
              </label>
              <label>
                Due date
                <input name="dueDate" type="date" defaultValue="2026-11-17" />
              </label>
            </div>
            <label>
              Line description
              <input
                name="description"
                placeholder="Product or service"
                required
              />
            </label>
            <label>
              Total amount (MYR)
              <input
                name="amount"
                type="number"
                min="0.01"
                step="0.01"
                required
              />
            </label>
            <div className="modal-actions">
              <button
                type="button"
                className="outline-button"
                onClick={() => setShowForm(false)}
              >
                Cancel
              </button>
              <button type="submit" className="primary-button">
                Save document
              </button>
            </div>
          </form>
        </div>
      )}
      {details && (
        <div
          className="modal-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setDetails(null);
          }}
        >
          <div className="modal">
            <div className="modal-header">
              <div>
                <p className="eyebrow">DOCUMENT DETAILS</p>
                <h2>{details.documentNumber}</h2>
              </div>
              <button className="close-button" onClick={() => setDetails(null)}>
                ×
              </button>
            </div>
            <div className="details-grid">
              <span>
                Contact<strong>{details.contact.name}</strong>
              </span>
              <span>
                Status<strong>{details.status.replace("_", " ")}</strong>
              </span>
              <span>
                Total<strong>{formatAmount(details.totalAmount)}</strong>
              </span>
              <span>
                Outstanding
                <strong>{formatAmount(details.remainingAmount)}</strong>
              </span>
              <span>
                Issue date<strong>{formatDate(details.issueDate)}</strong>
              </span>
              <span>
                Due date
                <strong>
                  {details.dueDate ? formatDate(details.dueDate) : "—"}
                </strong>
              </span>
            </div>
            <div className="document-detail-lines">
              {details.lines.map((line) => (
                <div className="linked-row" key={line.id}>
                  <span>{line.description}</span>
                  <span>
                    {line.quantity} × {formatAmount(line.unitPrice)}
                  </span>
                  <strong>{formatAmount(line.lineTotal)}</strong>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}
      {paymentDocument && (
        <div
          className="modal-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setPaymentDocument(null);
          }}
        >
          <form className="modal" onSubmit={recordPayment}>
            <div className="modal-header">
              <div>
                <p className="eyebrow">RECORD PAYMENT</p>
                <h2>{paymentDocument.documentNumber}</h2>
              </div>
              <button
                type="button"
                className="close-button"
                onClick={() => setPaymentDocument(null)}
              >
                ×
              </button>
            </div>
            <p className="muted">
              Outstanding: {formatAmount(paymentDocument.remainingAmount)}
            </p>
            <div className="form-grid">
              <label>
                Amount
                <input
                  name="amount"
                  type="number"
                  max={paymentDocument.remainingAmount}
                  min="0.01"
                  step="0.01"
                  required
                />
              </label>
              <label>
                Date
                <input
                  name="paymentDate"
                  type="date"
                  defaultValue="2026-11-10"
                  required
                />
              </label>
            </div>
            <label>
              Account
              <select name="account" required>
                <option value="">Select account</option>
                {accounts.map((account) => (
                  <option value={account.id} key={account.id}>
                    {account.name}
                  </option>
                ))}
              </select>
            </label>
            <div className="modal-actions">
              <button
                type="button"
                className="outline-button"
                onClick={() => setPaymentDocument(null)}
              >
                Cancel
              </button>
              <button className="primary-button">Record payment</button>
            </div>
          </form>
        </div>
      )}
    </section>
  );
}

type CustomerPageProps = {
  customers: Customer[];
  invoices: CustomerInvoice[];
  transactions: Transaction[];
  accounts: BusinessAccount[];
  onTransactionAdded: (transaction: Transaction) => void;
  onCustomersChange: (customers: Customer[]) => void;
  onInvoicesChange: (invoices: CustomerInvoice[]) => void;
};

function CustomerPage({
  customers,
  invoices,
  transactions,
  accounts,
  onTransactionAdded,
  onCustomersChange,
  onInvoicesChange,
}: CustomerPageProps) {
  const [query, setQuery] = useState("");
  const [selectedCustomerId, setSelectedCustomerId] = useState<string | null>(
    null,
  );
  const [showCustomerForm, setShowCustomerForm] = useState(false);
  const [showInvoiceForm, setShowInvoiceForm] = useState(false);
  const [showPaymentForm, setShowPaymentForm] =
    useState<CustomerInvoice | null>(null);
  const selectedCustomer =
    customers.find((customer) => customer.id === selectedCustomerId) ?? null;
  const customerInvoices = selectedCustomer
    ? invoices.filter((invoice) => invoice.contactId === selectedCustomer.id)
    : [];
  const customerTransactions = selectedCustomer
    ? transactions.filter(
        (item) =>
          item.customerOrSupplier?.toLowerCase() ===
            selectedCustomer.name.toLowerCase() && item.type === "Income",
      )
    : [];
  const outstanding = customerInvoices.reduce(
    (sum, invoice) => sum + invoice.remainingAmount,
    0,
  );
  const filteredCustomers = customers.filter((customer) =>
    [customer.name, customer.contactPerson, customer.phone].some((value) =>
      value?.toLowerCase().includes(query.toLowerCase()),
    ),
  );

  const saveCustomer = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const draft = {
      name: String(data.get("name")).trim(),
      kind: "CUSTOMER" as const,
      contactPerson: String(data.get("contactPerson")).trim(),
      phone: String(data.get("phone")).trim(),
      address: String(data.get("address")).trim(),
      notes: String(data.get("notes")).trim(),
    };
    let customer: Customer = { id: `local-customer-${Date.now()}`, ...draft };
    try {
      const isEditingDatabaseCustomer = Boolean(
        selectedCustomer && !selectedCustomer.id.startsWith("local-"),
      );
      const response = await fetch("/api/contacts", {
        method: isEditingDatabaseCustomer ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          isEditingDatabaseCustomer
            ? { ...draft, id: selectedCustomer?.id }
            : draft,
        ),
      });
      if (response.ok) customer = (await response.json()) as Customer;
      else if (!selectedCustomer) throw new Error("Customer creation failed.");
    } catch (error) {
      console.error(
        "Unable to save customer to the database. Using browser storage.",
        error,
      );
      if (selectedCustomer) customer = { id: selectedCustomer.id, ...draft };
    }
    onCustomersChange(
      selectedCustomer
        ? customers.map((item) =>
            item.id === selectedCustomer.id ? customer : item,
          )
        : [customer, ...customers],
    );
    setSelectedCustomerId(customer.id);
    setShowCustomerForm(false);
  };

  const deleteCustomer = async (customer: Customer) => {
    if (!window.confirm(`Delete "${customer.name}"?`)) return;
    if (!customer.id.startsWith("local-")) {
      const response = await fetch(
        `/api/contacts?id=${encodeURIComponent(customer.id)}`,
        { method: "DELETE" },
      );
      if (!response.ok) {
        console.error(
          "Unable to delete customer because it is referenced by business records.",
        );
        return;
      }
    }
    onCustomersChange(customers.filter((item) => item.id !== customer.id));
    setSelectedCustomerId(null);
  };

  const createInvoice = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!selectedCustomer) return;
    const data = new FormData(event.currentTarget);
    const amount = Number(data.get("amount"));
    const issueDate = String(data.get("issueDate"));
    const dueDate = addDaysToDateOnly(issueDate, 7);
    if (!dueDate) return;
    const draft = {
      documentNumber: String(data.get("documentNumber")).trim(),
      type: "CUSTOMER_INVOICE",
      contactId: selectedCustomer.id,
      issueDate,
      dueDate,
      totalAmount: amount,
      lines: [
        {
          description: String(data.get("description")).trim(),
          quantity: 1,
          unitPrice: amount,
        },
      ],
    };
    let invoice: CustomerInvoice = {
      id: `local-invoice-${Date.now()}`,
      ...draft,
      dueDate: draft.dueDate,
      paidAmount: 0,
      remainingAmount: amount,
      status: "UNPAID",
      payments: [],
    };
    try {
      if (!selectedCustomer.id.startsWith("local-")) {
        const response = await fetch("/api/invoices", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(draft),
        });
        if (!response.ok) throw new Error("Invoice creation failed.");
        invoice = (await response.json()) as CustomerInvoice;
      }
    } catch (error) {
      console.error(
        "Unable to save invoice to the database. Using browser storage.",
        error,
      );
    }
    onInvoicesChange([invoice, ...invoices]);
    setShowInvoiceForm(false);
    event.currentTarget.reset();
  };

  const recordPayment = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const invoice = showPaymentForm;
    if (!invoice) return;
    const data = new FormData(event.currentTarget);
    const amount = Number(data.get("amount"));
    const accountId = String(data.get("account") || "");
    const account = accounts.find((item) => item.id === accountId);
    if (!amount || amount <= 0 || amount > invoice.remainingAmount) return;
    if (!account) return;
    const payment = {
      id: `local-payment-${Date.now()}`,
      amount,
      paymentDate: String(data.get("paymentDate")),
      account: account.name,
    };
    let savedPayment = payment;
    try {
      if (!invoice.id.startsWith("local-")) {
        const response = await fetch("/api/payments", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            ...payment,
            invoiceId: invoice.id,
            type: "CUSTOMER_PAYMENT",
            accountId: account.id,
          }),
        });
        if (!response.ok) throw new Error("Payment creation failed.");
        const result = (await response.json()) as typeof payment & {
          transaction?: unknown;
        };
        savedPayment = result;
        const transaction = toTransaction(result.transaction);
        if (transaction) onTransactionAdded(transaction);
      }
    } catch (error) {
      console.error(
        "Unable to save payment to the database. Using browser storage.",
        error,
      );
    }
    const paidAmount = invoice.paidAmount + amount;
    onInvoicesChange(
      invoices.map((item) =>
        item.id === invoice.id
          ? {
              ...item,
              paidAmount,
              remainingAmount: invoice.totalAmount - paidAmount,
              status:
                paidAmount === invoice.totalAmount ? "PAID" : "PARTIALLY_PAID",
              payments: [...item.payments, savedPayment],
            }
          : item,
      ),
    );
    setShowPaymentForm(null);
  };

  return (
    <section className="customer-page">
      {!selectedCustomer ? (
        <div className="panel customer-list-card">
          <div className="panel-header">
            <div>
              <h3>Customers</h3>
              <p className="muted">
                {customers.length} customer{customers.length === 1 ? "" : "s"}
              </p>
            </div>
            <button
              className="primary-button"
              onClick={() => setShowCustomerForm(true)}
            >
              ＋ Add customer
            </button>
          </div>
          <div className="product-toolbar">
            <div className="search-field">
              <span>⌕</span>
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search customers..."
                aria-label="Search customers"
              />
            </div>
          </div>
          {filteredCustomers.length ? (
            <div className="customer-list">
              {filteredCustomers.map((customer) => {
                const balance = invoices
                  .filter((invoice) => invoice.contactId === customer.id)
                  .reduce((sum, invoice) => sum + invoice.remainingAmount, 0);
                return (
                  <div className="customer-row" key={customer.id}>
                    <button
                      className="link-button customer-name"
                      onClick={() => setSelectedCustomerId(customer.id)}
                    >
                      <span className="customer-avatar">
                        {customer.name.slice(0, 2).toUpperCase()}
                      </span>
                      <strong>{customer.name}</strong>
                      <small>
                        {customer.contactPerson || "No contact person"}
                      </small>
                    </button>
                    <span className="muted">{customer.phone || "—"}</span>
                    <strong
                      className={balance ? "amount-expense" : "amount-income"}
                    >
                      {formatAmount(balance)}
                    </strong>
                    <button
                      className="text-button"
                      onClick={() => setSelectedCustomerId(customer.id)}
                    >
                      View details
                    </button>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="empty-state">
              <strong>No customers found</strong>
              <p>Start by adding your first customer.</p>
              <button
                className="primary-button"
                onClick={() => setShowCustomerForm(true)}
              >
                ＋ Add customer
              </button>
            </div>
          )}
        </div>
      ) : (
        <>
          <div className="customer-detail-heading">
            <button
              className="back-button"
              onClick={() => setSelectedCustomerId(null)}
            >
              ← Customers
            </button>
            <button
              className="text-button"
              onClick={() => setShowCustomerForm(true)}
            >
              Edit customer
            </button>
            <button
              className="delete-action"
              onClick={() => void deleteCustomer(selectedCustomer)}
            >
              Delete
            </button>
          </div>
          <div className="supplier-overview-grid">
            <article className="panel supplier-profile-card">
              <div className="supplier-profile-heading">
                <div className="supplier-avatar">
                  {selectedCustomer.name.slice(0, 2).toUpperCase()}
                </div>
                <div>
                  <h3>{selectedCustomer.name}</h3>
                  <p className="muted">Customer</p>
                </div>
              </div>
              <div className="supplier-info">
                <span>
                  Contact person
                  <strong>{selectedCustomer.contactPerson || "—"}</strong>
                </span>
                <span>
                  Phone<strong>{selectedCustomer.phone || "—"}</strong>
                </span>
                <span>
                  Address<strong>{selectedCustomer.address || "—"}</strong>
                </span>
              </div>
              {selectedCustomer.notes && (
                <p className="supplier-notes">{selectedCustomer.notes}</p>
              )}
            </article>
            <article className="panel supplier-stat-card">
              <span className="muted">Outstanding balance</span>
              <strong className="amount-expense">
                {formatAmount(outstanding)}
              </strong>
              <p className="muted">Invoices minus payments</p>
            </article>
            <article className="panel supplier-stat-card">
              <span className="muted">Sales received</span>
              <strong className="amount-income">
                {formatAmount(
                  customerTransactions.reduce(
                    (sum, item) => sum + item.amount,
                    0,
                  ),
                )}
              </strong>
              <p className="muted">
                {customerTransactions.length} linked sales
              </p>
            </article>
          </div>
          <div className="panel products-card">
            <div className="panel-header product-catalog-header">
              <div>
                <h3>Invoice history</h3>
                <p className="muted">Customer invoices and payments</p>
              </div>
              <button
                className="primary-button"
                onClick={() => setShowInvoiceForm(true)}
              >
                ＋ Add invoice
              </button>
            </div>
            {customerInvoices.length ? (
              customerInvoices.map((invoice) => (
                <div className="invoice-row" key={invoice.id}>
                  <div>
                    <strong>{invoice.documentNumber}</strong>
                    <span className="muted">
                      Due {invoice.dueDate ? formatDate(invoice.dueDate) : "—"}
                    </span>
                  </div>
                  <span
                    className={`status-pill ${invoice.status.toLowerCase()}`}
                  >
                    {invoice.status.replace("_", " ")}
                  </span>
                  <strong>{formatAmount(invoice.totalAmount)}</strong>
                  <span className="amount-expense">
                    Due {formatAmount(invoice.remainingAmount)}
                  </span>
                  <button
                    className="text-button"
                    onClick={() => setShowPaymentForm(invoice)}
                  >
                    Record payment
                  </button>
                </div>
              ))
            ) : (
              <div className="empty-state">
                <strong>No invoices yet</strong>
                <p>Create an invoice to begin tracking this customer.</p>
              </div>
            )}
          </div>
          <div className="panel linked-transactions-card">
            <div className="panel-header">
              <div>
                <h3>Sales history</h3>
                <p className="muted">
                  Income transactions linked to this customer
                </p>
              </div>
            </div>
            {customerTransactions.length ? (
              customerTransactions.map((transaction) => (
                <div className="linked-row" key={transaction.id}>
                  <span>{transaction.description}</span>
                  <span className="muted">{formatDate(transaction.date)}</span>
                  <strong className="amount-income">
                    + {formatAmount(transaction.amount)}
                  </strong>
                </div>
              ))
            ) : (
              <div className="empty-state">
                <strong>No sales history</strong>
                <p>Linked sales transactions will appear here.</p>
              </div>
            )}
          </div>
        </>
      )}
      {showCustomerForm && (
        <div
          className="modal-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget)
              setShowCustomerForm(false);
          }}
        >
          <form className="modal" onSubmit={saveCustomer}>
            <div className="modal-header">
              <div>
                <p className="eyebrow">CUSTOMER DETAILS</p>
                <h2>{selectedCustomer ? "Edit customer" : "Add customer"}</h2>
              </div>
              <button
                type="button"
                className="close-button"
                onClick={() => setShowCustomerForm(false)}
              >
                ×
              </button>
            </div>
            <label>
              Business name
              <input
                name="name"
                defaultValue={selectedCustomer?.name}
                required
              />
            </label>
            <div className="form-grid">
              <label>
                Contact person
                <input
                  name="contactPerson"
                  defaultValue={selectedCustomer?.contactPerson ?? ""}
                />
              </label>
              <label>
                Phone
                <input
                  name="phone"
                  defaultValue={selectedCustomer?.phone ?? ""}
                />
              </label>
            </div>
            <label>
              Address
              <input
                name="address"
                defaultValue={selectedCustomer?.address ?? ""}
              />
            </label>
            <label>
              Notes
              <textarea
                name="notes"
                defaultValue={selectedCustomer?.notes ?? ""}
                rows={3}
              />
            </label>
            <p className="muted">Default payment terms: 7 days</p>
            <div className="modal-actions">
              <button
                type="button"
                className="outline-button"
                onClick={() => setShowCustomerForm(false)}
              >
                Cancel
              </button>
              <button type="submit" className="primary-button">
                Save customer
              </button>
            </div>
          </form>
        </div>
      )}
      {showInvoiceForm && (
        <div
          className="modal-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setShowInvoiceForm(false);
          }}
        >
          <form className="modal" onSubmit={createInvoice}>
            <div className="modal-header">
              <div>
                <p className="eyebrow">CUSTOMER INVOICE</p>
                <h2>Add invoice</h2>
              </div>
              <button
                type="button"
                className="close-button"
                onClick={() => setShowInvoiceForm(false)}
              >
                ×
              </button>
            </div>
            <label>
              Document number
              <input name="documentNumber" placeholder="INV-0001" required />
            </label>
            <div className="form-grid">
              <label>
                Issue date
                <input
                  name="issueDate"
                  type="date"
                  defaultValue="2026-11-10"
                  required
                />
              </label>
              <label>
                Total amount (MYR)
                <input
                  name="amount"
                  type="number"
                  min="0.01"
                  step="0.01"
                  required
                />
              </label>
            </div>
            <label>
              Description
              <input
                name="description"
                placeholder="Goods or services supplied"
                required
              />
            </label>
            <p className="muted">
              Due date will be set to 7 days after issue date.
            </p>
            <div className="modal-actions">
              <button
                type="button"
                className="outline-button"
                onClick={() => setShowInvoiceForm(false)}
              >
                Cancel
              </button>
              <button type="submit" className="primary-button">
                Save invoice
              </button>
            </div>
          </form>
        </div>
      )}
      {showPaymentForm && (
        <div
          className="modal-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setShowPaymentForm(null);
          }}
        >
          <form className="modal" onSubmit={recordPayment}>
            <div className="modal-header">
              <div>
                <p className="eyebrow">CUSTOMER PAYMENT</p>
                <h2>{showPaymentForm.documentNumber}</h2>
              </div>
              <button
                type="button"
                className="close-button"
                onClick={() => setShowPaymentForm(null)}
              >
                ×
              </button>
            </div>
            <p className="muted">
              Remaining balance: {formatAmount(showPaymentForm.remainingAmount)}
            </p>
            <div className="form-grid">
              <label>
                Payment amount
                <input
                  name="amount"
                  type="number"
                  min="0.01"
                  max={showPaymentForm.remainingAmount}
                  step="0.01"
                  required
                />
              </label>
              <label>
                Payment date
                <input
                  name="paymentDate"
                  type="date"
                  defaultValue="2026-11-10"
                  required
                />
              </label>
            </div>
            <label>
              Payment account
              <select name="account" required>
                <option value="">Select account</option>
                {accounts.map((account) => (
                  <option value={account.id} key={account.id}>
                    {account.name}
                  </option>
                ))}
              </select>
            </label>
            <div className="modal-actions">
              <button
                type="button"
                className="outline-button"
                onClick={() => setShowPaymentForm(null)}
              >
                Cancel
              </button>
              <button type="submit" className="primary-button">
                Record payment
              </button>
            </div>
          </form>
        </div>
      )}
    </section>
  );
}

type SupplierPageProps = {
  supplier: Supplier;
  transactions: Transaction[];
  onSupplierChange: (supplier: Supplier) => void;
};

type AccountsPageProps = {
  accounts: BusinessAccount[];
  transactions: Transaction[];
  onAccountsChange: (accounts: BusinessAccount[]) => void;
};

function AccountsPage({
  accounts,
  transactions,
  onAccountsChange,
}: AccountsPageProps) {
  const [showForm, setShowForm] = useState(false);
  const [editing, setEditing] = useState<BusinessAccount | null>(null);
  const [selected, setSelected] = useState<BusinessAccount | null>(null);

  const saveAccount = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const draft = {
      name: String(data.get("name")).trim(),
      type: String(data.get("type")),
      bankName: String(data.get("bankName")).trim(),
      openingBalance: Number(data.get("openingBalance")),
      manualAdjustment: Number(data.get("manualAdjustment") || 0),
      notes: String(data.get("notes")).trim(),
    };
    if (
      !draft.name ||
      !Number.isFinite(draft.openingBalance) ||
      draft.openingBalance < 0
    )
      return;
    let account: BusinessAccount = {
      id: editing?.id ?? `local-account-${Date.now()}`,
      ...draft,
      type: draft.type as BusinessAccount["type"],
      currency: "MYR",
      currentBalance: draft.openingBalance + draft.manualAdjustment,
    };
    try {
      const response = await fetch("/api/accounts", {
        method: editing && !editing.id.startsWith("local-") ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(editing ? { ...draft, id: editing.id } : draft),
      });
      if (response.ok) account = (await response.json()) as BusinessAccount;
      else if (editing && !editing.id.startsWith("local-"))
        throw new Error("Account update failed.");
    } catch (error) {
      console.error(
        "Unable to save account to the database. Using browser storage.",
        error,
      );
    }
    onAccountsChange(
      editing
        ? accounts.map((item) => (item.id === editing.id ? account : item))
        : [...accounts, account],
    );
    setShowForm(false);
    setEditing(null);
  };

  const deleteAccount = async (account: BusinessAccount) => {
    if (!window.confirm(`Delete "${account.name}"?`)) return;
    if (!account.id.startsWith("local-")) {
      const response = await fetch(
        `/api/accounts?id=${encodeURIComponent(account.id)}`,
        { method: "DELETE" },
      );
      if (!response.ok) {
        console.error(
          "Unable to delete account because it has linked transactions.",
        );
        return;
      }
    }
    onAccountsChange(accounts.filter((item) => item.id !== account.id));
    if (selected?.id === account.id) setSelected(null);
  };

  const accountTransactions = selected
    ? transactions.filter((item) =>
        item.accountId
          ? item.accountId === selected.id
          : item.account === selected.name,
      )
    : [];
  return (
    <section className="accounts-page">
      {!selected ? (
        <div className="panel account-list-card">
          <div className="panel-header">
            <div>
              <h3>Cash and bank accounts</h3>
              <p className="muted">
                {accounts.length} active accounts · Transfers are not included
                yet
              </p>
            </div>
            <button
              className="primary-button"
              onClick={() => {
                setEditing(null);
                setShowForm(true);
              }}
            >
              ＋ Add account
            </button>
          </div>
          <div className="account-management-list">
            {accounts.map((account) => (
              <div className="account-management-row" key={account.id}>
                <div
                  className={`account-logo ${account.type === "BANK" ? "maybank" : "cimb"}`}
                >
                  {account.type === "BANK" ? "B" : "C"}
                </div>
                <button
                  className="link-button account-management-name"
                  onClick={() => setSelected(account)}
                >
                  <strong>{account.name}</strong>
                  <small>
                    {account.bankName || "Cash account"} ·{" "}
                    {account.type === "BANK" ? "Bank account" : "Cash"}
                  </small>
                </button>
                <strong>{formatAmount(account.currentBalance)}</strong>
                <span className="row-actions">
                  <button
                    onClick={() => {
                      setEditing(account);
                      setShowForm(true);
                    }}
                  >
                    Edit
                  </button>
                  <button
                    className="delete-action"
                    onClick={() => void deleteAccount(account)}
                  >
                    Delete
                  </button>
                </span>
              </div>
            ))}
          </div>
        </div>
      ) : (
        <>
          <div className="customer-detail-heading">
            <button className="back-button" onClick={() => setSelected(null)}>
              ← Accounts
            </button>
            <button
              className="text-button"
              onClick={() => {
                setEditing(selected);
                setShowForm(true);
              }}
            >
              Edit account
            </button>
          </div>
          <div className="supplier-overview-grid">
            <article className="panel supplier-profile-card">
              <div className="supplier-profile-heading">
                <div className="supplier-avatar">ₘ</div>
                <div>
                  <h3>{selected.name}</h3>
                  <p className="muted">
                    {selected.bankName || "Cash account"} ·{" "}
                    {selected.type === "BANK" ? "Bank account" : "Cash"}
                  </p>
                </div>
              </div>
              <div className="supplier-info">
                <span>
                  Opening balance
                  <strong>{formatAmount(selected.openingBalance)}</strong>
                </span>
                <span>
                  Manual adjustment
                  <strong>{formatAmount(selected.manualAdjustment)}</strong>
                </span>
                <span>
                  Currency<strong>{selected.currency}</strong>
                </span>
              </div>
            </article>
            <article className="panel supplier-stat-card">
              <span className="muted">Current balance</span>
              <strong
                className={
                  selected.currentBalance >= 0
                    ? "amount-income"
                    : "amount-expense"
                }
              >
                {formatAmount(selected.currentBalance)}
              </strong>
              <p className="muted">Calculated from linked activity</p>
            </article>
          </div>
          <div className="panel linked-transactions-card">
            <div className="panel-header">
              <div>
                <h3>Account transactions</h3>
                <p className="muted">Transactions using {selected.name}</p>
              </div>
              <span className="list-total">
                {accountTransactions.length} records
              </span>
            </div>
            {accountTransactions.length ? (
              accountTransactions.map((transaction) => (
                <div className="linked-row" key={transaction.id}>
                  <span>{transaction.description}</span>
                  <span className="muted">{formatDate(transaction.date)}</span>
                  <strong
                    className={
                      transaction.type === "Income"
                        ? "amount-income"
                        : "amount-expense"
                    }
                  >
                    {transaction.type === "Income" ? "+" : "−"}{" "}
                    {formatAmount(transaction.amount)}
                  </strong>
                </div>
              ))
            ) : (
              <div className="empty-state">
                <strong>No linked transactions</strong>
                <p>Transactions assigned to this account will appear here.</p>
              </div>
            )}
          </div>
        </>
      )}
      {showForm && (
        <div
          className="modal-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) {
              setShowForm(false);
              setEditing(null);
            }
          }}
        >
          <form className="modal" onSubmit={saveAccount}>
            <div className="modal-header">
              <div>
                <p className="eyebrow">BUSINESS ACCOUNT</p>
                <h2>{editing ? "Edit account" : "Add account"}</h2>
              </div>
              <button
                type="button"
                className="close-button"
                onClick={() => {
                  setShowForm(false);
                  setEditing(null);
                }}
              >
                ×
              </button>
            </div>
            <label>
              Account name
              <input
                name="name"
                defaultValue={editing?.name}
                placeholder="e.g. Maybank Current"
                required
              />
            </label>
            <div className="form-grid">
              <label>
                Account type
                <select name="type" defaultValue={editing?.type || "BANK"}>
                  <option value="BANK">Bank account</option>
                  <option value="CASH">Cash</option>
                </select>
              </label>
              <label>
                Bank name
                <input
                  name="bankName"
                  defaultValue={editing?.bankName ?? ""}
                  placeholder="Optional"
                />
              </label>
            </div>
            <div className="form-grid">
              <label>
                Opening balance
                <input
                  name="openingBalance"
                  type="number"
                  min="0"
                  step="0.01"
                  defaultValue={editing?.openingBalance ?? 0}
                  required
                />
              </label>
              <label>
                Manual adjustment
                <input
                  name="manualAdjustment"
                  type="number"
                  step="0.01"
                  defaultValue={editing?.manualAdjustment ?? 0}
                />
              </label>
            </div>
            <label>
              Notes
              <textarea
                name="notes"
                defaultValue={editing?.notes ?? ""}
                rows={3}
              />
            </label>
            <div className="modal-actions">
              <button
                type="button"
                className="outline-button"
                onClick={() => {
                  setShowForm(false);
                  setEditing(null);
                }}
              >
                Cancel
              </button>
              <button className="primary-button">Save account</button>
            </div>
          </form>
        </div>
      )}
    </section>
  );
}

function SupplierPage({
  supplier,
  transactions,
  onSupplierChange,
}: SupplierPageProps) {
  const [query, setQuery] = useState("");
  const [showSupplierForm, setShowSupplierForm] = useState(false);
  const [showProductForm, setShowProductForm] = useState(false);
  const [isImportingSupplier, setIsImportingSupplier] = useState(false);
  const [supplierImportError, setSupplierImportError] = useState("");
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [productFormError, setProductFormError] = useState("");
  const [stockMovementForm, setStockMovementForm] = useState<{
    product: Product;
    type: StockMovement["type"];
  } | null>(null);
  const [historyProduct, setHistoryProduct] = useState<Product | null>(null);
  const [stockMovements, setStockMovements] = useState<StockMovement[]>([]);
  const [localStockMovements, setLocalStockMovements] = useState(
    loadLocalStockMovements,
  );
  const [movementError, setMovementError] = useState("");
  const [historyError, setHistoryError] = useState("");
  const supplierTransactions = transactions.filter(
    (item) =>
      item.customerOrSupplier?.toLowerCase() === supplier.name.toLowerCase() ||
      item.category === "Suppliers",
  );
  const totalPurchases = supplierTransactions
    .filter((item) => item.type === "Expense")
    .reduce((sum, item) => sum + item.amount, 0);
  const filteredProducts = supplier.products.filter((product) =>
    product.name.toLowerCase().includes(query.toLowerCase()),
  );

  useEffect(() => {
    if (!historyProduct) return;
    let cancelled = false;
    const loadHistory = async () => {
      setHistoryError("");
      try {
        const response = await fetch(
          `/api/stock-movements?productId=${encodeURIComponent(historyProduct.id)}`,
        );
        if (!response.ok)
          throw new Error("Unable to load stock movement history.");
        const savedMovements = (await response.json()) as StockMovement[];
        if (!cancelled) {
          setStockMovements(
            [
              ...savedMovements,
              ...localStockMovements.filter(
                (movement) => movement.productId === historyProduct.id,
              ),
            ].sort((a, b) => b.movementDate.localeCompare(a.movementDate)),
          );
        }
      } catch (error) {
        console.error("Unable to load stock movement history.", error);
        if (!cancelled) {
          const localMovements = localStockMovements.filter(
            (movement) => movement.productId === historyProduct.id,
          );
          setStockMovements(localMovements);
          setHistoryError(
            localMovements.length
              ? ""
              : "Stock movement history is unavailable while the database is offline.",
          );
        }
      }
    };
    void loadHistory();
    return () => {
      cancelled = true;
    };
  }, [historyProduct, localStockMovements]);

  const saveSupplier = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const updated = {
      ...supplier,
      name: String(data.get("name")).trim(),
      contactPerson: String(data.get("contactPerson")).trim(),
      phone: String(data.get("phone")).trim(),
      address: String(data.get("address")).trim(),
      notes: String(data.get("notes")).trim(),
    };
    try {
      if (!supplier.id.startsWith("local-")) {
        const response = await fetch("/api/contacts", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(updated),
        });
        if (!response.ok) throw new Error("Supplier update failed.");
        const saved = (await response.json()) as Supplier;
        onSupplierChange({ ...saved, products: supplier.products });
      } else {
        onSupplierChange(updated);
      }
    } catch (error) {
      console.error(
        "Unable to save supplier to the database. Using browser storage.",
        error,
      );
      onSupplierChange(updated);
    }
    setShowSupplierForm(false);
  };

  const importLocalSupplier = async () => {
    if (!supplier.id.startsWith("local-")) return;
    setIsImportingSupplier(true);
    setSupplierImportError("");

    const products = supplier.products.map((product) => {
      const movements = localStockMovements
        .filter((movement) => movement.productId === product.id)
        .map((movement) => ({
          type: movement.type,
          quantity: movement.quantity,
          movementDate: movement.movementDate,
          reason: movement.reason,
          reference: movement.reference ?? null,
        }));
      const recordedBalance = calculateStockOnHand(movements);
      const balanceDifference =
        Math.round((product.stockOnHand - recordedBalance) * 1000) / 1000;

      if (balanceDifference !== 0) {
        movements.push({
          type: balanceDifference > 0 ? "IN" : "OUT",
          quantity: Math.abs(balanceDifference),
          movementDate: todayInMalaysia(),
          reason: "Opening stock balance imported from browser storage",
          reference: null,
        });
      }

      return {
        sourceId: product.id,
        name: product.name,
        unit: product.unit,
        stockOnHand: product.stockOnHand,
        movements,
      };
    });

    try {
      const response = await fetch("/api/suppliers/import-local", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sourceId: supplier.id,
          name: supplier.name,
          contactPerson: supplier.contactPerson ?? "",
          phone: supplier.phone ?? "",
          address: supplier.address ?? "",
          notes: supplier.notes ?? "",
          products,
        }),
      });
      const result = (await response.json()) as {
        error?: string;
        supplier?: Supplier;
      };
      if (!response.ok || !result.supplier) {
        setSupplierImportError(
          result.error || "Unable to save supplier data to the database.",
        );
        return;
      }

      const localProductIds = new Set(
        supplier.products.map((product) => product.id),
      );
      const remainingMovements = localStockMovements.filter(
        (movement) => !localProductIds.has(movement.productId),
      );
      try {
        window.localStorage.setItem(
          stockMovementsStorageKey,
          JSON.stringify(remainingMovements),
        );
      } catch (error) {
        console.error(
          "Unable to remove imported stock movements from browser storage.",
          error,
        );
      }
      setLocalStockMovements(remainingMovements);
      onSupplierChange(result.supplier);
    } catch (error) {
      console.error("Unable to import supplier data into the database.", error);
      setSupplierImportError(
        "Unable to reach the database. Supplier data was not imported.",
      );
    } finally {
      setIsImportingSupplier(false);
    }
  };

  const saveProduct = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(event.currentTarget);
    const name = String(data.get("name")).trim();
    const unit = String(data.get("unit")).trim();
    if (!name || !unit) return;
    setProductFormError("");

    if (editingProduct) {
      const updatedProduct = { ...editingProduct, name, unit };
      if (
        editingProduct.unit !== unit &&
        localStockMovements.some(
          (movement) => movement.productId === editingProduct.id,
        )
      ) {
        setProductFormError(
          "The stock unit cannot be changed after stock movements are recorded.",
        );
        return;
      }

      if (!editingProduct.id.startsWith("local-")) {
        try {
          const response = await fetch("/api/products", {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              id: editingProduct.id,
              supplierId: supplier.id,
              name,
              unit,
            }),
          });
          const result = (await response.json()) as Product & {
            error?: string;
          };
          if (!response.ok) {
            setProductFormError(result.error || "Unable to update product.");
            return;
          }
          Object.assign(updatedProduct, result);
        } catch (error) {
          console.error("Unable to update product in the database.", error);
          setProductFormError(
            "Unable to reach the database. Product was not updated.",
          );
          return;
        }
      }

      onSupplierChange({
        ...supplier,
        products: supplier.products.map((item) =>
          item.id === editingProduct.id ? updatedProduct : item,
        ),
      });
      setShowProductForm(false);
      setEditingProduct(null);
      form.reset();
      return;
    }

    let product: Product = {
      id: `local-product-${Date.now()}`,
      name,
      supplierId: supplier.id,
      unit,
      stockOnHand: 0,
    };
    try {
      if (!supplier.id.startsWith("local-")) {
        const response = await fetch("/api/products", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name, unit, supplierId: supplier.id }),
        });
        if (!response.ok) throw new Error("Product creation failed.");
        product = (await response.json()) as Product;
      }
    } catch (error) {
      console.error(
        "Unable to save product to the database. Using browser storage.",
        error,
      );
    }
    onSupplierChange({
      ...supplier,
      products: [product, ...supplier.products],
    });
    setShowProductForm(false);
    form.reset();
  };

  const recordStockMovement = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!stockMovementForm) return;
    const data = new FormData(event.currentTarget);
    const quantity = Number(data.get("quantity"));
    const movementDate = String(data.get("movementDate"));
    const reason = String(data.get("reason")).trim();
    const reference = String(data.get("reference")).trim();
    const { product, type } = stockMovementForm;
    setMovementError("");

    if (!isValidStockQuantity(quantity) || !reason) {
      setMovementError(
        "Enter a positive quantity with up to 3 decimal places and a reason.",
      );
      return;
    }
    if (type === "OUT" && !isStockOutAllowed(product.stockOnHand, quantity)) {
      setMovementError(
        `Only ${product.stockOnHand} ${product.unit} available.`,
      );
      return;
    }

    let stockOnHand: number;
    if (product.id.startsWith("local-")) {
      const movement: StockMovement = {
        id: `local-movement-${Date.now()}`,
        productId: product.id,
        type,
        quantity,
        movementDate,
        reason,
        reference: reference || null,
      };
      stockOnHand = calculateStockOnHand([
        { type: "IN", quantity: product.stockOnHand },
        { type, quantity },
      ]);
      const updatedMovements = [movement, ...localStockMovements];
      try {
        window.localStorage.setItem(
          stockMovementsStorageKey,
          JSON.stringify(updatedMovements),
        );
      } catch (error) {
        console.error(
          "Unable to save stock movements to browser storage.",
          error,
        );
        setMovementError("The movement could not be saved to browser storage.");
        return;
      }
      setLocalStockMovements(updatedMovements);
    } else {
      try {
        const response = await fetch("/api/stock-movements", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            productId: product.id,
            type,
            quantity,
            movementDate,
            reason,
            reference,
          }),
        });
        const result = (await response.json()) as {
          error?: string;
          movement?: StockMovement;
          stockOnHand?: number;
        };
        if (
          !response.ok ||
          !result.movement ||
          typeof result.stockOnHand !== "number"
        ) {
          setMovementError(result.error || "Unable to record stock movement.");
          return;
        }
        stockOnHand = result.stockOnHand;
      } catch (error) {
        console.error(
          "Unable to record stock movement in the database.",
          error,
        );
        setMovementError(
          "Unable to reach the database. The stock movement was not recorded.",
        );
        return;
      }
    }

    onSupplierChange({
      ...supplier,
      products: supplier.products.map((item) =>
        item.id === product.id ? { ...item, stockOnHand } : item,
      ),
    });
    setStockMovementForm(null);
  };

  const deleteProduct = (product: Product) => {
    if (window.confirm(`Remove "${product.name}" from the catalog?`)) {
      onSupplierChange({
        ...supplier,
        products: supplier.products.filter((item) => item.id !== product.id),
      });
    }
  };

  return (
    <section className="supplier-page">
      <div className="supplier-overview-grid">
        <article className="panel supplier-profile-card">
          <div className="supplier-profile-heading">
            <div className="supplier-avatar">PF</div>
            <div>
              <h3>{supplier.name}</h3>
              <p className="muted">Primary supplier</p>
            </div>
            <button
              className="text-button"
              onClick={() => setShowSupplierForm(true)}
            >
              Edit
            </button>
          </div>
          <div className="supplier-info">
            <span>
              Contact person<strong>{supplier.contactPerson || "—"}</strong>
            </span>
            <span>
              Phone<strong>{supplier.phone || "—"}</strong>
            </span>
            <span>
              Address<strong>{supplier.address || "—"}</strong>
            </span>
          </div>
          {supplier.notes && <p className="supplier-notes">{supplier.notes}</p>}
        </article>
        <article className="panel supplier-stat-card">
          <span className="muted">Total purchases</span>
          <strong>{formatAmount(totalPurchases)}</strong>
          <p className="muted">
            {supplierTransactions.length} linked transaction
            {supplierTransactions.length === 1 ? "" : "s"}
          </p>
        </article>
        <article className="panel supplier-stat-card">
          <span className="muted">Products</span>
          <strong>{supplier.products.length}</strong>
          <p className="muted">Active catalog items</p>
        </article>
      </div>
      <div className="panel products-card">
        <div className="panel-header">
          <div>
            <h3>Product catalog</h3>
            <p className="muted">
              Products supplied by {supplier.name}
              {supplier.id.startsWith("local-")
                ? " · Saved in this browser"
                : ""}
            </p>
          </div>
          <div className="product-catalog-actions">
            {supplier.id.startsWith("local-") && (
              <button
                className="outline-button"
                onClick={() => void importLocalSupplier()}
                disabled={isImportingSupplier}
              >
                {isImportingSupplier
                  ? "Saving to database..."
                  : "Save supplier & products to database"}
              </button>
            )}
            <button
              className="primary-button"
              onClick={() => {
                setEditingProduct(null);
                setProductFormError("");
                setShowProductForm(true);
              }}
            >
              ＋ Add product
            </button>
          </div>
        </div>
        {supplierImportError && (
          <p className="form-error" role="alert">
            {supplierImportError}
          </p>
        )}
        <div className="product-toolbar">
          <div className="search-field">
            <span>⌕</span>
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search products..."
              aria-label="Search products"
            />
          </div>
        </div>
        {filteredProducts.length ? (
          <div className="product-list">
            {filteredProducts.map((product) => (
              <div className="product-row" key={product.id}>
                <div className="product-icon">▦</div>
                <div className="product-name">
                  <strong>{product.name}</strong>
                  <small>
                    {product.stockOnHand.toLocaleString("en-MY", {
                      maximumFractionDigits: 3,
                    })}{" "}
                    {product.unit} on hand
                  </small>
                </div>
                <div className="product-actions">
                  <button
                    className="text-button"
                    onClick={() => {
                      setMovementError("");
                      setStockMovementForm({ product, type: "IN" });
                    }}
                  >
                    Stock in
                  </button>
                  <button
                    className="text-button"
                    onClick={() => {
                      setMovementError("");
                      setStockMovementForm({ product, type: "OUT" });
                    }}
                  >
                    Stock out
                  </button>
                  <button
                    className="text-button"
                    onClick={() => setHistoryProduct(product)}
                  >
                    History
                  </button>
                  <button
                    className="text-button"
                    onClick={() => {
                      setEditingProduct(product);
                      setProductFormError("");
                      setShowProductForm(true);
                    }}
                  >
                    Edit
                  </button>
                  <button
                    className="delete-action"
                    onClick={() => deleteProduct(product)}
                  >
                    Remove
                  </button>
                </div>
              </div>
            ))}
          </div>
        ) : (
          <div className="empty-state">
            <strong>No products found</strong>
            <p>Try a different search or add a product.</p>
          </div>
        )}
      </div>
      <div className="panel linked-transactions-card">
        <div className="panel-header">
          <div>
            <h3>Linked purchase activity</h3>
            <p className="muted">
              Recent transactions associated with this supplier
            </p>
          </div>
          <span className="list-total">
            {supplierTransactions.length} records
          </span>
        </div>
        {supplierTransactions.length ? (
          supplierTransactions.slice(0, 5).map((transaction) => (
            <div className="linked-row" key={transaction.id}>
              <span>{transaction.description}</span>
              <span className="muted">{formatDate(transaction.date)}</span>
              <strong className="amount-expense">
                − {formatAmount(transaction.amount)}
              </strong>
            </div>
          ))
        ) : (
          <div className="empty-state">
            <strong>No linked transactions</strong>
            <p>Supplier transactions will appear here.</p>
          </div>
        )}
      </div>
      {showSupplierForm && (
        <div
          className="modal-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget)
              setShowSupplierForm(false);
          }}
        >
          <form className="modal" onSubmit={saveSupplier}>
            <div className="modal-header">
              <div>
                <p className="eyebrow">SUPPLIER DETAILS</p>
                <h2>Edit supplier</h2>
              </div>
              <button
                type="button"
                className="close-button"
                onClick={() => setShowSupplierForm(false)}
              >
                ×
              </button>
            </div>
            <label>
              Business name
              <input name="name" defaultValue={supplier.name} required />
            </label>
            <div className="form-grid">
              <label>
                Contact person
                <input
                  name="contactPerson"
                  defaultValue={supplier.contactPerson ?? ""}
                />
              </label>
              <label>
                Phone
                <input name="phone" defaultValue={supplier.phone ?? ""} />
              </label>
            </div>
            <label>
              Address
              <input name="address" defaultValue={supplier.address ?? ""} />
            </label>
            <label>
              Notes
              <textarea
                name="notes"
                defaultValue={supplier.notes ?? ""}
                rows={3}
              />
            </label>
            <div className="modal-actions">
              <button
                type="button"
                className="outline-button"
                onClick={() => setShowSupplierForm(false)}
              >
                Cancel
              </button>
              <button type="submit" className="primary-button">
                Save supplier
              </button>
            </div>
          </form>
        </div>
      )}
      {showProductForm && (
        <div
          className="modal-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) {
              setShowProductForm(false);
              setEditingProduct(null);
            }
          }}
        >
          <form className="modal" onSubmit={saveProduct}>
            <div className="modal-header">
              <div>
                <p className="eyebrow">PRODUCT CATALOG</p>
                <h2>{editingProduct ? "Edit product" : "Add product"}</h2>
              </div>
              <button
                type="button"
                className="close-button"
                onClick={() => {
                  setShowProductForm(false);
                  setEditingProduct(null);
                }}
              >
                ×
              </button>
            </div>
            <label>
              Product name
              <input
                name="name"
                placeholder="e.g. Premium Cooking Oil 5L"
                defaultValue={editingProduct?.name ?? ""}
                required
              />
            </label>
            <label>
              Stock unit
              <input
                name="unit"
                placeholder="e.g. bottle, kg, carton"
                maxLength={32}
                defaultValue={editingProduct?.unit ?? ""}
                required
              />
            </label>
            {productFormError && (
              <p className="form-error" role="alert">
                {productFormError}
              </p>
            )}
            <div className="modal-actions">
              <button
                type="button"
                className="outline-button"
                onClick={() => {
                  setShowProductForm(false);
                  setEditingProduct(null);
                }}
              >
                Cancel
              </button>
              <button type="submit" className="primary-button">
                {editingProduct ? "Save changes" : "Add product"}
              </button>
            </div>
          </form>
        </div>
      )}
      {stockMovementForm && (
        <div
          className="modal-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget)
              setStockMovementForm(null);
          }}
        >
          <form className="modal" onSubmit={recordStockMovement}>
            <div className="modal-header">
              <div>
                <p className="eyebrow">INVENTORY MOVEMENT</p>
                <h2>Stock {stockMovementForm.type === "IN" ? "in" : "out"}</h2>
                <p className="muted">
                  {stockMovementForm.product.name} ·{" "}
                  {stockMovementForm.product.stockOnHand}{" "}
                  {stockMovementForm.product.unit} available
                </p>
              </div>
              <button
                type="button"
                className="close-button"
                onClick={() => setStockMovementForm(null)}
              >
                ×
              </button>
            </div>
            <div className="form-grid">
              <label>
                Quantity ({stockMovementForm.product.unit})
                <input
                  name="quantity"
                  type="number"
                  min="0.001"
                  max={
                    stockMovementForm.type === "OUT"
                      ? stockMovementForm.product.stockOnHand
                      : undefined
                  }
                  step="0.001"
                  required
                />
              </label>
              <label>
                Date
                <input
                  name="movementDate"
                  type="date"
                  defaultValue={todayInMalaysia()}
                  required
                />
              </label>
            </div>
            <label>
              Reason
              <input
                name="reason"
                maxLength={200}
                placeholder={
                  stockMovementForm.type === "IN"
                    ? "e.g. Received from supplier"
                    : "e.g. Sold to customer"
                }
                required
              />
            </label>
            <label>
              Reference (optional)
              <input
                name="reference"
                maxLength={100}
                placeholder="e.g. bill or invoice number"
              />
            </label>
            {movementError && (
              <p className="form-error" role="alert">
                {movementError}
              </p>
            )}
            <div className="modal-actions">
              <button
                type="button"
                className="outline-button"
                onClick={() => setStockMovementForm(null)}
              >
                Cancel
              </button>
              <button type="submit" className="primary-button">
                Record stock {stockMovementForm.type === "IN" ? "in" : "out"}
              </button>
            </div>
          </form>
        </div>
      )}
      {historyProduct && (
        <div
          className="modal-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setHistoryProduct(null);
          }}
        >
          <div className="modal stock-history-modal">
            <div className="modal-header">
              <div>
                <p className="eyebrow">INVENTORY HISTORY</p>
                <h2>{historyProduct.name}</h2>
                <p className="muted">
                  Current stock: {historyProduct.stockOnHand}{" "}
                  {historyProduct.unit}
                </p>
              </div>
              <button
                type="button"
                className="close-button"
                onClick={() => setHistoryProduct(null)}
              >
                ×
              </button>
            </div>
            {historyError && (
              <p className="form-error" role="alert">
                {historyError}
              </p>
            )}
            {stockMovements.length ? (
              <div className="stock-history-list">
                {stockMovements.map((movement) => (
                  <div className="stock-history-row" key={movement.id}>
                    <span
                      className={
                        movement.type === "IN"
                          ? "amount-income"
                          : "amount-expense"
                      }
                    >
                      {movement.type === "IN" ? "+" : "−"}
                      {movement.quantity} {historyProduct.unit}
                    </span>
                    <span>
                      {movement.reason}
                      {movement.reference ? ` · ${movement.reference}` : ""}
                    </span>
                    <span className="muted">
                      {formatDate(movement.movementDate)}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              !historyError && (
                <div className="empty-state">
                  <strong>No stock movements yet</strong>
                  <p>
                    Recorded stock-in and stock-out activity will appear here.
                  </p>
                </div>
              )
            )}
            <div className="modal-actions">
              <button
                type="button"
                className="outline-button"
                onClick={() => setHistoryProduct(null)}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

type TransactionListProps = {
  search: string;
  setSearch: (value: string) => void;
  typeFilter: "All" | TransactionType;
  setTypeFilter: (value: "All" | TransactionType) => void;
  categoryFilter: string;
  setCategoryFilter: (value: string) => void;
  accountFilter: string;
  setAccountFilter: (value: string) => void;
  sortOrder: string;
  setSortOrder: (value: string) => void;
  pageSize: number;
  setPageSize: (value: number) => void;
  page: number;
  setPage: (value: number) => void;
  pageCount: number;
  transactions: Transaction[];
  totalTransactions: number;
  categories: string[];
  accounts: string[];
  onReset: () => void;
  onView: (transaction: Transaction) => void;
  onEdit: (transaction: Transaction) => void;
  onDelete: (transaction: Transaction) => void;
  onDuplicate: (transaction: Transaction) => void;
};

function TransactionList({
  search,
  setSearch,
  typeFilter,
  setTypeFilter,
  categoryFilter,
  setCategoryFilter,
  accountFilter,
  setAccountFilter,
  sortOrder,
  setSortOrder,
  pageSize,
  setPageSize,
  page,
  setPage,
  pageCount,
  transactions,
  totalTransactions,
  categories,
  accounts,
  onReset,
  onView,
  onEdit,
  onDelete,
  onDuplicate,
}: TransactionListProps) {
  return (
    <section className="transactions-page">
      <div className="transaction-toolbar">
        <div className="search-field">
          <span>⌕</span>
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search description, customer, reference..."
            aria-label="Search transactions"
          />
        </div>
        <select
          value={typeFilter}
          onChange={(event) =>
            setTypeFilter(event.target.value as "All" | TransactionType)
          }
          aria-label="Filter by transaction type"
        >
          <option value="All">All types</option>
          <option value="Income">Income</option>
          <option value="Expense">Expense</option>
        </select>
        <select
          value={categoryFilter}
          onChange={(event) => setCategoryFilter(event.target.value)}
          aria-label="Filter by category"
        >
          <option value="All">All categories</option>
          {categories.map((category) => (
            <option key={category}>{category}</option>
          ))}
        </select>
        <select
          value={accountFilter}
          onChange={(event) => setAccountFilter(event.target.value)}
          aria-label="Filter by account"
        >
          <option value="All">All accounts</option>
          {accounts.map((account) => (
            <option key={account}>{account}</option>
          ))}
        </select>
        <select
          value={sortOrder}
          onChange={(event) => setSortOrder(event.target.value)}
          aria-label="Sort transactions"
        >
          <option value="newest">Newest first</option>
          <option value="oldest">Oldest first</option>
          <option value="highest">Highest amount</option>
          <option value="lowest">Lowest amount</option>
        </select>
        <button className="filter-reset" onClick={onReset}>
          Clear
        </button>
      </div>
      <div className="transaction-list-card panel">
        <div className="panel-header">
          <div>
            <h3>All transactions</h3>
            <p className="muted">
              {totalTransactions} matching transaction
              {totalTransactions === 1 ? "" : "s"}
            </p>
          </div>
          <span className="list-total">
            Showing {transactions.length ? (page - 1) * pageSize + 1 : 0}–
            {Math.min(page * pageSize, totalTransactions)} of{" "}
            {totalTransactions}
          </span>
        </div>
        {transactions.length ? (
          <div className="full-transaction-table">
            <div className="full-table-row full-table-heading">
              <span>Description</span>
              <span>Type</span>
              <span>Customer / supplier</span>
              <span>Category</span>
              <span>Date</span>
              <span>Amount</span>
              <span>Actions</span>
            </div>
            {transactions.map((transaction) => (
              <div className="full-table-row" key={transaction.id}>
                <button
                  className="link-button description-link"
                  onClick={() => onView(transaction)}
                >
                  {transaction.description}
                  <small>{transaction.reference || "No reference"}</small>
                </button>
                <span className={`type-pill ${transaction.type.toLowerCase()}`}>
                  {transaction.type}
                </span>
                <span className="muted">
                  {transaction.customerOrSupplier || "—"}
                </span>
                <span>
                  <span className="tag">{transaction.category}</span>
                </span>
                <span className="muted">{formatDate(transaction.date)}</span>
                <strong
                  className={
                    transaction.type === "Income"
                      ? "amount-income"
                      : "amount-expense"
                  }
                >
                  {transaction.type === "Income" ? "+" : "−"}{" "}
                  {formatAmount(transaction.amount)}
                </strong>
                <span className="row-actions">
                  <button
                    title="View details"
                    onClick={() => onView(transaction)}
                  >
                    View
                  </button>
                  <button
                    title="Edit transaction"
                    onClick={() => onEdit(transaction)}
                  >
                    Edit
                  </button>
                  <button
                    title="Duplicate transaction"
                    onClick={() => onDuplicate(transaction)}
                  >
                    Copy
                  </button>
                  <button
                    title="Delete transaction"
                    className="delete-action"
                    onClick={() => onDelete(transaction)}
                  >
                    Delete
                  </button>
                </span>
              </div>
            ))}
          </div>
        ) : (
          <div className="empty-state">
            <strong>No transactions found</strong>
            <p>Try changing your search or filters.</p>
            <button className="outline-button" onClick={onReset}>
              Clear filters
            </button>
          </div>
        )}
        <div className="pagination">
          <label>
            Rows per page
            <select
              value={pageSize}
              onChange={(event) => setPageSize(Number(event.target.value))}
            >
              <option value="10">10</option>
              <option value="25">25</option>
              <option value="50">50</option>
              <option value="100">100</option>
            </select>
          </label>
          <div>
            <button disabled={page === 1} onClick={() => setPage(page - 1)}>
              ← Previous
            </button>
            <span>
              Page {page} of {pageCount}
            </span>
            <button
              disabled={page >= pageCount}
              onClick={() => setPage(page + 1)}
            >
              Next →
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}

function App() {
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [databaseAvailable, setDatabaseAvailable] = useState(true);
  const [supplier, setSupplier] = useState(initialSupplier);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [invoices, setInvoices] = useState<CustomerInvoice[]>([]);
  const [documents, setDocuments] = useState<InvoiceDocument[]>([]);
  const [accounts, setAccounts] = useState<BusinessAccount[]>([]);
  const [hasLoadedTransactions, setHasLoadedTransactions] = useState(false);
  const [hasLoadedAccounts, setHasLoadedAccounts] = useState(false);
  const [hasLoadedDocuments, setHasLoadedDocuments] = useState(false);
  const [activeNav, setActiveNav] = useState("Overview");
  const [showForm, setShowForm] = useState(false);
  const [formType, setFormType] = useState<TransactionType>("Income");
  const [editingTransaction, setEditingTransaction] =
    useState<Transaction | null>(null);
  const [detailsTransaction, setDetailsTransaction] =
    useState<Transaction | null>(null);
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState<"All" | TransactionType>("All");
  const [categoryFilter, setCategoryFilter] = useState("All");
  const [accountFilter, setAccountFilter] = useState("All");
  const [sortOrder, setSortOrder] = useState("newest");
  const [pageSize, setPageSize] = useState(10);
  const [page, setPage] = useState(1);
  const updateAccountBalances = (
    previous: Transaction | null,
    next: Transaction | null,
  ) => {
    const movement = (transaction: Transaction) =>
      transaction.type === "Income" ? transaction.amount : -transaction.amount;
    const belongsToAccount = (
      transaction: Transaction,
      account: BusinessAccount,
    ) =>
      transaction.accountId
        ? transaction.accountId === account.id
        : transaction.account === account.name;

    setAccounts((current) =>
      current.map((account) => {
        let currentBalance = account.currentBalance;
        if (previous && belongsToAccount(previous, account))
          currentBalance -= movement(previous);
        if (next && belongsToAccount(next, account))
          currentBalance += movement(next);
        return currentBalance === account.currentBalance
          ? account
          : { ...account, currentBalance };
      }),
    );
  };

  useEffect(() => {
    const loadTransactions = async () => {
      try {
        const response = await fetch("/api/transactions");
        if (response.ok) {
          const parsedTransactions: unknown = await response.json();
          if (Array.isArray(parsedTransactions)) {
            const databaseTransactions = parsedTransactions
              .map(toTransaction)
              .filter((item): item is Transaction => item !== null);
            setTransactions(databaseTransactions);
            setHasLoadedTransactions(true);
            return;
          }
        }
        setDatabaseAvailable(false);
      } catch (error) {
        console.error(
          "Unable to load transactions from the database. Using browser storage.",
          error,
        );
      }

      try {
        const savedTransactions = window.localStorage.getItem(
          transactionsStorageKey,
        );
        if (savedTransactions) {
          const parsedTransactions: unknown = JSON.parse(savedTransactions);
          if (
            Array.isArray(parsedTransactions) &&
            parsedTransactions.every(isTransaction)
          ) {
            setTransactions(parsedTransactions);
          }
        }
      } catch (error) {
        console.error("Unable to load saved transactions.", error);
      } finally {
        setHasLoadedTransactions(true);
      }
    };
    void loadTransactions();
  }, []);

  useEffect(() => {
    const loadAccounts = async () => {
      try {
        const response = await fetch("/api/accounts");
        if (response.ok) {
          const parsed: unknown = await response.json();
          if (Array.isArray(parsed) && parsed.length > 0) {
            setAccounts(parsed as BusinessAccount[]);
            setHasLoadedAccounts(true);
            return;
          }
        }
      } catch (error) {
        console.error(
          "Unable to load accounts from the database. Using browser storage.",
          error,
        );
      }
      try {
        const saved = window.localStorage.getItem(accountsStorageKey);
        if (saved) {
          const parsed: unknown = JSON.parse(saved);
          if (Array.isArray(parsed)) setAccounts(parsed as BusinessAccount[]);
        }
      } catch (error) {
        console.error("Unable to load saved accounts.", error);
      } finally {
        setHasLoadedAccounts(true);
      }
    };
    void loadAccounts();
  }, []);

  useEffect(() => {
    const loadDocuments = async () => {
      try {
        const response = await fetch("/api/invoices");
        if (response.ok) {
          const parsed: unknown = await response.json();
          if (Array.isArray(parsed)) {
            setDocuments(parsed.filter(isInvoiceDocument));
            setHasLoadedDocuments(true);
            return;
          }
        }
        setDatabaseAvailable(false);
      } catch (error) {
        console.error(
          "Unable to load invoices and bills from the database. Using browser storage.",
          error,
        );
      }
      try {
        const saved = window.localStorage.getItem("cashflow.documents");
        if (saved) {
          const parsed: unknown = JSON.parse(saved);
          if (Array.isArray(parsed) && parsed.every(isInvoiceDocument))
            setDocuments(parsed);
        }
      } catch (error) {
        console.error("Unable to load saved invoices and bills.", error);
      } finally {
        setHasLoadedDocuments(true);
      }
    };
    void loadDocuments();
  }, []);

  useEffect(() => {
    const loadCustomersAndInvoices = async () => {
      try {
        const [customerResponse, invoiceResponse] = await Promise.all([
          fetch("/api/contacts?kind=CUSTOMER"),
          fetch("/api/invoices?type=CUSTOMER_INVOICE"),
        ]);
        if (customerResponse.ok && invoiceResponse.ok) {
          setCustomers((await customerResponse.json()) as Customer[]);
          setInvoices((await invoiceResponse.json()) as CustomerInvoice[]);
          return;
        }
        setDatabaseAvailable(false);
      } catch (error) {
        console.error(
          "Unable to load customers from the database. Using browser storage.",
          error,
        );
      }

      try {
        const savedCustomers = window.localStorage.getItem(customersStorageKey);
        const savedInvoices = window.localStorage.getItem(invoicesStorageKey);
        if (savedCustomers) {
          const parsedCustomers: unknown = JSON.parse(savedCustomers);
          if (
            Array.isArray(parsedCustomers) &&
            parsedCustomers.every(isCustomer)
          )
            setCustomers(parsedCustomers);
        }
        if (savedInvoices) {
          const parsedInvoices: unknown = JSON.parse(savedInvoices);
          if (
            Array.isArray(parsedInvoices) &&
            parsedInvoices.every(isCustomerInvoice)
          )
            setInvoices(parsedInvoices);
        }
      } catch (error) {
        console.error("Unable to load saved customers and invoices.", error);
      }
    };
    void loadCustomersAndInvoices();
  }, []);

  useEffect(() => {
    const loadSupplier = async () => {
      try {
        const response = await fetch("/api/contacts?kind=SUPPLIER");
        if (response.ok) {
          const suppliers = (await response.json()) as Supplier[];
          if (suppliers[0]) {
            const productsResponse = await fetch(
              `/api/products?supplierId=${encodeURIComponent(suppliers[0].id)}`,
            );
            const products = productsResponse.ok
              ? ((await productsResponse.json()) as Product[])
              : [];
            setSupplier({ ...suppliers[0], products });
            return;
          }
        } else {
          setDatabaseAvailable(false);
        }
      } catch (error) {
        console.error(
          "Unable to load supplier from the database. Using browser storage.",
          error,
        );
      }

      try {
        const savedSupplier = window.localStorage.getItem(supplierStorageKey);
        if (savedSupplier) {
          const parsedSupplier: unknown = JSON.parse(savedSupplier);
          if (isSupplier(parsedSupplier))
            setSupplier(normalizeSupplier(parsedSupplier));
        }
      } catch (error) {
        console.error("Unable to load saved supplier.", error);
      }
    };
    void loadSupplier();
  }, []);

  useEffect(() => {
    if (!hasLoadedTransactions) return;

    try {
      window.localStorage.setItem(
        transactionsStorageKey,
        JSON.stringify(transactions),
      );
    } catch (error) {
      console.error("Unable to save transactions.", error);
    }
  }, [hasLoadedTransactions, transactions]);

  useEffect(() => {
    try {
      window.localStorage.setItem(supplierStorageKey, JSON.stringify(supplier));
    } catch (error) {
      console.error("Unable to save supplier.", error);
    }
  }, [supplier]);

  useEffect(() => {
    try {
      window.localStorage.setItem(
        customersStorageKey,
        JSON.stringify(customers),
      );
      window.localStorage.setItem(invoicesStorageKey, JSON.stringify(invoices));
    } catch (error) {
      console.error("Unable to save customers and invoices.", error);
    }
  }, [customers, invoices]);

  useEffect(() => {
    if (!hasLoadedDocuments) return;

    try {
      window.localStorage.setItem(
        "cashflow.documents",
        JSON.stringify(documents),
      );
    } catch (error) {
      console.error("Unable to save invoices and bills.", error);
    }
  }, [documents, hasLoadedDocuments]);

  useEffect(() => {
    if (!hasLoadedAccounts) return;

    try {
      window.localStorage.setItem(accountsStorageKey, JSON.stringify(accounts));
    } catch (error) {
      console.error("Unable to save accounts.", error);
    }
  }, [accounts, hasLoadedAccounts]);

  const totals = useMemo(() => {
    const income = transactions
      .filter((item) => item.type === "Income")
      .reduce((sum, item) => sum + item.amount, 0);
    const expenses = transactions
      .filter((item) => item.type === "Expense")
      .reduce((sum, item) => sum + item.amount, 0);
    const balance = accounts.reduce(
      (sum, account) => sum + account.currentBalance,
      0,
    );
    return { income, expenses, balance };
  }, [accounts, transactions]);
  const overviewDataLoaded = hasLoadedTransactions && hasLoadedAccounts;
  const currentDate = todayInMalaysia();
  const currentMonthKey = currentDate.slice(0, 7);
  const currentDateLabel = new Date(`${currentDate}T00:00:00.000Z`)
    .toLocaleDateString("en-MY", {
      timeZone: "Asia/Kuala_Lumpur",
      weekday: "long",
      day: "2-digit",
      month: "long",
      year: "numeric",
    })
    .toUpperCase();
  const expectedPayments = useMemo(
    () =>
      documents.filter(
        (document) =>
          document.type === "CUSTOMER_INVOICE" &&
          document.dueDate?.slice(0, 7) === currentMonthKey &&
          document.remainingAmount > 0,
      ),
    [currentMonthKey, documents],
  );
  const cashFlowMonths = useMemo(() => {
    const monthStart = new Date(`${currentMonthKey}-01T00:00:00.000Z`);
    return Array.from({ length: 7 }, (_, index) => {
      const monthDate = new Date(monthStart);
      monthDate.setUTCMonth(monthDate.getUTCMonth() - (6 - index));
      const key = monthDate.toISOString().slice(0, 7);
      const monthTransactions = transactions.filter(
        (transaction) => transaction.date.slice(0, 7) === key,
      );
      return {
        key,
        label: monthDate.toLocaleDateString("en-MY", {
          timeZone: "UTC",
          month: "short",
        }),
        income: monthTransactions
          .filter((transaction) => transaction.type === "Income")
          .reduce((sum, transaction) => sum + transaction.amount, 0),
        expenses: monthTransactions
          .filter((transaction) => transaction.type === "Expense")
          .reduce((sum, transaction) => sum + transaction.amount, 0),
      };
    });
  }, [currentMonthKey, transactions]);
  const cashFlowMax = Math.max(
    0,
    ...cashFlowMonths.flatMap((month) => [month.income, month.expenses]),
  );
  const cashFlowAxisLabels = [1, 0.75, 0.5, 0.25, 0].map((scale) =>
    new Intl.NumberFormat("en-MY", {
      notation: "compact",
      maximumFractionDigits: 0,
    }).format(cashFlowMax * scale),
  );
  const hasCashFlowData = cashFlowMax > 0;

  const saveTransaction = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const amount = Number(data.get("amount"));
    const accountId = String(data.get("account") || "");
    const account = accounts.find((item) => item.id === accountId);
    if (!amount || amount <= 0) return;
    if (!account) return;

    const transaction: Transaction = {
      id: editingTransaction?.id ?? Date.now(),
      description: String(data.get("description")),
      category: String(data.get("category")),
      account: account.name,
      accountId: account.id,
      amount,
      type: formType,
      date: String(data.get("date")),
      customerOrSupplier: String(data.get("customerOrSupplier") || ""),
      reference: String(data.get("reference") || ""),
    };
    try {
      const response = await fetch("/api/transactions", {
        method:
          editingTransaction && typeof editingTransaction.id === "string"
            ? "PATCH"
            : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          editingTransaction && typeof editingTransaction.id === "string"
            ? { ...transactionPayload(transaction), id: editingTransaction.id }
            : transactionPayload(transaction),
        ),
      });
      if (response.ok) {
        const savedTransaction = toTransaction(await response.json());
        if (savedTransaction) {
          updateAccountBalances(editingTransaction, savedTransaction);
          setTransactions((current) =>
            editingTransaction
              ? current.map((item) =>
                  item.id === editingTransaction.id ? savedTransaction : item,
                )
              : [savedTransaction, ...current],
          );
        }
      } else if (editingTransaction) {
        setTransactions((current) =>
          current.map((item) =>
            item.id === editingTransaction.id ? transaction : item,
          ),
        );
      } else {
        setTransactions((current) => [transaction, ...current]);
      }
    } catch (error) {
      console.error(
        "Unable to save transaction to the database. Using browser storage.",
        error,
      );
      setTransactions((current) =>
        editingTransaction
          ? current.map((item) =>
              item.id === editingTransaction.id ? transaction : item,
            )
          : [transaction, ...current],
      );
    }
    form.reset();
    setShowForm(false);
    setEditingTransaction(null);
  };

  const openAddForm = (type: TransactionType) => {
    setFormType(type);
    setEditingTransaction(null);
    setShowForm(true);
  };

  const openEditForm = (transaction: Transaction) => {
    setFormType(transaction.type);
    setEditingTransaction(transaction);
    setShowForm(true);
  };

  const duplicateTransaction = async (transaction: Transaction) => {
    const duplicate = {
      ...transaction,
      id: Date.now(),
      description: `${transaction.description} (copy)`,
    };
    if (typeof transaction.id === "string") {
      try {
        const response = await fetch("/api/transactions", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(transactionPayload(duplicate)),
        });
        if (response.ok) {
          const savedTransaction = toTransaction(await response.json());
          if (savedTransaction) {
            updateAccountBalances(null, savedTransaction);
            setTransactions((current) => [savedTransaction, ...current]);
            return;
          }
        }
      } catch (error) {
        console.error(
          "Unable to duplicate transaction in the database. Using browser storage.",
          error,
        );
      }
    }
    setTransactions((current) => [duplicate, ...current]);
  };

  const deleteTransaction = async (transaction: Transaction) => {
    if (window.confirm(`Delete "${transaction.description}"?`)) {
      if (typeof transaction.id === "string") {
        try {
          const response = await fetch(
            `/api/transactions?id=${encodeURIComponent(transaction.id)}`,
            { method: "DELETE" },
          );
          if (!response.ok) {
            console.error("Unable to delete transaction from the database.");
            return;
          }
          updateAccountBalances(transaction, null);
        } catch (error) {
          console.error(
            "Unable to delete transaction from the database.",
            error,
          );
          return;
        }
      }
      setTransactions((current) =>
        current.filter((item) => item.id !== transaction.id),
      );
    }
  };

  const categories = [...new Set(transactions.map((item) => item.category))];
  const transactionAccounts = [
    ...new Set(transactions.map((item) => item.account)),
  ];
  const filteredTransactions = transactions
    .filter((item) => typeFilter === "All" || item.type === typeFilter)
    .filter(
      (item) => categoryFilter === "All" || item.category === categoryFilter,
    )
    .filter((item) => accountFilter === "All" || item.account === accountFilter)
    .filter((item) => {
      const query = search.trim().toLowerCase();
      return (
        !query ||
        [
          item.description,
          item.category,
          item.account,
          item.customerOrSupplier,
          item.reference,
        ].some((value) => value?.toLowerCase().includes(query))
      );
    })
    .sort((a, b) => {
      if (sortOrder === "oldest") return a.date.localeCompare(b.date);
      if (sortOrder === "highest") return b.amount - a.amount;
      if (sortOrder === "lowest") return a.amount - b.amount;
      return b.date.localeCompare(a.date);
    });
  const pageCount = Math.max(
    1,
    Math.ceil(filteredTransactions.length / pageSize),
  );
  const visibleTransactions = filteredTransactions.slice(
    (page - 1) * pageSize,
    page * pageSize,
  );
  const resetFilters = () => {
    setSearch("");
    setTypeFilter("All");
    setCategoryFilter("All");
    setAccountFilter("All");
    setSortOrder("newest");
    setPage(1);
  };
  const handlePaymentTransaction = (transaction: Transaction) => {
    updateAccountBalances(null, transaction);
    setTransactions((current) => [
      transaction,
      ...current.filter((item) => item.id !== transaction.id),
    ]);
  };

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-mark">C</div>
          <div>
            <strong>cashflow</strong>
            <span>Business finance</span>
          </div>
        </div>

        <nav className="main-nav" aria-label="Main navigation">
          {[
            "Overview",
            "Transactions",
            "Accounts",
            "Sales & customers",
            "Purchases & suppliers",
            "Invoices & bills",
            "Forecasts",
            "Reports",
          ].map((item) => (
            <button
              className={activeNav === item ? "nav-item active" : "nav-item"}
              key={item}
              onClick={() => setActiveNav(item)}
            >
              <span className="nav-icon">
                {item === "Overview"
                  ? "⌂"
                  : item === "Transactions"
                    ? "⇄"
                    : item === "Accounts"
                      ? "◉"
                      : item === "Sales & customers"
                        ? "♙"
                        : item === "Purchases & suppliers"
                          ? "▣"
                          : item === "Invoices & bills"
                            ? "▤"
                            : item === "Forecasts"
                              ? "↗"
                              : "▥"}
              </span>
              {item}
            </button>
          ))}
        </nav>

        <div className="sidebar-bottom">
          <button className="nav-item">
            <span className="nav-icon">⚙</span>Settings
          </button>
          <div className="profile">
            <div className="avatar">Ow</div>
            <div>
              <strong>Owner</strong>
              <span>Owner account</span>
            </div>
            <span className="more">•••</span>
          </div>
        </div>
      </aside>

      <main className="content">
        <header className="topbar">
          <div>
            <p className="eyebrow">{currentDateLabel}</p>
            <h1>Good morning, Owner</h1>
          </div>
          <div className="topbar-actions">
            <button className="icon-button" aria-label="Notifications">
              ♢<span className="notification-dot" />
            </button>
            <button
              className="outline-button"
              onClick={() => openAddForm("Expense")}
            >
              − Add expense
            </button>
            <button
              className="primary-button"
              onClick={() => openAddForm("Income")}
            >
              ＋ Add income
            </button>
          </div>
        </header>

        <section className="content-body">
          {!databaseAvailable && (
            <div className="database-warning" role="status">
              <strong>Database unavailable.</strong> Using browser storage for
              this session. Start PostgreSQL and run the Prisma migration to
              enable shared persistence.
            </div>
          )}
          <div className="page-title-row">
            <div>
              <h2>{activeNav}</h2>
              <p className="muted">
                Here is your business cash position at a glance.
              </p>
            </div>
            <button className="date-filter">
              This month <span>⌄</span>
            </button>
          </div>

          {activeNav === "Transactions" ? (
            <TransactionList
              search={search}
              setSearch={(value) => {
                setSearch(value);
                setPage(1);
              }}
              typeFilter={typeFilter}
              setTypeFilter={(value) => {
                setTypeFilter(value);
                setPage(1);
              }}
              categoryFilter={categoryFilter}
              setCategoryFilter={(value) => {
                setCategoryFilter(value);
                setPage(1);
              }}
              accountFilter={accountFilter}
              setAccountFilter={(value) => {
                setAccountFilter(value);
                setPage(1);
              }}
              sortOrder={sortOrder}
              setSortOrder={(value) => {
                setSortOrder(value);
                setPage(1);
              }}
              pageSize={pageSize}
              setPageSize={(value) => {
                setPageSize(value);
                setPage(1);
              }}
              page={page}
              setPage={setPage}
              pageCount={pageCount}
              transactions={visibleTransactions}
              totalTransactions={filteredTransactions.length}
              categories={categories}
              accounts={transactionAccounts}
              onReset={resetFilters}
              onView={setDetailsTransaction}
              onEdit={openEditForm}
              onDelete={deleteTransaction}
              onDuplicate={duplicateTransaction}
            />
          ) : activeNav === "Accounts" ? (
            <AccountsPage
              accounts={accounts}
              transactions={transactions}
              onAccountsChange={setAccounts}
            />
          ) : activeNav === "Purchases & suppliers" ? (
            <SupplierPage
              supplier={supplier}
              transactions={transactions}
              onSupplierChange={setSupplier}
            />
          ) : activeNav === "Sales & customers" ? (
            <CustomerPage
              customers={customers}
              invoices={invoices}
              transactions={transactions}
              accounts={accounts}
              onTransactionAdded={handlePaymentTransaction}
              onCustomersChange={setCustomers}
              onInvoicesChange={setInvoices}
            />
          ) : activeNav === "Invoices & bills" ? (
            <DocumentWorkspace
              documents={documents}
              contacts={[...customers, supplier]}
              accounts={accounts}
              onDocumentsChange={setDocuments}
              onTransactionAdded={handlePaymentTransaction}
            />
          ) : activeNav === "Forecasts" || activeNav === "Reports" ? (
            <ForecastWorkspace
              transactions={transactions}
              documents={documents}
            />
          ) : (
            <section className="metric-grid">
              <article className="metric-card balance-card">
                <div className="metric-header">
                  <span>Cash balance</span>
                  <span className="metric-icon green">↗</span>
                </div>
                <strong>
                  {overviewDataLoaded ? formatAmount(totals.balance) : "Loading..."}
                </strong>
                <p className="muted">Across your accounts</p>
              </article>
              <article className="metric-card">
                <div className="metric-header">
                  <span>Money in</span>
                  <span className="metric-icon blue">↓</span>
                </div>
                <strong>
                  {overviewDataLoaded ? formatAmount(totals.income) : "Loading..."}
                </strong>
                <p className="muted">Recorded income</p>
              </article>
              <article className="metric-card">
                <div className="metric-header">
                  <span>Money out</span>
                  <span className="metric-icon orange">↑</span>
                </div>
                <strong>
                  {overviewDataLoaded
                    ? formatAmount(totals.expenses)
                    : "Loading..."}
                </strong>
                <p className="muted">Recorded expenses</p>
              </article>
              <article className="metric-card">
                <div className="metric-header">
                  <span>Expected this month</span>
                  <span className="metric-icon purple">◷</span>
                </div>
                <strong>
                  {hasLoadedDocuments
                    ? formatAmount(
                        expectedPayments.reduce(
                          (sum, invoice) => sum + invoice.remainingAmount,
                          0,
                        ),
                      )
                    : "Loading..."}
                </strong>
                <p className="muted">
                  {hasLoadedDocuments
                    ? `${expectedPayments.length} pending invoice${
                        expectedPayments.length === 1 ? "" : "s"
                      } due this month`
                    : "Loading invoices..."}
                </p>
              </article>
            </section>
          )}

          <section className="main-grid">
            <article className="panel cash-flow-panel">
              <div className="panel-header">
                <div>
                  <h3>Cash flow</h3>
                  <p className="muted">Income and expenses over time</p>
                </div>
                <div className="legend">
                  <span>
                    <i className="legend-income" />
                    Money in
                  </span>
                  <span>
                    <i className="legend-expense" />
                    Money out
                  </span>
                </div>
              </div>
              {!hasLoadedTransactions ? (
                <div className="chart-empty-state muted">
                  Loading transactions...
                </div>
              ) : !hasCashFlowData ? (
                <div className="chart-empty-state muted">
                  No cash flow recorded in the last seven months.
                </div>
              ) : (
                <div className="chart">
                  <div className="y-axis">
                    {cashFlowAxisLabels.map((label, index) => (
                      <span key={index}>{label}</span>
                    ))}
                  </div>
                  <div className="bars">
                    {cashFlowMonths.map((month) => (
                      <div className="bar-group" key={month.key}>
                        <div className="bar-pair">
                          <i
                            className="bar income-bar"
                            style={{
                              height: `${(month.income / cashFlowMax) * 100}%`,
                            }}
                          />
                          <i
                            className="bar expense-bar"
                            style={{
                              height: `${(month.expenses / cashFlowMax) * 100}%`,
                            }}
                          />
                        </div>
                        <span>{month.label}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </article>
            <article className="panel accounts-panel">
              <div className="panel-header">
                <div>
                  <h3>Accounts</h3>
                  <p className="muted">Your available cash</p>
                </div>
                <button
                  className="text-button"
                  onClick={() => setActiveNav("Accounts")}
                >
                  Manage →
                </button>
              </div>
              {!hasLoadedAccounts ? (
                <div className="account-row">
                  <span className="muted">Loading accounts...</span>
                </div>
              ) : accounts.length > 0 ? (
                accounts.slice(0, 3).map((account) => (
                  <div className="account-row" key={account.id}>
                    <div
                      className={`account-logo ${
                        account.type === "BANK" ? "maybank" : "cimb"
                      }`}
                    >
                      {(account.bankName || account.name).slice(0, 1).toUpperCase()}
                    </div>
                    <div className="account-name">
                      <strong>{account.name}</strong>
                      <span>{account.bankName || account.type}</span>
                    </div>
                    <strong>{formatAmount(account.currentBalance)}</strong>
                  </div>
                ))
              ) : (
                <div className="account-row">
                  <span className="muted">No accounts added yet.</span>
                </div>
              )}
              <button
                className="add-account"
                onClick={() => setActiveNav("Accounts")}
              >
                ＋ Manage accounts
              </button>
            </article>
          </section>

          <section className="panel transactions-panel">
            <div className="panel-header">
              <div>
                <h3>Recent transactions</h3>
                <p className="muted">Your latest business activity</p>
              </div>
              <button
                className="text-button"
                onClick={() => setActiveNav("Transactions")}
              >
                View all →
              </button>
            </div>
            <div className="transaction-table">
              <div className="table-row table-heading">
                <span>Description</span>
                <span>Category</span>
                <span>Account</span>
                <span>Date</span>
                <span className="align-right">Amount</span>
              </div>
              {!hasLoadedTransactions ? (
                <div className="table-row">
                  <span className="muted">Loading transactions...</span>
                </div>
              ) : transactions.length === 0 ? (
                <div className="table-row">
                  <span className="muted">No transactions recorded yet.</span>
                </div>
              ) : (
                transactions.slice(0, 4).map((transaction) => (
                  <div className="table-row" key={transaction.id}>
                    <span className="description-cell">
                      <span
                        className={`transaction-dot ${transaction.type.toLowerCase()}`}
                      >
                        {transaction.type === "Income" ? "↓" : "↑"}
                      </span>
                      <strong>{transaction.description}</strong>
                    </span>
                    <span>
                      <span className="tag">{transaction.category}</span>
                    </span>
                    <span className="muted">{transaction.account}</span>
                    <span className="muted">{transaction.date}</span>
                    <strong
                      className={
                        transaction.type === "Income"
                          ? "amount-income align-right"
                          : "amount-expense align-right"
                      }
                    >
                      {transaction.type === "Income" ? "+" : "−"}{" "}
                      {formatAmount(transaction.amount)}
                    </strong>
                  </div>
                ))
              )}
            </div>
          </section>
        </section>
      </main>

      {showForm && (
        <div
          className="modal-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) {
              setShowForm(false);
              setEditingTransaction(null);
            }
          }}
        >
          <form className="modal" onSubmit={saveTransaction}>
            <div className="modal-header">
              <div>
                <p className="eyebrow">
                  {editingTransaction ? "EDIT TRANSACTION" : "NEW TRANSACTION"}
                </p>
                <h2>
                  {editingTransaction
                    ? "Edit transaction"
                    : `Add ${formType.toLowerCase()}`}
                </h2>
              </div>
              <button
                type="button"
                className="close-button"
                onClick={() => {
                  setShowForm(false);
                  setEditingTransaction(null);
                }}
              >
                ×
              </button>
            </div>
            <label>
              Description
              <input
                name="description"
                defaultValue={editingTransaction?.description}
                placeholder="e.g. Payment from customer"
                required
              />
            </label>
            <div className="form-grid">
              <label>
                Amount (MYR)
                <input
                  name="amount"
                  type="number"
                  min="0.01"
                  step="0.01"
                  defaultValue={editingTransaction?.amount}
                  placeholder="0.00"
                  required
                />
              </label>
              <label>
                Date
                <input
                  name="date"
                  type="date"
                  defaultValue={editingTransaction?.date || "2026-11-06"}
                  required
                />
              </label>
            </div>
            <div className="form-grid">
              <label>
                Category
                <select
                  name="category"
                  defaultValue={
                    editingTransaction?.category ||
                    (formType === "Income" ? "Sales" : "Suppliers")
                  }
                >
                  <option>Sales</option>
                  <option>Suppliers</option>
                  <option>Operations</option>
                  <option>Transport</option>
                  <option>Other</option>
                </select>
              </label>
              <label>
                Account
                <select
                  name="account"
                  defaultValue={
                    editingTransaction?.accountId ||
                    accounts.find(
                      (account) => account.name === editingTransaction?.account,
                    )?.id ||
                    ""
                  }
                  required
                >
                  <option value="">Select account</option>
                  {accounts.map((account) => (
                    <option value={account.id} key={account.id}>
                      {account.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div className="form-grid">
              <label>
                Customer or supplier
                <input
                  name="customerOrSupplier"
                  defaultValue={editingTransaction?.customerOrSupplier}
                  placeholder="Optional"
                />
              </label>
              <label>
                Reference number
                <input
                  name="reference"
                  defaultValue={editingTransaction?.reference}
                  placeholder="Optional"
                />
              </label>
            </div>
            <div className="modal-actions">
              <button
                type="button"
                className="outline-button"
                onClick={() => {
                  setShowForm(false);
                  setEditingTransaction(null);
                }}
              >
                Cancel
              </button>
              <button type="submit" className="primary-button">
                Save transaction
              </button>
            </div>
          </form>
        </div>
      )}
      {detailsTransaction && (
        <div
          className="modal-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget)
              setDetailsTransaction(null);
          }}
        >
          <div className="modal details-modal">
            <div className="modal-header">
              <div>
                <p className="eyebrow">TRANSACTION DETAILS</p>
                <h2>{detailsTransaction.description}</h2>
              </div>
              <button
                type="button"
                className="close-button"
                onClick={() => setDetailsTransaction(null)}
              >
                ×
              </button>
            </div>
            <div className="details-grid">
              <span>
                Type<strong>{detailsTransaction.type}</strong>
              </span>
              <span>
                Amount<strong>{formatAmount(detailsTransaction.amount)}</strong>
              </span>
              <span>
                Date<strong>{formatDate(detailsTransaction.date)}</strong>
              </span>
              <span>
                Category<strong>{detailsTransaction.category}</strong>
              </span>
              <span>
                Account<strong>{detailsTransaction.account}</strong>
              </span>
              <span>
                Reference<strong>{detailsTransaction.reference || "—"}</strong>
              </span>
              <span>
                Customer / supplier
                <strong>{detailsTransaction.customerOrSupplier || "—"}</strong>
              </span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default App;
