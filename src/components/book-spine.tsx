"use client";

import Link from "next/link";
import { SHELF_LEAN_DEG, setShelfOrigin, spineAuthor, spineLook } from "@/lib/shelf";
import type { Book } from "@/lib/types";
import { cn } from "@/lib/utils";

const recordOrigin = (event: React.MouseEvent<HTMLAnchorElement>, bookId: string) => {
  const el = event.currentTarget;
  const box = el.getBoundingClientRect();
  const flat = getComputedStyle(el).getPropertyValue("--spine-flat").trim() === "1";
  const tilt = Number.parseFloat(el.style.getPropertyValue("--spine-tilt")) || 0;
  setShelfOrigin({
    bookId,
    centerX: box.left + box.width / 2,
    centerY: box.top + box.height / 2,
    width: el.offsetWidth,
    height: el.offsetHeight,
    flat,
    angle: flat ? tilt : SHELF_LEAN_DEG,
  });
};

type SpineBook = Pick<Book, "id" | "title" | "authors">;

/**
 * One book spine as drawn on the shelf. A book from the family library links to its
 * page (opened as the open-book modal); a freeform title has no page, so it is a
 * plain spine.
 */
export function BookSpine({
  book,
  dimmed = false,
  linked = true,
}: {
  book: SpineBook;
  dimmed?: boolean;
  linked?: boolean;
}) {
  const look = spineLook(book);
  const author = spineAuthor(book.authors);
  const label = `${book.title}${book.authors.length ? ` by ${book.authors.join(", ")}` : ""}`;
  const style = {
    "--spine-color": look.color,
    "--spine-length": `${look.length}px`,
    "--spine-thickness": `${look.thickness}px`,
    "--spine-x": `${look.offsetX}px`,
    "--spine-tilt": `${look.tilt}deg`,
  } as React.CSSProperties;
  const contents = (
    <>
      <span className="shelf-spine-title">{book.title}</span>
      {author && (
        <span className="shelf-spine-author" aria-hidden="true">
          {author}
        </span>
      )}
    </>
  );
  return (
    <li className="shelf-slot">
      {linked ? (
        <Link
          href={`/library/${book.id}`}
          scroll={false}
          data-book-id={book.id}
          aria-label={label}
          aria-hidden={dimmed || undefined}
          tabIndex={dimmed ? -1 : undefined}
          onClick={(event) => recordOrigin(event, book.id)}
          className={cn("shelf-spine", dimmed && "is-dimmed")}
          data-trim={look.trim}
          style={style}
        >
          {contents}
        </Link>
      ) : (
        <span className="shelf-spine is-static" data-trim={look.trim} style={style}>
          {contents}
        </span>
      )}
    </li>
  );
}
