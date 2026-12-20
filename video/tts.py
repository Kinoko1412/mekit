import asyncio, re, sys, pathlib, edge_tts
VOICE = sys.argv[1] if len(sys.argv) > 1 else "en-US-AndrewNeural"
rows = [l for l in pathlib.Path("script.md").read_text(encoding="utf-8").splitlines() if re.match(r"\|\s*(\d+[a-z]?|[A-Z])\s*\|", l)]
async def main():
    for l in rows:
        cells = [c.strip() for c in l.strip("|").split("|")]
        n, text = cells[0], cells[3]
        await edge_tts.Communicate(text, VOICE, rate="-4%").save(f"voice/{n}.mp3")
        print(n, len(text.split()), "words")
only = set(sys.argv[2:])
rows = [l for l in rows if not only or l.strip("|").split("|")[0].strip() in only]
asyncio.run(main())
