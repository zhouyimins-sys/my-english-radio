"""My English Radio & Coach — FastAPI backend."""

from __future__ import annotations

import asyncio
import base64
from collections import OrderedDict, deque
import hashlib
import html
import json
import os
import re
import socket
import time
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

import aiohttp
import edge_tts
import feedparser
import httpx
from fastapi import FastAPI, Header, HTTPException, Query, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse, Response, StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

from content_catalog import (
    BIBLE_BOOKS,
    BIBLE_TRANSLATIONS,
    CHINA_KEYWORDS,
    CURATED_AUDIOBOOKS,
    CURATED_BIBLE_STORIES,
    DAILY_SCENARIOS,
    NEWS_FEEDS,
    NEWS_PODCAST_FEEDS,
    TALK_FEEDS,
    US_POLITICS_KEYWORDS,
    VOICES,
)

BASE_DIR = Path(__file__).resolve().parent
STATIC_DIR = BASE_DIR / "static"
_default_cache = "/tmp/english-radio-cache" if os.environ.get("VERCEL") else str(BASE_DIR / ".cache")
CACHE_DIR = Path(os.environ.get("CACHE_DIR", _default_cache))
TTS_CACHE_DIR = CACHE_DIR / "tts"
TTS_CACHE_DIR.mkdir(parents=True, exist_ok=True)

app = FastAPI(title="My English Radio & Coach", version="2.0.0")
ALLOWED_CORS_ORIGINS = [
    "https://my-english-radio-wangs3.vercel.app",
    "http://localhost:8765",
    "http://127.0.0.1:8765",
]
app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_CORS_ORIGINS,
    allow_origin_regex=r"^https://my-english-radio(?:-[a-z0-9-]+)?\.vercel\.app$",
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["Content-Type", "X-Gemini-Key", "Range"],
)


class BoundedTTLCache:
    """LRU + TTL cache with active eviction and a strict total byte budget to prevent Serverless OOM."""

    def __init__(self, max_items: int = 120, max_bytes: int = 16 * 1024 * 1024) -> None:
        self._store: OrderedDict[str, tuple[float, int, Any]] = OrderedDict()
        self._max_items = max_items
        self._max_bytes = max_bytes
        self._total_bytes = 0

    @staticmethod
    def _estimate_size(value: Any) -> int:
        if isinstance(value, (bytes, bytearray)):
            return len(value)
        if isinstance(value, str):
            return len(value.encode("utf-8", errors="ignore"))
        if isinstance(value, dict):
            return sum(len(str(k)) + BoundedTTLCache._estimate_size(v) for k, v in value.items())
        if isinstance(value, (list, tuple)):
            return sum(BoundedTTLCache._estimate_size(v) for v in value)
        return 64

    def _evict_expired(self, now: float) -> None:
        expired = [k for k, (exp, _, _) in self._store.items() if exp <= now]
        for k in expired:
            _, sz, _ = self._store.pop(k)
            self._total_bytes = max(0, self._total_bytes - sz)

    def get(self, key: str) -> Any | None:
        now = time.time()
        entry = self._store.get(key)
        if not entry:
            return None
        exp, sz, val = entry
        if exp <= now:
            self._store.pop(key, None)
            self._total_bytes = max(0, self._total_bytes - sz)
            return None
        self._store.move_to_end(key)
        return val

    def set(self, key: str, value: Any, ttl: int = 900) -> None:
        now = time.time()
        self._evict_expired(now)
        sz = self._estimate_size(value)
        if sz > self._max_bytes // 2:
            # Never let a single giant payload blow the serverless memory budget
            return
        if key in self._store:
            _, old_sz, _ = self._store.pop(key)
            self._total_bytes = max(0, self._total_bytes - old_sz)
        while self._store and (len(self._store) >= self._max_items or self._total_bytes + sz > self._max_bytes):
            _, ev_sz, _ = self._store.popitem(last=False)
            self._total_bytes = max(0, self._total_bytes - ev_sz)
        self._store[key] = (now + ttl, sz, value)
        self._total_bytes += sz


_MEM_CACHE = BoundedTTLCache(max_items=120, max_bytes=16 * 1024 * 1024)
_RATE_LIMIT_BUCKETS: dict[str, deque[float]] = {}
_INFLIGHT_TTS: dict[str, asyncio.Task] = {}

HTTP_HEADERS = {
    "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) EnglishRadio/2.0"
}

# Tight allowlist — removed generic shared CDNs (cloudfront.net / akamaized.net) to prevent open bandwidth relay!
ALLOWED_PROXY_DOMAINS = (
    "helloao.org",
    "openbible.com",
    "archive.org",
    "librivox.org",
    "npr.org",
    "podtrac.com",
    "chrt.fm",
    "chtbl.com",
    "pdst.fm",
    "pscrb.fm",
    "swap.fm",
    "byspotify.com",
    "bbc.co.uk",
    "bbci.co.uk",
    "voanews.com",
    "acast.com",
    "ted.com",
    "tedcdn.com",
    "libsyn.com",
    "megaphone.fm",
    "simplecast.com",
    "art19.com",
    "captivate.fm",
    "omnycontent.com",
    "blubrry.com",
    "buzzsprout.com",
    "mgln.ai",
    "prxu.org",
    "streamguys1.com",
    "traffic.libsyn.com",
    "dts.podtrac.com",
    "open.live.bbc.co.uk",
    "av.voanews.com",
    "sphinx.acast.com",
)


def _check_rate_limit(request: Request, bucket: str, max_calls: int, window_sec: int = 60) -> None:
    fwd = (request.headers.get("x-forwarded-for") or "").split(",")[0].strip()
    ip = fwd or (request.client.host if request.client else "unknown")
    key = f"{bucket}:{ip}"
    now = time.time()
    q = _RATE_LIMIT_BUCKETS.get(key)
    if q is None:
        if len(_RATE_LIMIT_BUCKETS) > 1000:
            _RATE_LIMIT_BUCKETS.clear()
        q = deque()
        _RATE_LIMIT_BUCKETS[key] = q
    while q and now - q[0] > window_sec:
        q.popleft()
    if len(q) >= max_calls:
        raise HTTPException(status_code=429, detail="请求过于频繁，请稍候几秒再试")
    q.append(now)


def _enforce_same_origin_for_server_key(request: Request, header_key: str | None) -> None:
    """Block third-party websites from freeloading on the server-side GEMINI_API_KEY."""
    if header_key and len(re.sub(r"\s+", "", header_key)) >= 10:
        return
    origin = (request.headers.get("origin") or "").strip().lower()
    if not origin:
        return
    allowed = (
        origin.startswith("https://my-english-radio")
        and origin.endswith(".vercel.app")
    ) or origin.startswith("http://localhost") or origin.startswith("http://127.0.0.1")
    if not allowed:
        raise HTTPException(status_code=403, detail="Cross-origin access to server AI key is forbidden")


def cache_get(key: str) -> Any | None:
    return _MEM_CACHE.get(key)


def cache_set(key: str, value: Any, ttl: int = 900) -> None:
    _MEM_CACHE.set(key, value, ttl=ttl)


def clean_html(raw: str | None) -> str:
    if not raw:
        return ""
    text = re.sub(r"<script[^>]*>.*?</script>", " ", raw, flags=re.S | re.I)
    text = re.sub(r"<style[^>]*>.*?</style>", " ", text, flags=re.S | re.I)
    text = re.sub(r"<[^>]+>", " ", text)
    text = html.unescape(text)
    text = re.sub(r"\s+", " ", text).strip()
    return text


def extract_audio_url(entry: Any) -> str | None:
    for enc in entry.get("enclosures", []) or []:
        href = enc.get("href") or enc.get("url")
        typ = (enc.get("type") or "").lower()
        if href and ("audio" in typ or href.lower().split("?")[0].endswith((".mp3", ".m4a", ".ogg"))):
            return href
    for link in entry.get("links", []) or []:
        href = link.get("href")
        typ = (link.get("type") or "").lower()
        if href and ("audio" in typ or href.lower().split("?")[0].endswith(".mp3")):
            return href
    return None


def _make_async_client(timeout: float = 15.0) -> httpx.AsyncClient:
    # Prefer IPv4 transport on Windows to avoid IPv6 ConnectError against Cloudflare endpoints
    transport = httpx.AsyncHTTPTransport(local_address="0.0.0.0", retries=2)
    return httpx.AsyncClient(
        headers=HTTP_HEADERS,
        follow_redirects=True,
        timeout=timeout,
        transport=transport,
    )


async def fetch_text(url: str, timeout: float = 15.0) -> str:
    async with _make_async_client(timeout=timeout) as client:
        resp = await client.get(url)
        resp.raise_for_status()
        return resp.text


async def fetch_json(url: str, timeout: float = 15.0, params: dict[str, Any] | None = None) -> Any:
    async with _make_async_client(timeout=timeout) as client:
        resp = await client.get(url, params=params)
        resp.raise_for_status()
        return resp.json()


# ---------------------------------------------------------------------------
# Basic Metadata & Health
# ---------------------------------------------------------------------------

def _resolve_gemini_key(header_key: str | None) -> str:
    """Use browser-supplied key if present, otherwise permanently stored server GEMINI_API_KEY env var."""
    k = re.sub(r"\s+", "", header_key or "")
    if len(k) >= 10:
        return k
    return re.sub(r"\s+", "", os.environ.get("GEMINI_API_KEY", ""))


@app.get("/api/health")
async def health() -> dict[str, Any]:
    return {
        "status": "ok",
        "voices": VOICES,
        "server_ai_configured": len(_resolve_gemini_key(None)) >= 10,
    }


@app.get("/api/voices")
async def get_voices() -> list[dict[str, str]]:
    return VOICES


@app.get("/api/scenarios")
async def get_scenarios() -> list[dict[str, Any]]:
    return DAILY_SCENARIOS


# ---------------------------------------------------------------------------
# 1. Daily News (US Politics, World & Conflicts, China, Official Audio Podcasts)
# ---------------------------------------------------------------------------

async def _fetch_feed(url: str) -> Any:
    raw = await fetch_text(url, timeout=12.0)
    return feedparser.parse(raw)


