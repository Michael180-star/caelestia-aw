#!/usr/bin/env python3
"""hf.py - minimal Higgsfield API client.

Standard library only, so it runs anywhere python3 does. It covers the whole
lifecycle of a Higgsfield job: submit -> poll -> download.

Progress goes to stderr, the machine-readable result goes to stdout as JSON,
so the output can be piped into jq or read back by a program.

Usage examples:
  hf.py generate higgsfield-ai/soul/standard -p "editorial portrait" \
      --set aspect_ratio=4:3 --set resolution=720p --out ~/Pictures/hf
  hf.py submit higgsfield-ai/dop/standard --input-file job.json
  hf.py wait 3f9c...  --timeout 900
  hf.py upload ~/Pictures/ref.jpg
  hf.py get /v1/motions
"""

from __future__ import annotations

import argparse
import json
import mimetypes
import os
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

BASE_URL = os.environ.get("HF_BASE_URL", "https://platform.higgsfield.ai").rstrip("/")
TERMINAL = {"completed", "failed", "nsfw", "canceled", "cancelled"}
USER_AGENT = "hf.py/1.0 (caelestia higgsfield skill)"


class HfError(RuntimeError):
    """Anything the caller should read and act on rather than retry blindly."""


# --------------------------------------------------------------------------- #
# credentials
# --------------------------------------------------------------------------- #

def credentials() -> str:
    """Return credentials as 'KEY_ID:KEY_SECRET'.

    Several env var spellings are accepted because the official SDKs each
    picked a different one; whichever the user already has set will work.
    """
    for var in ("HF_CREDENTIALS", "HF_KEY"):
        value = os.environ.get(var, "").strip()
        if ":" in value:
            return value

    key = os.environ.get("HF_API_KEY_ID") or os.environ.get("HF_API_KEY")
    secret = os.environ.get("HF_API_KEY_SECRET") or os.environ.get("HF_API_SECRET")
    if key and secret:
        return f"{key.strip()}:{secret.strip()}"

    config_home = Path(os.environ.get("XDG_CONFIG_HOME") or Path.home() / ".config")
    cred_file = config_home / "higgsfield" / "credentials"
    if cred_file.is_file():
        value = cred_file.read_text().strip()
        if ":" in value:
            return value

    raise HfError(
        "No Higgsfield credentials found.\n"
        "  Set HF_API_KEY_ID and HF_API_KEY_SECRET, or HF_CREDENTIALS='KEY_ID:KEY_SECRET',\n"
        f"  or write 'KEY_ID:KEY_SECRET' into {cred_file} (chmod 600).\n"
        "  Create a key at https://platform.higgsfield.ai -> API keys."
    )


# --------------------------------------------------------------------------- #
# http
# --------------------------------------------------------------------------- #

def _absolute(url: str) -> str:
    if url.startswith(("http://", "https://")):
        return url
    return f"{BASE_URL}/{url.lstrip('/')}"


