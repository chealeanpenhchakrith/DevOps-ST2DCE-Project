import { Router, Request, Response } from "express";
import { logger } from "../logger";
import * as bookService from "../service/book.service";
import { validateBookInput } from "../service/book.validation";

const router = Router();

router.get("/", async (req: Request, res: Response) => {
  try {
    const books = await bookService.getAllBooks();
    res.status(200).json(books);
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
    const book = await bookService.getBookById(id);

    if (!book) {
      res.status(404).json({ error: "Book not found" });
      return;
    }

    res.status(200).json(book);
  } catch (error) {
    logger.error({ err: error, bookId: id }, "Failed to retrieve book");
    res.status(500).json({ error: "Internal server error" });
  }
});

router.post("/", async (req: Request, res: Response) => {
  const body = req.body ?? {};
  const validationError = validateBookInput(body);

  if (validationError) {
    res.status(400).json({ error: validationError });
    return;
  }

  try {
    const newBook = await bookService.createBook(body);
    res.status(201).json(newBook);
  } catch (error) {
    logger.error({ err: error }, "Failed to create book");
    res.status(500).json({ error: "Failed to create book" });
  }
});

router.put("/:id", async (req: Request, res: Response) => {
  const id = Number(req.params.id);
  const body = req.body ?? {};

  if (Number.isNaN(id)) {
    res.status(400).json({ error: "Invalid book ID" });
    return;
  }

  const validationError = validateBookInput(body);

  if (validationError) {
    res.status(400).json({ error: validationError });
    return;
  }

  try {
    const updatedBook = await bookService.updateBook(id, body);

    if (!updatedBook) {
      res.status(404).json({ error: "Book not found" });
      return;
    }

    res.status(200).json(updatedBook);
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
    const deleted = await bookService.deleteBook(id);

    if (!deleted) {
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
