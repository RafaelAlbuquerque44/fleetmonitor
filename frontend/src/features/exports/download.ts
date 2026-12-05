import { toCsv, type Dataset, type ExportData, type ExportFormat } from "./data";

function save(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export async function downloadExport(data: ExportData, dataset: Dataset, format: ExportFormat): Promise<void> {
  const date = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" })
    .formatToParts(new Date());
  const part = (type: Intl.DateTimeFormatPartTypes) => date.find((item) => item.type === type)?.value;
  const year = part("year");
  const month = part("month");
  const day = part("day");
  if (!year || !month || !day) throw new Error("Não foi possível gerar a data do arquivo.");
  const filename = `fleetmonitor-${dataset}-${year}-${month}-${day}`;
  if (format === "csv") {
    save(new Blob([toCsv(data)], { type: "text/csv;charset=utf-8" }), `${filename}.csv`);
    return;
  }
  if (format === "xlsx") {
    const ExcelJS = await import("exceljs");
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet(data.title);
    sheet.addRow(data.columns);
    for (const row of data.rows) sheet.addRow(row);
    sheet.getRow(1).font = { bold: true };
    sheet.views = [{ state: "frozen", ySplit: 1 }];
    sheet.columns.forEach((column) => { column.width = 22; });
    const buffer = await workbook.xlsx.writeBuffer();
    save(new Blob([buffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), `${filename}.xlsx`);
    return;
  }
  const [{ jsPDF }, { default: autoTable }] = await Promise.all([import("jspdf"), import("jspdf-autotable")]);
  const pdf = new jsPDF({ orientation: "landscape", unit: "mm", format: "a4" });
  const pageWidth = pdf.internal.pageSize.getWidth();
  const pageHeight = pdf.internal.pageSize.getHeight();
  const emittedAt = new Date().toLocaleString("pt-BR");

  // Cabeçalho corporativo FleetMonitor
  pdf.setFillColor(20, 29, 22);
  pdf.rect(0, 0, pageWidth, 26, "F");
  pdf.setFillColor(196, 243, 107);
  pdf.rect(0, 26, pageWidth, 1.5, "F");

  pdf.setTextColor(196, 243, 107);
  pdf.setFont("helvetica", "bold");
  pdf.setFontSize(15);
  pdf.text("FLEETMONITOR ERP", 14, 12);

  pdf.setTextColor(226, 234, 228);
  pdf.setFont("helvetica", "normal");
  pdf.setFontSize(9.5);
  pdf.text(`Relatório Executivo — ${data.title}`, 14, 19.5);

  pdf.setFontSize(8.5);
  pdf.text(`Emitido em: ${emittedAt}`, pageWidth - 14, 12, { align: "right" });
  pdf.text(`Registros: ${data.rows.length}`, pageWidth - 14, 19.5, { align: "right" });

  autoTable(pdf, {
    startY: 33,
    margin: { bottom: 18 },
    head: [data.columns],
    body: data.rows.map((row) => row.map((cell) => (cell === null ? "" : String(cell)))),
    styles: { fontSize: 8.5, overflow: "linebreak", cellPadding: 2.5 },
    headStyles: { fillColor: [23, 34, 28], textColor: [196, 243, 107], fontStyle: "bold" },
    alternateRowStyles: { fillColor: [247, 249, 246] },
    didDrawPage: (hookData) => {
      const totalPages = pdf.getNumberOfPages();
      pdf.setDrawColor(218, 226, 216);
      pdf.line(14, pageHeight - 12, pageWidth - 14, pageHeight - 12);
      pdf.setFontSize(7.5);
      pdf.setTextColor(110, 120, 114);
      pdf.text(
        `FleetMonitor ERP • Carimbo de Autenticidade: ${filename.toUpperCase()} • ${emittedAt}`,
        14,
        pageHeight - 7,
      );
      pdf.text(
        `Página ${hookData.pageNumber} de ${totalPages}`,
        pageWidth - 14,
        pageHeight - 7,
        { align: "right" },
      );
    },
  });

  pdf.save(`${filename}.pdf`);
}
