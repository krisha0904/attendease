import pytest

import main
from timesheet_export import build_table_xlsx, read_xlsx_rows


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


def test_csv_download_routes_are_not_registered():
    paths = {route.path for route in main.app.routes}

    assert "/admin/reports/attendance.csv" not in paths
    assert "/admin/reports/attendance-audit/export-csv" not in paths
    assert "/admin/export/{dataset}" not in paths
    assert "/admin/export/{dataset}.xlsx" in paths
