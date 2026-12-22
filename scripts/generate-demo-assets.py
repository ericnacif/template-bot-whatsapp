#!/usr/bin/env python3
"""Generates the GIF, MP4 and still of the fictional guesthouse demo.

The conversation is not written here: the script runs the real terminal simulator with the
guesthouse flow and draws exactly what the bot answered, so the visuals never drift from the
flow. Dates are picked relative to today, so the booking always passes `future_date_br`.

Needs Node.js 26, Pillow (`pip install -r scripts/requirements-demo.txt`), ffmpeg and the
DejaVu Sans and Noto Color Emoji fonts (`fonts-dejavu-core` and `fonts-noto-color-emoji` on
Debian/Ubuntu). Font paths can be overridden with DEMO_FONT, DEMO_FONT_BOLD and DEMO_EMOJI_FONT.

Usage: python3 scripts/generate-demo-assets.py
"""

from datetime import date, timedelta
import os
from pathlib import Path
import re
import subprocess
import tempfile
import textwrap

from PIL import Image, ImageDraw, ImageFont


ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / "docs"
WIDTH, HEIGHT = 900, 1100
LINE_HEIGHT = 32
TEXT_SIZE = 21

FONT = os.environ.get("DEMO_FONT", "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf")
BOLD = os.environ.get("DEMO_FONT_BOLD", "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf")
EMOJI = os.environ.get("DEMO_EMOJI_FONT", "/usr/share/fonts/truetype/noto/NotoColorEmoji.ttf")

EMOJI_PATTERN = re.compile("[\u2600-\u27bf\U0001f000-\U0001faff]\ufe0f?")


def font(size, bold=False):
    return ImageFont.truetype(BOLD if bold else FONT, size)


def run_simulator(inputs):
    """Runs the guesthouse flow in the simulator and returns the bot's replies, in order."""
    result = subprocess.run(
        ["node", "scripts/simulate.ts", "--flow=examples/pousada/flow.json"],
        cwd=ROOT,
        input="\n".join([*inputs, "/sair"]) + "\n",
        capture_output=True,
        text=True,
        check=True,
        env={**os.environ, "ANTHROPIC_API_KEY": "", "LOG_LEVEL": "error"},
    )
    replies = []
    for block in result.stdout.split("🤖 bot >\n")[1:]:
        lines = []
        for line in block.split("\n"):
            # The simulator's own notes and prompt are not part of the conversation.
            if line.startswith("   (") or line.startswith("você >") or line.startswith("👋 Simulador"):
                break
            lines.append(line)
        replies.append("\n".join(lines).strip())
    if len(replies) != len(inputs):
        raise SystemExit(f"Expected {len(inputs)} replies from the simulator, got {len(replies)}.")
    return replies


class Painter:
    """Draws WhatsApp-style text: *bold*, _italic_ (in grey) and colour emoji."""

    def __init__(self):
        self.regular = font(TEXT_SIZE)
        self.bold = font(TEXT_SIZE, bold=True)
        self.emoji_font = ImageFont.truetype(EMOJI, 109)
        self.emoji_cache = {}

    def emoji(self, char):
        if char not in self.emoji_cache:
            canvas = Image.new("RGBA", (136, 128), (0, 0, 0, 0))
            ImageDraw.Draw(canvas).text((0, 0), char, font=self.emoji_font, embedded_color=True)
            box = canvas.getbbox() or (0, 0, 1, 1)
            self.emoji_cache[char] = canvas.crop(box).resize((TEXT_SIZE + 3, TEXT_SIZE + 3))
        return self.emoji_cache[char]

    def runs(self, line):
        """Splits a line into (text, style) runs; style is regular, bold, italic or emoji."""
        runs = []
        for part in re.split(r"(\*[^*]+\*|_[^_]+_)", line):
            if not part:
                continue
            style = "regular"
            if part.startswith("*") and part.endswith("*") and len(part) > 2:
                style, part = "bold", part[1:-1]
            elif part.startswith("_") and part.endswith("_") and len(part) > 2:
                style, part = "italic", part[1:-1]
            position = 0
            for match in EMOJI_PATTERN.finditer(part):
                if match.start() > position:
                    runs.append((part[position : match.start()], style))
                runs.append((match.group(0)[0], "emoji"))
                position = match.end()
            if position < len(part):
                runs.append((part[position:], style))
        return runs

    def width(self, draw, line):
        total = 0
        for text, style in self.runs(line):
            if style == "emoji":
                total += TEXT_SIZE + 7
            else:
                total += draw.textlength(text, font=self.bold if style == "bold" else self.regular)
        return total

    def line(self, image, draw, x, y, line):
        for text, style in self.runs(line):
            if style == "emoji":
                glyph = self.emoji(text)
                image.paste(glyph, (int(x), int(y) + 1), glyph)
                x += TEXT_SIZE + 7
                continue
            face = self.bold if style == "bold" else self.regular
            draw.text((x, y), text, font=face, fill="#667781" if style == "italic" else "#182229")
            x += draw.textlength(text, font=face)


