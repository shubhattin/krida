# Agent chat images: S3 storage, cleanup and bucket setup

Images attached in the `/admin/agents` chat are stored in the shared S3 files bucket
(`AWS_S3_FILES_BUCKET_NAME`). Krīḍā, Akṣara and the TSC projects portal all use this bucket,
each under its own prefix. **This repo's prefix is `002_krida`.**

| App                 | Prefix                |
| ------------------- | --------------------- |
| Akṣara              | `001_akshara`         |
| Krīḍā               | `002_krida`           |
| TSC projects portal | `003_projects_portal` |

## How images are stored

- **Key:** `<prefix>/agent_chat_images/<random id>.webp` (`.jpg` when the browser can't encode WebP). The id is random, so keys can't be guessed.
- **What the database holds:** only the image's metadata (key, name, type, size, width, height), as a `data-image_attachment` part in `agent_messages.parts` (jsonb). The image bytes are never stored in the database.
- **Tags:**
  - Each upload is tagged `state=pending`.
  - When the message carrying it is accepted, the chat route retags it `state=sent`.
  - The TSC portal also tags `owner=<user id>`, because its chats belong to one admin each.
- **Deletion:** deleting a chat or message (and, in Akṣara, a batch or a gesture with focused chats) deletes its images from S3. Removing an image chip before sending deletes the upload straight away.

## Bucket policy: keep chat images off CloudFront

The bucket lets the CloudFront distribution read every object. This statement in the bucket policy stops it serving chat images, while everything else stays public through the CDN. The app is unaffected, because it reads images with its IAM credentials.

```json
{
  "Sid": "DenyCloudFrontAgentChatImages",
  "Effect": "Deny",
  "Principal": { "Service": "cloudfront.amazonaws.com" },
  "Action": "s3:GetObject",
  "Resource": "arn:aws:s3:::<bucket>/*/agent_chat_images/*"
}
```

## Lifecycle rules: expire unsent uploads

An upload that is never sent (the tab closed, a failed discard) stays `state=pending`. One lifecycle rule per prefix deletes such objects after a day. Sent images are tagged `state=sent`, so the rules never touch them. Nothing else in the bucket carries the `state` tag.

The rules are optional. The app works without them, and leftover uploads would just stay in the bucket.

Current rules (a bucket can have only one lifecycle configuration, so this is the whole of it):

```json
{
  "Rules": [
    {
      "ID": "001_akshara-agent-chat-images-pending",
      "Status": "Enabled",
      "Filter": {
        "And": {
          "Prefix": "001_akshara/agent_chat_images/",
          "Tags": [{ "Key": "state", "Value": "pending" }]
        }
      },
      "Expiration": { "Days": 1 },
      "NoncurrentVersionExpiration": { "NoncurrentDays": 1 }
    },
    {
      "ID": "002_krida-agent-chat-images-pending",
      "Status": "Enabled",
      "Filter": {
        "And": {
          "Prefix": "002_krida/agent_chat_images/",
          "Tags": [{ "Key": "state", "Value": "pending" }]
        }
      },
      "Expiration": { "Days": 1 },
      "NoncurrentVersionExpiration": { "NoncurrentDays": 1 }
    },
    {
      "ID": "003_projects_portal-agent-chat-images-pending",
      "Status": "Enabled",
      "Filter": {
        "And": {
          "Prefix": "003_projects_portal/agent_chat_images/",
          "Tags": [{ "Key": "state", "Value": "pending" }]
        }
      },
      "Expiration": { "Days": 1 },
      "NoncurrentVersionExpiration": { "NoncurrentDays": 1 }
    }
  ]
}
```

`NoncurrentVersionExpiration` only matters if bucket versioning is turned on. Without versioning it does nothing.

S3 runs lifecycle rules about once a day, so a pending upload disappears within 1 to 2 days.

### Managing the rules from AWS CloudShell

Open CloudShell from the `>_` icon in the AWS console's top bar. It runs with your console login's permissions, so the app's IAM user needs no lifecycle permissions.

```bash
BUCKET=<the AWS_S3_FILES_BUCKET_NAME value>

# Inspect
aws s3api get-bucket-lifecycle-configuration --bucket "$BUCKET"   # NoSuchLifecycleConfiguration = no rules
aws s3api get-bucket-versioning --bucket "$BUCKET"                # empty output = versioning never enabled

# Apply: save the JSON above as lifecycle.json, then
aws s3api put-bucket-lifecycle-configuration --bucket "$BUCKET" --lifecycle-configuration file://lifecycle.json

# Remove every lifecycle rule on the bucket
aws s3api delete-bucket-lifecycle --bucket "$BUCKET"
```

- **`put-bucket-lifecycle-configuration` replaces the whole configuration.** Before adding or changing a rule, run `get-bucket-lifecycle-configuration`, then put back every rule you want to keep, including other projects' rules, together with the new one.
- **If the get output has `TransitionDefaultMinimumObjectSize`,** pass it back with `--transition-default-minimum-object-size <value>`. Otherwise it resets to the default.
- **To remove only one app's rule,** put back the configuration without that rule. `delete-bucket-lifecycle` removes every rule on the bucket.
- **The console works too:** S3, then the bucket, then **Management**, then **Lifecycle rules**. Rules are shown and edited one at a time there.

### Inspecting stored images

```bash
aws s3 ls "s3://$BUCKET/002_krida/agent_chat_images/" --human-readable --summarize
aws s3api get-object-tagging --bucket "$BUCKET" --key "002_krida/agent_chat_images/<id>.webp"
```

## IAM permissions the app needs

`s3:PutObject`, `s3:GetObject`, `s3:PutObjectTagging`, `s3:GetObjectTagging` and `s3:DeleteObject` on the bucket's objects.

`s3:ListBucket` on the bucket too. Without it, S3 answers a missing object with 403 instead of 404, and the app then reports a server error instead of "attach it again".
