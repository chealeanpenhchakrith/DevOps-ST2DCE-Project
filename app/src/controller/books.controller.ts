import { Router, Request, Response } from "express";
import { pool } from "../db";
import { logger } from "../logger";

const router = Router();

router.get("/", async (req: Request, res: Response) => {
  try {
    const result = await pool.query("SELECT * FROM books ORDER BY id ASC");
    res.status(200).json(result.rows);
  } catch (error) {
    logger.error({ err: error }, "Failed to retrieve books");
    res.status(500).json({ error: "Internal server error" });
  }
});

router.get("/:id", async (req: Request, res: Response) => {
  const id = Number(req.params.id);

  if (Number.isNaN(id)) {
    res.status(400).json({ error: "Invalid book ID" });
    return;
  }

  try {
    const result = await pool.query("SELECT * FROM books WHERE id = $1", [id]);

    if (result.rows.length === 0) {
      res.status(404).json({ error: "Book not found" });
      return;
    }

    res.status(200).json(result.rows[0]);
  } catch (error) {
    logger.error({ err: error, bookId: id }, "Failed to retrieve book");
    res.status(500).json({ error: "Internal server error" });
  }
});

router.post("/", async (req: Request, res: Response) => {
  const { title, author, published_year, available } = req.body;

  if (!title || !author) {
    res.status(400).json({ error: "Title and author are required" });
    return;
  }

  if (
    published_year !== undefined &&
    published_year !== null &&
    published_year <= 0
  ) {
    res.status(400).json({ error: "Published year must be a positive number" });
    return;
  }

  try {
    const result = await pool.query(
      `INSERT INTO books (title, author, published_year, available)
       VALUES ($1, $2, $3, $4)
       RETURNING *`,
      [title, author, published_year ?? null, available ?? true],
    );

    res.status(201).json(result.rows[0]);
  } catch (error) {
    logger.error({ err: error }, "Failed to create book");
    res.status(500).json({ error: "Failed to create book" });
  }
});

router.put("/:id", async (req: Request, res: Response) => {
  const id = Number(req.params.id);
  const { title, author, published_year, available } = req.body;

  if (Number.isNaN(id)) {
    res.status(400).json({ error: "Invalid book ID" });
    return;
  }

  if (!title || !author) {
    res.status(400).json({ error: "Title and author are required" });
    return;
  }

  if (
    published_year !== undefined &&
    published_year !== null &&
    published_year <= 0
  ) {
    res.status(400).json({ error: "Published year must be a positive number" });
    return;
  }

  try {
    const result = await pool.query(
      `UPDATE books
       SET title = $1, author = $2, published_year = $3, available = $4
       WHERE id = $5
       RETURNING *`,
      [title, author, published_year ?? null, available ?? true, id],
    );

    if (result.rows.length === 0) {
      res.status(404).json({ error: "Book not found" });
      return;
    }

    res.status(200).json(result.rows[0]);
  } catch (error) {
    logger.error({ err: error, bookId: id }, "Failed to update book");
    res.status(500).json({ error: "Failed to update book" });
  }
});

router.delete("/:id", async (req: Request, res: Response) => {
  const id = Number(req.params.id);

  if (Number.isNaN(id)) {
    res.status(400).json({ error: "Invalid book ID" });
    return;
  }

  try {
    const result = await pool.query(
      "DELETE FROM books WHERE id = $1 RETURNING *",
      [id],
    );

    if (result.rows.length === 0) {
      res.status(404).json({ error: "Book not found" });
      return;
    }

    res.status(204).send();
  } catch (error) {
    logger.error({ err: error, bookId: id }, "Failed to delete book");
    res.status(500).json({ error: "Failed to delete book" });
  }
});

export default router;
