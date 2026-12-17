# -*- coding: utf-8 -*-
"""Вставка <!--FIGURE:...--> маркеров в документы (идемпотентно)."""
from pathlib import Path

D = Path(r"X:\AiEye\mvp\docs")

INSERTS = {
    "КОНЦЕПЦИЯ.md": ("возврат на доработку (≤2 циклов)\n```\n", "funnel"),
    "АРХИТЕКТУРА.md": ("POST подтверждения эскалации и паузы |\n", "components"),
    "ПЛАН.md": ("запасное видео отрепетированы |\n", "gantt"),
    "ДИЗАЙН.md": ("| `cancelled` | отменено | серый |\n", "palette"),
    "ВВОДНОЕ.md": ("ставит конвейер на паузу.\n", "statuses"),
}

for name, (anchor, fig) in INSERTS.items():
    p = D / name
    t = p.read_text(encoding="utf-8")
    marker = f"\n<!--FIGURE:{fig}-->\n"
    if f"<!--FIGURE:{fig}-->" in t:
        print("SKIP (уже есть)", name)
        continue
    if anchor not in t:
        print("ANCHOR NOT FOUND:", name)
        continue
    t = t.replace(anchor, anchor + marker, 1)
    p.write_text(t, encoding="utf-8")
    print("OK", name, "->", fig)
