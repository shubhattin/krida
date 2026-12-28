import { Effect, Layer } from 'effect';
import OpenAI from 'openai';
import { describe, expect, it } from 'vitest';
import { OpenAiBatchClient } from '~/effect/ai';
import { IMAGE_CONFIG, OPENAI_MODELS } from '~/util/ai/image_gen';
import { createAiBatch, getAiBatchResult, type AiBatchInput } from './index';

const CUSTOM_ID = 'puzzle-image-1';

/** Same fields as `trigger_batch_puzzle_image_gen` sends. */
const image_request: AiBatchInput = {
  type: 'image',
  custom_id: CUSTOM_ID,
  prompt: 'A lotus pond',
  model: OPENAI_MODELS.image_generation,
  quality: IMAGE_CONFIG.IMAGE_GEN_QUALITY,
  size: IMAGE_CONFIG.IMAGE_GEN_DIMS
};

/**
 * The real OpenAI client over a fake `fetch`, so nothing leaves the process. Keeps the uploaded
 * input file and serves `output_jsonl` as the output file.
 */
const fakeOpenAi = (output_jsonl = '') => {
  const uploads: string[] = [];
  const batch = {
    id: 'batch-1',
    status: 'completed',
    input_file_id: 'file-in',
    output_file_id: 'file-out'
  };
  const openai = new OpenAI({
    apiKey: 'test',
    maxRetries: 0,
    fetch: async (url, init) => {
      const request = new Request(url, init);
      const { pathname } = new URL(request.url);
      if (pathname === '/v1/files') {
        const file = (await request.formData()).get('file');
        if (file instanceof File) uploads.push(await file.text());
        return Response.json({ id: 'file-in' });
      }
      if (pathname === '/v1/files/file-out/content') return new Response(output_jsonl);
      if (pathname.startsWith('/v1/batches')) return Response.json(batch);
      return new Response(null, { status: 404 });
    }
  });
  return {
    uploads,
    layer: Layer.succeed(OpenAiBatchClient, { client: Effect.succeed(openai) })
  };
};

describe('image batches', () => {
  it("uploads a valid line for the app's image model at medium quality", async () => {
    const { uploads, layer } = fakeOpenAi();

    await Effect.runPromise(createAiBatch([image_request]).pipe(Effect.provide(layer)));

    expect(uploads.map((jsonl) => JSON.parse(jsonl))).toEqual([
      {
        custom_id: CUSTOM_ID,
        method: 'POST',
        url: '/v1/images/generations',
        body: {
          model: 'gpt-image-2.5-sunburst',
          prompt: 'A lotus pond',
          quality: 'medium',
          size: '1536x1024'
        }
      }
    ]);
  });

  it('reads the image back when OpenAI adds fields next to it', async () => {
    const { layer } = fakeOpenAi(
      JSON.stringify({
        id: 'batch_req_1',
        custom_id: CUSTOM_ID,
        response: {
          status_code: 200,
          request_id: 'req_1',
          body: {
            created: 1,
            quality: 'medium',
            size: '1536x1024',
            data: [{ b64_json: 'aW1n', encrypted_edit_state: 'opaque-token' }]
          }
        },
        error: null
      })
    );

    const result = await Effect.runPromise(
      getAiBatchResult('batch-1', { outputs: [{ type: 'image', custom_id: CUSTOM_ID }] }).pipe(
        Effect.provide(layer)
      )
    );

    expect(result).toMatchObject({
      status: 'completed',
      responses: [{ type: 'image', success: true, custom_id: CUSTOM_ID, image_b64: 'aW1n' }]
    });
  });
});
