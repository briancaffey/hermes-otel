// Keeps the reader's place in a list that grows while they read it.
//
// Newest first: new lines arrive at the top. A reader at the top sees them; a
// reader who has scrolled down keeps the line they were looking at where it
// was. Following (oldest first, a tail): the list stays at its end while the
// reader is there, and stops following when they scroll up.
import * as React from "react";

const NEAR = 24;

type Anchor = { key: string; offset: number };

function firstVisible(el: HTMLElement): Anchor | null {
  for (const row of Array.from(el.querySelectorAll<HTMLElement>("[data-key]"))) {
    const offset = row.offsetTop - el.scrollTop;
    if (offset + row.offsetHeight > 0) return { key: row.dataset.key || "", offset };
  }
  return null;
}

export function useReadingPlace(ref: React.RefObject<HTMLElement | null>, rows: unknown, tail: boolean) {
  const anchor = React.useRef<Anchor | null>(null);
  const [atEnd, setAtEnd] = React.useState(true);

  const onScroll = React.useCallback(() => {
    const el = ref.current;
    if (!el) return;
    anchor.current = el.scrollTop > NEAR ? firstVisible(el) : null;
    setAtEnd(el.scrollHeight - el.scrollTop - el.clientHeight < NEAR * 3);
  }, [ref]);

  React.useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (tail) {
      if (atEnd) el.scrollTop = el.scrollHeight;
      return;
    }
    const a = anchor.current;
    if (!a) return;
    const row = Array.from(el.querySelectorAll<HTMLElement>("[data-key]")).find((r) => r.dataset.key === a.key);
    if (row) el.scrollTop = row.offsetTop - a.offset;
    // Only new rows move the list (not `atEnd`): the reader's own scrolling is left alone.
  }, [rows, tail]);

  const jumpToEnd = React.useCallback(() => {
    const el = ref.current;
    if (el) el.scrollTop = el.scrollHeight;
    setAtEnd(true);
  }, [ref]);

  return { onScroll, atEnd, jumpToEnd };
}
