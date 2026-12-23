CREATE TABLE google_identities (
  id uuid PRIMARY KEY,
  "userId" uuid NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
  subject varchar(255) NOT NULL UNIQUE,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE google_challenges (
  id uuid PRIMARY KEY,
  "nonceHash" varchar(64) NOT NULL,
  purpose varchar(10) NOT NULL CHECK (purpose IN ('login', 'link')),
  "userId" uuid REFERENCES users(id) ON DELETE CASCADE,
  "sessionId" uuid,
  "expiresAt" timestamptz NOT NULL,
  "usedAt" timestamptz,
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  "updatedAt" timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX google_challenges_expiry ON google_challenges ("expiresAt");
