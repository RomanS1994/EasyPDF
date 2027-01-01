ALTER TABLE "push_devices"
  ADD COLUMN "orderNotifications" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "silent" BOOLEAN NOT NULL DEFAULT false;
