CREATE TABLE certificate_activity_rules (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  idle_minutes integer NOT NULL CHECK (idle_minutes IN (30, 60, 120)),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Preserva el cálculo histórico del listado de Secretaría hasta un cambio administrativo.
INSERT INTO certificate_activity_rules(idle_minutes) VALUES (120);

CREATE TABLE certificate_course_rules (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  course_id uuid NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
  min_grade numeric(10,5) CHECK (min_grade >= 0),
  min_class_minutes integer CHECK (min_class_minutes >= 0),
  min_zoom_minutes integer CHECK (min_zoom_minutes >= 0),
  created_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX certificate_course_rules_latest ON certificate_course_rules(course_id, id DESC);

CREATE TABLE certificate_approvals (
  enrollment_id uuid PRIMARY KEY REFERENCES inscripcions(id) ON DELETE CASCADE,
  user_id uuid NOT NULL,
  course_id uuid NOT NULL,
  course_rule_id bigint NOT NULL REFERENCES certificate_course_rules(id),
  activity_rule_id bigint NOT NULL REFERENCES certificate_activity_rules(id),
  evidence jsonb NOT NULL,
  approved_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE certificate_moodle_requests (
  nonce uuid PRIMARY KEY,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX certificate_moodle_requests_expiry ON certificate_moodle_requests(created_at);

CREATE TABLE certificate_payment_links (
  enrollment_id uuid NOT NULL REFERENCES inscripcions(id) ON DELETE CASCADE,
  certificate_type text NOT NULL CHECK (certificate_type IN ('cert_emp', 'cert_mdt', 'cert_int')),
  token_hash char(64) NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  issued_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (enrollment_id, certificate_type)
);
