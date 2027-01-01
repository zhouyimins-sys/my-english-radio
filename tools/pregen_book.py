"""Windows PC Offline Audio Pack Pre-Generator for My English Radio (P2-1).

Synthesizes full chapters of any of the 20 curated novels/biographies OR modern English Bible books
into a self-contained `.erpack.json` file (MP3 audio + exact millisecond SentenceBoundary subtitles)
that can be imported directly into the web app's `✈️ 离线` tab on PC or iPhone/iPad for ZERO-latency,
100% offline bedtime listening!

Usage examples:
  python tools/pregen_book.py --book "Great Gatsby" --chapters 1-3
  python tools/pregen_book.py --bible LUK --chapters 1-4
  python tools/pregen_book.py   (interactive Chinese menu!)
"""

from __future__ import annotations

import argparse
import asyncio
import base64
import json
import re
import sys
from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(PROJECT_ROOT))

import app as backend
from content_catalog import BIBLE_BOOKS, CURATED_AUDIOBOOKS

OUT_DIR = PROJECT_ROOT / "offline_packs"
OUT_DIR.mkdir(parents=True, exist_ok=True)


def split_pages(text: str, max_chars: int = 1800) -> list[str]:
    clean = (text or "").strip()
    if not clean:
        return []
    sentences = [s.strip() for s in re.split(r"(?<=[.!?])\s+|\n+", clean) if s.strip()]
    pages: list[str] = []
    buf = ""
    for s in sentences:
        if buf and len(buf) + len(s) + 1 > max_chars:
            pages.append(buf.strip())
            buf = s
        else:
            buf = f"{buf} {s}".strip() if buf else s
    if buf:
        pages.append(buf.strip())
    return pages


def parse_chapter_range(spec: str, max_ch: int) -> list[int]:
    spec = (spec or "1").strip()
    if "-" in spec:
        a, b = spec.split("-", 1)
        lo = max(1, int(a))
        hi = min(max_ch, int(b))
        return list(range(lo, hi + 1))
    nums = [int(x.strip()) for x in spec.split(",") if x.strip().isdigit()]
    return [n for n in nums if 1 <= n <= max_ch] or [1]


async def build_book_pack(book_query: str, chapters_spec: str, voice: str) -> Path:
    book_data = await backend._load_gutenberg_book_cached(book_query)
    if not book_data or not book_data.get("chapters"):
        raise RuntimeError(f"未找到电子书正文：{book_query}")

    total_ch = len(book_data["chapters"])
    chosen = parse_chapter_range(chapters_spec, total_ch)
    title = book_data["title"]
    print(f"\n📚 开始预生成《{title}》第 {chosen} 章（共 {total_ch} 章），音色：{voice}")

    tracks = []
    for ch_num in chosen:
        ch_text = book_data["chapters"][ch_num - 1]
        pages = split_pages(ch_text, 1800)
        for p_idx, page_text in enumerate(pages, start=1):
            print(f"  🎙️ 合成第 {ch_num} 章 · 第 {p_idx}/{len(pages)} 页 ({len(page_text)} 字符)...", flush=True)
            mp3_bytes, segments = await backend._generate_tts_timed(page_text, voice, "+0%")
            tracks.append(
                {
                    "title": f"{title} · 第 {ch_num} 章 (第 {p_idx}/{len(pages)} 页)",
                    "text": page_text,
                    "segments": segments,
                    "audio_base64": base64.b64encode(mp3_bytes).decode("ascii"),
                }
            )

    safe_name = re.sub(r"[^A-Za-z0-9_-]+", "_", title).strip("_")
    ch_tag = f"ch{chosen[0]}-{chosen[-1]}" if len(chosen) > 1 else f"ch{chosen[0]}"
    out_path = OUT_DIR / f"{safe_name}_{ch_tag}.erpack.json"
    pack = {
        "id": f"pc_{safe_name}_{ch_tag}",
        "title": f"{title}（第 {chosen[0]}–{chosen[-1]} 章 · 电脑预生成）" if len(chosen) > 1 else f"{title} 第 {chosen[0]} 章",
        "source": f"Windows 电脑预生成 · {voice} · 零延迟离线包",
        "tracks": tracks,
    }
    out_path.write_text(json.dumps(pack, ensure_ascii=False), encoding="utf-8")
    size_mb = out_path.stat().st_size / (1024 * 1024)
    print(f"\n✅ 预生成完成！文件已保存到：\n   {out_path} ({size_mb:.2f} MB)")
    print("👉 打开网页「✈️ 离线」→ 点「📦 导入电脑预生成包」选中此文件，即可在电脑或手机上 100% 离线零延迟播放！")
    return out_path


