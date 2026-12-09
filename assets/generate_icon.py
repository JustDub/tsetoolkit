"""Generate Windows .ico and .png app icons from the official Formetco logo (assets/logo.png)."""

from __future__ import annotations

from pathlib import Path
from PIL import Image, ImageDraw


def generate_icons(out_dir: Path) -> None:
    out_dir.mkdir(parents=True, exist_ok=True)
    logo_path = out_dir / "logo.png"
    if not logo_path.is_file():
        raise FileNotFoundError(f"Missing official logo at {logo_path}")

    logo = Image.open(logo_path).convert("RGBA")
    bbox = logo.getbbox()
    if bbox:
        logo = logo.crop(bbox)

    size = 512
    canvas = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    draw = ImageDraw.Draw(canvas)

    # Dark carbon rounded badge so both the white and crimson halves of the Formetco shield stay crisp on any Windows background
    pad = 16
    draw.rounded_rectangle(
        [pad, pad, size - pad, size - pad],
        radius=104,
        fill=(15, 16, 20, 255),
        outline=(177, 0, 15, 255),
        width=12,
    )

    inner_max = 388
    logo.thumbnail((inner_max, inner_max), Image.Resampling.LANCZOS)
    x = (size - logo.width) // 2
    y = (size - logo.height) // 2
    canvas.alpha_composite(logo, (x, y))

    png_path = out_dir / "app.png"
    ico_path = out_dir / "app.ico"
    canvas.save(png_path, format="PNG")
    # Use classic BMP/DIB format for full Windows Explorer, Taskbar, Alt+Tab, and WinForms compatibility
    canvas.save(
        ico_path,
        format="ICO",
        bitmap_format="bmp",
        sizes=[(256, 256), (128, 128), (64, 64), (48, 48), (32, 32), (24, 24), (16, 16)],
    )
    print(f"Generated {png_path} and {ico_path} from {logo_path.name}")


if __name__ == "__main__":
    generate_icons(Path(__file__).resolve().parent)