@app.get("/api/news")
async def get_news(category: str = Query("all")) -> dict[str, Any]:
    cache_key = f"news:{category}"
    cached = cache_get(cache_key)
    if cached:
        return cached

    items: list[dict[str, Any]] = []

    if category == "podcasts":
        tasks = [_fetch_feed(f["url"]) for f in NEWS_PODCAST_FEEDS]
        results = await asyncio.gather(*tasks, return_exceptions=True)
        for feed_meta, parsed in zip(NEWS_PODCAST_FEEDS, results):
            if isinstance(parsed, Exception):
                continue
            for entry in parsed.entries[:6]:
                audio = extract_audio_url(entry)
                if not audio:
                    continue
                summary = clean_html(entry.get("summary") or entry.get("description") or "")
                items.append(
                    {
                        "id": hashlib.md5(audio.encode()).hexdigest()[:12],
                        "title": clean_html(entry.get("title", "News Episode")),
                        "summary": summary[:600],
                        "text": f"{clean_html(entry.get('title', ''))}. {summary}",
                        "source": feed_meta["name"],
                        "category": "podcasts",
                        "published": entry.get("published", ""),
                        "link": entry.get("link", ""),
                        "audio_url": audio,
                        "is_podcast": True,
                    }
                )
    else:
        tasks = [_fetch_feed(f["url"]) for f in NEWS_FEEDS]
        results = await asyncio.gather(*tasks, return_exceptions=True)
        seen_titles: set[str] = set()

        for feed_meta, parsed in zip(NEWS_FEEDS, results):
            if isinstance(parsed, Exception):
                continue
            for entry in parsed.entries[:12]:
                title = clean_html(entry.get("title", ""))
                if not title or title.lower() in seen_titles:
                    continue
                seen_titles.add(title.lower())
                summary = clean_html(entry.get("summary") or entry.get("description") or "")
                blob = f"{title} {summary}".lower()

                tags: list[str] = [feed_meta["category"]]
                if any(k in blob for k in CHINA_KEYWORDS):
                    tags.append("china")
                if any(k in blob for k in US_POLITICS_KEYWORDS):
                    tags.append("us")

                if category != "all" and category not in tags:
                    continue

                speech_text = f"{title}. {summary}" if summary else title
                items.append(
                    {
                        "id": hashlib.md5((title + feed_meta["id"]).encode()).hexdigest()[:12],
                        "title": title,
                        "summary": summary[:450],
                        "text": speech_text,
                        "source": feed_meta["name"],
                        "category": "china" if "china" in tags else feed_meta["category"],
                        "tags": list(dict.fromkeys(tags)),
                        "published": entry.get("published", ""),
                        "link": entry.get("link", ""),
                        "audio_url": None,
                        "is_podcast": False,
                    }
                )

        # Prioritize China-keyword matches when viewing China tab
        if category == "china":
            items.sort(
                key=lambda x: 0 if any(k in (x["title"] + " " + x["summary"]).lower() for k in CHINA_KEYWORDS) else 1
            )

        items = items[:30]

    payload = {"category": category, "count": len(items), "items": items}
    cache_set(cache_key, payload, ttl=600)
    return payload


# ---------------------------------------------------------------------------
# 2. Modern English Bible (Free Use Bible API: bible.helloao.org)
# ---------------------------------------------------------------------------

@app.get("/api/bible/books")
async def get_bible_books() -> dict[str, Any]:
    return {
        "translations": BIBLE_TRANSLATIONS,
        "books": BIBLE_BOOKS,
        "curated": CURATED_BIBLE_STORIES,
    }


def _extract_bible_verses(chapter_json: dict[str, Any]) -> list[dict[str, Any]]:
    verses: list[dict[str, Any]] = []
    content = chapter_json.get("chapter", {}).get("content", [])
    for block in content:
        btype = block.get("type")
        if btype == "heading":
            heading_parts = []
            for part in block.get("content", []):
                if isinstance(part, str):
                    heading_parts.append(part)
                elif isinstance(part, dict) and part.get("text"):
                    heading_parts.append(part["text"])
            heading = " ".join(heading_parts).strip()
            if heading:
                verses.append({"number": None, "heading": heading, "text": ""})
        elif btype == "verse":
            num = block.get("number")
            parts: list[str] = []
            for part in block.get("content", []):
                if isinstance(part, str):
                    parts.append(part)
                elif isinstance(part, dict):
                    if part.get("text"):
                        parts.append(part["text"])
                    elif part.get("lineBreak"):
                        parts.append(" ")
            text = re.sub(r"\s+", " ", " ".join(parts)).strip()
            # Fix spacing before punctuation
            text = re.sub(r"\s+([,.;:!?\"”’)])", r"\1", text)
            text = re.sub(r"([“‘(])\s+", r"\1", text)
            if text:
                verses.append({"number": num, "heading": None, "text": text})
    return verses


@app.get("/api/bible/chapter")
async def get_bible_chapter(
    translation: str = Query("BSB"),
    book: str = Query("GEN"),
    chapter: int = Query(1, ge=1, le=150),
) -> dict[str, Any]:
    translation = translation.upper()
    book = book.upper()
    cache_key = f"bible:{translation}:{book}:{chapter}"
    cached = cache_get(cache_key)
    if cached:
        return cached

    book_meta = next((b for b in BIBLE_BOOKS if b["id"] == book), None)
    if not book_meta:
        raise HTTPException(status_code=404, detail="Unknown Bible book code")
    if chapter > book_meta["chapters"]:
        raise HTTPException(status_code=400, detail=f"{book_meta['en']} only has {book_meta['chapters']} chapters")

    url = f"https://bible.helloao.org/api/{translation}/{book}/{chapter}.json"
    try:
        data = await fetch_json(url, timeout=15.0)
    except Exception as exc:
        # Fallback to BSB if alternate translation failed
        if translation != "BSB":
            data = await fetch_json(f"https://bible.helloao.org/api/BSB/{book}/{chapter}.json", timeout=15.0)
            translation = "BSB"
        else:
            raise HTTPException(status_code=502, detail=f"Failed to load Bible chapter: {exc}")

    verses = _extract_bible_verses(data)
    plain_sentences = [v["text"] for v in verses if v.get("text")]
    full_text = f"{book_meta['en']}, Chapter {chapter}.\n\n" + "\n\n".join(plain_sentences)

    # Extract free studio human-narrated MP3 links (e.g., Bob Souer, Barry Hays, David for BSB)
    raw_audio_links = data.get("thisChapterAudioLinks") or {}
    audio_links = {
        k: v for k, v in raw_audio_links.items() if isinstance(v, str) and v.startswith("http")
    }
    audio_translation = translation
    audio_matches_text = bool(audio_links)
    # If user picked WEB/ENGWEBP (which lacks studio human audio), expose BSB links transparently with audio_matches_text=False
    if not audio_links and translation != "BSB":
        try:
            bsb_data = await fetch_json(f"https://bible.helloao.org/api/BSB/{book}/{chapter}.json", timeout=10.0)
            bsb_links = bsb_data.get("thisChapterAudioLinks") or {}
            audio_links = {
                k: v for k, v in bsb_links.items() if isinstance(v, str) and v.startswith("http")
            }
            if audio_links:
                audio_translation = "BSB"
                audio_matches_text = False
        except Exception:
            pass

    payload = {
        "translation": translation,
        "book": book_meta,
        "chapter": chapter,
        "verses": verses,
        "full_text": full_text,
        "audio_links": audio_links,
        "audio_translation": audio_translation,
        "audio_matches_text": audio_matches_text,
        "next_chapter": chapter + 1 if chapter < book_meta["chapters"] else None,
        "prev_chapter": chapter - 1 if chapter > 1 else None,
    }
    cache_set(cache_key, payload, ttl=3600)
    return payload


# ---------------------------------------------------------------------------
# 3. Free Audiobooks (LibriVox Official Public API) & Talks/History Podcasts
# ---------------------------------------------------------------------------

@app.get("/api/audiobooks/curated")
async def get_curated_audiobooks() -> list[dict[str, Any]]:
    return CURATED_AUDIOBOOKS


@app.get("/api/audiobooks/search")
async def search_audiobooks(q: str = Query(..., min_length=2)) -> dict[str, Any]:
    cache_key = f"librivox_search:{q.lower().strip()}"
    cached = cache_get(cache_key)
    if cached:
        return cached

    # LibriVox indexes titles without leading articles ("The ", "A ", "An ")
    stripped = re.sub(r"^(the|a|an)\s+", "", q.strip(), flags=re.I).strip()
    candidates = [stripped]
    if q.strip().lower() != stripped.lower():
        candidates.append(q.strip())
    # Also try caret-prefix search if exact match misses
    candidates.append(f"^{stripped}")

    raw_books: list[dict[str, Any]] = []
    for cand in candidates:
        try:
            data = await fetch_json(
                "https://librivox.org/api/feed/audiobooks/",
                timeout=15.0,
                params={"title": cand, "format": "json", "limit": 15},
            )
            found = data.get("books", [])
            if found:
                raw_books = found
                break
        except Exception:
            continue

    # Fallback: try author search if title search found nothing
    if not raw_books:
        try:
            data = await fetch_json(
                "https://librivox.org/api/feed/audiobooks/",
                timeout=15.0,
                params={"author": stripped, "format": "json", "limit": 15},
            )
            raw_books = data.get("books", [])
        except Exception:
            raw_books = []

    books: list[dict[str, Any]] = []
    for b in raw_books:
        lang = (b.get("language") or "").lower()
        if lang and "english" not in lang:
            continue
        authors = ", ".join(
            f"{a.get('first_name', '')} {a.get('last_name', '')}".strip()
            for a in (b.get("authors") or [])
        ) or "Unknown"
        books.append(
            {
                "id": str(b.get("id", "")),
                "title": clean_html(b.get("title", "")),
                "author": authors,
                "description": clean_html(b.get("description", ""))[:320],
                "totaltime": b.get("totaltime", ""),
                "num_sections": b.get("num_sections", ""),
                "url_rss": b.get("url_rss", ""),
                "url_librivox": b.get("url_librivox", ""),
            }
        )

    # Prefer books with more complete sections or clearer matches
    payload = {"query": q, "count": len(books), "books": books}
    cache_set(cache_key, payload, ttl=1800)
    return payload


@app.get("/api/audiobooks/tracks")
async def get_audiobook_tracks(rss_url: str = Query(...)) -> dict[str, Any]:
    parsed_url = urlparse(rss_url)
    host = (parsed_url.hostname or "").lower()
    if parsed_url.scheme not in ("http", "https") or not (host == "librivox.org" or host.endswith(".librivox.org")):
        raise HTTPException(status_code=400, detail="Only LibriVox RSS URLs are allowed")

    cache_key = f"librivox_tracks:{rss_url}"
    cached = cache_get(cache_key)
    if cached:
        return cached

    parsed = await _fetch_feed(rss_url)
    tracks: list[dict[str, Any]] = []
    for idx, entry in enumerate(parsed.entries, start=1):
        audio = extract_audio_url(entry)
        if not audio:
            continue
        tracks.append(
            {
                "index": idx,
                "title": clean_html(entry.get("title", f"Chapter {idx}")),
                "duration": entry.get("itunes_duration", ""),
                "audio_url": audio,
            }
        )

    payload = {
        "book_title": clean_html(parsed.feed.get("title", "Audiobook")),
        "count": len(tracks),
        "tracks": tracks,
    }
    cache_set(cache_key, payload, ttl=3600)
    return payload


