# -*- coding: utf-8 -*-
"""Палитра статусов для DESIGN_BRIEF.md. Результат: assets/diagrams/palette.png"""
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.patches import FancyBboxPatch

statuses = [
    ("new", "новая заявка", "#64748B", "нейтральный"),
    ("negotiating", "переговоры", "#3B82C4", "синий"),
    ("waiting_client", "ждём заказчика", "#D9A514", "жёлтый приглушённый"),
    ("awaiting_approval", "эскалация", "#E07B2A", "оранжевый · внимание"),
    ("in_work", "в работе", "#3B82C4", "синий"),
    ("qa", "проверяется", "#8B6CC8", "фиолетовый приглушённый"),
    ("delivered", "сдано", "#2F9E68", "зелёный"),
    ("done", "закрыто", "#7BC496", "зелёный приглушённый"),
    ("rejected", "отклонено", "#9AA5AE", "серый"),
    ("escalated", "требует человека", "#D64550", "красный"),
    ("cancelled", "отменено", "#9AA5AE", "серый"),
]

fig, ax = plt.subplots(figsize=(12.4, 4.0), dpi=220)
fig.patch.set_facecolor("white")
ax.set_facecolor("white")
ax.set_xlim(0, 12.4)
ax.set_ylim(0, 4.0)
ax.axis("off")

cols, width, height = 3, 3.7, 0.92
for i, (key, label, color, family) in enumerate(statuses):
    col, row = i % cols, i // cols
    x = 0.35 + col * (width + 0.35)
    y = 3.45 - row * (height + 0.42)
    box = FancyBboxPatch((x, y), width, height,
                         boxstyle="round,pad=0.02,rounding_size=0.12",
                         linewidth=1.1, edgecolor=color, facecolor="white")
    ax.add_patch(box)
    ax.add_patch(FancyBboxPatch((x + 0.16, y + height / 2 - 0.11), 0.22, 0.22,
                                boxstyle="circle,pad=0.02", linewidth=0,
                                facecolor=color))
    ax.text(x + 0.52, y + height / 2 + 0.10, key, fontsize=10.5,
            fontweight="bold", color="#242B33", family="monospace", va="center")
    ax.text(x + 0.52, y + height / 2 - 0.15, label, fontsize=8.5,
            color="#6B7782", va="center")
    ax.text(x + width - 0.14, y + height / 2, family, fontsize=7.5,
            color=color, va="center", ha="right", style="italic")

out = r"X:\AiEye\mvp\assets\diagrams\palette.png"
plt.savefig(out, bbox_inches="tight", facecolor="white")
print("OK", out)
