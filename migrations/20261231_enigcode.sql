CREATE TABLE enigcode_questions (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  external_id text NOT NULL,
  category text NOT NULL,
  skill text NOT NULL,
  difficulty text NOT NULL,
  prompt text NOT NULL,
  options jsonb NOT NULL,
  answer smallint NOT NULL CHECK (answer BETWEEN 0 AND 3),
  explanation text NOT NULL,
  active boolean NOT NULL DEFAULT true,
  UNIQUE (external_id, prompt)
);
CREATE TABLE enigcode_rooms (
  code uuid PRIMARY KEY,
  owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title text NOT NULL,
  company text NOT NULL,
  logo text NOT NULL,
  category text NOT NULL,
  difficulty text NOT NULL,
  state text NOT NULL DEFAULT 'waiting' CHECK (state IN ('waiting','playing','completed','closed')),
  created_at timestamptz NOT NULL DEFAULT now(),
  started_at timestamptz,
  ended_at timestamptz
);
CREATE INDEX enigcode_rooms_owner ON enigcode_rooms(owner_id, created_at DESC);
CREATE TABLE enigcode_room_questions (
  code uuid REFERENCES enigcode_rooms(code) ON DELETE CASCADE,
  question_id bigint REFERENCES enigcode_questions(id),
  PRIMARY KEY (code, question_id)
);
CREATE TABLE enigcode_players (
  id uuid PRIMARY KEY,
  code uuid NOT NULL REFERENCES enigcode_rooms(code) ON DELETE CASCADE,
  name text NOT NULL,
  email text NOT NULL,
  phone text,
  consent_at timestamptz,
  consent_version text,
  revoked_at timestamptz,
  finished_at timestamptz,
  UNIQUE (code, email)
);
CREATE INDEX enigcode_players_contact ON enigcode_players(email) WHERE consent_at IS NOT NULL;
CREATE TABLE enigcode_attempts (
  id uuid PRIMARY KEY,
  player_id uuid NOT NULL REFERENCES enigcode_players(id) ON DELETE CASCADE,
  question_id bigint NOT NULL REFERENCES enigcode_questions(id),
  assigned_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  answered_at timestamptz,
  correct boolean,
  UNIQUE (player_id, question_id)
);
CREATE UNIQUE INDEX enigcode_pending_attempt ON enigcode_attempts(player_id) WHERE answered_at IS NULL;
INSERT INTO permissions(code,module,action,description) VALUES
  ('enigcode.host','enigcode','host','Crear salas EnigCode y consultar resultados propios'),
  ('enigcode.manage_bank','enigcode','manage_bank','Importar, retirar y reactivar preguntas de EnigCode'),
  ('enigcode.manage_contacts','enigcode','manage_contacts','Consultar correos con autorización para promociones de EnigCode')
ON CONFLICT (code) DO NOTHING;