def wrapped_lines(text, width=44):
    lines = []
    for paragraph in text.split("\n"):
        # A paragraph in _italic_ or *bold* keeps its style on every wrapped line.
        mark = paragraph[0] if len(paragraph) > 2 and paragraph[0] in "_*" and paragraph[-1] == paragraph[0] else ""
        inner = paragraph[1:-1] if mark else paragraph
        wrapped = textwrap.wrap(inner, width=width, break_on_hyphens=False) or [""]
        lines.extend(f"{mark}{line}{mark}" if mark and line else line for line in wrapped)
    return lines


def bubble_height(text):
    return LINE_HEIGHT * len(wrapped_lines(text)) + 30


def draw_frame(painter, messages, subtitle):
    image = Image.new("RGB", (WIDTH, HEIGHT), "#efeae2")
    draw = ImageDraw.Draw(image)

    draw.rectangle((0, 0, WIDTH, 112), fill="#075e54")
    draw.ellipse((34, 23, 98, 87), fill="#d8f3dc")
    draw.text((50, 37), "SV", font=font(20, True), fill="#075e54")
    draw.text((122, 24), "Pousada Serra Verde", font=font(28, True), fill="white")
    draw.text((122, 64), subtitle, font=font(18), fill="#d5eee9")

    draw.rounded_rectangle((24, HEIGHT - 82, WIDTH - 24, HEIGHT - 22), 28, fill="white")
    draw.text((54, HEIGHT - 65), "Digite uma mensagem", font=font(21), fill="#7a858a")

    # Newest messages at the bottom, older ones scroll out of view.
    available = HEIGHT - 240
    selected = []
    used = 0
    for sender, text in reversed(messages):
        height = bubble_height(text) + 16
        if selected and used + height > available:
            break
        selected.append((sender, text, height))
        used += height
    selected.reverse()

    y = 136
    for sender, text, total_height in selected:
        is_user = sender == "user"
        lines = wrapped_lines(text)
        widest = max((painter.width(draw, line) for line in lines), default=0)
        bubble_width = min(760, max(120, int(widest) + 48))
        x = WIDTH - bubble_width - 34 if is_user else 34
        fill = "#d9fdd3" if is_user else "#ffffff"
        draw.rounded_rectangle((x, y, x + bubble_width, y + total_height - 16), 18, fill=fill)
        text_y = y + 15
        for line in lines:
            painter.line(image, draw, x + 24, text_y, line)
            text_y += LINE_HEIGHT
        y += total_height

    return image


def main():
    checkin = date.today() + timedelta(days=30)
    checkout = checkin + timedelta(days=3)
    steps = [
        ("oi", "Fluxo configurado em JSON", 4),
        ("2", "Coleta estruturada", 4),
        ("Ana Souza", "Validação de datas", 4),
        (checkin.strftime("%d/%m/%Y"), "Saída depois da entrada", 4),
        (checkout.strftime("%d/%m/%Y"), "Dados do atendimento", 3),
        ("2", "Lead salvo", 5),
        ("falar com atendente", "Transferência para uma pessoa", 5),
    ]
    replies = run_simulator([text for text, _, _ in steps])

    painter = Painter()
    conversation = []
    frames = []
    for (text, subtitle, seconds), reply in zip(steps, replies):
        conversation.append(("user", text))
        # The typed message shows for a beat; the answer stays on screen longer.
        frames.append((draw_frame(painter, conversation, subtitle), 1))
        conversation.append(("bot", reply))
        frames.append((draw_frame(painter, conversation, subtitle), seconds - 1))

    closing = ("bot", "*WhatsApp Bot Boilerplate*\n\nFluxos em JSON · Leads · Atendimento humano\nCloud API oficial e WhatsApp Web")
    frames.append((draw_frame(painter, [closing], "Teste com: docker run -it --rm ghcr.io/ericnacif/template-bot-whatsapp demo"), 4))

    OUTPUT.mkdir(exist_ok=True)
    images = [image for image, _ in frames]
    images[0].save(
        OUTPUT / "demo-pousada.gif",
        save_all=True,
        append_images=images[1:],
        duration=[seconds * 1000 for _, seconds in frames],
        loop=0,
    )
    # The still shows the saved lead.
    images[11].save(OUTPUT / "demo-pousada.png")

    with tempfile.TemporaryDirectory() as directory:
        concat = []
        for index, (image, seconds) in enumerate(frames):
            path = Path(directory) / f"frame-{index:02d}.png"
            image.save(path)
            concat += [f"file '{path.as_posix()}'", f"duration {seconds}"]
        concat.append(concat[-2])
        list_file = Path(directory) / "frames.txt"
        list_file.write_text("\n".join(concat), encoding="utf-8")
        subprocess.run(
            [
                "ffmpeg", "-y", "-f", "concat", "-safe", "0", "-i", str(list_file),
                "-vf", "fps=24,format=yuv420p", "-c:v", "libx264", "-movflags", "+faststart",
                str(OUTPUT / "demo-pousada.mp4"),
            ],
            check=True,
            capture_output=True,
        )

    total = sum(seconds for _, seconds in frames)
    print(f"docs/demo-pousada.gif, .mp4 and .png written ({total} s).")


if __name__ == "__main__":
    main()
