CREATE TABLE "Recipient" (
 "id" VARCHAR(80) PRIMARY KEY CHECK ("id" ~ '^[a-zA-Z0-9_-]{1,80}$')
);
CREATE TABLE "Notification" (
 "id" TEXT PRIMARY KEY,
 "recipientId" VARCHAR(80) NOT NULL REFERENCES "Recipient"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
 "message" TEXT NOT NULL CHECK (char_length(btrim("message")) BETWEEN 1 AND 2000),
 "createdAt" TIMESTAMPTZ(3) NOT NULL,
 "deliveredAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "Notification_recipientId_createdAt_id_idx" ON "Notification"("recipientId","createdAt" DESC,"id" DESC);
