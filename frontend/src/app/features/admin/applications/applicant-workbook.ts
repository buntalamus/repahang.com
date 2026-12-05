import { Workbook } from 'exceljs';

export interface ApplicantExportRow {
  id: number;
  nama_penuh: string | null;
  no_kp: string | null;
  district_nama: string | null;
  emel: string | null;
  no_telefon: string | null;
  jenis_permohonan: string | null;
  status: string | null;
  status_ujian: string | null;
  tarikh_hantar: string | null;
  payment_amount: string | number | null;
  payment_received_sen: number | null;
  payment_paid_on: string | null;
  url_resit: string | null;
}

export function buildApplicantWorkbook(rows: readonly ApplicantExportRow[], year: string, category: string): Workbook {
  const workbook = new Workbook();
  const sheet = workbook.addWorksheet('Senarai Pemohon', { views: [{ state: 'frozen', ySplit: 2 }] });
  sheet.columns = [17, 40, 18, 28, 32, 17, 32, 15, 22, 20, 22, 17, 22, 20, 15].map(width => ({ width }));
  sheet.mergeCells('A1:O1');
  sheet.getCell('A1').value = `${category} · Sesi ${year}`;
  sheet.getRow(2).values = ['No. Permohonan', 'Nama Pemohon', 'No. KP', 'PBD / Daerah', 'Emel', 'No. Telefon',
    'Jenis Permohonan', 'Sesi', 'Status Permohonan', 'Keputusan Ujian', 'Tarikh Hantar', 'Yuran (RM)',
    'Bayaran Disahkan (RM)', 'Tarikh Bayaran', 'Resit'];
  sheet.getRow(2).font = { bold: true };
  for (const row of rows) {
    const fee = row.payment_amount == null ? null : Number(row.payment_amount);
    sheet.addRow([row.id, row.nama_penuh, row.no_kp && String(row.no_kp), row.district_nama, row.emel,
      row.no_telefon && String(row.no_telefon), row.jenis_permohonan, Number(year), row.status, row.status_ujian,
      row.tarikh_hantar, Number.isFinite(fee) ? fee : null,
      row.payment_received_sen == null ? null : row.payment_received_sen / 100,
      row.payment_paid_on, row.url_resit ? 'Ada' : 'Tiada']);
  }
  sheet.getColumn(12).numFmt = '#,##0.00';
  sheet.getColumn(13).numFmt = '#,##0.00';
  sheet.autoFilter = `A2:O${sheet.rowCount}`;
  return workbook;
}
