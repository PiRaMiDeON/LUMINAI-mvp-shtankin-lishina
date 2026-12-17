# -*- coding: utf-8 -*-
"""Скриншоты archify-артефактов для встраивания в DOCX.

Полная страница (full_page), светлая тема, ширина 1440.
Тема фиксируется подменой prefers-color-scheme и localStorage (оба варианта).
"""
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

DIR = Path(r"X:\Универ\Лабы\3 Курс\ПЦП\mvp\assets\diagrams")
# (html-файл, имя png) — html-файлы названы по-русски, png остаются латиницей (их едут в docx)
ARTIFACTS = [
    ("Конвейер заказа", "funnel"),
    ("Компоненты", "components"),
    ("Статусы заказа", "statuses"),
    ("Прямой заказ (джекпот)", "happy"),
    ("Сценарий эскалации", "escalation"),
]


def capture():
    with sync_playwright() as p:
        browser = p.chromium.launch()
        page = browser.new_page(
            viewport={"width": 1440, "height": 1000},
            color_scheme="light",
            device_scale_factor=2,
        )
        for html_name, png_name in ARTIFACTS:
            src = DIR / f"{html_name}.html"
            page.goto(src.as_uri())
            page.wait_for_timeout(1200)
            # фиксируем светлую тему всеми известными способами
            page.evaluate(
                """() => {
                    try { localStorage.setItem('archify-theme', 'light'); } catch (e) {}
                    try { localStorage.setItem('theme', 'light'); } catch (e) {}
                    try { localStorage.setItem('colorMode', 'light'); } catch (e) {}
                    document.documentElement.classList.add('light');
                    document.documentElement.classList.remove('dark');
                    document.documentElement.style.colorScheme = 'light';
                    const root = document.documentElement;
                    root.setAttribute('data-theme', 'light');
                }"""
            )
            page.wait_for_timeout(600)
            out = DIR / f"{png_name}.png"
            page.screenshot(path=str(out), full_page=True)
            print(f"OK {png_name} <- {src.name} ({out.stat().st_size // 1024} KB)")
        browser.close()


if __name__ == "__main__":
    capture()
