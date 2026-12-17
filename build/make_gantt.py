# -*- coding: utf-8 -*-
"""Диаграмма Ганта для PLAN.md: 4 фазы, 4 вехи. Результат: assets/diagrams/gantt.png"""
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.patches import FancyBboxPatch

fig, ax = plt.subplots(figsize=(12.4, 4.6), dpi=220)
fig.patch.set_facecolor("white")
ax.set_facecolor("white")

ACCENT = "#0B6E5D"
INK = "#242B33"
MUTED = "#6B7782"
GRID = "#E6EBEE"

# (задача, неделя начала (0-баз), длительность в неделях, поток)
rows = [
    ("Репозиторий, БД, приём заявок", 0.0, 1.0, "ВЕД"),
    ("Конвейер: статусы, B1–B4 упрощённо", 0.0, 1.0, "ВЕД"),
    ("Figma: мудборд + UI-kit", 0.0, 1.0, "ФРОНТ"),
    ("Каркас фронта + фикстуры", 0.6, 0.8, "ФРОНТ"),
    ("Переговоры, эскалации, API, kill-switch", 1.0, 1.0, "ВЕД"),
    ("Контроль качества (QA-цикл)", 1.5, 0.7, "ВЕД"),
    ("Figma: дашборд целиком", 1.0, 1.0, "ФРОНТ"),
    ("Вёрстка: обзор + воронка", 1.7, 0.8, "ФРОНТ"),
    ("Демо-сценарии, карточка, метрики", 2.0, 1.0, "ВЕД"),
    ("Вёрстка: карточка + история", 2.0, 0.6, "ФРОНТ"),
    ("Лендинг: дизайн + вёрстка", 2.2, 0.8, "ФРОНТ"),
    ("Кросс-ревью и полировка", 2.7, 0.5, "оба"),
    ("Презентация, демо, репетиции", 3.0, 1.0, "оба"),
]

lane_colors = {"ВЕД": "#0B6E5D", "ФРОНТ": "#4C6FBF", "оба": "#8A5FBF"}

for i, (label, start, dur, who) in enumerate(rows):
    y = len(rows) - 1 - i
    box = FancyBboxPatch(
        (start, y - 0.28), dur, 0.56,
        boxstyle="round,pad=0.02,rounding_size=0.08",
        linewidth=0, facecolor=lane_colors[who], alpha=0.92,
    )
    ax.add_patch(box)
    ax.text(start + 0.06, y, who, va="center", ha="left",
            fontsize=8, color="white", fontweight="bold", zorder=5)

ax.set_yticks(range(len(rows)))
ax.set_yticklabels([r[0] for r in reversed(rows)], fontsize=9, color=INK)

milestones = [(1.0, "M1 каркас"), (2.0, "M2 полный цикл"), (3.0, "M3 демо-готов"), (4.0, "M4 показ")]
for x, label in milestones:
    ax.axvline(x, color=ACCENT, linewidth=0.9, alpha=0.45, zorder=0)
    ax.scatter([x], [len(rows) - 0.25], marker="D", s=46, color=ACCENT, zorder=6)
    ax.text(x, len(rows) + 0.1, label, ha="center", fontsize=8.5,
            color=ACCENT, fontweight="bold")

ax.set_xlim(0, 4.15)
ax.set_ylim(-0.7, len(rows) + 0.4)
ax.set_xticks([0, 1, 2, 3, 4])
ax.set_xticklabels(["старт", "неделя 1", "неделя 2", "неделя 3", "неделя 4"],
                   fontsize=9, color=INK)
ax.grid(axis="x", color=GRID, linewidth=0.8)
ax.set_axisbelow(True)
for spine in ("top", "right", "left"):
    ax.spines[spine].set_visible(False)
ax.spines["bottom"].set_color(GRID)
ax.tick_params(length=0)

handles = [plt.Rectangle((0, 0), 1, 1, color=c, alpha=0.92) for c in lane_colors.values()]
ax.legend(handles, lane_colors.keys(), loc="lower right", fontsize=8.5,
          frameon=False, ncol=3, bbox_to_anchor=(1.0, -0.16))

plt.tight_layout()
out = r"X:\AiEye\mvp\assets\diagrams\gantt.png"
plt.savefig(out, bbox_inches="tight", facecolor="white")
print("OK", out)