def request(
    method: str,
    url: str,
    *,
    json_body=None,
    data: bytes | None = None,
    content_type: str | None = None,
    auth: bool = True,
    timeout: int = 180,
):
    """Perform one HTTP request and return parsed JSON (or raw bytes)."""
    url = _absolute(url)
    headers = {"User-Agent": USER_AGENT, "Accept": "application/json"}
    if auth:
        headers["Authorization"] = f"Key {credentials()}"

    payload = data
    if json_body is not None:
        payload = json.dumps(json_body).encode()
        headers["Content-Type"] = "application/json"
    elif content_type:
        headers["Content-Type"] = content_type

    req = urllib.request.Request(url, data=payload, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as response:
            body = response.read()
    except urllib.error.HTTPError as exc:
        raise HfError(_explain_http_error(exc)) from None
    except urllib.error.URLError as exc:
        raise HfError(f"Could not reach {url}: {exc.reason}") from None

    if not body:
        return {}
    try:
        return json.loads(body)
    except json.JSONDecodeError:
        return body


def _explain_http_error(exc: urllib.error.HTTPError) -> str:
    detail = ""
    try:
        detail = exc.read().decode(errors="replace").strip()[:1000]
    except Exception:  # noqa: BLE001 - the error text is best effort
        pass

    hints = {
        401: "Authentication failed - check HF_API_KEY_ID / HF_API_KEY_SECRET.",
        403: "Forbidden - the key exists but is not allowed to use this endpoint.",
        402: "Not enough credits on the Higgsfield account.",
        404: "Unknown endpoint - verify the model slug against the docs.",
        422: "The API rejected the input - a parameter name or value is wrong.",
        429: "Rate limited - wait before submitting more jobs.",
    }
    hint = hints.get(exc.code, "")
    return f"HTTP {exc.code} {exc.reason}. {hint}\n{detail}".strip()


# --------------------------------------------------------------------------- #
# job lifecycle
# --------------------------------------------------------------------------- #

def build_input(args) -> dict:
    """Assemble the request body from --input / --input-file / -p / --set."""
    payload: dict = {}

    if args.input_file:
        payload.update(json.loads(Path(args.input_file).read_text()))
    if args.input:
        payload.update(json.loads(args.input))
    if args.prompt:
        payload["prompt"] = args.prompt

    for item in args.set or []:
        if "=" not in item:
            raise HfError(f"--set expects key=value, got {item!r}")
        key, _, raw = item.partition("=")
        try:
            payload[key] = json.loads(raw)
        except json.JSONDecodeError:
            payload[key] = raw  # plain strings like 16:9 are not valid JSON

    if not payload:
        raise HfError("Empty request body - pass -p/--prompt, --set, --input or --input-file.")
    return payload


def submit(endpoint: str, payload: dict, webhook: str | None = None, wrap: bool = True) -> dict:
    """POST the job. Returns the submit response (request_id, status_url, ...)."""
    path = endpoint if endpoint.startswith(("http", "/")) else f"/{endpoint}"

    # The legacy /v1/* endpoints nest everything under "params"; the current
    # model-slug endpoints take a flat body.
    if wrap and path.startswith("/v1/") and "params" not in payload:
        payload = {"params": payload}

    url = path
    if webhook:
        sep = "&" if "?" in url else "?"
        url = f"{url}{sep}hf_webhook={urllib.parse.quote(webhook, safe='')}"

    return request("POST", url, json_body=payload)


def status_of(response: dict) -> str:
    """Read the status out of either API generation's response shape."""
    if isinstance(response.get("status"), str):
        return response["status"].lower()
    jobs = response.get("jobs")
    if isinstance(jobs, list) and jobs:
        states = [str(job.get("status", "")).lower() for job in jobs]
        for bad in ("failed", "nsfw", "canceled", "cancelled"):
            if bad in states:
                return bad
        if all(state == "completed" for state in states):
            return "completed"
        return "in_progress"
    return "unknown"


def status_url_for(response: dict, request_id: str | None = None) -> str:
    if response.get("status_url"):
        return response["status_url"]
    rid = request_id or response.get("request_id") or response.get("id")
    if not rid:
        raise HfError("No request id in the response, cannot poll.")
    # A v1 job set id is polled on a different path than a v2 request id.
    if response.get("jobs") is not None:
        return f"/v1/job-sets/{rid}"
    return f"/requests/{rid}/status"


def poll(url: str, *, interval: float = 2.0, timeout: float = 900.0, quiet: bool = False) -> dict:
    """Poll until the job reaches a terminal status, then return the payload.

    The interval grows up to 10s: video jobs run for minutes, and hammering the
    status endpoint every two seconds only wastes rate limit.
    """
    deadline = time.monotonic() + timeout
    delay = interval
    last = ""

    while True:
        response = request("GET", url)
        state = status_of(response)
        if state != last and not quiet:
            print(f"[hf] {state}", file=sys.stderr, flush=True)
            last = state
        if state in TERMINAL:
            return response
        if time.monotonic() >= deadline:
            raise HfError(
                f"Timed out after {timeout:.0f}s, job still {state!r}. "
                f"It is not lost - poll it again with: hf.py wait {url}"
            )
        time.sleep(delay)
        delay = min(delay * 1.3, 10.0)


def collect_urls(node, found: list[str] | None = None) -> list[str]:
    """Walk the response and pick up every asset URL.

    Different models return images[], video{}, or nested results.raw.url, and
    new models keep adding shapes, so walk generically instead of guessing.
    """
    found = [] if found is None else found
    if isinstance(node, dict):
        url = node.get("url")
        if isinstance(url, str) and url.startswith("http") and url not in found:
            found.append(url)
        # The legacy shape carries the same asset twice, full size under "raw"
        # and a preview under "min" - keep the full one only.
        if "raw" in node and "min" in node:
            return collect_urls(node["raw"], found)
        for key, value in node.items():
            if key != "url":
                collect_urls(value, found)
    elif isinstance(node, list):
        for item in node:
            collect_urls(item, found)
    return found


def download(urls: list[str], out_dir: Path, prefix: str) -> list[str]:
    out_dir.mkdir(parents=True, exist_ok=True)
    saved = []
    for index, url in enumerate(urls):
        suffix = Path(urllib.parse.urlparse(url).path).suffix or ".bin"
        name = f"{prefix}-{index}{suffix}" if len(urls) > 1 else f"{prefix}{suffix}"
        target = out_dir / name
        req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
        with urllib.request.urlopen(req, timeout=300) as response, target.open("wb") as handle:
            while chunk := response.read(1 << 16):
                handle.write(chunk)
        print(f"[hf] saved {target}", file=sys.stderr, flush=True)
        saved.append(str(target))
    return saved


def upload(path: Path) -> str:
    """Upload a local file and return its public URL.

    Models take images and audio as URLs, so local files have to be hosted
    first; the API hands out a presigned PUT target for exactly this.
    """
    content_type = mimetypes.guess_type(path.name)[0] or "application/octet-stream"
    link = request("POST", "/files/generate-upload-url", json_body={"content_type": content_type})
    upload_url, public_url = link.get("upload_url"), link.get("public_url")
    if not upload_url or not public_url:
        raise HfError(f"Unexpected upload-url response: {json.dumps(link)[:500]}")
    request("PUT", upload_url, data=path.read_bytes(), content_type=content_type, auth=False)
    return public_url


# --------------------------------------------------------------------------- #
# cli
# --------------------------------------------------------------------------- #

def add_input_args(parser: argparse.ArgumentParser) -> None:
    parser.add_argument("endpoint", help="model slug, e.g. higgsfield-ai/soul/standard")
    parser.add_argument("-p", "--prompt")
    parser.add_argument("--set", action="append", metavar="KEY=VALUE",
                        help="extra input field, repeatable (values are JSON-parsed if possible)")
    parser.add_argument("--input", help="full input object as a JSON string")
    parser.add_argument("--input-file", help="full input object as a JSON file")
    parser.add_argument("--webhook", help="deliver the result to this URL instead of polling")
    parser.add_argument("--no-wrap", action="store_true",
                        help="do not wrap the body in {\"params\": ...} on /v1/* endpoints")


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(prog="hf.py", description="Minimal Higgsfield API client")
    sub = parser.add_subparsers(dest="command", required=True)

    p_generate = sub.add_parser("generate", help="submit, wait, and download in one go")
    add_input_args(p_generate)
    p_generate.add_argument("--out", default=".", help="directory for the downloaded assets")
    p_generate.add_argument("--timeout", type=float, default=900.0)

    p_submit = sub.add_parser("submit", help="submit a job and print the request id")
    add_input_args(p_submit)

    p_wait = sub.add_parser("wait", help="poll a request id (or status URL) to completion")
    p_wait.add_argument("request", help="request id, job-set id, or full status URL")
    p_wait.add_argument("--timeout", type=float, default=900.0)
    p_wait.add_argument("--out", help="also download the assets into this directory")

    p_status = sub.add_parser("status", help="check a request once, without waiting")
    p_status.add_argument("request")

    p_cancel = sub.add_parser("cancel", help="cancel a running request")
    p_cancel.add_argument("request")

    p_upload = sub.add_parser("upload", help="upload a local file, print its public URL")
    p_upload.add_argument("path", type=Path)

    p_get = sub.add_parser("get", help="GET any API path, e.g. /v1/motions")
    p_get.add_argument("path")

    args = parser.parse_args(argv)

    if args.command in ("generate", "submit"):
        payload = build_input(args)
        response = submit(args.endpoint, payload, args.webhook, wrap=not args.no_wrap)
        request_id = response.get("request_id") or response.get("id", "")
        print(f"[hf] submitted {request_id}", file=sys.stderr, flush=True)

        if args.command == "submit" or args.webhook:
            print(json.dumps(response, indent=2))
            return 0

        final = poll(status_url_for(response), timeout=args.timeout)
        return _report(final, request_id, args.out)

    if args.command in ("wait", "status"):
        target = args.request
        if not target.startswith(("http", "/")):
            target = f"/requests/{target}/status"
        if args.command == "status":
            print(json.dumps(request("GET", target), indent=2))
            return 0
        final = poll(target, timeout=args.timeout)
        return _report(final, args.request, getattr(args, "out", None))

    if args.command == "cancel":
        target = args.request
        if not target.startswith(("http", "/")):
            target = f"/requests/{target}/cancel"
        print(json.dumps(request("POST", target), indent=2))
        return 0

    if args.command == "upload":
        print(upload(args.path))
        return 0

    if args.command == "get":
        print(json.dumps(request("GET", args.path), indent=2))
        return 0

    return 1


def _report(final: dict, request_id: str, out_dir: str | None) -> int:
    """Print the terminal payload plus any downloaded files; exit non-zero on failure."""
    state = status_of(final)
    result = {"status": state, "request_id": request_id, "response": final}

    if state == "completed":
        urls = collect_urls(final)
        result["urls"] = urls
        if out_dir and urls:
            result["files"] = download(urls, Path(out_dir).expanduser(), request_id or "hf-result")
        print(json.dumps(result, indent=2))
        return 0

    print(json.dumps(result, indent=2))
    if state == "nsfw":
        print("[hf] rejected by the safety filter - rephrase the prompt, retrying as-is "
              "will fail the same way.", file=sys.stderr)
    else:
        print(f"[hf] job ended as {state!r}.", file=sys.stderr)
    return 1


if __name__ == "__main__":
    try:
        sys.exit(main(sys.argv[1:]))
    except HfError as error:
        print(f"[hf] {error}", file=sys.stderr)
        sys.exit(2)
    except KeyboardInterrupt:
        sys.exit(130)
