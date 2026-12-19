-- CreateIndex
CREATE INDEX "refresh_sessions_expires_at_idx" ON "refresh_sessions"("expires_at");

-- CreateIndex
CREATE INDEX "refresh_sessions_revoked_at_idx" ON "refresh_sessions"("revoked_at");

-- CreateIndex
CREATE INDEX "users_account_type_updated_at_idx" ON "users"("account_type", "updated_at");