@app.get("/api/talks")
async def get_talks(source: str = Query("ted")) -> dict[str, Any]:
    if source not in TALK_FEEDS:
        raise HTTPException(status_code=404, detail="Unknown talks source")

    cache_key = f"talks:{source}"
    cached = cache_get(cache_key)
    if cached:
        return cached

    meta = TALK_FEEDS[source]
    parsed = None
    for url in meta["urls"]:
        try:
            candidate = await _fetch_feed(url)
            if candidate.entries:
                parsed = candidate
                break
        except Exception:
            continue

    items: list[dict[str, Any]] = []
    if parsed:
        for entry in parsed.entries[:20]:
            audio = extract_audio_url(entry)
            if not audio:
                continue
            summary = clean_html(entry.get("summary") or entry.get("description") or "")
            items.append(
                {
                    "id": hashlib.md5(audio.encode()).hexdigest()[:12],
                    "title": clean_html(entry.get("title", "Episode")),
                    "summary": summary[:500],
                    "duration": entry.get("itunes_duration", ""),
                    "published": entry.get("published", ""),
                    "audio_url": audio,
                    "source": meta["name"],
                }
            )

    payload = {
        "source": source,
        "name": meta["name"],
        "description": meta["description"],
        "count": len(items),
        "items": items,
    }
    cache_set(cache_key, payload, ttl=900)
    return payload


# ---------------------------------------------------------------------------
# 4. Free Neural American English TTS (edge-tts -> MP3 with iOS Range support)
# ---------------------------------------------------------------------------

class TTSRequest(BaseModel):
    text: str
    voice: str = "en-US-AndrewNeural"
    rate: str = "+0%"


def _make_tts_connector() -> aiohttp.TCPConnector:
    # On Vercel Linux, Happy Eyeballs (0.2s) races ALL resolved IPs so a dead/slow Bing edge IP never stalls!
    # On local Windows, keep AF_INET to avoid local IPv6 WinError 64 while still racing multiple IPv4 addresses.
    if os.environ.get("VERCEL"):
        return aiohttp.TCPConnector(happy_eyeballs_delay=0.2, ttl_dns_cache=300)
    return aiohttp.TCPConnector(family=socket.AF_INET, happy_eyeballs_delay=0.2, ttl_dns_cache=300)


async def _single_tts_worker(
    clean_text: str,
    voice: str,
    rate: str,
    with_boundaries: bool,
) -> tuple[bytes, list[dict[str, Any]]]:
    connector = _make_tts_connector()
    try:
        communicate = edge_tts.Communicate(
            clean_text,
            voice=voice,
            rate=rate,
            boundary="SentenceBoundary",
            connector=connector,
            connect_timeout=4,
            receive_timeout=10,
            max_retries=2,
            retry_delay=0.35,
        )
        audio_chunks: list[bytes] = []
        segments: list[dict[str, Any]] = []
        async for chunk in communicate.stream():
            ctype = chunk.get("type")
            if ctype == "audio":
                audio_chunks.append(chunk["data"])
            elif with_boundaries and ctype == "SentenceBoundary":
                offset = chunk.get("offset", 0)
                dur = chunk.get("duration", 0)
                seg_text = (chunk.get("text") or "").strip()
                if seg_text:
                    segments.append(
                        {
                            "start": round(offset / 10_000_000, 3),
                            "end": round((offset + dur) / 10_000_000, 3),
                            "text": seg_text,
                        }
                    )
        audio_bytes = b"".join(audio_chunks)
        if not audio_bytes:
            raise RuntimeError("Empty audio returned")
        return audio_bytes, segments
    finally:
        await connector.close()


async def _hedged_tts_call(
    clean_text: str,
    voice: str,
    rate: str,
    with_boundaries: bool = True,
) -> tuple[bytes, list[dict[str, Any]]]:
    """Safe TTS runner: in-flight dedup + primary worker + at most ONE delayed hedge (max 2 workers)
    with automatic fallback voice if the primary Microsoft voice returns 1006 ConnectionClosedBeforeAudio."""
    dedup_key = hashlib.sha256(f"{voice}|{rate}|{with_boundaries}|{clean_text}".encode("utf-8")).hexdigest()[:24]
    existing = _INFLIGHT_TTS.get(dedup_key)
    if existing and not existing.done():
        return await asyncio.shield(existing)

    fallback_voice = "en-US-AvaNeural" if voice != "en-US-AvaNeural" else "en-US-AndrewNeural"

    async def _run() -> tuple[bytes, list[dict[str, Any]]]:
        tasks: set[asyncio.Task] = set()
        last_exc: Exception | None = None

        def _spawn(v: str) -> asyncio.Task:
            t = asyncio.create_task(
                asyncio.wait_for(_single_tts_worker(clean_text, v, rate, with_boundaries), timeout=14.0)
            )
            tasks.add(t)
            return t

        _spawn(voice)
        hedged = False
        try:
            while tasks:
                wait_sec = 3.5 if not hedged else 15.0
                done, _ = await asyncio.wait(tasks, timeout=wait_sec, return_when=asyncio.FIRST_COMPLETED)
                for d in done:
                    tasks.discard(d)
                    try:
                        return d.result()
                    except Exception as exc:
                        last_exc = exc
                if not hedged:
                    hedged = True
                    # Always hedge with a different natural American voice so a flaky Microsoft voice node never blocks playback!
                    _spawn(fallback_voice)
        finally:
            for t in tasks:
                if not t.done():
                    t.cancel()
            if tasks:
                await asyncio.gather(*tasks, return_exceptions=True)

        err_msg = f"{type(last_exc).__name__}: {last_exc}" if last_exc else "unknown error"
        raise HTTPException(status_code=502, detail=f"TTS generation failed: {err_msg}")

    outer = asyncio.create_task(_run())
    _INFLIGHT_TTS[dedup_key] = outer
    try:
        return await asyncio.shield(outer)
    finally:
        if _INFLIGHT_TTS.get(dedup_key) is outer:
            _INFLIGHT_TTS.pop(dedup_key, None)


async def _generate_tts_bytes(text: str, voice: str, rate: str) -> bytes:
    clean_text = re.sub(r"\s+", " ", text).strip()
    if not clean_text:
        raise HTTPException(status_code=400, detail="Text is empty")
    if len(clean_text) > 5000:
        clean_text = clean_text[:5000]
    valid_voices = {v["id"] for v in VOICES}
    if voice not in valid_voices:
        voice = "en-US-AndrewNeural"
    if not re.match(r"^[+-]\d{1,2}%$", rate):
        rate = "+0%"
    audio_bytes, _ = await _hedged_tts_call(clean_text, voice, rate, with_boundaries=False)
    return audio_bytes


async def _generate_tts_timed(text: str, voice: str, rate: str) -> tuple[bytes, list[dict[str, Any]]]:
    """Synthesize natural neural MP3 AND capture exact millisecond SentenceBoundary timestamps.
    Does NOT hoard raw MP3 bytes in serverless RAM — relies on client RAM/Cache Storage instead!"""
    clean_text = re.sub(r"[ \t]+", " ", text).strip()
    clean_text = re.sub(r"\n{3,}", "\n\n", clean_text)
    if not clean_text:
        raise HTTPException(status_code=400, detail="Text is empty")
    if len(clean_text) > 3500:
        clean_text = clean_text[:3500]

    valid_voices = {v["id"] for v in VOICES}
    if voice not in valid_voices:
        voice = "en-US-AndrewNeural"
    if not re.match(r"^[+-]\d{1,2}%$", rate):
        rate = "+0%"

    return await _hedged_tts_call(clean_text, voice, rate, with_boundaries=True)


@app.post("/api/tts/raw")
async def create_tts_raw(req: TTSRequest, request: Request) -> Response:
    _check_rate_limit(request, "tts", max_calls=30, window_sec=60)
    audio_bytes = await _generate_tts_bytes(req.text, req.voice, req.rate)
    return Response(
        content=audio_bytes,
        media_type="audio/mpeg",
        headers={"Cache-Control": "public, max-age=86400"},
    )


@app.post("/api/tts/timed")
async def create_tts_timed(req: TTSRequest, request: Request) -> dict[str, Any]:
    _check_rate_limit(request, "tts", max_calls=30, window_sec=60)
    audio_bytes, segments = await _generate_tts_timed(req.text, req.voice, req.rate)
    return {
        "audio_base64": base64.b64encode(audio_bytes).decode("ascii"),
        "segments": segments,
    }


# ---------------------------------------------------------------------------
# 5. Safe Allowlisted Audio Proxy (Enables iPhone Offline Caching of MP3s)
# ---------------------------------------------------------------------------

def _is_allowed_audio_url(url: str) -> bool:
    parsed = urlparse(url)
    if parsed.scheme not in ("http", "https"):
        return False
    host = (parsed.hostname or "").lower()
    return any(host == d or host.endswith("." + d) for d in ALLOWED_PROXY_DOMAINS)


@app.get("/api/proxy-audio")
async def proxy_audio(request: Request, url: str = Query(...)) -> StreamingResponse:
    _check_rate_limit(request, "proxy", max_calls=20, window_sec=60)
    if not _is_allowed_audio_url(url):
        raise HTTPException(status_code=403, detail="Audio domain is not in allowlist")

    req_headers = dict(HTTP_HEADERS)
    req_headers["Accept-Encoding"] = "identity"
    if "range" in request.headers:
        req_headers["Range"] = request.headers["range"]

    client = httpx.AsyncClient(headers=req_headers, follow_redirects=True, timeout=25.0)
    try:
        upstream = await client.send(client.build_request("GET", url), stream=True)
    except Exception as exc:
        await client.aclose()
        raise HTTPException(status_code=502, detail=f"Upstream audio fetch failed: {exc}")

    # Re-verify final destination host after redirects to prevent SSRF redirect bypass!
    final_url = str(upstream.url)
    if not _is_allowed_audio_url(final_url):
        await upstream.aclose()
        await client.aclose()
        raise HTTPException(status_code=403, detail="Redirected audio host is not in allowlist")

    if upstream.status_code >= 400:
        status = upstream.status_code
        await upstream.aclose()
        await client.aclose()
        raise HTTPException(status_code=status, detail="Upstream audio unavailable")

    ct = (upstream.headers.get("content-type") or "audio/mpeg").split(";")[0].strip().lower()
    if not (ct.startswith("audio/") or ct == "application/octet-stream"):
        await upstream.aclose()
        await client.aclose()
        raise HTTPException(status_code=415, detail="Upstream resource is not an audio stream")

    resp_headers = {
        "Content-Type": ct if ct.startswith("audio/") else "audio/mpeg",
        "Cache-Control": "public, max-age=86400",
    }
    if upstream.headers.get("accept-ranges"):
        resp_headers["Accept-Ranges"] = upstream.headers["accept-ranges"]
    for h in ("content-length", "content-range"):
        if h in upstream.headers and not upstream.headers.get("content-encoding"):
            resp_headers[h.title()] = upstream.headers[h]

    max_proxy_bytes = 35 * 1024 * 1024

    async def stream_gen():
        sent = 0
        try:
            async for chunk in upstream.aiter_bytes(chunk_size=65536):
                sent += len(chunk)
                if sent > max_proxy_bytes:
                    break
                yield chunk
        finally:
            await upstream.aclose()
            await client.aclose()

    return StreamingResponse(
        stream_gen(),
        status_code=upstream.status_code,
        headers=resp_headers,
        media_type=resp_headers["Content-Type"],
    )


