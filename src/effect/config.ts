import { Context, Effect, Layer, Redacted, Schema } from 'effect';
import { ConfigError } from './errors';

const NonEmptyString = Schema.String.check(Schema.isMinLength(1));
/** HS256 key material — at least 32 bytes as text. */
const SigningSecret = Schema.String.check(Schema.isMinLength(32));

const AppConfigSchema = Schema.Struct({
  dbUrl: NonEmptyString,
  upstashRedisUrl: NonEmptyString,
  upstashRedisToken: NonEmptyString,
  awsRegion: NonEmptyString,
  awsAccessKeyId: NonEmptyString,
  awsSecretAccessKey: NonEmptyString,
  awsS3BucketName: NonEmptyString,
  openaiApiKey: NonEmptyString,
  qstashToken: NonEmptyString,
  guestClaimSecret: SigningSecret,
  betterAuthUrl: NonEmptyString,
  siteUrl: NonEmptyString,
  cloudfrontUrl: NonEmptyString,
  isDev: Schema.Boolean,
  isProd: Schema.Boolean,
  isQstashEnabled: Schema.Boolean,
  /** Vercel production (not preview / local). */
  isProductionDeployment: Schema.Boolean,
  // optionals
  turnstileSecretKey: Schema.optional(NonEmptyString),
  /**
   * Vercel AI Gateway key, only for local / non-Vercel runs: on Vercel the gateway authenticates
   * through the deployment's OIDC token, so leave it unset there.
   */
  aiGatewayApiKey: Schema.optional(NonEmptyString)
});

type AppConfigDecoded = typeof AppConfigSchema.Type;

/** Secrets that are stored as `Redacted` at runtime (override decoded plain strings). */
type RedactedConfigKeys =
  | 'dbUrl'
  | 'upstashRedisToken'
  | 'awsSecretAccessKey'
  | 'openaiApiKey'
  | 'aiGatewayApiKey'
  | 'qstashToken'
  | 'guestClaimSecret'
  | 'turnstileSecretKey';

/** Service API for the loaded application configuration (secrets held as `Redacted`). */
export type AppConfigService = Omit<AppConfigDecoded, RedactedConfigKeys> & {
  readonly dbUrl: Redacted.Redacted<string>;
  readonly upstashRedisToken: Redacted.Redacted<string>;
  readonly awsSecretAccessKey: Redacted.Redacted<string>;
  readonly openaiApiKey: Redacted.Redacted<string>;
  readonly qstashToken: Redacted.Redacted<string>;
  readonly guestClaimSecret: Redacted.Redacted<string>;
  readonly turnstileSecretKey: Redacted.Redacted<string> | undefined;
  readonly aiGatewayApiKey: Redacted.Redacted<string> | undefined;
};

/** Resolve Postgres URL from DB_MODE for app runtime and Drizzle Kit scripts. */
export const resolveDbUrl = (env: NodeJS.ProcessEnv): string | undefined => {
  if (env.DB_MODE === 'PROD') return env.PG_DATABASE_URL1;
  if (env.DB_MODE === 'PREVIEW') return env.PG_DATABASE_URL2;
  if (env.DB_MODE !== undefined && env.DB_MODE !== '') return undefined;
  return env.PG_DATABASE_URL;
};

const isProductionMode = (env: NodeJS.ProcessEnv): boolean =>
  env.VERCEL_ENV === 'production' ||
  (env.VERCEL_ENV === undefined && env.NODE_ENV === 'production');

const loadConfig = Effect.fn('loadConfig')(function* () {
  const env = process.env;
  const parsed = Schema.decodeUnknownExit(AppConfigSchema)({
    dbUrl: resolveDbUrl(env),
    upstashRedisUrl: env.UPSTASH_REDIS_REST_URL,
    upstashRedisToken: env.UPSTASH_REDIS_REST_TOKEN,
    awsRegion: env.AWS_REGION,
    awsAccessKeyId: env.AWS_ACCESS_KEY_ID,
    awsSecretAccessKey: env.AWS_SECRET_ACCESS_KEY,
    awsS3BucketName: env.AWS_S3_FILES_BUCKET_NAME,
    openaiApiKey: env.OPENAI_API_KEY,
    qstashToken: env.QSTASH_TOKEN,
    guestClaimSecret: env.GUEST_CLAIM_SECRET,
    turnstileSecretKey: env.TURNSTILE_SECRET_KEY,
    aiGatewayApiKey: env.AI_GATEWAY_API_KEY || undefined,
    betterAuthUrl: env.VITE_BETTER_AUTH_URL,
    siteUrl: env.VITE_SITE_URL,
    cloudfrontUrl: env.VITE_AWS_CLOUDFRONT_URL,
    isDev: import.meta.env?.DEV === true || env.NODE_ENV === 'development',
    isProd: import.meta.env?.PROD === true || env.NODE_ENV === 'production',
    isQstashEnabled: isProductionMode(env),
    isProductionDeployment: isProductionMode(env)
  });

  if (parsed._tag === 'Failure') {
    return yield* Effect.fail(
      ConfigError.make({
        message: 'Invalid application configuration',
        cause: parsed.cause
      })
    );
  }

  const data = parsed.value;
  return {
    dbUrl: Redacted.make(data.dbUrl),
    upstashRedisUrl: data.upstashRedisUrl,
    upstashRedisToken: Redacted.make(data.upstashRedisToken),
    awsRegion: data.awsRegion,
    awsAccessKeyId: data.awsAccessKeyId,
    awsSecretAccessKey: Redacted.make(data.awsSecretAccessKey),
    awsS3BucketName: data.awsS3BucketName,
    openaiApiKey: Redacted.make(data.openaiApiKey),
    qstashToken: Redacted.make(data.qstashToken),
    guestClaimSecret: Redacted.make(data.guestClaimSecret),
    turnstileSecretKey: data.turnstileSecretKey
      ? Redacted.make(data.turnstileSecretKey)
      : undefined,
    aiGatewayApiKey: data.aiGatewayApiKey ? Redacted.make(data.aiGatewayApiKey) : undefined,
    betterAuthUrl: data.betterAuthUrl,
    siteUrl: data.siteUrl,
    cloudfrontUrl: data.cloudfrontUrl,
    isDev: data.isDev,
    isProd: data.isProd,
    isQstashEnabled: data.isQstashEnabled,
    isProductionDeployment: data.isProductionDeployment
  } satisfies AppConfigService;
});

export class AppConfig extends Context.Service<AppConfig, AppConfigService>()('AppConfig') {
  static readonly Live = Layer.effect(AppConfig)(loadConfig());
}
