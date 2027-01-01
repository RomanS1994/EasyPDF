CREATE TABLE "assignment_confirmation_deliveries" (
  "id" TEXT NOT NULL,
  "orderId" TEXT NOT NULL,
  "offerId" TEXT NOT NULL,
  "driverUserId" TEXT NOT NULL,
  "payload" JSONB NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'pending',
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "nextAttempt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "leaseUntil" TIMESTAMP(3),
  "sentAt" TIMESTAMP(3),
  "lastError" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "assignment_confirmation_deliveries_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "assignment_confirmation_deliveries_orderId_key" ON "assignment_confirmation_deliveries"("orderId");
CREATE INDEX "assignment_confirmation_deliveries_status_nextAttempt_idx" ON "assignment_confirmation_deliveries"("status","nextAttempt");
ALTER TABLE "assignment_confirmation_deliveries" ADD CONSTRAINT "assignment_confirmation_deliveries_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;
