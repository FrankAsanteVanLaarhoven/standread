"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { DOCK } from "./shell";

/**
 * The context navigator.
 *
 * A client component only because it needs the active pathname to mark the
 * current context; everything it renders is static. `aria-current="page"` is the
 * accessible statement of where you are, and the accent colour repeats it — the
 * accent marks active context here rather than decorating a brand, which is the
 * only job it has in this product.
 */
export function WorkspaceDock() {
  const pathname = usePathname();
  return (
    <nav className="ws-dock" aria-label="Workspace contexts">
      {DOCK.map((item) => (
        <Link
          key={item.href}
          href={item.href}
          aria-current={item.href === pathname ? "page" : undefined}
        >
          <span className="glyph" aria-hidden="true">
            {item.glyph}
          </span>
          <span>{item.label}</span>
        </Link>
      ))}
    </nav>
  );
}
