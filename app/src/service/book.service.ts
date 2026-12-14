import { pool } from "../db";

export interface Book {
  id: number;
  title: string;
  author: string;
  published_year: number | null;
  available: boolean;
  created_at?: string;
}

export interface BookPayload {
  title: string;
  author: string;
  published_year?: number | null;
  available?: boolean;
}

export async function getAllBooks(): Promise<Book[]> {
  const result = await pool.query<Book>("SELECT * FROM books ORDER BY id ASC");
  return result.rows;
}

export async function getBookById(id: number): Promise<Book | null> {
  const result = await pool.query<Book>("SELECT * FROM books WHERE id = $1", [
    id,
  ]);
  return result.rows[0] ?? null;
}

export async function createBook(data: BookPayload): Promise<Book> {
  const result = await pool.query<Book>(
    `INSERT INTO books (title, author, published_year, available)
     VALUES ($1, $2, $3, $4)
     RETURNING *`,
    [
      data.title,
      data.author,
      data.published_year ?? null,
      data.available ?? true,
    ],
  );
  return result.rows[0];
}

export async function updateBook(
  id: number,
  data: BookPayload,
): Promise<Book | null> {
  const result = await pool.query<Book>(
    `UPDATE books
     SET title = $1, author = $2, published_year = $3, available = $4
     WHERE id = $5
     RETURNING *`,
    [
      data.title,
      data.author,
      data.published_year ?? null,
      data.available ?? true,
      id,
    ],
  );
  return result.rows[0] ?? null;
}

export async function deleteBook(id: number): Promise<boolean> {
  const result = await pool.query(
    "DELETE FROM books WHERE id = $1 RETURNING id",
    [id],
  );
  return result.rows.length > 0;
}
