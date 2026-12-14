export interface BookInput {
  title?: unknown;
  author?: unknown;
  published_year?: unknown;
  available?: unknown;
}

export function validateBookInput(input: BookInput): string | null {
  if (
    !input.title ||
    typeof input.title !== "string" ||
    input.title.trim() === ""
  ) {
    return "Title and author are required";
  }

  if (
    !input.author ||
    typeof input.author !== "string" ||
    input.author.trim() === ""
  ) {
    return "Title and author are required";
  }

  if (
    input.published_year !== undefined &&
    input.published_year !== null &&
    (typeof input.published_year !== "number" || input.published_year <= 0)
  ) {
    return "Published year must be a positive number";
  }

  return null;
}
