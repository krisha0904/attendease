"""
Pure-Python Excel (.xlsx) and PDF (.pdf) generators for AttendEase Timesheets.
Zero external dependencies required so exports work reliably in all environments.
"""
from __future__ import annotations

import io
import posixpath
import zipfile
import zlib
from xml.etree import ElementTree
from xml.sax.saxutils import escape as xml_escape


def _col_letter(idx_1_based: int) -> str:
    res = ""
    n = idx_1_based
    while n > 0:
        n, rem = divmod(n - 1, 26)
        res = chr(65 + rem) + res
    return res


def _cell_ref(row: int, col: int) -> str:
    return f"{_col_letter(col)}{row}"


def _xlsx_inline_cell(ref: str, value: str, style: int) -> str:
    safe = xml_escape(str(value or ""))
    return f'<c r="{ref}" t="inlineStr" s="{style}"><is><t>{safe}</t></is></c>'


def _xlsx_num_cell(ref: str, value: float, style: int) -> str:
    return f'<c r="{ref}" t="n" s="{style}"><v>{value:.1f}</v></c>'


def build_table_xlsx(sheet_name: str, headers: list[str], rows: list[list[object]]) -> bytes:
    """Build a formatted Excel workbook for tabular administrative exports."""
    if not headers:
        raise ValueError("An Excel export requires at least one column.")
    if any(len(row) != len(headers) for row in rows):
        raise ValueError("Every Excel export row must match its header count.")

    cols_xml = "".join(
        f'<col min="{index}" max="{index}" width="{min(max(len(header) + 2, 12), 36)}" customWidth="1"/>'
        for index, header in enumerate(headers, start=1)
    )
    rows_xml = [
        '<row r="1" ht="24" customHeight="1">'
        + "".join(_xlsx_inline_cell(_cell_ref(1, index), header, 1) for index, header in enumerate(headers, start=1))
        + "</row>"
    ]

    for row_index, row in enumerate(rows, start=2):
        cells = []
        for column_index, value in enumerate(row, start=1):
            ref = _cell_ref(row_index, column_index)
            if isinstance(value, bool):
                cells.append(_xlsx_inline_cell(ref, "Yes" if value else "No", 4))
            elif isinstance(value, (int, float)):
                cells.append(f'<c r="{ref}" t="n" s="4"><v>{value}</v></c>')
            else:
                cells.append(_xlsx_inline_cell(ref, str(value) if value is not None else "", 4))
        rows_xml.append(f'<row r="{row_index}">' + "".join(cells) + "</row>")

    return _package_xlsx(sheet_name, cols_xml, rows_xml, [], freeze_row=1)


def read_xlsx_rows(content: bytes, max_rows: int = 5000) -> list[list[str]]:
    """Read the first worksheet from an Excel workbook without external dependencies."""
    namespace = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"
    relationship_namespace = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}"
    package_namespace = "{http://schemas.openxmlformats.org/package/2006/relationships}"
    try:
        with zipfile.ZipFile(io.BytesIO(content)) as workbook:
            workbook_entries = workbook.infolist()
            if len(workbook_entries) > 1000 or sum(entry.file_size for entry in workbook_entries) > 50 * 1024 * 1024:
                raise ValueError("The Excel workbook contains too much data.")
            workbook_root = ElementTree.fromstring(workbook.read("xl/workbook.xml"))
            relationships_root = ElementTree.fromstring(workbook.read("xl/_rels/workbook.xml.rels"))
            first_sheet = workbook_root.find(f"{namespace}sheets/{namespace}sheet")
            if first_sheet is None:
                raise ValueError("The Excel workbook does not contain a first worksheet.")
            relationship_id = first_sheet.attrib.get(f"{relationship_namespace}id")
            relationship = next(
                (item for item in relationships_root.findall(f"{package_namespace}Relationship")
                 if item.attrib.get("Id") == relationship_id),
                None,
            )
            target = relationship.attrib.get("Target", "") if relationship is not None else ""
            if relationship is None or relationship.attrib.get("TargetMode") == "External":
                raise ValueError("The Excel workbook does not contain a readable first worksheet.")
            sheet_path = (
                target.lstrip("/")
                if target.startswith("/")
                else posixpath.normpath(posixpath.join("xl", target))
            )
            if not sheet_path.startswith("xl/worksheets/") or sheet_path not in workbook.namelist():
                raise ValueError("The Excel workbook does not contain a readable first worksheet.")

            shared_strings: list[str] = []
            if "xl/sharedStrings.xml" in workbook.namelist():
                shared_root = ElementTree.fromstring(workbook.read("xl/sharedStrings.xml"))
                for item in shared_root.findall(f"{namespace}si"):
                    shared_strings.append("".join(
                        text.text or "" for text in item.iter(f"{namespace}t")
                    ))

            sheet_root = ElementTree.fromstring(workbook.read(sheet_path))
            output: list[list[str]] = []
            sheet_rows = sheet_root.findall(f".//{namespace}sheetData/{namespace}row")
            if len(sheet_rows) > max_rows + 1:
                raise ValueError(f"The Excel workbook cannot contain more than {max_rows} data rows.")
            for row_element in sheet_rows:
                cells: dict[int, str] = {}
                for cell in row_element.findall(f"{namespace}c"):
                    reference = cell.attrib.get("r", "")
                    column_letters = "".join(char for char in reference if char.isalpha())
                    column_index = 0
                    for char in column_letters.upper():
                        column_index = column_index * 26 + ord(char) - ord("A") + 1
                    if not column_index:
                        continue

                    cell_type = cell.attrib.get("t")
                    if cell_type == "inlineStr":
                        value = "".join(
                            text.text or "" for text in cell.iter(f"{namespace}t")
                        )
                    else:
                        value_element = cell.find(f"{namespace}v")
                        value = value_element.text if value_element is not None else ""
                        if cell_type == "s" and value:
                            value = shared_strings[int(value)]
                        elif cell_type == "b":
                            value = "TRUE" if value == "1" else "FALSE"
                    cells[column_index] = value or ""

                if cells:
                    row = [cells.get(index, "") for index in range(1, max(cells) + 1)]
                    if any(value.strip() for value in row):
                        output.append(row)
                        if len(output) > max_rows + 1:
                            raise ValueError(f"The Excel workbook cannot contain more than {max_rows} data rows.")
            return output
    except (zipfile.BadZipFile, KeyError, ElementTree.ParseError, IndexError) as error:
        raise ValueError("The uploaded file is not a valid Excel workbook.") from error


