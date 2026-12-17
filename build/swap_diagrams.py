# -*- coding: utf-8 -*-
"""Замена Telegram -> веб-чат в JSON-источниках диаграмм (идемпотентно)."""
from pathlib import Path

D = Path(r"X:\Универ\Лабы\3 Курс\ПЦП\mvp\assets\diagrams")

EDITS = {
    "funnel.workflow.json": [
        ('"label": "Заявка в боте", "sublabel": "Telegram"',
         '"label": "Заявка в чате", "sublabel": "веб-чат"'),
        ('"sublabel": "файл в Telegram"',
         '"sublabel": "файл в кабинете"'),
    ],
    "components.architecture.json": [
        ('"label": "Telegram-бот", "sublabel": "канал заявок и сдачи"',
         '"label": "Веб-чат", "sublabel": "канал заявок и сдачи"'),
    ],
    "happy.sequence.json": [
        ('"label": "Telegram-бот"', '"label": "Веб-чат"'),
    ],
    "escalation.sequence.json": [
        ('"label": "Telegram-бот"', '"label": "Веб-чат"'),
    ],
}

for name, pairs in EDITS.items():
    p = D / name
    t = p.read_text(encoding="utf-8")
    for old, new in pairs:
        assert old in t, f"{name}: не найдено {old!r}"
        t = t.replace(old, new)
    p.write_text(t, encoding="utf-8")
    print("OK", name)
