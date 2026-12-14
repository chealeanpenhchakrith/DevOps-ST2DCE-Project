import booksController from "./controller/books.controller";
import express from "express";

const app = express();

app.use(express.json());

app.use("/books", booksController);

app.listen(3000, () => {
  console.log("Server is running on http://localhost:3000");
});
