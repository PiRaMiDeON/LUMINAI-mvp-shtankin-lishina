# -*- coding: utf-8 -*-
"""Сборка DOCX-версий пакета документов из mvp/docs/*.md.

Поддержка: заголовки #/##/###, абзацы, **жирный**, *курсив*, `код`,
маркированные/нумерованные списки (один уровень вложенности), GFM-таблицы,
блоки кода, цитаты, маркеры <!--FIGURE:name--> для вставки диаграмм.
Mermaid-блоки заменяются диаграммами из очереди фигур.

Запуск: python mvp/build/make_docx.py
Результат: mvp/docx/*.docx
"""
import re
from pathlib import Path

from docx import Document
from docx.enum.section import WD_SECTION
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml import OxmlElement
from docx.oxml.ns import qn
from docx.shared import Cm, Pt, RGBColor

ROOT = Path(r"X:\Универ\Лабы\3 Курс\ПЦП\mvp")
DOCS = ROOT / "docs"
OUT = ROOT / "docx"
FIGURES = ROOT / "assets" / "diagrams"

ACCENT = RGBColor(0x0B, 0x6E, 0x5D)      # тёмно-бирюзовый
INK = RGBColor(0x24, 0x2B, 0x33)         # основной текст
MUTED = RGBColor(0x6B, 0x77, 0x82)       # подписи
CODE_BG = "F4F6F8"
HEAD_BG = "E9F0EE"

# имя фигуры → подпись
FIG_TITLES = {
    "funnel": "Конвейер заказа: команды агентов, оператор и предохранители",
    "components": "Компоненты системы и единая точка смены статуса",
    "statuses": "Воронка статусов заказа",
    "happy": "Сценарий «Прямой заказ»: от заявки до сдачи без оператора",
    "escalation": "Сценарий «Эскалация»: решение оператора одним нажатием",
    "gantt": "План-график: четыре недели, четыре вехи",
    "palette": "Цветовые семьи статусов воронки",
}

# mermaid-блоки в DIAGRAMS.md заменяются фигурами в этом порядке
MERMAID_QUEUE = ["funnel", "components", "statuses", "happy", "escalation"]

# docx-файлы и их исходники
BUILD = [
    ("01_README.docx", "..\\README.md"),
    ("02_КОНЦЕПЦИЯ.docx", "КОНЦЕПЦИЯ.md"),
    ("03_АРХИТЕКТУРА.docx", "АРХИТЕКТУРА.md"),
    ("04_ДИАГРАММЫ.docx", "ДИАГРАММЫ.md"),
    ("05_ПРОМПТЫ.docx", "ПРОМПТЫ.md"),
    ("06_ДИЗАЙН.docx", "ДИЗАЙН.md"),
    ("07_ВВОДНОЕ.docx", "ВВОДНОЕ.md"),
    ("08_ПЛАН.docx", "ПЛАН.md"),
]


# ---------------------------------------------------------------- XML-хелперы

def shade_paragraph(par, hex_fill):
    ppr = par._p.get_or_add_pPr()
    shd = OxmlElement("w:shd")
    shd.set(qn("w:val"), "clear")
    shd.set(qn("w:fill"), hex_fill)
    ppr.append(shd)


def shade_cell(cell, hex_fill):
    tcpr = cell._tc.get_or_add_tcPr()
    shd = OxmlElement("w:shd")
    shd.set(qn("w:val"), "clear")
    shd.set(qn("w:fill"), hex_fill)
    tcpr.append(shd)


def add_page_number(par):
    run = par.add_run()
    fld = OxmlElement("w:fldSimple")
    fld.set(qn("w:instr"), "PAGE")
    run._r.addnext(fld)


# ---------------------------------------------------------------- стили

def setup_styles(doc):
    normal = doc.styles["Normal"]
    normal.font.name = "Calibri"
    normal.font.size = Pt(11)
    normal.font.color.rgb = INK
    normal.paragraph_format.space_after = Pt(6)
    normal.paragraph_format.line_spacing = 1.15

    for name, size, color, before in (
        ("Heading 1", 17, ACCENT, 14),
        ("Heading 2", 13.5, INK, 12),
        ("Heading 3", 12, MUTED, 10),
    ):
        st = doc.styles[name]
        st.font.name = "Calibri"
        st.font.size = Pt(size)
        st.font.bold = True
        st.font.color.rgb = color
        st.paragraph_format.space_before = Pt(before)
        st.paragraph_format.space_after = Pt(5)


