#!/usr/bin/env python3
"""Native Messaging host for Web-utils. Downloads public/authorized media with yt-dlp."""
from __future__ import annotations

import json
import re
import shutil
import struct
import subprocess
import sys
import threading
from http.cookiejar import Cookie, DefaultCookiePolicy
from pathlib import Path
from urllib.parse import urlsplit

try:
    import yt_dlp
except Exception as exc:  # surfaced to the extension as a normal result
    yt_dlp = None
    IMPORT_ERROR = str(exc)
else:
    IMPORT_ERROR = ""

MAX_MESSAGE = 1024 * 1024
OUTPUT_DIR = Path.home() / "Downloads"
WRITE_LOCK = threading.Lock()
YOUTUBE_HOSTS = {"youtube.com", "www.youtube.com", "m.youtube.com", "youtu.be"}
YOUTUBE_COOKIE_DOMAINS = {".youtube.com", "youtube.com", "www.youtube.com"}
COOKIE_NAME = re.compile(r"[!#$%&'*+\-.^_`|~0-9A-Za-z]+")
COOKIE_VALUE = re.compile(r"[\x21\x23-\x2b\x2d-\x3a\x3c-\x5b\x5d-\x7e]*")
SUBTITLE_LANGUAGE = re.compile(r"[A-Za-z0-9][A-Za-z0-9_-]*")
ACTIONS = {
    "download": ("download", False),
    "download-youtube": ("download", True),
    "download-quality": ("quality", False),
    "download-youtube-quality": ("quality", True),
    "download-subtitles": ("subtitles", False),
    "download-youtube-subtitles": ("subtitles", True),
    "inspect": ("inspect", False),
    "inspect-youtube": ("inspect", True),
}


def read_exact(stream, size: int) -> bytes | None:
    chunks = bytearray()
    while len(chunks) < size:
        part = stream.read(size - len(chunks))
        if not part:
            if not chunks:
                return None
            raise EOFError("Truncated Native Messaging message.")
        chunks.extend(part)
    return bytes(chunks)


def receive() -> dict | None:
    header = read_exact(sys.stdin.buffer, 4)
    if header is None:
        return None
    size = struct.unpack("<I", header)[0]
    if size <= 0 or size > MAX_MESSAGE:
        raise ValueError("Invalid Native Messaging message size.")
    payload = read_exact(sys.stdin.buffer, size)
    if payload is None:
        return None
    value = json.loads(payload.decode("utf-8"))
    if not isinstance(value, dict):
        raise ValueError("The message must be a JSON object.")
    return value


