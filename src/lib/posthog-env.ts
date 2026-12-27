/**
 * Kept apart from `posthog-error.ts`: the browser loads this on every page, and that module pulls in
 * all of `effect`.
 */
export type PostHogEnv = {
  readonly PROD: boolean;
  readonly DEV?: boolean;
  readonly VITE_POSTHOG_KEY?: string;
  readonly VITE_POSTHOG_URL?: string;
};

/** Production build with the existing project key and api host. */
export function isPostHogEnabled(env: PostHogEnv): boolean {
  return Boolean(env.PROD && env.VITE_POSTHOG_KEY && env.VITE_POSTHOG_URL);
}
