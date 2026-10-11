import Link from "next/link";
import type { AnchorHTMLAttributes, ReactNode } from "react";

type Props = Omit<AnchorHTMLAttributes<HTMLAnchorElement>, "href"> & {
  href: string;
  children: ReactNode;
};

/** Same-origin routes and hashes use Next.js client navigation; everything else stays a hard link. */
export function isAppHref(href: string): boolean {
  return href.startsWith("/") || href.startsWith("#");
}

export function AppLink({ href, children, ...props }: Props) {
  if (!isAppHref(href)) {
    return (
      <a href={href} {...props}>
        {children}
      </a>
    );
  }
  return (
    <Link href={href} {...props}>
      {children}
    </Link>
  );
}
