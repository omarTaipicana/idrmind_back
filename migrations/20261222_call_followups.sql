CREATE TABLE enrollment_calls (
  id uuid PRIMARY KEY,
  enrollment_id uuid NOT NULL REFERENCES inscripcions(id) ON DELETE CASCADE,
  actor_id uuid REFERENCES users(id) ON DELETE SET NULL,
  actor_name text NOT NULL,
  outcome text NOT NULL CHECK (outcome IN ('sin_respuesta','numero_incorrecto','interesado','no_interesado','volver_llamar','pago_pendiente')),
  notes text NOT NULL CHECK (length(trim(notes)) BETWEEN 1 AND 2000),
  next_contact_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX enrollment_calls_history ON enrollment_calls (enrollment_id, created_at, id);
CREATE INDEX enrollment_calls_reporting ON enrollment_calls (created_at);
CREATE INDEX enrollment_calls_actor ON enrollment_calls (actor_id, created_at);
CREATE INDEX enrollment_calls_verified_payment ON pagos ("inscripcionId", "createdAt")
  WHERE confirmacion IS TRUE AND verificado IS TRUE;
