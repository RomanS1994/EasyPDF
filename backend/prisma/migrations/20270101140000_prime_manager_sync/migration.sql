CREATE TABLE "prime_manager_sync_deliveries" (
  "id" TEXT NOT NULL,
  "orderId" TEXT NOT NULL,
  "bookingId" TEXT NOT NULL,
  "leg" TEXT NOT NULL,
  "version" INTEGER NOT NULL,
  "payload" JSONB NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'pending',
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "nextAttempt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "leaseUntil" TIMESTAMP(3),
  "lastError" TEXT,
  "sentAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "prime_manager_sync_deliveries_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "prime_manager_sync_deliveries_orderId_version_key" ON "prime_manager_sync_deliveries"("orderId", "version");
CREATE INDEX "prime_manager_sync_deliveries_status_nextAttempt_idx" ON "prime_manager_sync_deliveries"("status", "nextAttempt");

DROP INDEX "assignment_confirmation_deliveries_orderId_key";
ALTER TABLE "assignment_confirmation_deliveries" ADD COLUMN "kind" TEXT NOT NULL DEFAULT 'assignment', ADD COLUMN "revision" INTEGER NOT NULL DEFAULT 0;
CREATE UNIQUE INDEX "assignment_confirmation_deliveries_offerId_kind_revision_key" ON "assignment_confirmation_deliveries"("offerId","kind","revision");
CREATE INDEX "assignment_confirmation_deliveries_orderId_idx" ON "assignment_confirmation_deliveries"("orderId");
