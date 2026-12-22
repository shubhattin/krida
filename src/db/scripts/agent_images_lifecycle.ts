/**
 * Adds (or replaces) the bucket lifecycle rule that expires unsent agent chat images: uploads are
 * tagged `state=pending` and retagged `state=sent` when their message is accepted, so anything
 * still pending a day later was never sent. Every other rule on the bucket is left untouched.
 *
 * Dry run by default (prints the before/after configuration):
 *   bun src/db/scripts/agent_images_lifecycle.ts
 * Write it:
 *   bun src/db/scripts/agent_images_lifecycle.ts --apply
 */
import path from 'node:path';
import * as dotenv from 'dotenv';
import { z } from 'zod';
import {
  GetBucketLifecycleConfigurationCommand,
  PutBucketLifecycleConfigurationCommand,
  type PutBucketLifecycleConfigurationCommandInput,
  S3Client,
  type LifecycleRule
} from '@aws-sdk/client-s3';
import { PROJECT_S3_ALIAS } from '../../constants';

dotenv.config({ path: path.resolve(import.meta.dirname, '../../../.env') });

const envs = z
  .object({
    AWS_REGION: z.string(),
    AWS_ACCESS_KEY_ID: z.string(),
    AWS_SECRET_ACCESS_KEY: z.string(),
    AWS_S3_FILES_BUCKET_NAME: z.string()
  })
  .parse(process.env);

const RULE_ID = `${PROJECT_S3_ALIAS}-agent-chat-images-pending`;

const pendingImagesRule: LifecycleRule = {
  ID: RULE_ID,
  Status: 'Enabled',
  Filter: {
    And: {
      Prefix: `${PROJECT_S3_ALIAS}/agent_chat_images/`,
      Tags: [{ Key: 'state', Value: 'pending' }]
    }
  },
  Expiration: { Days: 1 }
};

const s3 = new S3Client({
  region: envs.AWS_REGION,
  credentials: {
    accessKeyId: envs.AWS_ACCESS_KEY_ID,
    secretAccessKey: envs.AWS_SECRET_ACCESS_KEY
  }
});
const bucket = envs.AWS_S3_FILES_BUCKET_NAME;

/** The bucket's lifecycle config as it is now (the rules and the bucket-wide transition size). */
async function readConfig() {
  try {
    const current = await s3.send(new GetBucketLifecycleConfigurationCommand({ Bucket: bucket }));
    return {
      rules: current.Rules ?? [],
      transitionMinSize: current.TransitionDefaultMinimumObjectSize
    };
  } catch (error) {
    if (error instanceof Error && error.name === 'NoSuchLifecycleConfiguration') {
      const rules: LifecycleRule[] = [];
      return { rules, transitionMinSize: undefined };
    }
    throw error;
  }
}

async function main() {
  const apply = process.argv.includes('--apply');
  const { rules: before, transitionMinSize } = await readConfig();
  const after = [...before.filter((rule) => rule.ID !== RULE_ID), pendingImagesRule];

  console.log(`Bucket: ${bucket}`);
  // Written back unchanged: leaving it out would reset the bucket's setting to the default.
  console.log(`Transition default minimum object size: ${transitionMinSize ?? '(not set)'}`);
  console.log('Before:', JSON.stringify({ Rules: before }, null, 2));
  console.log('After:', JSON.stringify({ Rules: after }, null, 2));

  if (!apply) {
    console.log('\nDry run: nothing written. Re-run with --apply to save the "After" rules.');
    return;
  }
  const input: PutBucketLifecycleConfigurationCommandInput = {
    Bucket: bucket,
    LifecycleConfiguration: { Rules: after }
  };
  if (transitionMinSize) input.TransitionDefaultMinimumObjectSize = transitionMinSize;
  await s3.send(new PutBucketLifecycleConfigurationCommand(input));
  console.log(`\nSaved lifecycle rule ${RULE_ID}.`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