def _package_xlsx(sheet_name: str, cols_xml: str, rows_xml: list[str], merges: list[str], freeze_row: int = 5) -> bytes:
    merges_xml = (
        f'<mergeCells count="{len(merges)}">'
        + "".join(f'<mergeCell ref="{m}"/>' for m in merges)
        + "</mergeCells>"
        if merges
        else ""
    )
    sheet_xml = (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
        '<sheetViews><sheetView workbookViewId="0">'
        f'<pane ySplit="{freeze_row}" topLeftCell="A{freeze_row + 1}" activePane="bottomLeft" state="frozen"/>'
        "</sheetView></sheetViews>"
        '<sheetFormatPr defaultRowHeight="20"/>'
        f"<cols>{cols_xml}</cols>"
        "<sheetData>"
        + "".join(rows_xml)
        + "</sheetData>"
        + merges_xml
        + "</worksheet>"
    )

    styles_xml = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <numFmts count="1">
    <numFmt numFmtId="164" formatCode="0.0"/>
  </numFmts>
  <fonts count="8">
    <font><sz val="10"/><name val="Calibri"/><color rgb="FF0F172A"/></font>
    <font><b/><sz val="13"/><name val="Calibri"/><color rgb="FFFFFFFF"/></font>
    <font><b/><sz val="10"/><name val="Calibri"/><color rgb="FF334155"/></font>
    <font><b/><sz val="10"/><name val="Calibri"/><color rgb="FF475569"/></font>
    <font><b/><sz val="10"/><name val="Calibri"/><color rgb="FF0F172A"/></font>
    <font><b/><sz val="11"/><name val="Calibri"/><color rgb="FF059669"/></font>
    <font><b/><sz val="11"/><name val="Calibri"/><color rgb="FFD97706"/></font>
    <font><sz val="10"/><name val="Calibri"/><color rgb="FF94A3B8"/></font>
  </fonts>
  <fills count="8">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="gray125"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FF0284C7"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFF8FAFC"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFF1F5F9"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFFEF9C3"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFFFE4E6"/></patternFill></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFE2E8F0"/></patternFill></fill>
  </fills>
  <borders count="2">
    <border/>
    <border>
      <left style="thin"><color rgb="FFE2E8F0"/></left>
      <right style="thin"><color rgb="FFE2E8F0"/></right>
      <top style="thin"><color rgb="FFE2E8F0"/></top>
      <bottom style="thin"><color rgb="FFE2E8F0"/></bottom>
    </border>
  </borders>
  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
  <cellXfs count="15">
    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
    <xf numFmtId="0" fontId="1" fillId="2" borderId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment vertical="center" horizontal="left"/></xf>
    <xf numFmtId="0" fontId="2" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center" horizontal="left"/></xf>
    <xf numFmtId="0" fontId="3" fillId="4" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center" horizontal="left"/></xf>
    <xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment vertical="center" horizontal="left" wrapText="1"/></xf>
    <xf numFmtId="0" fontId="4" fillId="0" borderId="1" xfId="0" applyFont="1" applyBorder="1" applyAlignment="1"><alignment vertical="center" horizontal="left" wrapText="1"/></xf>
    <xf numFmtId="164" fontId="4" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1" applyAlignment="1"><alignment vertical="center" horizontal="right"/></xf>
    <xf numFmtId="164" fontId="5" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1" applyAlignment="1"><alignment vertical="center" horizontal="center"/></xf>
    <xf numFmtId="164" fontId="6" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1" applyAlignment="1"><alignment vertical="center" horizontal="center"/></xf>
    <xf numFmtId="164" fontId="7" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyBorder="1" applyAlignment="1"><alignment vertical="center" horizontal="center"/></xf>
    <xf numFmtId="164" fontId="7" fillId="4" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center" horizontal="right"/></xf>
    <xf numFmtId="164" fontId="6" fillId="5" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center" horizontal="right"/></xf>
    <xf numFmtId="164" fontId="0" fillId="6" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center" horizontal="right"/></xf>
    <xf numFmtId="0" fontId="4" fillId="3" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center" horizontal="right"/></xf>
    <xf numFmtId="164" fontId="4" fillId="3" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center" horizontal="center"/></xf>
  </cellXfs>
</styleSheet>"""

    content_types = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>
  <Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>
</Types>"""

    root_rels = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>
</Relationships>"""

    safe_sheet = xml_escape(sheet_name[:31] or "Timesheet")
    workbook = f"""<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
  <sheets>
    <sheet name="{safe_sheet}" sheetId="1" r:id="rId1"/>
  </sheets>