# ---------------------------------------------------------------------------
# 6. Free Tap-to-Define Dictionary & EN->ZH Translation
# ---------------------------------------------------------------------------

@app.get("/api/define")
async def define_word(
    word: str = Query(..., min_length=1, max_length=80),
    context: str = Query(""),
    x_gemini_key: str | None = Header(default=None),
) -> dict[str, Any]:
    clean_word = re.sub(r"[^a-zA-Z0-9' -]", "", word).strip()
    if not clean_word:
        raise HTTPException(status_code=400, detail="Invalid word")

    cache_key = f"define:{clean_word.lower()}:{bool(x_gemini_key)}"
    cached = cache_get(cache_key)
    if cached and not context:
        return cached

    phonetic = ""
    en_def = ""
    example = ""
    zh_meaning = ""

    # Free English dictionary + free EN->ZH translation in parallel
    async def lookup_dict() -> None:
        nonlocal phonetic, en_def, example
        try:
            data = await fetch_json(
                f"https://api.dictionaryapi.dev/api/v2/entries/en/{clean_word.lower()}",
                timeout=6.0,
            )
            if isinstance(data, list) and data:
                entry = data[0]
                phonetic = entry.get("phonetic") or ""
                if not phonetic:
                    for p in entry.get("phonetics") or []:
                        if p.get("text"):
                            phonetic = p["text"]
                            break
                for m in entry.get("meanings") or []:
                    defs = m.get("definitions") or []
                    if defs:
                        pos = m.get("partOfSpeech", "")
                        en_def = f"({pos}) {defs[0].get('definition', '')}".strip()
                        example = defs[0].get("example", "")
                        break
        except Exception:
            pass

    async def lookup_zh() -> None:
        nonlocal zh_meaning
        try:
            params = httpx.QueryParams({"q": clean_word, "langpair": "en|zh-CN"})
            data = await fetch_json(f"https://api.mymemory.translated.net/get?{params}", timeout=6.0)
            zh_meaning = (data.get("responseData") or {}).get("translatedText", "")
        except Exception:
            pass

    await asyncio.gather(lookup_dict(), lookup_zh())

    # If user provided free Gemini API key (or server GEMINI_API_KEY env var is set), enrich definitions
    effective_key = _resolve_gemini_key(x_gemini_key)
    example_zh = ""
    if effective_key:
        try:
            prompt = (
                f"You are an English-Chinese learner's dictionary for a Chinese speaker living in the US.\n"
                f"Define the English word/phrase '{clean_word}'"
                + (f" in the context: '{context[:240]}'" if context else "")
                + ".\nReturn strict JSON only with these string keys:\n"
                '- "phonetic": American IPA phonetic (e.g. /ˈviːtoʊ/)\n'
                '- "en_def": Clear, simple, plain English definition (1 short sentence, easy for an intermediate learner to read without Chinese)\n'
                '- "zh": Concise accurate Chinese meaning (max 25 Chinese chars, include part of speech like "v. 否决；n. 否决权")\n'
                '- "example": 1 natural everyday American English example sentence using this word\n'
                '- "example_zh": Chinese translation of the example sentence'
            )
            raw = await _call_gemini(effective_key, [{"role": "user", "parts": [{"text": prompt}]}], json_mode=True)
            parsed = json.loads(raw)
            if parsed.get("phonetic") and not phonetic:
                phonetic = parsed["phonetic"]
            if parsed.get("en_def"):
                en_def = parsed["en_def"]
            if parsed.get("zh"):
                zh_meaning = parsed["zh"]
            if parsed.get("example"):
                example = parsed["example"]
            if parsed.get("example_zh"):
                example_zh = parsed["example_zh"]
        except Exception:
            pass

    result = {
        "word": clean_word,
        "phonetic": phonetic,
        "zh": zh_meaning or "暂无中文释义",
        "en_def": en_def or "English definition unavailable.",
        "example": example,
        "example_zh": example_zh,
    }
    if not context:
        cache_set(cache_key, result, ttl=86400)
    return result


# ---------------------------------------------------------------------------
# 7. Free Google AI Studio (Gemini) Integration: Chat, Voice Audio, Bedtime Rewrite
# ---------------------------------------------------------------------------

FALLBACK_GEMINI_MODELS = [
    "gemini-2.5-flash",
    "gemini-2.5-flash-lite",
    "gemini-flash-latest",
    "gemini-2.0-flash",
]


def _rank_gemini_model(name: str) -> tuple[int, float, int]:
    """Higher score = better choice for fast free-tier multimodal chat/JSON."""
    low = name.lower()
    blocked = (
        "embedding", "imagen", "veo", "aqa", "tts", "image", "robotics",
        "computer-use", "deep-research", "bisheng", "learnlm", "gemma",
        "native-audio", "live", "customtools", "pro",
    )
    if any(b in low for b in blocked) or "gemini" not in low:
        return (-1, 0.0, 0)
    # Prefer fast flash-lite and flash models for responsive voice/radio UX
    is_flash = 3 if "flash-lite" in low else (2 if "flash" in low else 1)
    m = re.search(r"gemini-(\d+(?:\.\d+)?)", low)
    ver = float(m.group(1)) if m else 0.0
    is_stable = 1 if ("preview" not in low and "exp" not in low) else 0
    return (is_flash, ver, is_stable)


async def _discover_gemini_models(api_key: str) -> tuple[list[str], str]:
    cache_key = f"gemini_models_v2:{hashlib.sha256(api_key.encode()).hexdigest()[:12]}"
    cached = cache_get(cache_key)
    if cached:
        return cached, ""

    discovered: list[str] = []
    probe_note = ""
    try:
        async with _make_async_client(timeout=6.0) as client:
            resp = await client.get(
                "https://generativelanguage.googleapis.com/v1beta/models",
                params={"pageSize": 100},
                headers={"x-goog-api-key": api_key.strip()},
            )
            if resp.status_code == 200:
                models = resp.json().get("models") or []
                candidates: list[tuple[tuple[int, float, int], str]] = []
                for m in models:
                    methods = m.get("supportedGenerationMethods") or []
                    if "generateContent" not in methods:
                        continue
                    short_name = (m.get("name") or "").replace("models/", "").strip()
                    score = _rank_gemini_model(short_name)
                    if score[0] > 0:
                        candidates.append((score, short_name))
                candidates.sort(key=lambda x: x[0], reverse=True)
                discovered = [name for _, name in candidates[:4]]
            else:
                probe_note = f"list_models HTTP {resp.status_code}: {resp.text[:160]}"
    except Exception as exc:
        probe_note = f"list_models err: {type(exc).__name__}: {exc}"

    ordered = list(dict.fromkeys(discovered + FALLBACK_GEMINI_MODELS))[:5]
    if discovered:
        cache_set(cache_key, ordered, ttl=3600)
    return ordered, probe_note


def _extract_gemini_text(data: dict[str, Any]) -> str:
    candidates = data.get("candidates") or []
    if not candidates:
        return ""
    parts = (candidates[0].get("content") or {}).get("parts") or []
    # Prefer non-thought text parts (Gemini 2.5/3 thinking models may emit thought parts)
    normal = "".join((p.get("text") or "") for p in parts if isinstance(p, dict) and not p.get("thought")).strip()
    if normal:
        return normal
    return "".join((p.get("text") or "") for p in parts if isinstance(p, dict)).strip()


async def _call_gemini(
    api_key: str,
    contents: list[dict[str, Any]],
    system_instruction: str | None = None,
    json_mode: bool = False,
    return_model: bool = False,
) -> Any:
    key = _resolve_gemini_key(api_key)
    if len(key) < 10:
        raise HTTPException(status_code=401, detail="请先在右上角「设置」或 Vercel 环境变量中填入免费的 Google AI Studio API Key")

    models, probe_note = await _discover_gemini_models(key)

    body: dict[str, Any] = {"contents": contents}
    if system_instruction:
        body["systemInstruction"] = {"parts": [{"text": system_instruction}]}
    if json_mode:
        body["generationConfig"] = {"responseMimeType": "application/json"}

    errors: list[str] = []
    if probe_note:
        errors.append(probe_note)

    deadline = time.monotonic() + 21.0
    async with _make_async_client(timeout=14.0) as client:
        for model in models[:2]:
            remaining = deadline - time.monotonic()
            if remaining <= 2.0:
                errors.append("total_deadline_exceeded")
                break
            url = f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent"
            try:
                resp = await asyncio.wait_for(
                    client.post(url, headers={"x-goog-api-key": key}, json=body),
                    timeout=min(14.0, remaining),
                )
            except Exception as exc:
                errors.append(f"{model}: {type(exc).__name__}: {exc}")
                continue

            if resp.status_code == 200:
                try:
                    text = _extract_gemini_text(resp.json())
                    # Strip accidental ```json fences if any model wraps output
                    if json_mode and text.startswith("```"):
                        text = re.sub(r"^```(?:json)?\s*|\s*```$", "", text, flags=re.S).strip()
                    if text:
                        return (text, model) if return_model else text
                    errors.append(f"{model}: empty response")
                except Exception as exc:
                    errors.append(f"{model}: parse err {exc}")
                continue

            err_txt = resp.text[:260]
            errors.append(f"{model}: HTTP {resp.status_code} {err_txt}")
            if "API_KEY_INVALID" in err_txt or resp.status_code in (401, 403):
                raise HTTPException(
                    status_code=401,
                    detail="Google API Key 无效或未启用，请检查是否复制完整，或去 aistudio.google.com/apikey 重新创建一个新 Key。",
                )

    raise HTTPException(status_code=502, detail="Gemini 暂未连上，详情：" + " | ".join(errors[:3]))


class ChatRequest(BaseModel):
    scenario_id: str = "smalltalk"
    message: str = ""
    audio_base64: str | None = None
    audio_mime: str | None = None
    history: list[dict[str, str]] = []
    context_text: str | None = None
    voice: str = "en-US-AvaNeural"


