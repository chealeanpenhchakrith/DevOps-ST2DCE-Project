import { describe, it, expect } from "vitest";
import { validateBookInput } from "./book.validation";

describe("validateBookInput", () => {
  it("returns null for a valid book", () => {
    const error = validateBookInput({
      title: "The Phoenix Project",
      author: "Gene Kim",
      published_year: 2013,
    });

    expect(error).toBeNull();
  });

  it("returns an error when title is missing", () => {
    const error = validateBookInput({
      author: "Gene Kim",
    });

    expect(error).toBe("Title and author are required");
  });

  it("returns an error when author is empty", () => {
    const error = validateBookInput({
      title: "The Phoenix Project",
      author: "   ",
    });

    expect(error).toBe("Title and author are required");
  });

  it("returns an error when published_year is zero or negative", () => {
    const error = validateBookInput({
      title: "The Phoenix Project",
      author: "Gene Kim",
      published_year: -10,
    });

    expect(error).toBe("Published year must be a positive number");
  });
});
