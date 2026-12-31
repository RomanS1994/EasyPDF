CREATE TABLE "prime_transfer_imports" (
  "id" TEXT NOT NULL,
  "ownerUserId" TEXT NOT NULL,
  "orderIds" JSONB NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "prime_transfer_imports_pkey" PRIMARY KEY ("id")
);