@app.post("/api/ai/test")
async def ai_test_key(request: Request, x_gemini_key: str | None = Header(default=None)) -> dict[str, Any]:
    _enforce_same_origin_for_server_key(request, x_gemini_key)
    _check_rate_limit(request, "ai_test", max_calls=12, window_sec=60)
    try:
        raw, model = await _call_gemini(
            x_gemini_key or "",
            [{"role": "user", "parts": [{"text": 'Reply with JSON only: {"ok": true, "greeting": "Hello! Your AI English radio assistant is ready."}'}]}],
            json_mode=True,
            return_model=True,
        )
        try:
            parsed = json.loads(raw)
        except Exception:
            parsed = {"ok": True, "greeting": raw[:120]}
        return {
            "ok": True,
            "model": model,
            "greeting": f"已连上 {model}！{parsed.get('greeting', '')}",
        }
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"测试异常 ({type(exc).__name__}): {exc}")


class CommandRequest(BaseModel):
    message: str = ""
    audio_base64: str | None = None
    audio_mime: str | None = None
    current_title: str = ""
    current_text: str = ""
    is_playing: bool = False
    voice: str = "en-US-AndrewNeural"


def _parse_cn_or_digit_int(text: str, default: int = 0) -> int:
    m = re.search(r"(\d+)", text)
    if m:
        return int(m.group(1))
    cn_map = {"零": 0, "一": 1, "二": 2, "两": 2, "三": 3, "四": 4, "五": 5, "六": 6, "七": 7, "八": 8, "九": 9}
    m2 = re.search(r"([一二两三四五六七八九]?十[一二三四五六七八九]?|[一二两三四五六七八九])", text)
    if not m2:
        return default
    token = m2.group(1)
    if token == "十":
        return 10
    if "十" in token:
        left, right = token.split("十", 1)
        tens = cn_map.get(left, 1) if left else 1
        ones = cn_map.get(right, 0) if right else 0
        return tens * 10 + ones
    return cn_map.get(token, default)


def _parse_explicit_volume_pct(text: str) -> int:
    if any(k in text for k in ["一半", "50%", "百分之五十"]):
        return 50
    if any(k in text for k in ["最大", "满格", "100%", "百分之百"]):
        return 100
    m = re.search(r"(\d{1,3})\s*%", text)
    if m:
        return min(100, max(0, int(m.group(1))))
    m2 = re.search(r"(?:调到|调至|设为|放到|开到|百分之)\s*(\d{1,3}|[一二两三四五六七八九]?十[一二三四五六七八九]?|[一二两三四五六七八九])", text)
    if m2:
        val = _parse_cn_or_digit_int(m2.group(1), -1)
        if 0 <= val <= 100:
            return val
    return -1


def _local_fallback_command(msg: str) -> dict[str, Any]:
    low = msg.strip().lower()
    # Volume controls
    if any(k in low for k in ["静音", "mute"]):
        return {"user_transcript": msg, "action": "set_volume", "params": {"level": 0.0}, "reply_zh": "好的，已静音。", "reply_en": "Muted."}
    if any(k in low for k in ["音量", "声音", "大声", "小声", "volume", "louder", "quieter"]):
        pct = _parse_explicit_volume_pct(low)
        if 0 <= pct <= 100:
            return {"user_transcript": msg, "action": "set_volume", "params": {"level": round(pct / 100, 2)}, "reply_zh": f"好的，已把音量调到 {pct}%。", "reply_en": f"Volume set to {pct}%."}
        if any(k in low for k in ["小", "低", "轻", "减", "降", "down", "lower", "quiet", "soft"]):
            return {"user_transcript": msg, "action": "volume_down", "params": {"step": 0.2}, "reply_zh": "好的，已经把音量调小了一点。", "reply_en": "Turned the volume down."}
        if any(k in low for k in ["大", "高", "响", "加", "升", "up", "louder", "higher"]):
            return {"user_transcript": msg, "action": "volume_up", "params": {"step": 0.2}, "reply_zh": "好的，已经把音量调大了一点。", "reply_en": "Turned the volume up."}
    # Sleep timer (supports "五分钟后关机", "5分钟后停", etc.)
    if any(k in low for k in ["分钟", "定个时", "定时", "timer", "minutes"]):
        mins = _parse_cn_or_digit_int(low, 15)
        if any(k in low for k in ["睡前", "连播", "bedtime"]):
            return {"user_transcript": msg, "action": "start_bedtime", "params": {"minutes": mins}, "reply_zh": f"晚安！已开启睡前连播，{mins} 分钟后自动关闭。", "reply_en": f"Starting bedtime radio for {mins} minutes."}
        return {"user_transcript": msg, "action": "set_timer", "params": {"minutes": mins}, "reply_zh": f"好的，已设置 {mins} 分钟后柔和淡出关机。", "reply_en": f"Sleep timer set for {mins} minutes."}
    if any(k in low for k in ["暂停", "停一下", "pause"]):
        return {"user_transcript": msg, "action": "pause", "params": {}, "reply_zh": "好的，已为你暂停播放。", "reply_en": "Paused playback."}
    if any(k in low for k in ["关闭", "停止", "关掉", "关机", "stop", "shut"]):
        return {"user_transcript": msg, "action": "stop", "params": {}, "reply_zh": "好的，已停止播放。", "reply_en": "Stopped playback."}
    if any(k in low for k in ["继续", "播放", "resume", "play"]):
        if not any(k in low for k in ["新闻", "圣经", "福音", "诗篇", "创世", "基督山", "盖茨比", "海明威", "太阳", "汤姆", "传记", "历史", "演讲", "ted", "睡前", "大学", "news", "bible"]):
            return {"user_transcript": msg, "action": "resume", "params": {}, "reply_zh": "好的，继续为你播放。", "reply_en": "Resuming playback."}
    if any(k in low for k in ["下一条", "下一首", "下一章", "换一个", "next"]):
        return {"user_transcript": msg, "action": "next", "params": {}, "reply_zh": "好的，切换到下一条。", "reply_en": "Skipping to the next track."}
    if any(k in low for k in ["上一条", "上一首", "上一章", "prev"]):
        return {"user_transcript": msg, "action": "prev", "params": {}, "reply_zh": "好的，回到上一条。", "reply_en": "Going back to the previous track."}
    if any(k in low for k in ["睡前", "睡觉", "bedtime", "sleep"]):
        mins = _parse_cn_or_digit_int(low, 30)
        return {"user_transcript": msg, "action": "start_bedtime", "params": {"minutes": mins}, "reply_zh": f"晚安！已开启睡前连播，{mins} 分钟后自动关闭。", "reply_en": f"Good night! Starting bedtime radio for {mins} minutes."}
    if any(k in low for k in ["慢一点", "慢点", "slower"]):
        return {"user_transcript": msg, "action": "set_speed", "params": {"speed": 0.85}, "reply_zh": "好的，已将语速放慢到 0.85x。", "reply_en": "Slowed playback speed to 0.85x."}
    if any(k in low for k in ["快一点", "快点", "faster"]):
        return {"user_transcript": msg, "action": "set_speed", "params": {"speed": 1.15}, "reply_zh": "好的，已将语速调快到 1.15x。", "reply_en": "Increased playback speed to 1.15x."}
    bible_map = [
        ("路加", "LUK"), ("马太", "MAT"), ("马可", "MRK"), ("约翰福音", "JHN"), ("约翰", "JHN"),
        ("创世", "GEN"), ("出埃及", "EXO"), ("诗篇", "PSA"), ("箴言", "PRO"), ("使徒", "ACT"),
        ("罗马", "ROM"), ("哥林多前", "1CO"), ("启示录", "REV"), ("但以理", "DAN"), ("约伯", "JOB"),
    ]
    matched_book = next((code for kw, code in bible_map if kw in low), None)
    if matched_book or any(k in low for k in ["圣经", "bible", "psalm", "genesis", "luke", "matthew", "john"]):
        book = matched_book or ("PSA" if "psalm" in low else ("LUK" if "luke" in low else ("JHN" if "john" in low else "")))
        ch = _parse_cn_or_digit_int(low, 0)
        return {"user_transcript": msg, "action": "play_bible", "params": {"book": book, "chapter": ch, "bedtime_story": False}, "reply_zh": "好的，正在为你切换现代英语圣经并开始朗读。", "reply_en": "Switching to the modern English Bible now."}
    book_map = [
        ("盖茨比", "Great Gatsby"), ("gatsby", "Great Gatsby"),
        ("太阳照常升起", "Sun Also Rises"), ("海明威", "Sun Also Rises"),
        ("基督山", "Count of Monte Cristo"), ("monte cristo", "Count of Monte Cristo"),
        ("汤姆叔叔", "Uncle Tom's Cabin"), ("uncle tom", "Uncle Tom's Cabin"),
        ("野性的呼唤", "Call of the Wild"), ("巴比特", "Babbitt"),
        ("纯真年代", "Age of Innocence"), ("哈克贝利", "Adventures of Huckleberry Finn"),
        ("小妇人", "Little Women"), ("little women", "Little Women"),
        ("汤姆索亚", "Tom Sawyer"), ("汤姆·索亚", "Tom Sawyer"), ("tom sawyer", "Tom Sawyer"),
        ("傲慢与偏见", "Pride and Prejudice"), ("pride", "Pride and Prejudice"),
        ("金银岛", "Treasure Island"), ("treasure island", "Treasure Island"),
        ("八十天", "Around the World in Eighty Days"), ("环游地球", "Around the World in Eighty Days"),
        ("鲁滨逊", "Robinson Crusoe"), ("robinson", "Robinson Crusoe"),
        ("福尔摩斯", "Adventures of Sherlock Holmes"), ("富兰克林", "Autobiography of Benjamin Franklin"),
        ("海伦", "The Story of My Life"), ("三天光明", "The Story of My Life"),
        ("奴役", "Up from Slavery"), ("华盛顿自传", "Up from Slavery"),
        ("林肯", "Abraham Lincoln"), ("世界简史", "Short History of the World"),
    ]
    for kw, bq in book_map:
        if kw in low:
            ch = _parse_cn_or_digit_int(low, 1)
            return {"user_transcript": msg, "action": "play_book", "params": {"query": bq, "chapter": ch}, "reply_zh": f"好的，正在为你调出《{bq}》第 {ch} 章。", "reply_en": f"Loading {bq}, Chapter {ch}."}
    if any(k in low for k in ["大学", "申请大学", "招生", "college", "admission"]):
        return {"user_transcript": msg, "action": "play_talks", "params": {"source": "college_bound"}, "reply_zh": "好的，正在为你播放美国大学申请攻略电台。", "reply_en": "Playing the US college admissions podcast."}
    if any(k in low for k in ["育儿", "孩子", "教育", "家长", "parenting", "education"]):
        return {"user_transcript": msg, "action": "play_talks", "params": {"source": "voa_edu"}, "reply_zh": "好的，正在为你播放美国学校与教育慢速英语频道。", "reply_en": "Playing the American education audio channel."}
    if any(k in low for k in ["传记", "名人", "人物", "biography", "great lives"]):
        return {"user_transcript": msg, "action": "play_talks", "params": {"source": "great_lives"}, "reply_zh": "好的，正在为你播放 BBC 世界伟大人物传记电台。", "reply_en": "Playing BBC Great Lives biography radio."}
    if any(k in low for k in ["美国历史", "american history"]):
        return {"user_transcript": msg, "action": "play_talks", "params": {"source": "us_history"}, "reply_zh": "好的，正在为你播放美国历史故事电台。", "reply_en": "Playing American History Tellers."}
    if any(k in low for k in ["历史", "世界简史", "history"]):
        return {"user_transcript": msg, "action": "play_talks", "params": {"source": "rest_history"}, "reply_zh": "好的，正在为你播放英文历史电台。", "reply_en": "Playing the English history podcast."}
    if any(k in low for k in ["生活指南", "生活百科", "life kit"]):
        return {"user_transcript": msg, "action": "play_talks", "params": {"source": "life_kit"}, "reply_zh": "好的，正在为你播放 NPR 美国生活实用百科电台。", "reply_en": "Playing NPR Life Kit."}
    if any(k in low for k in ["ted", "演讲"]):
        return {"user_transcript": msg, "action": "play_talks", "params": {"source": "ted"}, "reply_zh": "好的，正在为你播放最新 TED Talks Daily 演讲。", "reply_en": "Playing TED Talks Daily."}
    if any(k in low for k in ["新闻", "中国", "特朗普", "美国", "国际", "news", "china", "trump"]):
        cat = "china" if any(k in low for k in ["中国", "china"]) else ("us" if any(k in low for k in ["美国", "特朗普", "国会", "trump", "us"]) else ("world" if any(k in low for k in ["国际", "冲突", "world"]) else "all"))
        return {"user_transcript": msg, "action": "play_news", "params": {"category": cat}, "reply_zh": "好的，马上为你播报最新英文时事新闻。", "reply_en": "Playing the latest English news briefing now."}
    if any(k in low for k in ["单词簿", "单词本", "复习", "vocab"]):
        return {"user_transcript": msg, "action": "open_vocab", "params": {}, "reply_zh": "好的，已为你打开单词簿。", "reply_en": "Opening your Vocabulary Notebook."}
    if any(k in low for k in ["请假", "老师", "家长会", "客服", "银行", "电话", "自动语音", "看病", "医生", "修车", "购物", "商场", "付款", "餐厅", "饭店", "点菜", "机场", "口语", "翻译"]):
        if any(k in low for k in ["请假", "老师", "家长会"]):
            sc = "school_parent"
        elif any(k in low for k in ["客服", "银行", "电话", "自动语音"]):
            sc = "phone_ivr"
        elif any(k in low for k in ["看病", "医生"]):
            sc = "doctor"
        elif "修车" in low:
            sc = "car_repair"
        elif any(k in low for k in ["购物", "商场", "付款"]):
            sc = "shopping"
        elif any(k in low for k in ["餐厅", "饭店", "点菜"]):
            sc = "restaurant"
        elif "机场" in low:
            sc = "airport"
        elif "翻译" in low:
            sc = "translator"
        else:
            sc = "smalltalk"
        return {"user_transcript": msg, "action": "open_coach", "params": {"scenario_id": sc}, "reply_zh": "好的，已为你切换到对应口语练习场景。", "reply_en": "Switching to your English speaking practice scenario."}
    return {"user_transcript": msg, "action": "chat_reply", "params": {}, "reply_zh": "请先在右上角「设置」中填入免费 Google AI Studio API Key，我就能听懂你的任意自然对话啦！你也可以直接说「播中国新闻」「播圣经」「听基督山伯爵」「暂停」。", "reply_en": "Please add your free Google AI Studio API key in Settings for full AI conversations."}


