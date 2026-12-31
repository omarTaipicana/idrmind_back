ALTER TABLE arkanum_books
  ADD COLUMN library text NOT NULL DEFAULT 'arkanum' CHECK (library IN ('arkanum', 'couch')),
  ADD COLUMN cover text;
CREATE INDEX arkanum_books_library_idx ON arkanum_books (library, lower(title), id);
INSERT INTO permissions(code,module,action,description)
VALUES ('couch.manage','couch','manage','Publicar y eliminar libros de Herramientas Couch')
ON CONFLICT (code) DO NOTHING;
