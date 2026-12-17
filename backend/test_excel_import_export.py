import pytest

import main
from timesheet_export import build_table_pdf, build_table_xlsx, read_xlsx_rows


def test_table_xlsx_round_trips_as_excel_rows():
    workbook = build_table_xlsx(
        "Faculty",
        ["Full Name", "Email", "Employee ID"],
        [["Faculty One", "faculty@example.edu", "00123"]],
    )

    assert read_xlsx_rows(workbook) == [
        ["Full Name", "Email", "Employee ID"],
        ["Faculty One", "faculty@example.edu", "00123"],
    ]


def test_xlsx_reader_rejects_non_workbooks():
    with pytest.raises(ValueError, match="valid Excel workbook"):
        read_xlsx_rows(b"not an Excel workbook")


def test_table_pdf_has_pdf_signature_and_complete_document():
    document = build_table_pdf(
        "Faculty Directory",
        ["Name", "Employee ID"],
        [[f"Faculty {index}", f"{index:05d}"] for index in range(35)],
    )

    assert document.startswith(b"%PDF-1.4")
    assert document.rstrip().endswith(b"%%EOF")
    assert b"/Count 2" in document


def test_export_routes_offer_pdf_and_excel_formats():
    paths = {route.path for route in main.app.routes}

    assert "/admin/reports/attendance.xlsx" in paths
    assert "/admin/reports/attendance.pdf" in paths
    assert "/admin/reports/attendance-audit/export.xlsx" in paths
    assert "/admin/reports/attendance-audit/export.pdf" in paths
    assert "/admin/export/{dataset}.xlsx" in paths
    assert "/admin/export/{dataset}.pdf" in paths