async def build_bible_pack(book_code: str, chapters_spec: str, translation: str, voice: str) -> Path:
    code = book_code.upper().strip()
    meta = next((b for b in BIBLE_BOOKS if b["id"] == code), None)
    if not meta:
        raise RuntimeError(f"未知圣经书卷代码：{code}（如 LUK, GEN, PSA, JHN, MAT）")
    chosen = parse_chapter_range(chapters_spec, meta["chapters"])
    print(f"\n📖 开始预生成圣经《{meta['zh']} ({meta['en']})》第 {chosen} 章 ({translation})，音色：{voice}")

    tracks = []
    for ch_num in chosen:
        ch_data = await backend.get_bible_chapter(translation=translation, book=code, chapter=ch_num)
        pages = split_pages(ch_data["full_text"], 1800)
        for p_idx, page_text in enumerate(pages, start=1):
            print(f"  🎙️ 合成 {meta['zh']} 第 {ch_num} 章 · 第 {p_idx}/{len(pages)} 页...", flush=True)
            mp3_bytes, segments = await backend._generate_tts_timed(page_text, voice, "+0%")
            tracks.append(
                {
                    "title": f"{meta['zh']} {meta['en']} 第 {ch_num} 章 ({p_idx}/{len(pages)})",
                    "text": page_text,
                    "segments": segments,
                    "audio_base64": base64.b64encode(mp3_bytes).decode("ascii"),
                }
            )

    ch_tag = f"ch{chosen[0]}-{chosen[-1]}" if len(chosen) > 1 else f"ch{chosen[0]}"
    out_path = OUT_DIR / f"Bible_{translation}_{code}_{ch_tag}.erpack.json"
    pack = {
        "id": f"pc_bible_{translation}_{code}_{ch_tag}",
        "title": f"📖 {meta['zh']} 第 {chosen[0]}–{chosen[-1]} 章 ({translation})" if len(chosen) > 1 else f"📖 {meta['zh']} 第 {chosen[0]} 章 ({translation})",
        "source": f"Windows 电脑预生成现代圣经 · {voice}",
        "tracks": tracks,
    }
    out_path.write_text(json.dumps(pack, ensure_ascii=False), encoding="utf-8")
    size_mb = out_path.stat().st_size / (1024 * 1024)
    print(f"\n✅ 预生成完成！文件已保存到：\n   {out_path} ({size_mb:.2f} MB)")
    return out_path


def interactive_main() -> None:
    print("============================================================")
    print("  My English Radio · Windows 电脑离线有声书预生成工具 (免费)")
    print("============================================================")
    print("1. 预生成【精选小说 / 人物传记】（20 本书任选）")
    print("2. 预生成【现代英语圣经】章节（如 路加福音 LUK、诗篇 PSA）")
    mode = input("\n请选择 1 或 2（默认 1）：").strip() or "1"
    voice = "en-US-AndrewNeural"

    if mode == "2":
        code = input("请输入圣经书卷英文代码（如 LUK 路加 / GEN 创世 / PSA 诗篇 / JHN 约翰，默认 LUK）：").strip() or "LUK"
        ch = input("请输入章节范围（例如 1-3 或 1，默认 1-2）：").strip() or "1-2"
        asyncio.run(build_bible_pack(code, ch, "BSB", voice))
    else:
        print("\n精选书单：")
        for i, b in enumerate(CURATED_AUDIOBOOKS, start=1):
            print(f"  {i:2d}. {b['zh_title']} ({b['query']})")
        idx_str = input("\n请输入书目编号（1-20，默认 1 了不起的盖茨比）：").strip() or "1"
        idx = max(1, min(len(CURATED_AUDIOBOOKS), int(idx_str))) - 1
        book = CURATED_AUDIOBOOKS[idx]
        ch = input(f"请输入《{book['zh_title']}》要预生成的章节范围（如 1-3 或 2，默认 1-2）：").strip() or "1-2"
        asyncio.run(build_book_pack(book["query"], ch, voice))


def main() -> None:
    parser = argparse.ArgumentParser(description="Pre-generate offline .erpack.json audio packs on Windows PC.")
    parser.add_argument("--book", help="Book title/query, e.g. 'Great Gatsby'")
    parser.add_argument("--bible", help="Bible book code, e.g. LUK, GEN, PSA")
    parser.add_argument("--chapters", default="1-2", help="Chapter range e.g. 1-3 or 2")
    parser.add_argument("--translation", default="BSB", help="Bible translation (BSB / ENGWEBP)")
    parser.add_argument("--voice", default="en-US-AndrewNeural", help="Edge TTS voice ID")
    args = parser.parse_args()

    if args.bible:
        asyncio.run(build_bible_pack(args.bible, args.chapters, args.translation, args.voice))
    elif args.book:
        asyncio.run(build_book_pack(args.book, args.chapters, args.voice))
    else:
        interactive_main()


if __name__ == "__main__":
    main()