@app.post("/api/ai/command")
async def ai_command(
    req: CommandRequest,
    request: Request,
    x_gemini_key: str | None = Header(default=None),
) -> dict[str, Any]:
    _enforce_same_origin_for_server_key(request, x_gemini_key)
    _check_rate_limit(request, "ai_cmd", max_calls=25, window_sec=60)
    if req.audio_base64 and len(req.audio_base64) > 3_500_000:
        raise HTTPException(status_code=413, detail="语音文件过大，请简短一点再试")
    effective_key = _resolve_gemini_key(x_gemini_key)
    # If no Gemini API key, use fast built-in intent matcher for text commands
    if len(effective_key) < 10:
        if req.audio_base64:
            raise HTTPException(status_code=401, detail="语音对话需要先在右上角「设置」或 Vercel 环境变量中配置免费的 Google API Key")
        return _local_fallback_command(req.message)

    sys_prompt = (
        "You are the smart voice/text controller and English tutor for 'My English Radio', a personal English radio app.\n"
        "The user speaks/writes in Chinese or English to choose programs, start/stop/control playback, look up words, or ask questions.\n"
        f"Current player status: playing={req.is_playing}, title='{req.current_title}'.\n"
        + (f"Current track excerpt: {req.current_text[:1200]}\n" if req.current_text else "")
        + "\nChoose the best action from this exact list:\n"
        '- "play_news": params {"category": "all"|"us"|"world"|"china"|"podcasts"}\n'
        '- "play_bible": params {"book": 3-letter USFM code like "GEN","EXO","PSA","PRO","MAT","MRK","LUK","JHN","ACT","ROM","1CO","1SA","DAN","REV" or "" for current/last book, "chapter": integer or 0 for current/last chapter, "bedtime_story": boolean}\n'
        '- "play_book": params {"query": English book title or author e.g. "Great Gatsby", "Sun Also Rises", "Count of Monte Cristo", "Uncle Tom\'s Cabin", "Call of the Wild", "Babbitt", "Age of Innocence", "Adventures of Huckleberry Finn", "Adventures of Sherlock Holmes", "Autobiography of Benjamin Franklin", "Short History of the World", "chapter": integer starting at 1 (default 1)}\n'
        '- "play_talks": params {"source": "college_bound"|"college_process"|"voa_edu"|"parenting"|"great_lives"|"voa_bio"|"us_history"|"rest_history"|"history"|"life_kit"|"npr_upfirst"|"ted"|"bbc6min"|"voa_stories"}\n'
        '- "start_bedtime": params {"minutes": integer e.g. 15, 30, 45, 60}\n'
        '- "volume_up": params {"step": 0.2} (when user says louder / 音量大点 / 大声点)\n'
        '- "volume_down": params {"step": 0.2} (when user says quieter / 音量小点 / 小声点 / 调低声音)\n'
        '- "set_volume": params {"level": number between 0.0 and 1.0} (e.g. 0.3 for 30%, 0.0 for mute)\n'
        '- "pause": params {}\n'
        '- "resume": params {}\n'
        '- "stop": params {}\n'
        '- "next": params {}\n'
        '- "prev": params {}\n'
        '- "set_speed": params {"speed": number between 0.75 and 1.25}\n'
        '- "set_timer": params {"minutes": integer e.g. 5, 10, 15, 30, 60 or 0 to cancel or -1 after track}\n'
        '- "open_coach": params {"scenario_id": "school_parent"|"phone_ivr"|"shopping"|"restaurant"|"doctor"|"car_repair"|"airport"|"smalltalk"|"news_chat"|"bible_life"|"translator"}\n'
        '- "open_vocab": params {} (when user asks to open or review their vocabulary notebook)\n'
        '- "define_word": params {"word": single English word/phrase the user asked to define}\n'
        '- "chat_reply": params {} (when user asks a question, wants translation, or chats about the current news/story)\n\n'
        "Return strict JSON only:\n"
        '{"user_transcript": "...", "action": "...", "params": {...}, "reply_en": "short natural English reply (1-2 sentences)", "reply_zh": "简短友好中文回复(1-2句)"}'
    )

    user_parts: list[dict[str, Any]] = []
    if req.audio_base64:
        mime = (req.audio_mime or "audio/webm").split(";")[0].strip()
        user_parts.append({"inlineData": {"mimeType": mime, "data": req.audio_base64}})
        user_parts.append({"text": req.message or "Transcribe what I said in user_transcript and return the action JSON."})
    else:
        user_parts.append({"text": req.message.strip()})

    raw = await _call_gemini(
        effective_key,
        [{"role": "user", "parts": user_parts}],
        system_instruction=sys_prompt,
        json_mode=True,
    )
    try:
        parsed = json.loads(raw)
    except Exception:
        parsed = {
            "user_transcript": req.message or "(语音指令)",
            "action": "chat_reply",
            "params": {},
            "reply_en": raw[:300],
            "reply_zh": "",
        }

    # For pure chat_reply, synthesize natural American English audio so user hears the answer immediately
    audio_url = None
    if parsed.get("action") == "chat_reply" and parsed.get("reply_en"):
        try:
            mp3_bytes = await _generate_tts_bytes(parsed["reply_en"], req.voice, "-5%")
            audio_url = "data:audio/mpeg;base64," + base64.b64encode(mp3_bytes).decode("ascii")
        except Exception:
            audio_url = None

    return {
        "user_transcript": parsed.get("user_transcript") or req.message or "(语音指令)",
        "action": parsed.get("action", "chat_reply"),
        "params": parsed.get("params") or {},
        "reply_en": parsed.get("reply_en", ""),
        "reply_zh": parsed.get("reply_zh", ""),
        "audio_url": audio_url,
    }


