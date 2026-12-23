ALTER TABLE users ADD COLUMN "twoFactorEnabled" boolean NOT NULL DEFAULT false;

CREATE TABLE user_email_challenges (
  id uuid PRIMARY KEY,
  "userId" uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  "sessionId" uuid,
  purpose text NOT NULL CHECK (purpose IN ('login', 'enable', 'disable', 'password')),
  "codeDigest" varchar(64) NOT NULL,
  "accountDigest" varchar(64) NOT NULL,
  "pendingPassword" varchar(255),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 5),
  "expiresAt" timestamptz NOT NULL,
  "usedAt" timestamptz,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX user_email_challenges_rate ON user_email_challenges ("userId", purpose, "createdAt");
CREATE INDEX user_email_challenges_expiration ON user_email_challenges ("expiresAt");
