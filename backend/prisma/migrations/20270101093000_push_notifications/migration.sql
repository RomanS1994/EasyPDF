CREATE TABLE "push_devices" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "endpoint" TEXT NOT NULL UNIQUE,
  "sessionId" TEXT NOT NULL REFERENCES "sessions"("id") ON DELETE CASCADE,
  "p256dh" TEXT NOT NULL,
  "auth" TEXT NOT NULL,
  "language" TEXT NOT NULL DEFAULT 'uk',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL
);
CREATE INDEX "push_devices_sessionId_idx" ON "push_devices"("sessionId");
CREATE TABLE "push_deliveries" (
  "id" TEXT NOT NULL PRIMARY KEY,
  "bookingId" TEXT NOT NULL,
  "deviceId" TEXT NOT NULL REFERENCES "push_devices"("id") ON DELETE CASCADE,
  "attempts" INTEGER NOT NULL DEFAULT 0,
  "nextAttempt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "leaseUntil" TIMESTAMP(3),
  "sentAt" TIMESTAMP(3),
  "failedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE ("bookingId","deviceId")
);
CREATE INDEX "push_deliveries_sentAt_failedAt_nextAttempt_idx" ON "push_deliveries"("sentAt","failedAt","nextAttempt");
