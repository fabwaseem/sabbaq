import Link from "next/link";
import type { MouseEventHandler, ReactNode } from "react";

export function AppLink({
  href,
  children,
  className,
  hrefLang,
  onClick,
  ...rest
}: {
  href: string;
  children: ReactNode;
  className?: string;
  hrefLang?: string;
  onClick?: MouseEventHandler<HTMLAnchorElement>;
  "aria-label"?: string;
  "aria-current"?: "page" | undefined;
}) {
  const external = /^https?:\/\//.test(href);
  if (external) {
    return (
      <a className={className} href={href} hrefLang={hrefLang} rel="noopener noreferrer" onClick={onClick}>
        {children}
      </a>
    );
  }
  return (
    <Link className={className} href={href} hrefLang={hrefLang} onClick={onClick} {...rest}>
      {children}
    </Link>
  );
}