</workbook>"""

    wb_rels = """<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>"""

    buf = io.BytesIO()
    with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("[Content_Types].xml", content_types)
        zf.writestr("_rels/.rels", root_rels)
        zf.writestr("xl/workbook.xml", workbook)
        zf.writestr("xl/_rels/workbook.xml.rels", wb_rels)
        zf.writestr("xl/styles.xml", styles_xml)
        zf.writestr("xl/worksheets/sheet1.xml", sheet_xml)
    return buf.getvalue()


def build_timesheet_xlsx(payload: dict) -> bytes:
    """Build a styled OOXML .xlsx workbook bytes object from a timesheet payload."""
    emp = payload["employee"]
    summary = payload["summary"]
    days = payload["days"]

    rows_xml: list[str] = []
    merges: list[str] = []

    rows_xml.append(
        '<row r="1" ht="28" customHeight="1">'
        + _xlsx_inline_cell("A1", f"AttendEase - Timesheet Report ({emp['period_label']})", 1)
        + "".join(_xlsx_inline_cell(f"{_col_letter(c)}1", "", 1) for c in range(2, 9))
        + "</row>"
    )
    merges.append("A1:H1")

    info_line = (
        f"Employee: {emp['full_name']} ({emp['employee_id']})   |   "
        f"Institution: {emp['company']}   |   "
        f"Department / Role: {emp['department_role']}"
    )
    rows_xml.append(
        '<row r="2" ht="22" customHeight="1">'
        + _xlsx_inline_cell("A2", info_line, 2)
        + "".join(_xlsx_inline_cell(f"{_col_letter(c)}2", "", 2) for c in range(2, 9))
        + "</row>"
    )
    merges.append("A2:H2")

    kpi_line = (
        f"Total Work Hour: {summary['total_work_hours']} h ({summary['logged_days']} days, {summary['avg_hours_per_day']} h avg)   |   "
        f"Leave & Absence: {summary['leave_days']} d   |   "
        f"Public Holidays: {summary['holiday_days']} d   |   "
        f"Total Accounted Hours: {summary['total_accounted_hours']} h"
    )
    rows_xml.append(
        '<row r="3" ht="22" customHeight="1">'
        + _xlsx_inline_cell("A3", kpi_line, 2)
        + "".join(_xlsx_inline_cell(f"{_col_letter(c)}3", "", 2) for c in range(2, 9))
        + "</row>"
    )
    merges.append("A3:H3")
    rows_xml.append('<row r="4" ht="10" customHeight="1"/>')

    headers = [
        "DATE", "DAY", "COURSE / UNIT", "TASK CATEGORY", "CODE",
        "TASK TITLE / WORK DESCRIPTION", "WORK HOURS", "DAILY TOTAL",
    ]
    rows_xml.append(
        '<row r="5" ht="24" customHeight="1">'
        + "".join(_xlsx_inline_cell(_cell_ref(5, idx + 1), h, 3) for idx, h in enumerate(headers))
        + "</row>"
    )

    row_idx = 6
    for day in days:
        entries = day["entries"]
        span = len(entries)
        day_start_row = row_idx
        total_style = 7 if day["daily_status"] == "full" else (8 if day["daily_status"] == "partial" else 9)

        for idx, entry in enumerate(entries):
            r_type = entry.get("row_type", "work")
            hrs_style = (
                10 if r_type == "weekend"
                else (11 if r_type in ("leave", "missed")
                      else (12 if r_type == "holiday" else 6))
            )
            cells = [
                _xlsx_inline_cell(_cell_ref(row_idx, 1), day["date_formatted"] if idx == 0 else "", 5),
                _xlsx_inline_cell(_cell_ref(row_idx, 2), day["day_short"] if idx == 0 else "", 4),
                _xlsx_inline_cell(_cell_ref(row_idx, 3), entry["project"], 5),
                _xlsx_inline_cell(_cell_ref(row_idx, 4), entry["task_category"], 4),
                _xlsx_inline_cell(_cell_ref(row_idx, 5), entry["task_no"], 4),
                _xlsx_inline_cell(_cell_ref(row_idx, 6), entry["task_title"], 4),
                _xlsx_num_cell(_cell_ref(row_idx, 7), float(entry["work_hours"]), hrs_style),
                (
                    _xlsx_num_cell(_cell_ref(row_idx, 8), float(day["daily_total"]), total_style)
                    if idx == 0
                    else _xlsx_inline_cell(_cell_ref(row_idx, 8), "", total_style)
                ),
            ]
            rows_xml.append(f'<row r="{row_idx}" ht="20" customHeight="1">' + "".join(cells) + "</row>")
            row_idx += 1

        if span > 1:
            day_end_row = day_start_row + span - 1
            merges.extend([f"A{day_start_row}:A{day_end_row}", f"B{day_start_row}:B{day_end_row}", f"H{day_start_row}:H{day_end_row}"])

    footer_cells = (
        [_xlsx_inline_cell(_cell_ref(row_idx, 1), "TOTAL LOGGED WORK HOURS", 13)]
        + [_xlsx_inline_cell(_cell_ref(row_idx, c), "", 13) for c in range(2, 8)]
        + [_xlsx_num_cell(_cell_ref(row_idx, 8), float(summary["total_work_hours"]), 14)]
    )
    rows_xml.append(f'<row r="{row_idx}" ht="24" customHeight="1">' + "".join(footer_cells) + "</row>")
    merges.append(f"A{row_idx}:G{row_idx}")

    cols_xml = (
        '<col min="1" max="1" width="15" customWidth="1"/>'
        '<col min="2" max="2" width="9" customWidth="1"/>'
        '<col min="3" max="3" width="28" customWidth="1"/>'
        '<col min="4" max="4" width="20" customWidth="1"/>'
        '<col min="5" max="5" width="13" customWidth="1"/>'
        '<col min="6" max="6" width="46" customWidth="1"/>'
        '<col min="7" max="7" width="14" customWidth="1"/>'
        '<col min="8" max="8" width="14" customWidth="1"/>'
    )
    return _package_xlsx("Timesheet", cols_xml, rows_xml, merges, freeze_row=5)


def build_admin_timesheet_summary_xlsx(payload: dict) -> bytes:
    """Build a styled OOXML .xlsx workbook for the Admin All-Faculties Timesheet Summary."""
    period = payload["period"]
    summary = payload["summary"]
    items = payload["items"]

    rows_xml: list[str] = []
    merges: list[str] = []

    rows_xml.append(
        '<row r="1" ht="28" customHeight="1">'
        + _xlsx_inline_cell("A1", f"AttendEase - Faculty Timesheet Summary ({period['period_label']})", 1)
        + "".join(_xlsx_inline_cell(f"{_col_letter(c)}1", "", 1) for c in range(2, 12))
        + "</row>"
    )
    merges.append("A1:K1")

    kpi_line = (
        f"Faculties: {summary['faculty_count']}   |   "
        f"Total Work Hour: {summary['total_work_hours']} h   |   "
        f"Leave & Absence: {summary['total_leave_days']} d   |   "
        f"Public Holiday: {summary['total_holiday_days']} d   |   "
        f"Total Accounted Hours: {summary['total_accounted_hours']} h"
    )
    rows_xml.append(
        '<row r="2" ht="22" customHeight="1">'
        + _xlsx_inline_cell("A2", kpi_line, 2)
        + "".join(_xlsx_inline_cell(f"{_col_letter(c)}2", "", 2) for c in range(2, 12))
        + "</row>"
    )
    merges.append("A2:K2")
    rows_xml.append('<row r="3" ht="10" customHeight="1"/>')

    headers = [
        "FACULTY", "EMPLOYEE ID", "DEPARTMENT", "WORK HOURS", "LEAVE DAYS",
        "HOLIDAYS", "ACCOUNTED HRS", "DAYS WORKED", "AVG HOURS / DAY",
        "SESSIONS LOGGED", "LAST LOG DATE",
    ]
    rows_xml.append(
        '<row r="4" ht="24" customHeight="1">'
        + "".join(_xlsx_inline_cell(_cell_ref(4, idx + 1), h, 3) for idx, h in enumerate(headers))
        + "</row>"
    )

    row_idx = 5
    for item in items:
        cells = [
            _xlsx_inline_cell(_cell_ref(row_idx, 1), item["full_name"], 5),
            _xlsx_inline_cell(_cell_ref(row_idx, 2), item["employee_id"], 4),
            _xlsx_inline_cell(_cell_ref(row_idx, 3), item["department_name"], 4),
            _xlsx_num_cell(_cell_ref(row_idx, 4), float(item["work_hours"]), 6),
            _xlsx_num_cell(_cell_ref(row_idx, 5), float(item["leave_days"]), 4),
            _xlsx_num_cell(_cell_ref(row_idx, 6), float(item["holidays"]), 4),
            _xlsx_num_cell(_cell_ref(row_idx, 7), float(item["accounted_hours"]), 6),
            _xlsx_inline_cell(_cell_ref(row_idx, 8), f"{item['days_worked']} / {item['working_days']}", 4),
            _xlsx_num_cell(_cell_ref(row_idx, 9), float(item["avg_hours_per_day"]), 6),
            _xlsx_num_cell(_cell_ref(row_idx, 10), float(item["tasks_logged"]), 4),
            _xlsx_inline_cell(_cell_ref(row_idx, 11), item["last_log_date"], 4),
        ]
        rows_xml.append(f'<row r="{row_idx}" ht="20" customHeight="1">' + "".join(cells) + "</row>")
        row_idx += 1

    footer_cells = [
        _xlsx_inline_cell(_cell_ref(row_idx, 1), f"TOTAL FOR {summary['faculty_count']} FACULTIES", 13),
        _xlsx_inline_cell(_cell_ref(row_idx, 2), "", 13),
        _xlsx_inline_cell(_cell_ref(row_idx, 3), "", 13),
        _xlsx_num_cell(_cell_ref(row_idx, 4), float(summary["total_work_hours"]), 14),
        _xlsx_num_cell(_cell_ref(row_idx, 5), float(summary["total_leave_days"]), 14),
        _xlsx_num_cell(_cell_ref(row_idx, 6), float(summary["total_holiday_days"]), 14),
        _xlsx_num_cell(_cell_ref(row_idx, 7), float(summary["total_accounted_hours"]), 14),
        _xlsx_inline_cell(_cell_ref(row_idx, 8), f"{summary['total_days_worked']} / {summary['total_working_days']}", 13),
        _xlsx_num_cell(_cell_ref(row_idx, 9), float(summary["overall_avg_hours_per_day"]), 14),
        _xlsx_num_cell(_cell_ref(row_idx, 10), float(summary["total_tasks_logged"]), 14),
        _xlsx_inline_cell(_cell_ref(row_idx, 11), "", 13),
    ]
    rows_xml.append(f'<row r="{row_idx}" ht="24" customHeight="1">' + "".join(footer_cells) + "</row>")
    merges.append(f"A{row_idx}:C{row_idx}")

    cols_xml = (
        '<col min="1" max="1" width="24" customWidth="1"/>'
        '<col min="2" max="2" width="14" customWidth="1"/>'
        '<col min="3" max="3" width="24" customWidth="1"/>'
        '<col min="4" max="4" width="13" customWidth="1"/>'
        '<col min="5" max="5" width="12" customWidth="1"/>'
        '<col min="6" max="6" width="11" customWidth="1"/>'
        '<col min="7" max="7" width="15" customWidth="1"/>'
        '<col min="8" max="8" width="14" customWidth="1"/>'
        '<col min="9" max="9" width="16" customWidth="1"/>'
        '<col min="10" max="10" width="16" customWidth="1"/>'
        '<col min="11" max="11" width="14" customWidth="1"/>'
    )
    return _package_xlsx("All Faculties", cols_xml, rows_xml, merges, freeze_row=4)


# ==============================================================================
# PURE-PYTHON VECTOR PDF GENERATOR (A4 Landscape: 842 x 595 pt)
# ==============================================================================

def _pdf_safe_text(text: str) -> str:
    cleaned = (
        str(text or "")
        .replace("\u2013", "-")
        .replace("\u2014", "-")
        .replace("\u00b7", "-")
        .replace("\u2022", "-")
        .replace("\u2019", "'")
        .replace("\u2018", "'")
        .replace("\u201c", '"')
        .replace("\u201d", '"')
    )
    cleaned = cleaned.encode("latin-1", "replace").decode("latin-1")
    return cleaned.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")


def _truncate(text: str, max_chars: int) -> str:
    s = str(text or "")
    if len(s) <= max_chars:
        return s
    return s[: max(1, max_chars - 3)] + "..."


def _rgb(hex_color: str) -> str:
    h = hex_color.lstrip("#")
    r = int(h[0:2], 16) / 255.0
    g = int(h[2:4], 16) / 255.0
    b = int(h[4:6], 16) / 255.0
    return f"{r:.3f} {g:.3f} {b:.3f}"


class _PdfCanvas:
    def __init__(self, width: float = 842.0, height: float = 595.0):
        self.width = width
        self.height = height
        self.ops: list[str] = []

    def rect(self, x: float, y_top: float, w: float, h: float, fill: str | None = None, stroke: str | None = None, lw: float = 0.7):
        y = self.height - y_top - h
        parts = []
        if fill:
            parts.append(f"{_rgb(fill)} rg")
        if stroke:
            parts.append(f"{_rgb(stroke)} RG {lw:.2f} w")
        parts.append(f"{x:.2f} {y:.2f} {w:.2f} {h:.2f} re")
        if fill and stroke:
            parts.append("B")
        elif fill:
            parts.append("f")
        else:
            parts.append("S")
        self.ops.append(" ".join(parts))

    def line(self, x1: float, y1_top: float, x2: float, y2_top: float, color: str = "#E2E8F0", lw: float = 0.7):
        y1 = self.height - y1_top
        y2 = self.height - y2_top
        self.ops.append(f"{_rgb(color)} RG {lw:.2f} w {x1:.2f} {y1:.2f} m {x2:.2f} {y2:.2f} l S")

    def text(self, x: float, y_top: float, txt: str, size: float = 9.0, bold: bool = False, color: str = "#0F172A", align: str = "left"):
        safe = _pdf_safe_text(txt)
        font = "F2" if bold else "F1"
        est_width = len(txt) * size * 0.51
        draw_x = x
        if align == "right":
            draw_x = x - est_width
        elif align == "center":
            draw_x = x - est_width / 2.0
        y = self.height - y_top
        self.ops.append(f"BT /{font} {size:.1f} Tf {_rgb(color)} rg {draw_x:.2f} {y:.2f} Td ({safe}) Tj ET")

    def build_stream(self) -> bytes:
        return "\n".join(self.ops).encode("latin-1")


def build_timesheet_pdf(payload: dict) -> bytes:
    """Build a multi-page A4 Landscape PDF report matching the AttendEase Timesheet UI."""
    emp = payload["employee"]
    summary = payload["summary"]
    days = payload["days"]

    page_w, page_h = 842.0, 595.0
    margin_x = 28.0
    content_w = page_w - 2 * margin_x  # 786.0

    cols = [
        ("DATE", 74.0),
        ("DAY", 42.0),
        ("COURSE / UNIT", 130.0),
        ("TASK CATEGORY", 104.0),
        ("CODE", 64.0),
        ("TASK TITLE / WORK DESCRIPTION", 240.0),
        ("WORK HOURS", 66.0),
        ("DAILY TOTAL", 66.0),
    ]

    pages: list[_PdfCanvas] = []

    def new_page(is_first: bool) -> tuple[_PdfCanvas, float]:
        c = _PdfCanvas(page_w, page_h)
        # Top accent stripe
        c.rect(0, 0, page_w, 5, fill="#0284C7")

        if is_first:
            c.text(margin_x, 30, "Timesheet", size=17, bold=True, color="#0F172A")
            c.text(margin_x, 43, f"AttendEase > Report > Timesheet   ({emp['period_label']})", size=8.5, color="#64748B")

            # Employee Banner Box
            c.rect(margin_x, 54, content_w, 46, fill="#FFFFFF", stroke="#E2E8F0", lw=0.8)
            c.rect(margin_x + 12, 64, 26, 26, fill="#0284C7")
            c.text(margin_x + 25, 80, emp["initials"], size=10, bold=True, color="#FFFFFF", align="center")
            c.text(margin_x + 48, 74, _truncate(emp["full_name"], 32), size=11, bold=True, color="#0F172A")
            c.text(margin_x + 48, 87, f"Employee ID: {emp['employee_id']}", size=8.5, bold=True, color="#0284C7")

            c.text(margin_x + 290, 70, "INSTITUTION", size=7, bold=True, color="#94A3B8")
            c.text(margin_x + 290, 84, _truncate(emp["company"], 32), size=9, bold=True, color="#0F172A")

            c.text(margin_x + 495, 70, "DEPARTMENT / ROLE", size=7, bold=True, color="#94A3B8")
            c.text(margin_x + 495, 84, _truncate(emp["department_role"], 30), size=9, bold=True, color="#0F172A")

            c.text(margin_x + 680, 70, "PERIOD", size=7, bold=True, color="#94A3B8")
            c.text(margin_x + 680, 84, _truncate(emp["period_label"], 18), size=9, bold=True, color="#0F172A")

            # 4 KPI Cards
            kpi_w = (content_w - 3 * 10) / 4.0
            kpis = [
                ("Total Work Hour", f"{summary['total_work_hours']} h", f"{summary['logged_days']} days - {summary['avg_hours_per_day']} h avg", "#E0F2FE", "#0284C7"),
                ("Leave & Absence", f"{summary['leave_days']} d", f"Leave {summary['on_leave_days']} - Half {summary['half_day_days']} - Missed {summary['missed_lectures']}", "#FEF3C7", "#D97706"),
                ("Public Holidays", f"{summary['holiday_days']} d", _truncate(", ".join(summary["holiday_labels"]) or "No holidays", 28), "#FCE7F3", "#DB2777"),
                ("Accounted Hours", f"{summary['total_accounted_hours']} h", f"Work {summary['total_work_hours']} h + L/H {summary['leave_holiday_hours']} h", "#0284C7", "#FFFFFF"),
            ]
            for idx, (label, val, sub, icon_bg, icon_fg) in enumerate(kpis):
                kx = margin_x + idx * (kpi_w + 10)
                c.rect(kx, 108, kpi_w, 42, fill="#FFFFFF", stroke="#E2E8F0", lw=0.8)
                c.rect(kx + 9, 117, 24, 24, fill=icon_bg)
                c.text(kx + 21, 132, label[0], size=10, bold=True, color=icon_fg, align="center")
                c.text(kx + 40, 123, label, size=8, bold=True, color="#334155")
                c.text(kx + 40, 136, _truncate(sub, 25), size=7, color="#94A3B8")
                c.text(kx + kpi_w - 10, 133, val, size=12, bold=True, color="#0F172A", align="right")

            table_top = 162.0
        else:
            c.text(margin_x, 26, f"Timesheet - {emp['full_name']} ({emp['employee_id']})", size=11, bold=True, color="#0F172A")
            c.text(page_w - margin_x, 26, emp["period_label"], size=9.5, bold=True, color="#0284C7", align="right")
            table_top = 40.0

        # Draw Table Header Row
        c.rect(margin_x, table_top, content_w, 22, fill="#F8FAFC", stroke="#E2E8F0", lw=0.8)
        cx = margin_x
        for title, cw in cols:
            if title in ("WORK HOURS", "DAILY TOTAL"):
                c.text(cx + cw - 8, table_top + 14, title, size=7.2, bold=True, color="#64748B", align="right")
            else:
                c.text(cx + 7, table_top + 14, title, size=7.2, bold=True, color="#64748B")
            cx += cw

        pages.append(c)
        return c, table_top + 22.0

    canvas, y = new_page(True)
    bottom_limit = page_h - 46.0
    row_h = 20.0

    if not days:
        canvas.rect(margin_x, y, content_w, 34, fill="#FFFFFF", stroke="#E2E8F0", lw=0.7)
        canvas.text(margin_x + content_w / 2.0, y + 20, f"No timesheet records found for {emp['period_label']}.", size=9.5, color="#64748B", align="center")
        y += 34
    else:
        for day in days:
            entries = day["entries"]
            day_block_h = len(entries) * row_h
            if y + day_block_h > bottom_limit:
                canvas, y = new_page(False)

            day_start_y = y
            for idx, entry in enumerate(entries):
                r_type = entry.get("row_type", "work")
                cx = margin_x
                # Row background
                canvas.rect(margin_x, y, content_w, row_h, fill="#FFFFFF")

                # Tinted Work Hours cell
                hrs_x = margin_x + sum(c[1] for c in cols[:6])
                hrs_w = cols[6][1]
                tot_x = hrs_x + hrs_w
                tot_w = cols[7][1]

                hrs_bg = None
                hrs_fg = "#0F172A"
                if r_type == "weekend":
                    hrs_bg, hrs_fg = "#F1F5F9", "#94A3B8"
                elif r_type in ("leave", "missed"):
                    hrs_bg, hrs_fg = "#FEF9C3", "#A16207"
                elif r_type == "holiday":
                    hrs_bg, hrs_fg = "#FFE4E6", "#BE123C"
                elif r_type == "scheduled":
                    hrs_bg, hrs_fg = "#F8FAFC", "#64748B"

                if hrs_bg:
                    canvas.rect(hrs_x, y, hrs_w, row_h, fill=hrs_bg)

                if idx == 0:
                    canvas.text(cx + 7, y + 13, day["date_formatted"], size=8.2, bold=True, color="#0F172A")
                cx += cols[0][1]

                if idx == 0:
                    pill_bg = "#EEF2FF" if day["day_of_week"] == 5 else ("#E0F2FE" if day["day_of_week"] == 6 else "#F1F5F9")
                    pill_fg = "#4F46E5" if day["day_of_week"] == 5 else ("#0284C7" if day["day_of_week"] == 6 else "#475569")
                    canvas.rect(cx + 6, y + 4, 28, 12, fill=pill_bg)
                    canvas.text(cx + 20, y + 12.5, day["day_short"], size=7.5, bold=True, color=pill_fg, align="center")
                cx += cols[1][1]

                canvas.text(cx + 7, y + 13, _truncate(entry["project"], 24), size=8.0, bold=True, color="#0F172A")
                cx += cols[2][1]

                canvas.text(cx + 7, y + 13, _truncate(entry["task_category"], 19), size=8.0, color="#334155")
                cx += cols[3][1]

                canvas.text(cx + 7, y + 13, _truncate(entry["task_no"], 11), size=7.8, color="#475569")
                cx += cols[4][1]

                canvas.text(cx + 7, y + 13, _truncate(entry["task_title"], 48), size=8.0, color="#334155")
                cx += cols[5][1]

                canvas.text(hrs_x + hrs_w - 8, y + 13, f"{entry['work_hours']:.1f}", size=8.2, bold=True, color=hrs_fg, align="right")

                # Horizontal divider between entries in same day
                if idx < len(entries) - 1:
                    canvas.line(margin_x + cols[0][1] + cols[1][1], y + row_h, tot_x, y + row_h, color="#F1F5F9", lw=0.6)

                y += row_h

            # Daily total centered vertically over the day block
            tot_x = margin_x + sum(c[1] for c in cols[:7])
            tot_w = cols[7][1]
            tot_color = "#059669" if day["daily_status"] == "full" else ("#D97706" if day["daily_status"] == "partial" else "#94A3B8")
            mid_y = day_start_y + day_block_h / 2.0 + 3.5
            canvas.text(tot_x + tot_w / 2.0, mid_y, f"{day['daily_total']:.1f}", size=9.2, bold=True, color=tot_color, align="center")

            # Vertical cell separators + bottom day border
            canvas.rect(margin_x, day_start_y, content_w, day_block_h, stroke="#E2E8F0", lw=0.7)
            vx = margin_x
            for _, cw in cols[:-1]:
                vx += cw
                canvas.line(vx, day_start_y, vx, day_start_y + day_block_h, color="#F1F5F9", lw=0.6)

    # Footer total row
    if y + 24 > bottom_limit:
        canvas, y = new_page(False)
    canvas.rect(margin_x, y, content_w, 24, fill="#F8FAFC", stroke="#E2E8F0", lw=0.8)
    tot_x = margin_x + sum(c[1] for c in cols[:7])
    tot_w = cols[7][1]
    canvas.text(tot_x - 10, y + 15, "TOTAL LOGGED WORK HOURS", size=8.0, bold=True, color="#475569", align="right")
    canvas.line(tot_x, y, tot_x, y + 24, color="#E2E8F0", lw=0.8)
    canvas.text(tot_x + tot_w / 2.0, y + 15, f"{summary['total_work_hours']:.1f}", size=10.0, bold=True, color="#0F172A", align="center")

    return _finalize_pdf(pages, margin_x, page_w, page_h)


def _finalize_pdf(pages: list[_PdfCanvas], margin_x: float, page_w: float, page_h: float) -> bytes:
    total_pages = len(pages)
    for p_idx, p_canvas in enumerate(pages, start=1):
        p_canvas.text(margin_x, page_h - 14, "Generated by AttendEase Timesheet System", size=7.5, color="#94A3B8")
        p_canvas.text(page_w - margin_x, page_h - 14, f"Page {p_idx} of {total_pages}", size=7.5, color="#94A3B8", align="right")

    objects: list[bytes] = [b"<< /Type /Catalog /Pages 2 0 R >>"]
    page_obj_ids = []
    next_obj_id = 5
    page_entries: list[tuple[int, int, bytes]] = []
    for p_canvas in pages:
        p_id = next_obj_id
        c_id = next_obj_id + 1
        next_obj_id += 2
        page_obj_ids.append(p_id)
        compressed = zlib.compress(p_canvas.build_stream())
        page_entries.append((p_id, c_id, compressed))

    kids_str = " ".join(f"{pid} 0 R" for pid in page_obj_ids)
    objects.append(f"<< /Type /Pages /Kids [{kids_str}] /Count {len(page_obj_ids)} >>".encode("latin-1"))
    objects.append(b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>")
    objects.append(b"<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>")

    for _, c_id, stream_bytes in page_entries:
        page_dict = (
            f"<< /Type /Page /Parent 2 0 R /MediaBox [0 0 {int(page_w)} {int(page_h)}] "
            f"/Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents {c_id} 0 R >>"
        ).encode("latin-1")
        content_dict = (
            f"<< /Length {len(stream_bytes)} /Filter /FlateDecode >>\nstream\n".encode("latin-1")
            + stream_bytes
            + b"\nendstream"
        )
        objects.append(page_dict)
        objects.append(content_dict)

    out = io.BytesIO()
    out.write(b"%PDF-1.4\n%\xe2\xe3\xcf\xd3\n")
    offsets: list[int] = [0]
    for obj_id, body in enumerate(objects, start=1):
        offsets.append(out.tell())
        out.write(f"{obj_id} 0 obj\n".encode("latin-1"))
        out.write(body)
        out.write(b"\nendobj\n")

    xref_pos = out.tell()
    out.write(f"xref\n0 {len(objects) + 1}\n".encode("latin-1"))
    out.write(b"0000000000 65535 f \n")
    for off in offsets[1:]:
        out.write(f"{off:010d} 00000 n \n".encode("latin-1"))

    out.write(
        (
            f"trailer\n<< /Size {len(objects) + 1} /Root 1 0 R >>\n"
            f"startxref\n{xref_pos}\n%%EOF\n"
        ).encode("latin-1")
    )
    return out.getvalue()


def build_table_pdf(title: str, headers: list[str], rows: list[list[object]]) -> bytes:
    """Build a paginated A4 landscape PDF table with repeated headings."""
    if not headers:
        raise ValueError("A PDF export requires at least one column.")
    if any(len(row) != len(headers) for row in rows):
        raise ValueError("Every PDF export row must match its header count.")

    page_width = 842.0
    page_height = 595.0
    margin_x = 28.0
    table_width = page_width - margin_x * 2
    font_size = 7.0
    weights = [
        max(
            8,
            min(
                34,
                max(
                    len(str(header)),
                    max((len(str(row[index] or "")) for row in rows), default=0),
                ),
            ),
        )
        for index, header in enumerate(headers)
    ]
    weight_total = sum(weights)
    column_widths = [table_width * weight / weight_total for weight in weights]

    def wrap(value: object, max_chars: int, max_lines: int = 3) -> list[str]:
        words = str(value if value is not None else "").split()
        if not words:
            return [""]
        lines: list[str] = []
        current = ""
        for word in words:
            while len(word) > max_chars:
                if current:
                    lines.append(current)
                    current = ""
                lines.append(word[:max_chars])
                word = word[max_chars:]
            candidate = f"{current} {word}".strip()
            if len(candidate) > max_chars and current:
                lines.append(current)
                current = word
            else:
                current = candidate
        if current:
            lines.append(current)
        if len(lines) > max_lines:
            lines = lines[:max_lines]
            lines[-1] = _truncate(lines[-1], max_chars)
        return lines

    pages: list[_PdfCanvas] = []
    current_canvas: _PdfCanvas | None = None
    row_y = 0.0

    def start_page() -> _PdfCanvas:
        canvas = _PdfCanvas(page_width, page_height)
        canvas.rect(0, 0, page_width, page_height, fill="#FFFFFF")
        canvas.rect(0, 0, page_width, 5, fill="#0284C7")
        canvas.text(margin_x, 32, title, size=16, bold=True, color="#0F172A")
        canvas.text(margin_x, 50, "AttendEase report | Generated for authorized institutional use", size=8, color="#64748B")
        y = 67.0
        header_height = 34.0
        canvas.rect(margin_x, y, table_width, header_height, fill="#EAF3FA", stroke="#CBD5E1", lw=0.6)
        x = margin_x
        for index, header in enumerate(headers):
            width = column_widths[index]
            max_chars = max(6, int((width - 10) / (font_size * 0.51)))
            for line_index, line in enumerate(wrap(header, max_chars, 2)):
                canvas.text(x + 5, y + 13 + line_index * 9, line, size=font_size, bold=True, color="#0F172A")
            if index:
                canvas.line(x, y, x, y + header_height, color="#CBD5E1", lw=0.5)
            x += width
        pages.append(canvas)
        return canvas

    current_canvas = start_page()
    row_y = 101.0
    for row_index, row in enumerate(rows):
        cell_lines = []
        for index, value in enumerate(row):
            max_chars = max(6, int((column_widths[index] - 10) / (font_size * 0.51)))
            cell_lines.append(wrap(value, max_chars))
        row_height = max(22.0, max(len(lines) for lines in cell_lines) * 9.0 + 8.0)
        if row_y + row_height > page_height - 27:
            current_canvas = start_page()
            row_y = 101.0

        assert current_canvas is not None
        fill = "#FFFFFF" if row_index % 2 == 0 else "#F7FAFC"
        current_canvas.rect(margin_x, row_y, table_width, row_height, fill=fill, stroke="#E2E8F0", lw=0.45)
        x = margin_x
        for index, lines in enumerate(cell_lines):
            width = column_widths[index]
            for line_index, line in enumerate(lines):
                current_canvas.text(
                    x + 5,
                    row_y + 13 + line_index * 9,
                    line,
                    size=font_size,
                    color="#334155",
                )
            if index:
                current_canvas.line(x, row_y, x, row_y + row_height, color="#E2E8F0", lw=0.45)
            x += width
        row_y += row_height

    return _finalize_pdf(pages, margin_x, page_width, page_height)


def build_admin_timesheet_summary_pdf(payload: dict) -> bytes:
    """Build a multi-page A4 Landscape PDF for the Admin All-Faculties Timesheet Summary."""
    period = payload["period"]
    summary = payload["summary"]
    items = payload["items"]

    page_w, page_h = 842.0, 595.0
    margin_x = 28.0
    content_w = page_w - 2 * margin_x  # 786.0

    cols = [
        ("FACULTY", 136.0),
        ("DEPARTMENT", 120.0),
        ("WORK HOURS", 66.0),
        ("LEAVE DAYS", 62.0),
        ("HOLIDAYS", 54.0),
        ("ACCOUNTED HRS", 76.0),
        ("DAYS WORKED", 68.0),
        ("AVG HRS / DAY", 68.0),
        ("SESSIONS", 62.0),
        ("LAST LOG", 74.0),
    ]

    pages: list[_PdfCanvas] = []

    def new_page(is_first: bool) -> tuple[_PdfCanvas, float]:
        c = _PdfCanvas(page_w, page_h)
        c.rect(0, 0, page_w, 5, fill="#0284C7")
        if is_first:
            c.text(margin_x, 30, "Timesheet", size=17, bold=True, color="#0F172A")
            c.text(margin_x, 43, f"AttendEase > Report > Timesheet   ({period['period_label']})", size=8.5, color="#64748B")

            kpi_w = (content_w - 3 * 10) / 4.0
            kpis = [
                ("Total Work Hour", f"{summary['total_work_hours']} h", "#E0F2FE", "#0284C7"),
                ("Leave & Absence", f"{summary['total_leave_days']} d", "#FEF3C7", "#D97706"),
                ("Public Holiday", f"{summary['total_holiday_days']} d", "#FCE7F3", "#DB2777"),
                ("Total Accounted Hours", f"{summary['total_accounted_hours']} h", "#0284C7", "#FFFFFF"),
            ]
            for idx, (label, val, icon_bg, icon_fg) in enumerate(kpis):
                kx = margin_x + idx * (kpi_w + 10)
                c.rect(kx, 56, kpi_w, 38, fill="#FFFFFF", stroke="#E2E8F0", lw=0.8)
                c.rect(kx + 9, 64, 22, 22, fill=icon_bg)
                c.text(kx + 20, 78, label[0], size=9.5, bold=True, color=icon_fg, align="center")
                c.text(kx + 38, 78, label, size=8.2, bold=True, color="#334155")
                c.text(kx + kpi_w - 10, 79, val, size=11.5, bold=True, color="#0F172A", align="right")
            table_top = 106.0
        else:
            c.text(margin_x, 26, "Timesheet - All Faculties Summary", size=11, bold=True, color="#0F172A")
            c.text(page_w - margin_x, 26, period["period_label"], size=9.5, bold=True, color="#0284C7", align="right")
            table_top = 40.0

        c.rect(margin_x, table_top, content_w, 22, fill="#F8FAFC", stroke="#E2E8F0", lw=0.8)
        cx = margin_x
        for title, cw in cols:
            c.text(cx + 7, table_top + 14, title, size=7.0, bold=True, color="#64748B")
            cx += cw
        pages.append(c)
        return c, table_top + 22.0

    canvas, y = new_page(True)
    bottom_limit = page_h - 46.0
    row_h = 24.0

    if not items:
        canvas.rect(margin_x, y, content_w, 34, fill="#FFFFFF", stroke="#E2E8F0", lw=0.7)
        canvas.text(margin_x + content_w / 2.0, y + 20, f"No faculty records found for {period['period_label']}.", size=9.5, color="#64748B", align="center")
        y += 34
    else:
        for item in items:
            if y + row_h > bottom_limit:
                canvas, y = new_page(False)
            canvas.rect(margin_x, y, content_w, row_h, fill="#FFFFFF", stroke="#F1F5F9", lw=0.6)
            cx = margin_x
            canvas.text(cx + 7, y + 10.5, _truncate(item["full_name"], 22), size=8.0, bold=True, color="#0F172A")
            canvas.text(cx + 7, y + 20.0, _truncate(item["employee_id"], 18), size=7.0, color="#64748B")
            cx += cols[0][1]

            canvas.text(cx + 7, y + 15, _truncate(item["department_name"], 21), size=7.8, color="#334155")
            cx += cols[1][1]

            canvas.text(cx + 7, y + 15, f"{item['work_hours']:.1f}", size=8.0, color="#0F172A")
            cx += cols[2][1]

            canvas.text(cx + 7, y + 15, f"{item['leave_days']}", size=8.0, color="#334155" if item["leave_days"] else "#94A3B8")
            cx += cols[3][1]

            canvas.text(cx + 7, y + 15, f"{item['holidays']}", size=8.0, color="#334155")
            cx += cols[4][1]

            canvas.text(cx + 7, y + 15, f"{item['accounted_hours']:.1f}", size=8.0, bold=True, color="#0F172A")
            cx += cols[5][1]

            canvas.text(cx + 7, y + 15, f"{item['days_worked']} / {item['working_days']}", size=8.0, color="#334155")
            cx += cols[6][1]

            canvas.text(cx + 7, y + 15, f"{item['avg_hours_per_day']:.1f}", size=8.0, color="#334155")
            cx += cols[7][1]

            canvas.text(cx + 7, y + 15, f"{item['tasks_logged']}", size=8.0, color="#334155")
            cx += cols[8][1]

            canvas.text(cx + 7, y + 15, item["last_log_date"], size=8.0, color="#334155")
            y += row_h

    if y + 24 > bottom_limit:
        canvas, y = new_page(False)
    canvas.rect(margin_x, y, content_w, 24, fill="#F1F5F9", stroke="#E2E8F0", lw=0.8)
    cx = margin_x
    canvas.text(cx + 7, y + 15, f"TOTAL FOR {summary['faculty_count']} FACULTIES", size=7.8, bold=True, color="#0F172A")
    cx += cols[0][1] + cols[1][1]
    canvas.text(cx + 7, y + 15, f"{summary['total_work_hours']:.1f}", size=8.2, bold=True, color="#0F172A")
    cx += cols[2][1]
    canvas.text(cx + 7, y + 15, f"{summary['total_leave_days']}", size=8.2, bold=True, color="#0F172A")
    cx += cols[3][1]
    canvas.text(cx + 7, y + 15, f"{summary['total_holiday_days']}", size=8.2, bold=True, color="#0F172A")
    cx += cols[4][1]
    canvas.text(cx + 7, y + 15, f"{summary['total_accounted_hours']:.1f}", size=8.2, bold=True, color="#0F172A")
    cx += cols[5][1]
    canvas.text(cx + 7, y + 15, f"{summary['total_days_worked']} / {summary['total_working_days']}", size=8.2, bold=True, color="#0F172A")
    cx += cols[6][1]
    canvas.text(cx + 7, y + 15, f"{summary['overall_avg_hours_per_day']:.1f}", size=8.2, bold=True, color="#0F172A")
    cx += cols[7][1]
    canvas.text(cx + 7, y + 15, f"{summary['total_tasks_logged']}", size=8.2, bold=True, color="#0F172A")

    return _finalize_pdf(pages, margin_x, page_w, page_h)
