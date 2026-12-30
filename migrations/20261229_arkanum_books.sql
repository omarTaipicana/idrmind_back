CREATE TABLE arkanum_books (
  id uuid PRIMARY KEY,
  title text NOT NULL CHECK (length(title) BETWEEN 1 AND 180),
  storage_key uuid NOT NULL UNIQUE,
  bytes integer NOT NULL CHECK (bytes BETWEEN 1 AND 31457280),
  uploaded_by uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE arkanum_book_activity (
  book_id uuid NOT NULL REFERENCES arkanum_books(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  action text NOT NULL CHECK (action IN ('view', 'download')),
  recorded_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (book_id, user_id, action)
);

INSERT INTO permissions (code, module, action, description)
VALUES ('arkanum.manage', 'arkanum', 'manage', 'Publicar, eliminar y consultar estadísticas de libros de ARKANUM')
ON CONFLICT (code) DO NOTHING;
