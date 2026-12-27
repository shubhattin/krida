import { createFileRoute } from '@tanstack/react-router';

export const Route = createFileRoute('/api/agents/chat')({
  server: {
    handlers: {
      // Loaded on demand: the handler brings in the AI SDKs, which no page render needs.
      POST: async ({ request }) => {
        const { handleChat } = await import('./-chat_handler');
        return handleChat(request);
      }
    }
  }
});