@app.post("/api/ai/chat")
async def ai_chat(
    req: ChatRequest,
    request: Request,
    x_gemini_key: str | None = Header(default=None),
) -> dict[str, Any]:
    _enforce_same_origin_for_server_key(request, x_gemini_key)
    _check_rate_limit(request, "ai_chat", max_calls=20, window_sec=60)
    if req.audio_base64 and len(req.audio_base64) > 3_500_000:
        raise HTTPException(status_code=413, detail="语音文件过大，请简短一点再试")
    scenario = next((s for s in DAILY_SCENARIOS if s["id"] == req.scenario_id), DAILY_SCENARIOS[0])

    sys_prompt = (
        f"{scenario['system']}\n"
        "You are helping a Chinese speaker living in the US improve everyday American English listening and speaking.\n"
        "The user may speak or write in English, Chinese, or a mix of both.\n"
        "Always respond strictly in JSON with these 4 string keys:\n"
        '- "user_transcript": exact transcription of what the user said (or the user text message)\n'
        '- "reply_en": your natural, warm American English reply (2-4 concise spoken sentences, easy to listen to)\n'
        '- "reply_zh": natural Chinese translation of reply_en\n'
        '- "coaching": short friendly tip in Chinese (1-2 sentences: gently polish any English grammar/phrasing mistake, or teach 1 useful American phrase from this turn)\n'
    )
    if req.context_text:
        sys_prompt += f"\nCurrent listening material context the user is asking about:\n{req.context_text[:2500]}"

    contents: list[dict[str, Any]] = []
    for turn in req.history[-8:]:
        role = "user" if turn.get("role") == "user" else "model"
        txt = turn.get("text", "").strip()
        if txt:
            contents.append({"role": role, "parts": [{"text": txt}]})

    user_parts: list[dict[str, Any]] = []
    if req.audio_base64:
        mime = req.audio_mime or "audio/webm"
        # Strip codec suffix like "audio/webm;codecs=opus" -> "audio/webm"
        mime = mime.split(";")[0].strip()
        user_parts.append({"inlineData": {"mimeType": mime, "data": req.audio_base64}})
        user_parts.append(
            {
                "text": req.message
                or "Listen carefully to my voice message (may be English or Chinese), transcribe it in user_transcript, and reply in JSON."
            }
        )
    else:
        if not req.message.strip():
            raise HTTPException(status_code=400, detail="Message or audio is required")
        user_parts.append({"text": req.message.strip()})

    contents.append({"role": "user", "parts": user_parts})

    raw = await _call_gemini(x_gemini_key or "", contents, system_instruction=sys_prompt, json_mode=True)
    try:
        parsed = json.loads(raw)
    except Exception:
        parsed = {
            "user_transcript": req.message or "(语音消息)",
            "reply_en": raw,
            "reply_zh": "",
            "coaching": "",
        }

    reply_en = parsed.get("reply_en", "").strip()
    audio_url = None
    if reply_en:
        try:
            mp3_bytes = await _generate_tts_bytes(reply_en, req.voice, "-5%")
            audio_url = "data:audio/mpeg;base64," + base64.b64encode(mp3_bytes).decode("ascii")
        except Exception:
            audio_url = None

    return {
        "user_transcript": parsed.get("user_transcript") or req.message or "(语音消息)",
        "reply_en": reply_en,
        "reply_zh": parsed.get("reply_zh", ""),
        "coaching": parsed.get("coaching", ""),
        "audio_url": audio_url,
    }


class RewriteRequest(BaseModel):
    title: str
    text: str
    mode: str = "bedtime_story"  # bedtime_story | easy_news
    voice: str = "en-US-EmmaNeural"


@app.post("/api/ai/rewrite")
async def ai_rewrite(
    req: RewriteRequest,
    request: Request,
    x_gemini_key: str | None = Header(default=None),
) -> dict[str, Any]:
    _enforce_same_origin_for_server_key(request, x_gemini_key)
    _check_rate_limit(request, "ai_rewrite", max_calls=12, window_sec=60)
    if req.mode == "bedtime_story":
        instruction = (
            "Retell the following Bible passage or story as a calm, warm, easy-to-follow modern American English bedtime story "
            "(about 250-380 words, clear B1/B2 vocabulary, gentle narrative flow suitable for falling asleep). "
            'Return strict JSON: {"story_en": "...", "summary_zh": "100字以内中文导读", "key_words": [{"en": "...", "zh": "..."}]}'
        )
    else:
        instruction = (
            "Rewrite the following news item into a clear, engaging 1-minute spoken American English radio briefing "
            "(about 150-220 words, natural everyday phrasing for an English learner living in the US). "
            'Return strict JSON: {"story_en": "...", "summary_zh": "80字以内中文要点总结", "key_words": [{"en": "...", "zh": "..."}]}'
        )

    contents = [{"role": "user", "parts": [{"text": f"Title: {req.title}\n\nContent:\n{req.text[:5000]}"}]}]
    raw = await _call_gemini(x_gemini_key or "", contents, system_instruction=instruction, json_mode=True)
    parsed = json.loads(raw)
    story_en = parsed.get("story_en", "").strip()
    mp3_bytes, segments = await _generate_tts_timed(story_en, req.voice, "-8%")
    return {
        "story_en": story_en,
        "summary_zh": parsed.get("summary_zh", ""),
        "key_words": parsed.get("key_words", []),
        "segments": segments,
        "audio_url": "data:audio/mpeg;base64," + base64.b64encode(mp3_bytes).decode("ascii"),
    }


class TranscribeRequest(BaseModel):
    audio_url: str
    title: str = ""


@app.post("/api/ai/transcribe")
async def ai_transcribe_audio(
    req: TranscribeRequest,
    request: Request,
    x_gemini_key: str | None = Header(default=None),
) -> dict[str, Any]:
    """Generate timestamped English subtitles for free podcast / news MP3 streams using Gemini."""
    _enforce_same_origin_for_server_key(request, x_gemini_key)
    _check_rate_limit(request, "ai_transcribe", max_calls=8, window_sec=60)
    if not _is_allowed_audio_url(req.audio_url):
        raise HTTPException(status_code=403, detail="该音频地址不在允许列表内")
    effective_key = _resolve_gemini_key(x_gemini_key)
    if len(effective_key) < 10:
        raise HTTPException(status_code=401, detail="生成原声播客字幕需要先配置免费的 Google API Key")

    cache_key = f"transcribe:{hashlib.md5(req.audio_url.encode()).hexdigest()[:16]}"
    cached = cache_get(cache_key)
    if cached:
        return cached

    # Stream up to 7.5 MB of MP3 so 5-10 min podcasts (NPR/BBC 6 Min/VOA) transcribe fast & reliably
    max_bytes = 7_500_000
    chunks: list[bytes] = []
    total = 0
    truncated = False
    mime = "audio/mpeg"
    try:
        async with _make_async_client(timeout=25.0) as client:
            async with client.stream("GET", req.audio_url) as resp:
                resp.raise_for_status()
                ct = (resp.headers.get("content-type") or "").split(";")[0].strip()
                if ct.startswith("audio/"):
                    mime = ct
                async for chunk in resp.aiter_bytes(chunk_size=65536):
                    chunks.append(chunk)
                    total += len(chunk)
                    if total >= max_bytes:
                        truncated = True
                        break
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"拉取原声 MP3 失败：{exc}")

    audio_bytes = b"".join(chunks)
    if len(audio_bytes) < 1000:
        raise HTTPException(status_code=502, detail="音频文件为空或不可访问")

    b64 = base64.b64encode(audio_bytes).decode("ascii")
    prompt = (
        "Transcribe this English audio accurately into timestamped English subtitle segments.\n"
        "Break into natural readable sentences or short paragraphs (about every 8-20 seconds).\n"
        'Return strict JSON only: {"segments": [{"start": 0, "text": "..."}, {"start": 12, "text": "..."}]}\n'
        "where 'start' is the approximate start time in integer seconds."
    )
    raw = await _call_gemini(
        effective_key,
        [
            {
                "role": "user",
                "parts": [
                    {"inlineData": {"mimeType": mime, "data": b64}},
                    {"text": prompt},
                ],
            }
        ],
        json_mode=True,
    )
    try:
        parsed = json.loads(raw)
        segments = parsed.get("segments") or []
    except Exception:
        segments = [{"start": 0, "text": raw}]

    clean_segments: list[dict[str, Any]] = []
    for seg in segments:
        if isinstance(seg, dict) and seg.get("text"):
            try:
                st = int(float(seg.get("start", 0)))
            except Exception:
                st = 0
            clean_segments.append({"start": max(0, st), "text": str(seg["text"]).strip()})

    full_text = " ".join(s["text"] for s in clean_segments)
    payload = {
        "title": req.title,
        "truncated": truncated,
        "segments": clean_segments,
        "text": full_text,
    }
    if clean_segments:
        cache_set(cache_key, payload, ttl=3600)
    return payload


class AlignRequest(BaseModel):
    audio_url: str
    blocks: list[str]


@app.post("/api/ai/align")
async def ai_align_audio_blocks(
    req: AlignRequest,
    request: Request,
    x_gemini_key: str | None = Header(default=None),
) -> dict[str, Any]:
    """Align an existing text block list (e.g. official Bible verses) to exact start timestamps in a human MP3."""
    _enforce_same_origin_for_server_key(request, x_gemini_key)
    _check_rate_limit(request, "ai_align", max_calls=10, window_sec=60)
    if not _is_allowed_audio_url(req.audio_url):
        raise HTTPException(status_code=403, detail="该音频地址不在允许列表内")
    effective_key = _resolve_gemini_key(x_gemini_key)
    if len(effective_key) < 10:
        raise HTTPException(status_code=401, detail="需要配置免费的 Google API Key")
    if not req.blocks or len(req.blocks) > 120:
        raise HTTPException(status_code=400, detail="文本段数超出对齐范围")

    blocks_hash = hashlib.sha256("\n".join(req.blocks).encode("utf-8")).hexdigest()[:16]
    cache_key = f"align_v2:{hashlib.sha256((req.audio_url + '|' + blocks_hash).encode()).hexdigest()[:20]}"
    cached = cache_get(cache_key)
    if cached:
        return cached

    max_bytes = 12_000_000
    chunks: list[bytes] = []
    total = 0
    truncated = False
    mime = "audio/mpeg"
    try:
        async with _make_async_client(timeout=25.0) as client:
            async with client.stream("GET", req.audio_url) as resp:
                resp.raise_for_status()
                ct = (resp.headers.get("content-type") or "").split(";")[0].strip()
                if ct.startswith("audio/"):
                    mime = ct
                async for chunk in resp.aiter_bytes(chunk_size=65536):
                    chunks.append(chunk)
                    total += len(chunk)
                    if total >= max_bytes:
                        truncated = True
                        break
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"拉取音频失败：{exc}")

    # Never return broken partial alignment for truncated audio; let client keep smooth full-track sync
    if truncated:
        return {"aligned": False, "reason": "audio_too_large_for_alignment", "segments": []}

    audio_bytes = b"".join(chunks)
    if len(audio_bytes) < 1000:
        raise HTTPException(status_code=502, detail="音频文件为空")

    numbered = "\n".join(f"[{i}] {b[:140]}" for i, b in enumerate(req.blocks))
    prompt = (
        f"Listen to this English audio recording and find the EXACT start time in seconds (number with 1 decimal place) "
        f"when the narrator BEGINS speaking each of the {len(req.blocks)} numbered text blocks below.\n"
        "Important: Do NOT guess early; mark the exact second the narrator starts speaking that block (after any pause from the previous block).\n"
        f"Return strict JSON only: {{\"starts\": [s0, s1, ..., s{len(req.blocks)-1}]}} with exactly {len(req.blocks)} non-decreasing numbers.\n\n"
        f"Blocks:\n{numbered}"
    )

    b64 = base64.b64encode(audio_bytes).decode("ascii")
    raw = await _call_gemini(
        effective_key,
        [
            {
                "role": "user",
                "parts": [
                    {"inlineData": {"mimeType": mime, "data": b64}},
                    {"text": prompt},
                ],
            }
        ],
        json_mode=True,
    )

    try:
        parsed = json.loads(raw)
        starts = parsed.get("starts") or []
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"对齐结果解析失败：{exc}")

    if not isinstance(starts, list) or len(starts) != len(req.blocks):
        raise HTTPException(status_code=502, detail=f"对齐段数不匹配：预期 {len(req.blocks)}，实际 {len(starts) if isinstance(starts, list) else 0}")

    # Clean and ensure strictly non-decreasing timestamps + sanity check against stalled/flat tails
    clean_starts: list[float] = []
    prev = 0.0
    stalled = 0
    for idx_val, val in enumerate(starts):
        try:
            t = max(prev, round(float(val), 2))
        except Exception:
            t = prev
        if idx_val > 0 and t <= prev + 0.05:
            stalled += 1
        clean_starts.append(t)
        prev = t

    # Reject hallucinated/flattened alignments where too many verses collapsed to the same timestamp
    if len(clean_starts) >= 4 and (stalled > len(clean_starts) * 0.25 or clean_starts[-1] < 10.0):
        return {"aligned": False, "reason": "timestamps_stalled", "segments": []}

    segments: list[dict[str, Any]] = []
    for i, text in enumerate(req.blocks):
        st = clean_starts[i]
        en = clean_starts[i + 1] if i + 1 < len(clean_starts) else round(st + 12.0, 2)
        segments.append({"start": st, "end": en, "text": text})

    payload = {"aligned": True, "count": len(segments), "max_start": clean_starts[-1], "segments": segments}
    cache_set(cache_key, payload, ttl=7200)
    return payload


