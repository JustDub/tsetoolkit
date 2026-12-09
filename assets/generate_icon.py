"""Generate a crisp multi-resolution Windows .ico and .png icon for Formetco TSE Toolkit."""

from __future__ import annotations

from pathlib import Path
from PIL import Image, ImageDraw, ImageFont


def generate_icons(out_dir: Path) -> None:
    out_dir.mkdir(parents=True, exist_ok=True)
    size = 512
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    draw = ImageDraw.Draw(img)

    # Rounded dark navy background
    pad = 24
    draw.rounded_rectangle(
        [pad, pad, size - pad, size - pad],
        radius=96,
        fill=(15, 23, 42, 255),
        outline=(37, 99, 235, 255),
        width=14,
    )

    # Top Formetco crimson accent stripe inside the badge
    draw.rounded_rectangle(
        [pad + 22, pad + 22, size - pad - 22, pad + 72],
        radius=24,
        fill=(220, 38, 38, 255),
    )

    # Crisp geometric "FT" emblem drawn with vector rectangles (no system font dependency)
    white = (248, 250, 252, 255)
    blue = (59, 130, 246, 255)

    # Letter F
    draw.rounded_rectangle([108, 162, 152, 392], radius=12, fill=white)
    draw.rounded_rectangle([108, 162, 242, 206], radius=12, fill=white)
    draw.rounded_rectangle([108, 258, 220, 300], radius=12, fill=white)

    # Letter T (in bright engineering blue)
    draw.rounded_rectangle([264, 162, 408, 206], radius=12, fill=blue)
    draw.rounded_rectangle([314, 162, 358, 392], radius=12, fill=blue)

    # LED pixel dots along bottom right
    for i, color in enumerate([(34, 197, 94, 255), (59, 130, 246, 255), (220, 38, 38, 255)]):
        cx = 128 + i * 38
        cy = 434
        draw.ellipse([cx - 10, cy - 10, cx + 10, cy + 10], fill=color)

    png_path = out_dir / "app.png"
    ico_path = out_dir / "app.ico"
    img.save(png_path, format="PNG")
    img.save(
        ico_path,
        format="ICO",
        sizes=[(256, 256), (128, 128), (64, 64), (48, 48), (32, 32), (16, 16)],
    )
    print(f"Generated {png_path} and {ico_path}")


if __name__ == "__main__":
    generate_icons(Path(__file__).resolve().parent)
