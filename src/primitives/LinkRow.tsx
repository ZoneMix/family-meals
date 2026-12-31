import type { CSSProperties, MouseEvent, ReactNode } from "react";

type LinkRowProps = {
  className: string;
  href: string;
  onOpen: (event: MouseEvent) => void;
  cue: ReactNode;
  children: ReactNode;
};

const row: CSSProperties = { position: "relative" };
const hitArea: CSSProperties = { position: "absolute", inset: 0 };

export function LinkRow({ className, href, onOpen, cue, children }: LinkRowProps) {
  return (
    <li className={className} style={row}>
      <a href={href} onClick={onOpen}>
        {children}
        <span aria-hidden="true" style={hitArea} />
      </a>
      <span data-row-cue="" aria-hidden="true">{cue}</span>
    </li>
  );
}
