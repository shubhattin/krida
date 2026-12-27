import { Context, Effect, Layer, Redacted, Schema } from 'effect';
import { lazyPromise } from '~/lib/lazy_promise';
import { AppConfig } from './config';
import { QueueError, ValidationError } from './errors';

const PositiveInt = Schema.Int.check(Schema.isGreaterThan(0));
const NonNegInt = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0));
const Key32 = Schema.String.check(Schema.isBetweenLength(32, 32));
const NonEmptyString = Schema.String.check(Schema.isMinLength(1));

export type QstashPath =
  | '/schedule_listing'
  | '/padajala/schedule_listing'
  | '/save_ai_batch_results';

/** Destination URL a message is published to — also the signed `sub` the receiver must match. */
export const qstashTargetUrl = (siteUrl: string, path: QstashPath) =>
  `${siteUrl}/api/qstash${path}`;

export const scheduleListingPayloadSchema = Schema.Struct({
  puzzle_id: PositiveInt,
  schedule_id: PositiveInt,
  listing_verify_key: Key32
});

export const aiBatchResultsPayloadSchema = Schema.Struct({
  batch_id: NonEmptyString,
  poll_attempt: NonNegInt
});

export type ScheduleListingPayload = typeof scheduleListingPayloadSchema.Type;
export type AiBatchResultsPayload = typeof aiBatchResultsPayloadSchema.Type;

/** QStash rejects negative/fractional delays; clamp after computing start_time − now − skew. */
export const qstashDelaySeconds = (seconds: number): number => Math.max(0, Math.floor(seconds));

const tryQueue = <A>(operation: string, run: () => Promise<A>) =>
  Effect.tryPromise({
    try: run,
    catch: (cause) => QueueError.make({ operation, cause })
  }).pipe(Effect.annotateLogs({ category: 'qstash', operation }));

export class QStashPublisher extends Context.Service<
  QStashPublisher,
  {
    readonly publishScheduleListing: (
      data: ScheduleListingPayload,
      delay_s: number
    ) => Effect.Effect<void, QueueError>;
    readonly publishPadajalaScheduleListing: (
      data: ScheduleListingPayload,
      delay_s: number
    ) => Effect.Effect<void, QueueError>;
    readonly publishAiBatchResults: (
      data: AiBatchResultsPayload,
      delay_s: number
    ) => Effect.Effect<void, QueueError>;
  }
>()('QStashPublisher') {
  static readonly Live = Layer.effect(QStashPublisher)(
    Effect.gen(function* () {
      const config = yield* AppConfig;
      const loadClient = lazyPromise(async () => {
        const { Client } = await import('@upstash/qstash');
        return new Client({ token: Redacted.value(config.qstashToken) });
      });
      const enabled = config.isQstashEnabled;

      const publish = <A>(
        operation: string,
        path: QstashPath,
        body: A,
        delay_s: number
      ): Effect.Effect<void, QueueError> => {
        if (!enabled) return Effect.void;
        return tryQueue(operation, async () => {
          const client = await loadClient();
          await client.publishJSON({
            url: qstashTargetUrl(config.siteUrl, path),
            delay: delay_s,
            body
          });
          console.log(`[qstash] published ${operation} (delay: ${delay_s}s)`);
        });
      };

      return {
        publishScheduleListing: (data, delay_s) =>
          publish('schedule_listing', '/schedule_listing', data, delay_s),
        publishPadajalaScheduleListing: (data, delay_s) =>
          publish('padajala_schedule_listing', '/padajala/schedule_listing', data, delay_s),
        publishAiBatchResults: (data, delay_s) =>
          publish('save_ai_batch_results', '/save_ai_batch_results', data, delay_s)
      };
    })
  );
}

export const decodeQstashPayload = <S extends Schema.ConstraintDecoder<unknown>>(
  schema: S,
  // SAFETY: this function is the QStash I/O boundary — its whole job is decoding the
  // untrusted wire payload with the caller-supplied schema, so `input` is inherently unknown.
  // oxlint-disable-next-line anti-slop/no-unknown-parameters
  input: unknown
): Effect.Effect<S['Type'], ValidationError> =>
  Effect.try({
    try: () => Schema.decodeUnknownSync(schema)(input),
    catch: (cause) =>
      ValidationError.make({
        message: 'Invalid QStash payload',
        cause
      })
  });
