'use client';

import { lazy, Suspense, useEffect } from 'react';

const load = () => import('~/components/ui/markdown-view');
const MarkdownView = lazy(() => load().then((mod) => ({ default: mod.MarkdownView })));

/** Fetches the renderer once the page is interactive, so it is there before a preview opens. */
export function usePreloadMarkdownView() {
  useEffect(() => {
    void load().catch(() => {});
  }, []);
}

/** `MarkdownView` outside the page bundle; shows the raw text in the same place until it loads. */
export function LazyMarkdownView({ children }: { children: string }) {
  return (
    <Suspense fallback={<div className="leading-relaxed whitespace-pre-wrap">{children}</div>}>
      <MarkdownView>{children}</MarkdownView>
    </Suspense>
  );
}