KNOWN_GUTENBERG_IDS: dict[str, tuple[int, str]] = {
    "great gatsby": (64317, "The Great Gatsby"),
    "sun also rises": (67138, "The Sun Also Rises"),
    "monte cristo": (1184, "The Count of Monte Cristo"),
    "uncle tom": (203, "Uncle Tom's Cabin"),
    "call of the wild": (215, "The Call of the Wild"),
    "babbitt": (1156, "Babbitt"),
    "age of innocence": (541, "The Age of Innocence"),
    "huckleberry finn": (76, "Adventures of Huckleberry Finn"),
    "little women": (514, "Little Women"),
    "tom sawyer": (74, "The Adventures of Tom Sawyer"),
    "sherlock holmes": (1661, "The Adventures of Sherlock Holmes"),
    "pride and prejudice": (1342, "Pride and Prejudice"),
    "treasure island": (120, "Treasure Island"),
    "around the world in eighty days": (103, "Around the World in Eighty Days"),
    "robinson crusoe": (521, "Robinson Crusoe"),
    "benjamin franklin": (20203, "The Autobiography of Benjamin Franklin"),
    "short history of the world": (35461, "A Short History of the World"),
    "frederick douglass": (23, "Narrative of the Life of Frederick Douglass"),
    "story of my life": (2397, "The Story of My Life"),
    "up from slavery": (2376, "Up from Slavery"),
    "art of war": (132, "The Art of War"),
    "abraham lincoln": (6812, "The Life of Abraham Lincoln"),
}


def _split_gutenberg_chapters(raw_txt: str) -> list[str]:
    """Split a Project Gutenberg book into REAL chapters, skipping Table of Contents & front matter."""
    word_nums = (
        r"(?:ONE|TWO|THREE|FOUR|FIVE|SIX|SEVEN|EIGHT|NINE|TEN|ELEVEN|TWELVE|THIRTEEN|FOURTEEN|"
        r"FIFTEEN|SIXTEEN|SEVENTEEN|EIGHTEEN|NINETEEN|TWENTY|THIRTY|FORTY|FIFTY|SIXTY|SEVENTY|EIGHTY|NINETY)"
        r"(?:-[A-Z]+)?"
    )
    # Try explicit CHAPTER / BOOK / PART / ADVENTURE headers (numeric, Roman, OR spelled-out words like CHAPTER ONE!)
    parts = re.split(
        rf"\n(?=\s*(?:CHAPTER|Chapter|BOOK|PART|ADVENTURE|Adventure)\s+(?:[IVXLCDM0-9]+|{word_nums})(?:[\.\s:\-—]|$))",
        raw_txt,
        flags=re.IGNORECASE,
    )
    real_chapters = [p.strip() for p in parts if len(p.strip()) >= 1200]
    # Drop leading front-matter/title-page/TOC block if chapter 2 starts with CHAPTER/BOOK/PART
    if (
        len(real_chapters) >= 2
        and not re.match(r"^(?:chapter|book|part)\b", real_chapters[0].strip(), re.I)
        and re.match(r"^(?:chapter|book|part)\b", real_chapters[1].strip(), re.I)
    ):
        real_chapters = real_chapters[1:]

    # Second strategy: standalone Roman numeral chapter headings (e.g., The Great Gatsby uses I, II, III ... IX)
    if len(real_chapters) < 3:
        roman_parts = re.split(r"\n{2,}(?=\s*[IVXLCDM]{1,6}\.?\s*\n{2,})", raw_txt)
        cand = [p.strip() for p in roman_parts if len(p.strip()) >= 1200]
        if cand and not re.match(r"^[IVXLCDM]{1,6}\.?\s*$", cand[0].splitlines()[0].strip()):
            cand = cand[1:]
        if len(cand) >= 3:
            real_chapters = cand

    # Fallback: clean paragraph chunks (~6000 chars per chapter)
    if len(real_chapters) < 2:
        paras = [p.strip() for p in re.split(r"\n\s*\n", raw_txt) if p.strip()]
        real_chapters = []
        buf = ""
        for p in paras:
            if len(buf) + len(p) > 6000 and buf:
                real_chapters.append(buf.strip())
                buf = p
            else:
                buf = (buf + "\n\n" + p).strip()
        if buf:
            real_chapters.append(buf.strip())

    # Normalize single line wraps inside paragraphs into flowing readable sentences
    cleaned: list[str] = []
    for ch in real_chapters[:200]:
        paras = [re.sub(r"\s+", " ", para).strip() for para in re.split(r"\n\s*\n", ch) if para.strip()]
        cleaned.append("\n\n".join(paras))
    return cleaned


async def _load_gutenberg_book_cached(title: str) -> dict[str, Any] | None:
    clean_title = re.sub(r"\s*\(.*?\)\s*", " ", title).strip()
    clean_title = re.sub(r"\s*[-—].*$", "", clean_title).strip()
    cache_key = f"gutenberg_book_v3:{clean_title.lower()}"
    cached = cache_get(cache_key)
    if cached:
        return cached

    try:
        txt_url = None
        book_title = clean_title
        low_title = clean_title.lower()
        for kw, (gid, gtitle) in KNOWN_GUTENBERG_IDS.items():
            if kw in low_title:
                txt_url = f"https://www.gutenberg.org/cache/epub/{gid}/pg{gid}.txt"
                book_title = gtitle
                break

        if not txt_url:
            search_data = await fetch_json(
                "https://gutendex.com/books/",
                timeout=12.0,
                params={"search": clean_title, "languages": "en"},
            )
            results = search_data.get("results") or []
            if not results:
                return None
            book = results[0]
            book_title = book.get("title", clean_title)
            formats = book.get("formats") or {}
            txt_url = (
                formats.get("text/plain; charset=utf-8")
                or formats.get("text/plain; charset=us-ascii")
                or formats.get("text/plain")
            )

        if not txt_url:
            return None

        raw_txt = await fetch_text(txt_url, timeout=18.0)
        start_m = re.search(r"\*\*\*\s*START OF (?:THE|THIS) PROJECT GUTENBERG.*?\*\*\*", raw_txt, re.I)
        if start_m:
            raw_txt = raw_txt[start_m.end():]
        end_m = re.search(r"\*\*\*\s*END OF (?:THE|THIS) PROJECT GUTENBERG", raw_txt, re.I)
        if end_m:
            raw_txt = raw_txt[:end_m.start()]
        raw_txt = raw_txt.replace("\r\n", "\n").strip()

        parts = _split_gutenberg_chapters(raw_txt)
        data = {"book_title": book_title, "chapters": parts}
        cache_set(cache_key, data, ttl=7200)
        return data
    except Exception:
        return None


@app.get("/api/books/toc")
async def get_gutenberg_book_toc(title: str = Query(..., min_length=2)) -> dict[str, Any]:
    """Return full Table of Contents for a book so the user can pick any chapter to start reading."""
    data = await _load_gutenberg_book_cached(title)
    if not data or not data.get("chapters"):
        return {"found": False, "book_title": title, "total_chapters": 0, "chapters": []}

    toc: list[dict[str, Any]] = []
    for idx, ch in enumerate(data["chapters"], start=1):
        lines = [ln.strip() for ln in ch.splitlines() if ln.strip()]
        head = lines[0][:70] if lines else f"Chapter {idx}"
        preview = lines[1][:100] if len(lines) > 1 else (ch[:100])
        toc.append(
            {
                "index": idx,
                "title": head,
                "preview": preview,
                "char_count": len(ch),
            }
        )
    return {
        "found": True,
        "book_title": data["book_title"],
        "total_chapters": len(toc),
        "chapters": toc,
    }


@app.get("/api/books/text")
async def get_gutenberg_book_text(
    title: str = Query(..., min_length=2),
    chapter: int = Query(1, ge=1, le=200),
) -> dict[str, Any]:
    """Fetch complete untruncated public-domain English chapter text from Project Gutenberg."""
    data = await _load_gutenberg_book_cached(title)
    if not data or not data.get("chapters"):
        return {"found": False, "text": "", "total_chapters": 0}

    ch_list = data["chapters"]
    idx = min(max(0, chapter - 1), len(ch_list) - 1)
    ch_text = ch_list[idx][:80000]
    first_line = ch_text.splitlines()[0][:80] if ch_text else f"Chapter {idx + 1}"
    return {
        "found": True,
        "book_title": data.get("book_title", title),
        "chapter": idx + 1,
        "chapter_title": first_line,
        "total_chapters": len(ch_list),
        "text": ch_text,
    }


# ---------------------------------------------------------------------------
# Static Frontend & PWA Routes
# ---------------------------------------------------------------------------

@app.get("/")
async def index() -> FileResponse:
    return FileResponse(STATIC_DIR / "index.html")


@app.get("/manifest.json")
async def manifest() -> FileResponse:
    return FileResponse(STATIC_DIR / "manifest.json", media_type="application/manifest+json")


@app.get("/sw.js")
async def service_worker() -> FileResponse:
    return FileResponse(
        STATIC_DIR / "sw.js",
        media_type="application/javascript",
        headers={"Cache-Control": "no-cache"},
    )


app.mount("/static", StaticFiles(directory=STATIC_DIR), name="static")
