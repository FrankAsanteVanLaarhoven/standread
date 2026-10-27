import Link from "next/link";

/**
 * Keyset pagination, exposed without becoming offset pagination.
 *
 * Next is trivial: the API hands back the cursor for the following page. Going
 * *back* is the part a keyset scheme does not give you, because a cursor points
 * forward only. The usual fix is to switch the UI to page numbers, which
 * silently reintroduces every defect keyset exists to avoid — under an
 * append-only graph, offset pagination drops rows and repeats others as the
 * data grows beneath a reader.
 *
 * So the explorer keeps a stack of the cursors it has already used, and Back
 * pops it. The stack rides in the URL rather than in component state: it
 * survives a reload and a shared link, and it needs no JavaScript, which keeps
 * every request for data on the server where the credential is.
 *
 * Changing the page size clears the stack. A cursor is a position in a page
 * boundary, so cursors minted at one size mean nothing at another, and carrying
 * them across would land a reader in the middle of a page they never saw.
 */

const PAGE_SIZES = [10, 25, 50, 100];

const STACK_SEPARATOR = "~";

export interface PageState {
  cursor?: string;
  stack: string[];
  pageSize: number;
}

/** Read the paging state out of a route's search params. */
export function readPageState(
  params: Record<string, string | string[] | undefined>,
  defaultSize: number,
): PageState {
  const one = (key: string): string | undefined => {
    const value = params[key];
    return Array.isArray(value) ? value[0] : value;
  };
  const raw = Number(one("size"));
  const stack = one("stack");
  return {
    cursor: one("cursor"),
    stack: stack ? stack.split(STACK_SEPARATOR).filter(Boolean) : [],
    pageSize: PAGE_SIZES.includes(raw) ? raw : defaultSize,
  };
}

function href(
  basePath: string,
  keep: Record<string, string | undefined>,
  next: { cursor?: string; stack?: string[]; size?: number },
): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(keep)) {
    if (value !== undefined && value !== "") search.set(key, value);
  }
  if (next.cursor) search.set("cursor", next.cursor);
  if (next.stack && next.stack.length > 0) search.set("stack", next.stack.join(STACK_SEPARATOR));
  if (next.size) search.set("size", String(next.size));
  const query = search.toString();
  return query ? `${basePath}?${query}` : basePath;
}

export function Pagination({
  basePath,
  keep = {},
  state,
  shown,
  nextCursor,
  hasMore,
  totalMatched,
}: {
  basePath: string;
  keep?: Record<string, string | undefined>;
  state: PageState;
  shown: number;
  nextCursor: string | null;
  hasMore: boolean;
  totalMatched: number | null;
}) {
  const { cursor, stack, pageSize } = state;
  const onFirstPage = cursor === undefined;
  const previousCursor = stack.length > 0 ? stack[stack.length - 1] : undefined;

  return (
    <nav className="pager" aria-label="Pagination">
      <span className="sub">
        {/* A count of what is on screen. The total is rendered only when the API
            returned one — an estimate here would be read as a fact about the
            graph. */}
        {shown} row{shown === 1 ? "" : "s"} on this page
        {totalMatched !== null ? <> · {totalMatched} matched</> : null}
        {totalMatched === null && hasMore ? <> · more pages exist</> : null}
      </span>

      <span className="pagerbuttons">
        {onFirstPage ? (
          <span className="chip disabled" aria-disabled="true">
            Back
          </span>
        ) : (
          <Link
            className="chip"
            href={href(basePath, keep, {
              cursor: previousCursor,
              stack: stack.slice(0, -1),
              size: pageSize,
            })}
          >
            Back
          </Link>
        )}
        {hasMore && nextCursor ? (
          <Link
            className="chip"
            href={href(basePath, keep, {
              cursor: nextCursor,
              stack: cursor ? [...stack, cursor] : stack,
              size: pageSize,
            })}
          >
            Next
          </Link>
        ) : (
          <span className="chip disabled" aria-disabled="true">
            Next
          </span>
        )}
      </span>

      <span className="sub">
        rows per page:{" "}
        {PAGE_SIZES.map((size) => (
          <Link
            key={size}
            className={size === pageSize ? "chip on" : "chip"}
            // No cursor and no stack: a cursor minted at one page size does not
            // name a boundary at another.
            href={href(basePath, keep, { size })}
          >
            {size}
          </Link>
        ))}
      </span>
    </nav>
  );
}
