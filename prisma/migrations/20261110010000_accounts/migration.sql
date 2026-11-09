-- CreateEnum
CREATE TYPE "AccountType" AS ENUM ('CASH', 'BANK');

-- CreateTable
CREATE TABLE "Account" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "type" "AccountType" NOT NULL,
    "bankName" TEXT,
    "openingBalance" DECIMAL(14,2) NOT NULL,
    "manualAdjustment" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "currency" TEXT NOT NULL DEFAULT 'MYR',
    "notes" TEXT,
    "archived" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "Account_pkey" PRIMARY KEY ("id")
);

-- AlterTable
ALTER TABLE "Transaction" ADD COLUMN "accountId" TEXT;

-- CreateIndex
CREATE INDEX "Account_type_idx" ON "Account"("type");
CREATE INDEX "Account_archived_idx" ON "Account"("archived");
CREATE INDEX "Account_name_idx" ON "Account"("name");
CREATE INDEX "Transaction_accountId_idx" ON "Transaction"("accountId");
CREATE UNIQUE INDEX "Contact_name_kind_key" ON "Contact"("name", "kind");

-- AddForeignKey
ALTER TABLE "Transaction" ADD CONSTRAINT "Transaction_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "Account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
