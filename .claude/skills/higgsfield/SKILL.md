---
name: higgsfield
description: Generate images and videos with the Higgsfield AI API (Soul, DoP, Seedream, FLUX Kontext, Kling, Veo, Sora) - submit a job, poll it to completion, download the asset. Use this whenever the user wants to create, render or generate an image, a video, a clip, b-roll or an animated wallpaper from a prompt or from a reference image; whenever they mention Higgsfield, platform.higgsfield.ai, HF_API_KEY or a Higgsfield request_id; and for image-to-video, text-to-video, lipsync/speak videos, Soul style and character references, or for checking, waiting on and cancelling a running job. Reach for it even when the user just says "mach mir ein Video von ..." or "generate an image of ..." without naming the service, as long as no other image or video backend is configured.
---

# Higgsfield

Higgsfield is an asynchronous generative-media API. Every model - image, video,
audio - works the same way: one POST returns a `request_id` within a second, the
actual asset shows up seconds to minutes later. That async shape is the thing to
keep in mind, because it means a generation is never "the command hung" - it is
a job you can leave, poll again, or cancel.

`scripts/hf.py` wraps the whole lifecycle and has no dependencies beyond
python3, so prefer it over hand-rolling curl loops. Every path in this file is
relative to the skill's own directory - run the script by its full path from
wherever the user is working.

## Credentials

The script accepts whichever spelling the user already has (`HF_API_KEY_ID` +
`HF_API_KEY_SECRET`, `HF_CREDENTIALS="id:secret"`, or `HF_API_KEY` +
`HF_API_SECRET`), and falls back to `~/.config/higgsfield/credentials`
containing a single `KEY_ID:KEY_SECRET` line.

Keys are created at <https://platform.higgsfield.ai> under API keys. If none is
set, say so and stop - do not go looking for keys in the user's shell history,
browser profile, or other projects. When helping the user store one, put it
somewhere private (`~/.config/caelestia/user-config.fish`, a `.env` that is
gitignored); never commit it to this repository.

## The usual command

```bash
python3 scripts/hf.py generate higgsfield-ai/soul/standard \
    -p "editorial portrait in soft daylight, 35mm" \
    --set aspect_ratio=4:3 --set resolution=720p \
    --out ~/Pictures/higgsfield
```

`generate` submits, polls until the job is terminal, downloads every asset, and
prints a JSON summary with `status`, `request_id`, `urls` and `files`. Progress
goes to stderr, so the JSON on stdout stays pipeable into `jq`.

Other subcommands, all documented via `--help`:

| Command | Use it for |
| --- | --- |
| `submit ENDPOINT ...` | fire and forget; prints the `request_id` |
| `wait ID [--out DIR]` | resume polling a job you submitted earlier |
| `status ID` | one-shot check, no waiting |
| `cancel ID` | stop a job that is still queued or running |
| `upload FILE` | turn a local image/audio file into a public URL |
| `get /v1/motions` | read any GET endpoint (motion and style catalogues) |

Inputs can be given as `-p/--prompt`, repeated `--set key=value` (values are
JSON-parsed when possible, so `--set seed=42` is a number and
`--set aspect_ratio=16:9` stays a string), or a whole object via `--input` /
`--input-file` for anything nested.

Long video jobs are where `--webhook URL` earns its keep, but for interactive
use polling is simpler and that is what `generate` does.

## Picking a model

The endpoint is a model slug appended to the base URL, e.g.
`higgsfield-ai/soul/standard`. Each model takes its own parameter set - the
wrong `resolution` value is a 422, not a silent fallback.

Read `references/models.md` for the slugs and parameters that are confirmed,
which model to reach for per task, and how to check the live catalogue. The
catalogue moves fast (new models land monthly), so when a slug is not in that
file, fetch `https://docs.higgsfield.ai/docs/llms.txt` and follow it to the
model's page rather than guessing a plausible-looking slug - a guessed slug
either 404s or, worse, silently spends credits on a model the user did not ask
for.

## Local files

Models take images and audio as URLs, never as uploads in the generation call.
So a local reference image goes through `hf.py upload` first:

```bash
url=$(python3 scripts/hf.py upload ~/Pictures/ref.jpg)
python3 scripts/hf.py generate higgsfield-ai/dop/standard \
    -p "slow dolly in, cinematic" \
    --set input_images='[{"type":"image_url","image_url":"'"$url"'"}]' \
    --out ~/Videos
```

## Credits are real money

Each generation costs the user credits, and a video costs a multiple of an
image. Before submitting, it is worth a beat of care:

- Generate **one** result first and show it, rather than a batch of four,
  unless the user asked for variations.
- Repeat a failed job only once you have changed something. A prompt that came
  back `nsfw` will come back `nsfw` again - it needs rewording, not a retry.
- If the user's request is vague about model, aspect ratio or duration, ask
  before spending, not after. Naming your assumption and generating anyway is
  fine for a cheap image; for an expensive video clip, one question is cheaper
  than one wasted render.

## When a job does not come back happy

`status` is one of `queued`, `in_progress`, `completed`, `failed`, `nsfw`,
`canceled`. Only `completed` produces assets; `hf.py` exits non-zero on the
others and prints the raw payload so the reason is visible.

| Symptom | What it means |
| --- | --- |
| HTTP 401 | key/secret wrong or swapped |
| HTTP 402 | out of credits - the user has to top up, nothing to fix in code |
| HTTP 404 | the model slug does not exist; re-check it in the docs |
| HTTP 422 | a parameter name or value is not valid for this model |
| `nsfw` | safety filter; reword the prompt |
| timeout in `wait` | the job is still alive - poll it again with its id |

A timeout from `hf.py wait` never means the job died. Report the `request_id`
so the user can pick it up later.

## Animated wallpapers (this repository)

caelestia-aw plays video wallpapers from `~/Pictures/Wallpapers/Animated`
(`.mp4`, `.webm`, `.mkv`, `.gif`). Generating one is the same `generate` call
pointed at that directory:

```bash
python3 scripts/hf.py generate <video-model-slug> \
    -p "slow drifting nebula, seamless loop, no camera shake" \
    --out ~/Pictures/Wallpapers/Animated
```

Afterwards the user has to hit refresh in the wallpaper picker so the thumbnail
gets generated. Worth knowing when prompting: these clips are short (5-10s) and
loop, so prompts that ask for slow, continuous motion and no hard cuts hold up
much better as a wallpaper than a dramatic camera move.

## Raw HTTP

If the script cannot be used (no python3, a different language, debugging a
response), `references/api.md` has the full REST contract: auth header, submit,
poll, cancel, upload, webhooks, the legacy `/v1/*` endpoints with their
`{"params": ...}` body shape, and curl examples for each.
