-- CreateTable
CREATE TABLE "LocalSupplierImport" (
    "sourceId" TEXT NOT NULL,
    "supplierId" TEXT NOT NULL,
    "importedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "LocalSupplierImport_pkey" PRIMARY KEY ("sourceId")
);

-- CreateIndex
CREATE UNIQUE INDEX "LocalSupplierImport_supplierId_key" ON "LocalSupplierImport"("supplierId");

-- AddForeignKey
ALTER TABLE "LocalSupplierImport" ADD CONSTRAINT "LocalSupplierImport_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "Contact"("id") ON DELETE CASCADE ON UPDATE CASCADE;