THEME = "Мультиагентная система автономного выполнения цифровых заказов"


def setup_page(doc, title):
    sec = doc.sections[0]
    sec.page_width, sec.page_height = Cm(21), Cm(29.7)
    sec.left_margin = sec.right_margin = Cm(2)
    sec.top_margin, sec.bottom_margin = Cm(1.8), Cm(1.8)

    footer = sec.footer
    par = footer.paragraphs[0]
    par.alignment = WD_ALIGN_PARAGRAPH.CENTER
    run = par.add_run(f"{THEME} · пакет проектных документов · стр. ")
    run.font.size = Pt(8.5)
    run.font.color.rgb = MUTED
    add_page_number(par)
    for r in par.runs:
        r.font.size = Pt(8.5)
        r.font.color.rgb = MUTED


# ---------------------------------------------------------------- инлайны

TOKEN_RE = re.compile(r"(\*\*.+?\*\*|`[^`]+`|\*[^*\n]+\*|\[[^\]]+\]\([^)]+\))")


def add_inline(par, text, base_italic=False, code_size=9.5):
    for piece in TOKEN_RE.split(text):
        if not piece:
            continue
        if piece.startswith("**") and piece.endswith("**"):
            r = par.add_run(piece[2:-2])
            r.bold = True
        elif piece.startswith("`") and piece.endswith("`"):
            r = par.add_run(piece[1:-1])
            r.font.name = "Consolas"
            r.font.size = Pt(code_size)
            r.font.color.rgb = ACCENT
        elif piece.startswith("[") and "](" in piece:
            label = piece[1:piece.index("](")]
            r = par.add_run(label)
            r.font.color.rgb = ACCENT
            r.underline = True
        elif piece.startswith("*") and piece.endswith("*") and len(piece) > 2:
            r = par.add_run(piece[1:-1])
            r.italic = True
        else:
            r = par.add_run(piece)
            if base_italic:
                r.italic = True


# ---------------------------------------------------------------- блоки

def add_table(doc, rows):
    header = [c.strip() for c in rows[0].strip("|").split("|")]
    body = [[c.strip() for c in r.strip("|").split("|")] for r in rows[2:]]
    table = doc.add_table(rows=1 + len(body), cols=len(header))
    table.style = "Table Grid"
    table.autofit = True
    for j, text in enumerate(header):
        cell = table.rows[0].cells[j]
        cell.text = ""
        par = cell.paragraphs[0]
        add_inline(par, text.replace("**", ""))
        for r in par.runs:
            r.bold = True
            r.font.size = Pt(10)
        shade_cell(cell, HEAD_BG)
    for i, row in enumerate(body, start=1):
        for j in range(len(header)):
            text = row[j] if j < len(row) else ""
            cell = table.rows[i].cells[j]
            cell.text = ""
            par = cell.paragraphs[0]
            add_inline(par, text, code_size=9)
            for r in par.runs:
                r.font.size = Pt(10)
    doc.add_paragraph().paragraph_format.space_after = Pt(2)


def add_code(doc, lines):
    par = doc.add_paragraph()
    shade_paragraph(par, CODE_BG)
    par.paragraph_format.left_indent = Cm(0.3)
    par.paragraph_format.space_after = Pt(8)
    for i, line in enumerate(lines):
        run = par.add_run(line)
        run.font.name = "Consolas"
        run.font.size = Pt(9)
        if i < len(lines) - 1:
            run.add_break()


def add_figure(doc, name, counter):
    path = FIGURES / f"{name}.png"
    if not path.exists():
        return
    par = doc.add_paragraph()
    par.alignment = WD_ALIGN_PARAGRAPH.CENTER
    par.add_run().add_picture(str(path), width=Cm(16.5))
    cap = doc.add_paragraph()
    cap.alignment = WD_ALIGN_PARAGRAPH.CENTER
    run = cap.add_run(f"Рисунок {counter} — {FIG_TITLES.get(name, name)}")
    run.font.size = Pt(9)
    run.italic = True
    run.font.color.rgb = MUTED
    cap.paragraph_format.space_after = Pt(10)


