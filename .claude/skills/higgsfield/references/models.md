# Choosing a Higgsfield model

The endpoint *is* the model. Higgsfield hosts its own models (Soul, DoP, Speak)
alongside third-party ones (Seedream, FLUX, Kling, Seedance, Veo, Sora), and the
catalogue grows every few weeks - so treat the table below as a starting point,
not as the complete list.

## Check the live catalogue before guessing

If the slug you need is not listed here, do **not** invent one that looks
plausible. Fetch the docs index and follow it to the model's page:

```bash
curl -s https://docs.higgsfield.ai/docs/llms.txt
```

That file is a machine-readable index of every documentation page, which makes
it the cheapest way to confirm both the slug and the parameter names the model
actually accepts. A wrong slug returns 404; wrong parameters return 422.

## Confirmed endpoints

These slugs and parameters come from Higgsfield's own examples and SDKs.

| Slug | Task | Key input fields |
| --- | --- | --- |
| `higgsfield-ai/soul/standard` | text → image (photoreal, Higgsfield's own) | `prompt`, `aspect_ratio` (`4:3`, `16:9`, `9:16`…), `resolution` (`720p`, `1080p`) |
| `bytedance/seedream/v4/text-to-image` | text → image | `prompt`, `resolution` (e.g. `2K`), `aspect_ratio` |
| `flux-pro/kontext/max/text-to-image` | text → image, strong prompt adherence | `prompt`, `aspect_ratio`, `safety_tolerance`, `seed` |

Model families that are documented as available on the official API but whose
exact slug should be confirmed in the docs before use: Soul (other tiers), Reve,
Seedream v4 edit, DoP preview/standard, Seedance v1 Pro, Kling v2.1 Pro. Newer
families shown in the Higgsfield product (Veo, Sora, Kling 3.x, Wan, Nano
Banana) may or may not be exposed on the API tier a given key has.

## Legacy `/v1` endpoints and their enums

Still live, body wrapped in `{"params": …}`, polled at `/v1/job-sets/{id}`.
Their value is that the exact accepted enums are known:

**`/v1/text2image/soul`** - text → image

- `prompt`
- `width_and_height`: `2048x1152`, `2048x1536`, `2016x1344`, `1696x960`,
  `1632x1088`, `1152x2048`, `1536x2048`, `1344x2016`, `960x1696`, `1088x1632`,
  `1536x1536`, `1536x1152`, `1152x1536`
- `quality`: `720p` | `1080p`
- `batch_size`: `1` | `4` - each image in the batch costs credits
- `style_id`: from `GET /v1/text2image/soul-styles`
- `custom_reference_id`: a saved character/style reference
- `seed`: 0 – 1000000, same seed + same prompt reproduces an image

**`/v1/image2video/dop`** - image → video (DoP = Director of Photography,
cinematic camera motion over a still)

- `model`: `dop-lite` | `dop-turbo` | `dop-standard` (lite is cheapest/fastest,
  standard is the best quality)
- `prompt`
- `input_images`: `[{ "type": "image_url", "image_url": "https://…" }]`
- `motions`: `[{ "id": "<uuid from /v1/motions>", "strength": 0.0–1.0 }]`

**`/v1/speak/higgsfield`** - portrait + audio → talking video

- `input_image`: `{ "type": "image_url", "image_url": … }`
- `input_audio`: `{ "type": "audio_url", "audio_url": … }`
- `prompt`, `quality`: `mid` | `high`, `duration`: `5` | `10` | `15` seconds

## Which one to reach for

- **A single still, photoreal or editorial** → Soul. It is Higgsfield's own
  image model and the one their presets and styles are built around.
- **A still that must follow a fussy, detailed prompt** → FLUX Kontext Max.
- **Turning an existing picture into a moving shot** → DoP with a motion preset.
  This is the cheapest route to video because it animates rather than generates
  a scene from nothing.
- **A scene that does not exist yet as an image** → a text-to-video model;
  expect it to cost several times a DoP clip.
- **Consistent character or style across many images** → create a custom
  reference once, then pass `custom_reference_id` on every Soul generation.

## Cost shape

Credit prices are per model and change, so do not quote numbers from memory -
the account's usage page is the source of truth. The ordering is stable and
that is usually what matters for a decision: image ≪ short image-to-video ≪
text-to-video, and `batch_size: 4` costs four images, not one.
