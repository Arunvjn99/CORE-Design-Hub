"""Regenerates tracker/CORE-Design-Hub-Tracker.xlsx from tracker/tasks.json."""
import json, pathlib
from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill, Alignment
from openpyxl.formatting.rule import CellIsRule

here = pathlib.Path(__file__).parent
data = json.loads((here / "tasks.json").read_text())
wb = Workbook()
head = Font(bold=True, color="FFFFFF"); fill = PatternFill("solid", fgColor="1F3A5F")
green = PatternFill("solid", fgColor="C6EFCE"); amber = PatternFill("solid", fgColor="FFEB9C"); red = PatternFill("solid", fgColor="FFC7CE")

def sheet(ws, cols, rows, widths):
    ws.append(cols)
    for c in ws[1]: c.font, c.fill = head, fill
    for r in rows: ws.append(r)
    for i, w in enumerate(widths): ws.column_dimensions[chr(65 + i)].width = w
    ws.freeze_panes = "A2"
    col = chr(64 + len(cols)); rng = f"{col}2:{col}{len(rows)+1}"
    ws.conditional_formatting.add(rng, CellIsRule(operator="equal", formula=['"Done"'], fill=green))
    ws.conditional_formatting.add(rng, CellIsRule(operator="equal", formula=['"Pass"'], fill=green))
    ws.conditional_formatting.add(rng, CellIsRule(operator="equal", formula=['"In progress"'], fill=amber))
    ws.conditional_formatting.add(rng, CellIsRule(operator="equal", formula=['"Fail"'], fill=red))
    ws.conditional_formatting.add(rng, CellIsRule(operator="equal", formula=['"Built – owner check"'], fill=PatternFill("solid", fgColor="DDEBF7")))
    ws.conditional_formatting.add(rng, CellIsRule(operator="equal", formula=['"Planned"'], fill=PatternFill("solid", fgColor="EDE7F6")))
    for row in ws.iter_rows(min_row=2):
        for c in row: c.alignment = Alignment(wrap_text=True, vertical="top")

s = wb.active; s.title = "Summary"
s.append(["CORE Design Hub — build tracker"]); s["A1"].font = Font(bold=True, size=14)
s.append([]); s.append(["Sheet", "Done", "Total", "% done"])
for c in s[3]: c.font, c.fill = head, fill
for name, key, col in [("Plan", "plan", "E"), ("Test cases", "tests", "D"), ("Checklist", "checklist", "C"), ("Work log", "log", "D")]:
    n = len(data[key]) + 1
    r = s.max_row + 1
    s.append([name, f'=COUNTIF(\'{name}\'!{col}2:{col}{n},"Done")', f"=COUNTA('{name}'!A2:A{n})", f"=IFERROR(B{r}/C{r},0)"])
    s[f"D{r}"].number_format = "0%"
s.column_dimensions["A"].width = 18
sheet(wb.create_sheet("Plan"), ["ID", "Day", "Area", "Task", "Status"], data["plan"], [8, 8, 14, 70, 12])
sheet(wb.create_sheet("Test cases"), ["ID", "Area", "Test", "Status"], data["tests"], [8, 10, 70, 12])
sheet(wb.create_sheet("Checklist"), ["Area", "Item", "Status"], data["checklist"], [10, 60, 12])
sheet(wb.create_sheet("Work log"), ["When", "Item", "What was done / next", "Status"], data["log"], [18, 14, 80, 12])
if data.get("runs"):
    sheet(wb.create_sheet("Test runs"), ["Date", "Suite", "Scope", "Result / output", "Status"], data["runs"], [12, 22, 50, 70, 14])
if data.get("issues"):
    sheet(wb.create_sheet("Open issues"), ["ID", "Issue", "Cause", "Owner", "Next step", "Status"], data["issues"], [8, 26, 60, 10, 60, 10])
# Area summary: done / total per area of the plan
a = wb.create_sheet("Area summary")
a.append(["Area", "Done", "Total", "% done"])
for c in a[1]: c.font, c.fill = head, fill
areas = {}
for r in data["plan"]:
    t = areas.setdefault(r[2], [0, 0]); t[1] += 1; t[0] += r[-1] == "Done"
for name, (done, total) in sorted(areas.items()):
    a.append([name, done, total, done / total if total else 0])
    a.cell(row=a.max_row, column=4).number_format = "0%"
a.column_dimensions["A"].width = 18
wb.save(here / "CORE-Design-Hub-Tracker.xlsx")
print("tracker written")
