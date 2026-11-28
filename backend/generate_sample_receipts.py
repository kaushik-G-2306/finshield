"""Generate realistic sample payment receipt PNGs for live FinShield demos."""

from pathlib import Path
from PIL import Image, ImageDraw, ImageFont

OUT_DIR = Path(__file__).parent / "sample_data"
OUT_DIR.mkdir(parents=True, exist_ok=True)


def make_receipt(filename: str, suspicious: bool) -> None:
    img = Image.new("RGB", (760, 480), color=(248, 250, 252))
    draw = ImageDraw.Draw(img)

    # Header bar
    header_color = (15, 23, 42) if not suspicious else (30, 41, 59)
    draw.rectangle([0, 0, 760, 78], fill=header_color)
    draw.text((28, 26), "GLOBAL COMMERCIAL WIRE CONFIRMATION", fill=(255, 255, 255))

    if suspicious:
        # Subtle visual tampering cues: misaligned amount box + red urgency stamp + changed account
        draw.rectangle([28, 102, 732, 152], fill=(254, 242, 242), outline=(220, 38, 38), width=2)
        draw.text(
            (44, 118),
            "URGENT: RELEASE CARGO IMMEDIATELY BEFORE 5:00 PM — DO NOT CALL BACK",
            fill=(185, 28, 28),
        )
        rows = [
            ("Beneficiary:", "Apex Logistics LLC"),
            ("Beneficiary Account:", "XXXX-XXXX-9908  (UPDATED TODAY — OVERRIDE *4412)"),
            ("Transfer Structure:", "5 x Split Wire Transfers ($9,780.00 each)"),
            ("Reference / UTR:", "UTR-9981204A  [DUPLICATE REF DETECTED]"),
            ("Settlement Date:", "2026-11-27 16:46 UTC"),
        ]
        y = 176
        for k, v in rows:
            draw.text((34, y), k, fill=(71, 85, 105))
            draw.text((230, y), v, fill=(15, 23, 42))
            y += 38

        # Deliberately off-alignment patched amount box (visual tampering cue)
        draw.rectangle([224, 378, 520, 434], fill=(226, 232, 240), outline=(148, 163, 184), width=1)
        draw.text((34, 396), "TOTAL SETTLED:", fill=(15, 23, 42))
        draw.text((246, 392), "$ 48,900.00  USD  (CONFIRMED)", fill=(220, 38, 38))
    else:
        draw.rectangle([28, 102, 732, 148], fill=(236, 253, 245), outline=(16, 185, 129), width=2)
        draw.text((44, 118), "STATUS: VERIFIED ACH SETTLEMENT — MATCHED TO PO #2026-1142", fill=(6, 95, 70))
        rows = [
            ("Beneficiary:", "CloudScale Systems Inc."),
            ("Beneficiary Account:", "XXXX-XXXX-7731  (Verified on File Since 2024)"),
            ("Invoice Number:", "INV-2026-1142  (Monthly Infrastructure)"),
            ("Reference ID:", "INV-2026-1142"),
            ("Settlement Date:", "2026-11-27 10:03 UTC"),
            ("Total Amount:", "$4,250.00 USD"),
        ]
        y = 178
        for k, v in rows:
            draw.text((34, y), k, fill=(71, 85, 105))
            draw.text((230, y), v, fill=(15, 23, 42))
            y += 42

    img.save(OUT_DIR / filename)
    print(f"Generated {OUT_DIR / filename}")


if __name__ == "__main__":
    make_receipt("tampered_receipt.png", suspicious=True)
    make_receipt("clean_receipt.png", suspicious=False)
