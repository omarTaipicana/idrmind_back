ALTER TABLE arkanum_books DROP CONSTRAINT arkanum_books_bytes_check;
ALTER TABLE arkanum_books ALTER COLUMN bytes TYPE bigint;
ALTER TABLE arkanum_books ADD CONSTRAINT arkanum_books_bytes_check CHECK (bytes > 0);
