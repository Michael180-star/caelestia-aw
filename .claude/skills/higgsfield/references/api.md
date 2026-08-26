# Higgsfield REST API

Everything `scripts/hf.py` does, in raw HTTP. Read this when the script cannot
be used, when a response needs debugging, or when porting the flow into another
language.

- [Auth](#auth)
- [Submit a job](#submit-a-job)
- [Poll for the result](#poll-for-the-result)
- [Cancel](#cancel)
- [Webhooks](#webhooks)
- [Uploading local files](#uploading-local-files)
- [Catalogue endpoints](#catalogue-endpoints)
- [Legacy /v1 endpoints](#legacy-v1-endpoints)
- [Errors](#errors)

Base URL: `https://platform.higgsfield.ai`

## Auth

Every authenticated request carries the key id and secret joined by a colon, in
a `Key` (not `Bearer`) authorization header:

```
Authorization: Key ${HF_API_KEY_ID}:${HF_API_KEY_SECRET}
Content-Type: application/json
```

The one exception is the presigned upload PUT, which must be sent **without**
the header - the signature is already in the URL and an extra auth header can
make the storage backend reject it.

## Submit a job

POST to the model slug directly. The body is the model's input object, flat, no
envelope:

```bash
curl --request POST \
  --url https://platform.higgsfield.ai/higgsfield-ai/soul/standard \
  --header "Authorization: Key ${HF_API_KEY_ID}:${HF_API_KEY_SECRET}" \
  --header "Content-Type: application/json" \
  --data '{ "prompt": "Editorial portrait in soft daylight", "aspect_ratio": "4:3", "resolution": "720p" }'
```

The response comes back immediately, before any pixels exist:

```json
{
  "status": "queued",
  "request_id": "…",
  "status_url": "https://platform.higgsfield.ai/requests/…/status",
  "cancel_url": "https://platform.higgsfield.ai/requests/…/cancel"
}
```

Use the returned `status_url` and `cancel_url` verbatim where they are present -
they are the API's own answer to "where does this job live", which survives
future path changes.

## Poll for the result

```bash
curl --header "Authorization: Key ${HF_API_KEY_ID}:${HF_API_KEY_SECRET}" \
     https://platform.higgsfield.ai/requests/${REQUEST_ID}/status
```

`status` moves through `queued` → `in_progress` → one of `completed`, `failed`,
`nsfw`, `canceled`. Only those four are terminal; anything else means keep
polling.

Start around 2s between polls and stretch the interval out for long video jobs -
a two-second poll on a five-minute render burns rate limit for nothing.

A completed payload carries the assets, with the shape depending on the model:

```json
{ "status": "completed", "request_id": "…", "images": [{ "url": "https://…png" }] }
{ "status": "completed", "request_id": "…", "video": { "url": "https://…mp4" } }
```

Because new models keep introducing new field names, it is more robust to walk
the response for any `url` value than to hardcode `images[0].url` - which is
what `hf.py collect_urls` does.

## Cancel

```bash
curl -X POST --header "Authorization: Key ${HF_API_KEY_ID}:${HF_API_KEY_SECRET}" \
     https://platform.higgsfield.ai/requests/${REQUEST_ID}/cancel
```

Cancelling a job that has already started may still consume credits.

## Webhooks

Append `?hf_webhook=<url-encoded-callback>` to the submit URL and the result is
POSTed to that URL on completion instead of you having to poll. Worth it for
production and for very long jobs; unnecessary for interactive work.

## Uploading local files

Generation inputs reference images and audio by URL, so a local file needs a
public URL first. Two steps:

```bash
# 1. ask for a presigned target
curl -X POST https://platform.higgsfield.ai/files/generate-upload-url \
  --header "Authorization: Key ${HF_API_KEY_ID}:${HF_API_KEY_SECRET}" \
  --header "Content-Type: application/json" \
  --data '{ "content_type": "image/jpeg" }'
# -> { "upload_url": "https://…", "public_url": "https://…" }

# 2. PUT the bytes there, no auth header, matching content type
curl -X PUT "${UPLOAD_URL}" --header "Content-Type: image/jpeg" --data-binary @ref.jpg
```

Then pass `public_url` into the model input. Any other publicly reachable URL
works too - the API only needs to be able to fetch it.

## Catalogue endpoints

Plain GETs, useful for filling in ids that models expect:

| Path | Returns |
| --- | --- |
| `/v1/motions` | camera/motion presets: `id`, `name`, `description`, `preview_url`, `start_end_frame` |
| `/v1/text2image/soul-styles` | Soul styles: `id`, `name`, `description`, `preview_url` |
| `/v1/custom-references/list` | saved character/style references (Soul IDs) |

A motion or style id is a UUID, so it has to be looked up - it cannot be
guessed from the name. Fetch the list once and reuse it rather than re-fetching
per generation.

Custom references are created with `POST /v1/custom-references` taking
`{ "name": …, "input_images": [{ "type": "image_url", "image_url": … }] }`, and
the resulting id goes into a Soul generation as `custom_reference_id` to keep a
character or style consistent across images.

## Legacy /v1 endpoints

The older generation of endpoints is still live and is what the v1 SDKs use.
Two differences matter:

1. The body is wrapped: `{ "params": { … }, "webhook": { … } }`.
2. The job identifier is a *job set*, polled at `/v1/job-sets/{id}`, whose
   payload is `{ "id": …, "jobs": [{ "id", "status", "results" }] }` with each
   result holding `raw` (full size) and `min` (preview) URLs.

```bash
curl -X POST https://platform.higgsfield.ai/v1/text2image/soul \
  --header "Authorization: Key ${HF_API_KEY_ID}:${HF_API_KEY_SECRET}" \
  --header "Content-Type: application/json" \
  --data '{ "params": { "prompt": "a majestic mountain at sunset",
                        "width_and_height": "1536x1536",
                        "quality": "1080p",
                        "batch_size": 1 } }'
```

`hf.py` applies the `params` wrapper automatically for paths starting with
`/v1/` (disable with `--no-wrap`) and knows to poll job sets on the other path.

Prefer the current model-slug endpoints for new work; reach for `/v1/*` only
when a feature exists nowhere else.

## Errors

| Code | Meaning | Response |
| --- | --- | --- |
| 401 | authentication failed | fix the key/secret, do not retry as-is |
| 402 | not enough credits | user action required, nothing to fix in code |
| 404 | unknown model slug | verify against the docs |
| 422 | invalid input | a parameter name or value is wrong for this model |
| 429 | rate limited | back off before submitting again |
| 5xx | server side | one retry with backoff is reasonable |

`nsfw` is not an HTTP error - it is a terminal job status from the safety
filter. The same prompt will produce it again, so reword rather than retry.
