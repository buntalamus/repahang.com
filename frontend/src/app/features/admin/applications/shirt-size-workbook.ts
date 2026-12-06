import { Workbook, type Row } from 'exceljs';

export interface ShirtSizeApplication {
  id: number;
  name: string;
  district: string;
  size: string;
  status: string;
  type: string;
}

const orderSizes = ['XS', 'S', 'M', 'L', 'XL', 'XXL', 'XXXL', '4XL', '5XL'];
const missingSize = 'Tiada Saiz';
const unknownSize = 'Perlu Semak';
const aliases: Record<string, string> = { '2XL': 'XXL', '3XL': 'XXXL', XXXXL: '4XL', XXXXXL: '5XL' };

function orderSize(raw: string): string {
  const size = raw.trim().toUpperCase().replace(/\s+/g, '');
  if (!size) return missingSize;
  const normalized = aliases[size] ?? size;
  return orderSizes.includes(normalized) ? normalized : unknownSize;
}

function styleHeader(row: Row): void {
  row.height = 24;
  row.eachCell(cell => {
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF065F46' } };
    cell.alignment = { vertical: 'middle' };
  });
}

export function buildShirtSizeWorkbook(applications: readonly ShirtSizeApplication[], year: string, applicationType: string): Workbook {
  const workbook = new Workbook();
  const summary = workbook.addWorksheet('Ringkasan Saiz', { views: [{ state: 'frozen', ySplit: 5 }] });
  const detail = workbook.addWorksheet('Senarai Saiz Baju', { views: [{ state: 'frozen', ySplit: 1 }] });
  detail.columns = [
    { header: 'Bil.', width: 7 },
    { header: 'No. Permohonan', width: 18 },
    { header: 'Nama Pemohon', width: 52 },
    { header: 'PBD / Daerah', width: 42 },
    { header: 'Saiz Baju', width: 16 },
    { header: 'Status Permohonan', width: 25 },
    { header: 'Saiz Direkodkan', width: 20 },
    { header: 'Jenis Permohonan', width: 34 },
  ];
  styleHeader(detail.getRow(1));

  const counts = new Map<string, { approved: number; rejected: number; total: number }>();
  applications.forEach((application, index) => {
    const size = orderSize(application.size);
    detail.addRow([index + 1, application.id, application.name, application.district,
      size, application.status, application.size, application.type]);

    const count = counts.get(size) ?? { approved: 0, rejected: 0, total: 0 };
    count.total++;
    if (application.status === 'Diluluskan') count.approved++;
    if (application.status === 'Ditolak') count.rejected++;
    counts.set(size, count);
  });
  detail.autoFilter = `A1:H${detail.rowCount}`;

  summary.columns = [{ width: 27 }, { width: 17 }, { width: 23 }, { width: 15 }, { width: 16 }];
  summary.mergeCells('A1:E1');
  summary.getCell('A1').value = `Saiz Baju · ${applicationType} · ${year}`;
  styleHeader(summary.getRow(1));
  summary.mergeCells('A2:E2');
  summary.getCell('A2').value = `${applications.length} permohonan mengikut carian dan penapis semasa`;
  summary.mergeCells('A3:B3');
  summary.getCell('A3').value = 'Jumlah helai diluluskan dengan saiz sah';
  summary.getRow(3).font = { bold: true };
  summary.getRow(5).values = ['Saiz Baju', 'Diluluskan', 'Menunggu / Lain-lain', 'Ditolak', 'Jumlah Rekod'];
  styleHeader(summary.getRow(5));

  const sizes = [...orderSizes, missingSize, unknownSize];
  const lastDetailRow = Math.max(2, detail.rowCount);
  const sizeRange = `'${detail.name}'!$E$2:$E$${lastDetailRow}`;
  const statusRange = `'${detail.name}'!$F$2:$F$${lastDetailRow}`;
  for (const size of sizes) {
    const { approved, rejected, total } = counts.get(size) ?? { approved: 0, rejected: 0, total: 0 };
    const row = summary.addRow([size]);
    const n = row.number;
    row.getCell(2).value = { formula: `COUNTIFS(${sizeRange},A${n},${statusRange},B$5)`, result: approved };
    row.getCell(3).value = { formula: `E${n}-B${n}-D${n}`, result: total - approved - rejected };
    row.getCell(4).value = { formula: `COUNTIFS(${sizeRange},A${n},${statusRange},D$5)`, result: rejected };
    row.getCell(5).value = { formula: `COUNTIF(${sizeRange},A${n})`, result: total };
  }

  const totals = summary.addRow(['Jumlah']);
  const approved = applications.filter(application => application.status === 'Diluluskan').length;
  const rejected = applications.filter(application => application.status === 'Ditolak').length;
  const lastSizeRow = totals.number - 1;
  [approved, applications.length - approved - rejected, rejected, applications.length].forEach((count, index) => {
    const column = ['B', 'C', 'D', 'E'][index];
    totals.getCell(column).value = { formula: `SUM(${column}6:${column}${lastSizeRow})`, result: count };
  });
  styleHeader(totals);
  const invalidApproved = (counts.get(missingSize)?.approved ?? 0) + (counts.get(unknownSize)?.approved ?? 0);
  const lastOrderSizeRow = 5 + orderSizes.length;
  const orderTotal = summary.getCell('C3');
  orderTotal.value = { formula: `SUM(B6:B${lastOrderSizeRow})`, result: approved - invalidApproved };
  orderTotal.alignment = { horizontal: 'center' };

  return workbook;
}
