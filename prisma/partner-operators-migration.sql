ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "partnerId" TEXT;
ALTER TABLE "User" ADD CONSTRAINT "User_partnerId_fkey"
  FOREIGN KEY ("partnerId") REFERENCES "Client"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX IF NOT EXISTS "User_partnerId_idx" ON "User"("partnerId");
INSERT INTO "RoleProfile" ("id", "key", "label", "description", "color", "isActive", "isSystem", "createdAt", "updatedAt")
VALUES (md5(random()::text || clock_timestamp()::text)::text, 'OPERATEUR_PARTENAIRE', 'Opérateur partenaire', 'Saisit les commandes de son partenaire', '#f59e0b', true, true, now(), now())
ON CONFLICT ("key") DO NOTHING;
