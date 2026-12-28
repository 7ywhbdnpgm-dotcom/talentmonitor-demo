#!/usr/bin/env python3
"""Parse every inline JavaScript block in index.html with Node before deployment."""
from html.parser import HTMLParser
from pathlib import Path
import subprocess
import sys

class InlineScripts(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=False)
        self.blocks = []
        self.current = None
        self.skip = False

    def handle_starttag(self, tag, attrs):
        if tag.lower() != "script":
            return
        attrs = dict(attrs)
        script_type = (attrs.get("type") or "").lower().split(";")[0].strip()
        is_js = script_type in ("", "text/javascript", "application/javascript",
                                "module", "text/ecmascript", "application/ecmascript")
        self.skip = bool(attrs.get("src")) or not is_js
        self.current = [] if not self.skip else None

    def handle_data(self, data):
        if self.current is not None:
            self.current.append(data)

    def handle_endtag(self, tag):
        if tag.lower() == "script":
            if self.current is not None:
                source = "".join(self.current)
                if source.strip():
                    self.blocks.append(source)
            self.current = None
            self.skip = False

html_path = Path("index.html")
if not html_path.exists():
    sys.exit("ERROR: index.html not found")
parser = InlineScripts()
parser.feed(html_path.read_text(encoding="utf-8"))
if not parser.blocks:
    sys.exit("ERROR: no inline JavaScript blocks found")

failed = False
for number, source in enumerate(parser.blocks, 1):
    result = subprocess.run(
        ["node", "--check", "-"],
        input=source, text=True, capture_output=True
    )
    if result.returncode:
        failed = True
        print(f"\nERROR: inline JavaScript block #{number} is invalid")
        print(result.stderr.strip())
if failed:
    sys.exit(1)
print(f"OK: all {len(parser.blocks)} inline JavaScript blocks passed Node syntax validation.")
