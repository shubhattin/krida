import { defineConfig } from 'vite';
import { devtools } from '@tanstack/devtools-vite';

import { tanstackStart } from '@tanstack/react-start/plugin/vite';
import { nitro } from 'nitro/vite';

import viteReact from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

/**
 * Browser chunks. By default Rolldown gives every small module shared by a few routes its own file,
 * which adds up to 100+ requests per page.
 *
 * `$initial` is everything the entry imports statically: every page needs all of it, so one chunk
 * costs nothing. Keep it a single group. Splitting it (say, packages from `src`) makes the chunks
 * import each other, because TanStack Start's entry imports `src/router`, and then nothing hydrates.
 */
const client_chunk_groups = [
  {
    name: 'app',
    tags: ['$initial' as const],
    priority: 10
  },
  {
    // Icons are a few hundred bytes each.
    name: 'icons',
    test: /[\\/]node_modules[\\/](lucide-react|react-icons)[\\/]/,
    includeDependenciesRecursively: false
  }
];

const config = defineConfig({
  resolve: {
    tsconfigPaths: true
  },
  environments: {
    client: {
      build: {
        rolldownOptions: { output: { codeSplitting: { groups: client_chunk_groups } } }
      }
    }
  },
  plugins: [
    devtools(),
    tailwindcss(),
    tanstackStart(),
    // Server code splitting needs Rolldown >= 1.2.7 (Vite >= 8.2.6): older versions emit an SSR
    // chunk that exports an undeclared `ssr_exports`, which 500s every request.
    // https://github.com/TanStack/router/issues/8031
    nitro({
      // Nitro makes one chunk per package and folds shared dependencies into the first one that uses
      // them, which put React and zod in the AI SDK's chunks. Give the packages every page needs
      // chunks of their own.
      rolldownConfig: {
        output: {
          codeSplitting: {
            groups: [
              {
                name: '_libs/react',
                test: /node_modules[\\/](react|react-dom|scheduler|use-sync-external-store)[\\/]/,
                priority: 10
              },
              { name: '_libs/zod', test: /node_modules[\\/]zod[\\/]/, priority: 10 },
              {
                name: '_libs/crypto',
                test: /node_modules[\\/](jose|uncrypto)[\\/]/,
                priority: 10
              }
            ]
          }
        }
      },
      // Runtime picks gnu vs musl, so the whole package (including .node files) is traced.
      traceDeps: ['lipilekhika*']
    }),
    viteReact({
      babel: {
        plugins: ['babel-plugin-react-compiler']
      }
    })
  ]
});

export default config;