def send(value: dict) -> None:
    payload = json.dumps(value, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    if len(payload) > MAX_MESSAGE:
        payload = json.dumps(
            {"type": "result", "ok": False, "error": "Response is too large."}
        ).encode("utf-8")
    with WRITE_LOCK:
        sys.stdout.buffer.write(struct.pack("<I", len(payload)))
        sys.stdout.buffer.write(payload)
        sys.stdout.buffer.flush()


class QuietLogger:
    def debug(self, _message):
        pass

    def info(self, _message):
        pass

    def warning(self, _message):
        pass

    def error(self, message):
        # yt-dlp's errors are reported by extract_info; avoid corrupting stdout.
        pass


def validate_url(value: object) -> str:
    if not isinstance(value, str) or len(value) > 8192:
        raise ValueError("Invalid address.")
    parsed = urlsplit(value.strip())
    if parsed.scheme not in ("http", "https") or not parsed.hostname:
        raise ValueError("Only HTTP and HTTPS addresses are accepted.")
    if parsed.username or parsed.password:
        raise ValueError("Addresses containing credentials are rejected.")
    return value.strip()


def youtube_cookies(url: str, session: object) -> list[Cookie]:
    source = urlsplit(url)
    if source.scheme != "https" or source.port not in (None, 443) or source.hostname not in YOUTUBE_HOSTS:
        raise ValueError("The Chrome session can only be used with YouTube HTTPS addresses.")
    if not isinstance(session, list) or not 1 <= len(session) <= 200:
        raise ValueError("Missing or invalid YouTube session.")

    cookies = []
    for entry in session:
        if not isinstance(entry, dict):
            raise ValueError("Invalid YouTube cookie.")
        name, value = entry.get("name"), entry.get("value")
        domain, path = entry.get("domain"), entry.get("path")
        expires = entry.get("expirationDate")
        host_only = entry.get("hostOnly")
        if (
            not isinstance(name, str) or not COOKIE_NAME.fullmatch(name)
            or not isinstance(value, str) or not COOKIE_VALUE.fullmatch(value)
            or not isinstance(domain, str) or domain not in YOUTUBE_COOKIE_DOMAINS
            or path != "/"
            or host_only is not (not domain.startswith("."))
            or (expires is not None and type(expires) not in (int, float))
        ):
            raise ValueError("Invalid YouTube cookie.")

        cookies.append(Cookie(
            version=0, name=name, value=value,
            port=None, port_specified=False,
            domain=domain, domain_specified=not host_only, domain_initial_dot=domain.startswith("."),
            path=path, path_specified=True,
            secure=True, expires=int(expires) if expires is not None else None,
            discard=True, comment=None, comment_url=None, rest={},
        ))
    return cookies


def video_entries(info: dict | None):
    if not isinstance(info, dict):
        return
    if "entries" in info:
        for entry in info["entries"] or []:
            yield from video_entries(entry)
    else:
        yield info


def subtitle_language(code: object) -> bool:
    return isinstance(code, str) and code != "live_chat" and SUBTITLE_LANGUAGE.fullmatch(code) is not None


def format_size(ydl, track: dict, duration: float | None) -> tuple[int, bool]:
    size = track.get("filesize")
    if size and size > 0:
        return int(size), False

    approx = track.get("filesize_approx")
    if approx and approx > 0:
        return int(approx), True

    if ydl is not None and track.get("protocol") in ("http", "https") and track.get("url") and not track.get("fragments"):
        from yt_dlp.networking import HEADRequest
        from yt_dlp.networking.exceptions import RequestError

        headers = {**(track.get("http_headers") or {}), "Accept-Encoding": "identity"}
        try:
            with ydl.urlopen(HEADRequest(track["url"], headers=headers)) as response:
                size = int(response.headers.get("Content-Length", "0"))
                if size > 0:
                    return size, False
        except (RequestError, ValueError):
            pass

    bitrate = track.get("tbr")
    if bitrate and duration and bitrate > 0 and duration > 0:
        return round(bitrate * 125 * duration), True
    return 0, False


def format_choice(height):
    limit = f"[height<={height}]" if height else ""
    return f"bv*{limit}+ba/b{limit}"


def quality_sizes(ydl, entries):
    # Reuse the extractor metadata. Never issue HEAD requests for every resolution.
    if len(entries) != 1 or entries[0].get("is_live"):
        return []
    entry = entries[0]
    formats = entry.get("formats") or []
    if not formats:
        return []
    result = []
    for height in (2160, 1440, 1080, 720, 480, 360, 240):
        try:
            choices = ydl._select_formats(formats, ydl.build_format_selector(format_choice(height)))
            if not choices:
                continue
            selected = choices[0]
            tracks = selected.get("requested_formats") or [selected]
            sizes = [format_size(None, track, entry.get("duration")) for track in tracks]
            total = sum(size for size, _ in sizes) if all(size for size, _ in sizes) else None
            result.append({"limit": height, "height": selected.get("height"), "size": total})
        except (AttributeError, KeyError, ValueError, TypeError, IndexError):
            # Older yt-dlp versions can still report the selected size.
            continue
    return result


def inspect_download(ydl, info: dict | None) -> dict:
    entries = list(video_entries(info))
    total = 0
    known = bool(entries)
    estimated = False
    subtitles = {}

    for entry in entries:
        for selected in entry.get("requested_downloads") or [entry]:
            tracks = selected.get("requested_formats") or [selected]
            estimated |= len(tracks) > 1
            if entry.get("is_live"):
                known = False
                continue
            for track in tracks:
                size, approx = format_size(ydl, track, entry.get("duration"))
                total += size
                known &= size > 0
                estimated |= approx

        for automatic, field in ((False, "subtitles"), (True, "automatic_captions")):
            for code, formats in (entry.get(field) or {}).items():
                if not formats or not subtitle_language(code):
                    continue
                existing = subtitles.get(code)
                if existing and (automatic or not existing["automatic"]):
                    continue
                subtitles[code] = {
                    "language": code,
                    "name": next((f["name"] for f in formats if f.get("name")), code),
                    "automatic": automatic,
                }

    return {
        "type": "result", "ok": True,
        "sizes": quality_sizes(ydl, entries),
        "size": total if known else None,
        "estimated": known and estimated,
        "videoCount": len(entries),
        "subtitles": sorted(subtitles.values(), key=lambda s: (s["automatic"], s["name"].casefold())),
    }


def saved_file(value: str | None, folder: Path = OUTPUT_DIR) -> Path | None:
    if not value:
        return None
    path = Path(value)
    try:
        if path.resolve().parent == folder.resolve() and path.is_file():
            return path
    except OSError:
        pass
    return None


def video_height(path: Path, selected: dict) -> int | None:
    """Prefer the saved file, including when yt-dlp reused an existing download."""
    probe = shutil.which("ffprobe")
    if probe:
        try:
            result = subprocess.run(
                [probe, "-v", "error", "-protocol_whitelist", "file", "-select_streams", "V:0",
                 "-show_entries", "stream=height", "-of", "csv=p=0", str(path.resolve())],
                stdin=subprocess.DEVNULL, capture_output=True, timeout=10, check=True,
                creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
            )
            height = int(result.stdout.strip())
            if height > 0:
                return height
        except (OSError, ValueError, subprocess.SubprocessError):
            pass
    for track in selected.get("requested_formats") or [selected]:
        height = track.get("height")
        if isinstance(height, int) and height > 0:
            return height
    return None


def download(
    url: str, cookies: list[Cookie] | None = None, max_height: int | None = None,
    *, inspect_only: bool = False, languages: list[str] | None = None,
    gate: threading.Event | None = None, container: str | None = None, organize: bool = False,
) -> dict:
    if yt_dlp is None:
        raise RuntimeError(
            "Install the local yt-dlp engine with native-host/install.ps1."
        )

    folder = OUTPUT_DIR / "Web-utils" / "Videos" if organize else OUTPUT_DIR
    if not inspect_only:
        if organize and not folder.resolve().is_relative_to(OUTPUT_DIR.resolve()):
            raise ValueError("Invalid download folder.")
        folder.mkdir(parents=True, exist_ok=True)

    def progress(data: dict) -> None:
        if gate is not None:
            gate.wait()
        status = data.get("status")
        if status == "downloading":
            total = data.get("total_bytes") or data.get("total_bytes_estimate") or 0
            downloaded = data.get("downloaded_bytes") or 0
            percent = (downloaded * 100 / total) if total else None
            send({
                "type": "progress",
                "status": status,
                "percent": percent,
                "downloaded_bytes": downloaded,
                "total_bytes": total,
                "speed": data.get("speed"),
                "eta": data.get("eta"),
            })
        elif status == "finished":
            send({
                "type": "progress",
                "status": "finished",
                "percent": 100,
                "downloaded_bytes": data.get("downloaded_bytes") or 0,
                "total_bytes": data.get("total_bytes") or 0,
            })

    if container and not inspect_only and not shutil.which("ffmpeg"):
        raise ValueError("FFmpeg is required for this format.")
    quality_suffix = f" [max {max_height}p]" if max_height else ""
    if container:
        quality_suffix += f" [{container}]"
    options = {
        "format": format_choice(max_height),
        "merge_output_format": container or "mp4",
        "outtmpl": str(folder / f"%(title).180B [%(id)s]{quality_suffix}.%(ext)s"),
        "paths": {"home": str(folder)},
        "noplaylist": True,
        "quiet": True,
        "no_warnings": True,
        "no_color": True,
        "windowsfilenames": True,
        "overwrites": False,
        "continuedl": True,
        "progress_hooks": [progress],
        "logger": QuietLogger(),
    }

    if container:
        options["postprocessors"] = [{"key": "FFmpegVideoRemuxer", "preferedformat": container}]
    if languages:
        options.update({
            "writesubtitles": True,
            "writeautomaticsub": True,
            "subtitleslangs": [rf"^{re.escape(code)}$" for code in languages],
            "subtitlesformat": "vtt/srt/best",
        })

    with yt_dlp.YoutubeDL(options) as ydl:
        if cookies:
            ydl.cookiejar.set_policy(DefaultCookiePolicy(
                strict_ns_domain=DefaultCookiePolicy.DomainStrictNonDomain,
            ))
            for cookie in cookies:
                ydl.cookiejar.set_cookie(cookie)
        info = ydl.extract_info(url, download=not inspect_only)
        if inspect_only:
            return inspect_download(ydl, info)

        videos = {}
        subtitles = set()
        for entry in video_entries(info):
            for selected in entry.get("requested_downloads") or [entry]:
                filename = selected.get("filepath") or selected.get("_filename") or ydl.prepare_filename(selected)
                video_path = saved_file(filename, folder)
                if video_path and video_path not in videos:
                    videos[video_path] = video_height(video_path, selected)

                requested = selected.get("requested_subtitles") or entry.get("requested_subtitles") or {}
                for code, sub in requested.items():
                    sub_path = saved_file(sub.get("filepath"), folder)
                    if not sub_path and video_path and sub.get("ext"):
                        # The returned subtitle metadata may still reference its pre-move path.
                        from yt_dlp.utils import subtitles_filename

                        sub_path = saved_file(subtitles_filename(str(video_path), code, sub["ext"], video_path.suffix[1:]), folder)
                    if sub_path:
                        subtitles.add(sub_path)

    if not videos:
        raise RuntimeError("The final video file could not be found in Downloads.")

    return {
        "type": "result", "ok": True,
        "filename": min(videos).name,
        "size": sum(path.stat().st_size for path in videos),
        "videoCount": len(videos),
        "heights": sorted({height for height in videos.values() if height}),
        "subtitleFiles": [path.name for path in sorted(subtitles)],
        "subtitleCount": len(subtitles),
    }


def process(message: dict, gate: threading.Event | None = None) -> None:
    action = message.get("action")
    if action == "diagnostic":
        version = getattr(getattr(yt_dlp, "version", None), "__version__", None)
        send({"type": "result", "ok": True, "host": "0.14.0", "ytDlp": version,
              "ffmpeg": bool(shutil.which("ffmpeg")), "ffprobe": bool(shutil.which("ffprobe"))})
        return
    if not isinstance(action, str) or action not in ACTIONS:
        send({"type": "result", "ok": False, "error": "Unknown action."})
        return
    operation, authenticated = ACTIONS[action]
    max_height = None
    try:
        url = validate_url(message.get("url"))
        height = message.get("maxHeight")
        if height is not None or operation == "quality":
            if type(height) is not int or not 144 <= height <= 4320:
                raise ValueError("Invalid maximum quality.")
            max_height = height
        languages = None
        if operation == "subtitles":
            languages = message.get("subtitleLanguages")
            if not isinstance(languages, list) or not languages or not all(map(subtitle_language, languages)):
                raise ValueError("Invalid subtitle languages.")
        cookies = youtube_cookies(url, message.get("session")) if authenticated else None
        container = message.get("container")
        if container not in (None, "mp4", "mkv"):
            raise ValueError("Invalid video container.")
        send(download(url, cookies, max_height, inspect_only=operation == "inspect",
                      languages=languages, gate=gate, container=container, organize=message.get("organize") is True))
    except Exception as exc:
        error = str(exc)
        if max_height and "requested format is not available" in error.lower():
            error = f"No format is available up to {max_height}p. Choose a higher limit or the best available quality."
        send({"type": "result", "ok": False, "error": error[:1200]})


def main() -> int:
    while True:
        try:
            message = receive()
            if message is None:
                return 0
            if message.get("controls") is not True:
                process(message)
                continue

            # One download per Chrome port. Keep reading commands while yt-dlp
            # works. Pausing waits at the next progress hook, preserving partial data.
            gate = threading.Event()
            gate.set()
            send({"type": "controls"})
            worker = threading.Thread(target=process, args=(message, gate), daemon=True)
            worker.start()
            while worker.is_alive():
                command = receive()
                if command is None:
                    return 0
                if command.get("action") == "pause":
                    gate.clear()
                elif command.get("action") == "resume":
                    gate.set()
            return 0
        except EOFError:
            return 0
        except Exception as exc:
            try:
                send({"type": "result", "ok": False, "error": str(exc)[:1200]})
            except Exception:
                return 1


if __name__ == "__main__":
    raise SystemExit(main())
