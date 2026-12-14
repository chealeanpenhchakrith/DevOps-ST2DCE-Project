import { Router, Request, Response } from "express";
import { pool } from "../db";

const router = Router();

router.get("/", async (req: Request, res: Response) => {
  try {
    const result = await pool.query("SELECT * FROM books ORDER BY id ASC");
    res.status(200).json(result.rows);
  } catch (error) {
    console.error("Error in GET /books", error);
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
    console.error(`Error in GET /books/${id}:`, error);
    res.status(500).json({ error: "Internal server error" });
  }
});

export default router;
