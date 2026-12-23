"use client";

import Link from "next/link";
import { useState, type ComponentProps } from "react";

/**
 * A link that fetches its page in advance only once someone reaches for it (#872): the pointer enters
 * it, the keyboard focuses it, or a finger touches it.
 *
 * Next.js otherwise fetches the page of every link on the screen. The menu is on every page, so one
 * visit asked the server for all of its pages, and each of those requests runs the routing proxy even
 * when the page comes from a cache.
 */
export function IntentLink(props: Omit<ComponentProps<typeof Link>, "prefetch" | "onMouseEnter" | "onFocus" | "onTouchStart">) {
  const [reached, setReached] = useState(false);
  const reach = () => setReached(true);
  // null is the framework's own default, fetching in advance.
  return <Link {...props} prefetch={reached ? null : false} onMouseEnter={reach} onFocus={reach} onTouchStart={reach} />;
}
