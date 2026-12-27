import { createFileRoute } from '@tanstack/react-router';
import { isSameOriginRequest } from '~/lib/same_origin';

// Every router loads on the first API call, so a cold page render does not wait for them.
async function trpcHandler(request: Request) {
  const [{ fetchRequestHandler }, { appRouter }, { createContext }] = await Promise.all([
    import('@trpc/server/adapters/fetch'),
    import('~/api/trpc_router'),
    import('~/api/context')
  ]);
  return fetchRequestHandler({
    endpoint: '/api/trpc',
    req: request,
    router: appRouter,
    createContext: () => createContext()
  });
}

export const Route = createFileRoute('/api/trpc/$')({
  server: {
    handlers: {
      GET: ({ request }) => trpcHandler(request),
      // Mutations: reject cross-site browser requests (auth cookie is SameSite=None).
      POST: ({ request }) =>
        isSameOriginRequest(request, import.meta.env.VITE_SITE_URL)
          ? trpcHandler(request)
          : new Response('Cross-site request rejected', { status: 403 })
    }
  }
});