def convert(md_path, out_path, mermaid_queue):
    text = md_path.read_text(encoding="utf-8")
    lines = text.splitlines()

    doc = Document()
    setup_styles(doc)

    # заголовок документа: первый "# " → титул
    title = out_path.stem
    idx = 0
    while idx < len(lines) and not lines[idx].startswith("# "):
        idx += 1
    if idx < len(lines):
        title = lines[idx][2:].strip()
        idx += 1
    setup_page(doc, THEME)
    tp = doc.add_paragraph()
    trun = tp.add_run(title)
    trun.font.size = Pt(22)
    trun.bold = True
    trun.font.color.rgb = ACCENT
    sub = doc.add_paragraph()
    srun = sub.add_run(f"{THEME} · пакет проектных документов")
    srun.font.size = Pt(10)
    srun.font.color.rgb = MUTED
    sub.paragraph_format.space_after = Pt(14)

    fig_counter = 0
    i = idx
    while i < len(lines):
        line = lines[i]

        if line.startswith("<!--FIGURE:"):
            name = line.split(":")[1].rstrip("-->")
            fig_counter += 1
            add_figure(doc, name, fig_counter)
            i += 1
            continue

        if line.startswith("```"):
            lang = line[3:].strip()
            block = []
            i += 1
            while i < len(lines) and not lines[i].startswith("```"):
                block.append(lines[i])
                i += 1
            i += 1
            if lang == "mermaid" and mermaid_queue:
                fig_counter += 1
                add_figure(doc, mermaid_queue.pop(0), fig_counter)
            elif block:
                add_code(doc, block)
            continue

        if line.startswith("|") and i + 1 < len(lines) and set(lines[i + 1].replace("|", "").replace(" ", "")) <= {"-", ":"} and lines[i + 1].strip():
            rows = [line]
            i += 1
            while i < len(lines) and lines[i].startswith("|"):
                rows.append(lines[i])
                i += 1
            add_table(doc, rows)
            continue

        if line.startswith("#"):
            level = len(line) - len(line.lstrip("#"))
            content = line.lstrip("#").strip()
            style = {1: "Heading 1", 2: "Heading 2", 3: "Heading 3"}[min(level, 3)]
            par = doc.add_paragraph(style=style)
            add_inline(par, content)
            i += 1
            continue

        if line.startswith(">"):
            quote = []
            while i < len(lines) and lines[i].startswith(">"):
                quote.append(lines[i].lstrip("> ").rstrip())
                i += 1
            par = doc.add_paragraph()
            par.paragraph_format.left_indent = Cm(0.6)
            shade_paragraph(par, "F2F6F4")
            add_inline(par, " ".join(q for q in quote if q), base_italic=True)
            continue

        m = re.match(r"^(\s*)([-*])\s+(.*)$", line)
        if m:
            indent, _, body = m.groups()
            style = "List Bullet 2" if len(indent) >= 2 else "List Bullet"
            par = doc.add_paragraph(style=style)
            add_inline(par, body)
            i += 1
            continue

        m = re.match(r"^(\s*)(\d+)\.\s+(.*)$", line)
        if m:
            indent, _, body = m.groups()
            style = "List Number 2" if len(indent) >= 2 else "List Number"
            par = doc.add_paragraph(style=style)
            add_inline(par, body)
            i += 1
            continue

        if line.strip() == "---":
            i += 1
            continue

        if line.strip():
            par = doc.add_paragraph()
            add_inline(par, line.strip())
        i += 1

    OUT.mkdir(exist_ok=True)
    doc.save(str(out_path))
    print(f"OK {out_path.name}")


def main():
    skipped = []
    for out_name, src_name in BUILD:
        queue = list(MERMAID_QUEUE) if src_name == "ДИАГРАММЫ.md" else []
        try:
            convert(DOCS / src_name, OUT / out_name, queue)
        except PermissionError:
            skipped.append(out_name)
            print(f"ЗАБЛОКИРОВАН (открыт в Word?): {out_name} — пересобери после закрытия")
    if skipped:
        raise SystemExit(f"Не пересобрано: {', '.join(skipped)}")


if __name__ == "__main__":
    main()
