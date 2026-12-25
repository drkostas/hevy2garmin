import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

type LinkProps = { href: string; prefetch?: boolean | null; children?: React.ReactNode } & Record<string, unknown>;
const links: LinkProps[] = [];

vi.mock("next/navigation", () => ({ usePathname: () => "/dashboard", useRouter: () => ({}) }));
vi.mock("next/link", () => ({
  default: (props: LinkProps) => {
    links.push(props);
    return <a href={props.href}>{props.children}</a>;
  },
}));

import { NavBar } from "./nav-bar";

/** Every page carries the menu, so a link that fetches on its own is a request on every visit (#872). */
describe("NavBar", () => {
  beforeEach(() => {
    links.length = 0;
    renderToStaticMarkup(<NavBar />);
  });

  it("draws the logo, and the five pages in the bar and in the menu of a phone", () => {
    expect(links).toHaveLength(11);
    expect(new Set(links.map((l) => l.href)).size).toBe(5);
  });

  it("the page to try it stands in the menu only where it exists", () => {
    expect(links.map((l) => l.href)).not.toContain("/try");
    links.length = 0;
    renderToStaticMarkup(<NavBar tryPage />);
    expect(links.filter((l) => l.href === "/try")).toHaveLength(2);
  });

  it("no link fetches its page before someone reaches for it", () => {
    expect(links.filter((l) => l.prefetch !== false).map((l) => l.href)).toEqual([]);
  });

  it("every link listens for the pointer, the focus and a touch", () => {
    for (const l of links) {
      for (const on of ["onMouseEnter", "onFocus", "onTouchStart"]) expect(l[on], `${l.href} ${on}`).toBeTypeOf("function");
    }
  });
});
