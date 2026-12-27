'use client';

import { lazy, Suspense, useEffect, type ComponentProps } from 'react';

const load = () => import('./PromptMarkdownEditor');
const PromptMarkdownEditor = lazy(() =>
  load().then((mod) => ({ default: mod.PromptMarkdownEditor }))
);

/** Fetches CodeMirror once the page is interactive, so it is there before "Edit" is clicked. */
export function usePreloadPromptMarkdownEditor() {
  useEffect(() => {
    void load().catch(() => {});
  }, []);
}

/** `PromptMarkdownEditor` outside the page bundle, with a same-size box (320px + borders) meanwhile. */
export function LazyPromptMarkdownEditor(props: ComponentProps<typeof PromptMarkdownEditor>) {
  return (
    <Suspense fallback={<div className="h-[322px] rounded-md border border-input" />}>
      <PromptMarkdownEditor {...props} />
    </Suspense>
  );
}
