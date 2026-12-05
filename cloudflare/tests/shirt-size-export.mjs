import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const frontend = new URL('../../frontend/', import.meta.url).pathname;
const directory = mkdtempSync(join(frontend, 'node_modules/shirt-size-export-'));
const entry = join(directory, 'export.mjs');
const require = createRequire(entry);
const { Workbook } = require('exceljs');

try {
  await build({
    stdin: {
      contents: `import '@angular/compiler';
        export { AdminApplicationsComponent } from './src/app/features/admin/applications/applications.component';`,
      resolveDir: frontend,
      loader: 'ts',
    },
    outfile: entry,
    bundle: true,
    platform: 'node',
    format: 'esm',
    external: ['@angular/*', 'rxjs', 'rxjs/*'],
    tsconfig: join(frontend, 'tsconfig.json'),
    banner: { js: "import {createRequire as nodeRequire} from 'node:module'; const require = nodeRequire(import.meta.url);" },
  });
  const { AdminApplicationsComponent } = await import(pathToFileURL(entry));
  const notifications = [];
  const screen = new AdminApplicationsComponent({}, {
    success: message => notifications.push(message),
    error: message => assert.fail(message),
  }, {});
  screen.loading = false;
  screen.yearFilter = '2027';
  screen.districtFilter = 'Pekan';
  screen.searchQuery = 'Ujian';
  const fixtures = [
    [' m ', 'Lengkap'], ['M', 'Menunggu PP Daerah'], ['m', 'Ditolak'],
    ['2XL', 'Admin Diluluskan'], [' XXL ', 'Approved'], ['3XL', 'Menunggu Admin'],
    ['', 'Lengkap'], ['CUSTOM', 'Lengkap'], ['4XL', 'Lengkap'],
    ['S', 'Ditolak'], ['XL', 'Lengkap'], ['XS', 'Menunggu Admin'],
  ];
  screen.applications = fixtures.map(([saiz_baju, status], index) => ({
    id: index + 1, nama_penuh: index === 0 ? '=Ujian Sintetik' : `Ujian ${index + 1}`,
    district_nama: 'Pekan', jenis_borang: 'pengadil_berdaftar', jenis_pengadil: 'Pengadil Negeri',
    saiz_baju, status, tahun_permohonan: 2027,
  }));
  const example = screen.applications[0];
  screen.applications.push(
    { ...example, id: 13, district_nama: 'Kuantan' },
    { ...example, id: 14, nama_penuh: 'Luar Carian' },
    { ...example, id: 15, tahun_permohonan: 2026 },
  );
  screen.applyFilter();
  assert.equal(screen.paged.length, 10);

  const downloads = [];
  let blob;
  const { document, setTimeout } = globalThis;
  const { createObjectURL, revokeObjectURL } = URL;
  globalThis.document = { createElement: () => ({ click() { downloads.push(this.download); } }) };
  globalThis.setTimeout = callback => { callback(); return 0; };
  URL.createObjectURL = file => { blob = file; return 'blob:shirt-size-test'; };
  URL.revokeObjectURL = () => {};
  try {
    const pending = screen.downloadShirtSizes();
    await screen.downloadShirtSizes();
    await pending;
    assert.deepEqual(downloads, ['Senarai_Saiz_Baju_Pengadil_Berdaftar_2027.xlsx']);
    assert.match(notifications[0], /12 permohonan/);

    const data = await blob.arrayBuffer();
    const workbook = new Workbook();
    await workbook.xlsx.load(data);
    const summary = workbook.getWorksheet('Ringkasan Saiz');
    const detail = workbook.getWorksheet('Senarai Saiz Baju');
    assert.equal(detail.rowCount, 13, 'all filtered pages and only the selected session');
    assert.equal(detail.getCell('C2').value, '=Ujian Sintetik', 'names remain literal text');
    assert.equal(detail.getCell('E5').value, 'XXL');
    assert.equal(detail.getCell('G5').value, '2XL');
    assert.equal(detail.getCell('F3').value, 'Menunggu PP Daerah');
    assert.equal(detail.getCell('H2').value, 'Pengadil Berdaftar');
    const counts = size => {
      const row = summary.getRows(6, summary.rowCount - 5).find(row => row.getCell(1).value === size);
      return [2, 3, 4, 5].map(column => row.getCell(column).result);
    };
    assert.deepEqual(counts('M'), [1, 1, 1, 3]);
    assert.deepEqual(counts('XXL'), [2, 0, 0, 2]);
    assert.deepEqual(counts('XXXL'), [0, 1, 0, 1]);
    assert.deepEqual(counts('Tiada Saiz'), [1, 0, 0, 1]);
    assert.deepEqual(counts('Perlu Semak'), [1, 0, 0, 1]);
    assert.deepEqual(counts('Jumlah'), [7, 3, 2, 12]);
    assert.equal(summary.getCell('C3').result, 5, 'approved shirts exclude missing and unrecognized sizes');
    assert.match(summary.getCell('B8').formula, /COUNTIFS\('Senarai Saiz Baju'!\$E\$2:\$E\$13/);
    if (process.env.SHIRT_SIZE_EXPORT_PREVIEW) writeFileSync(process.env.SHIRT_SIZE_EXPORT_PREVIEW, Buffer.from(data));

    screen.statusFilter = 'Diluluskan';
    screen.applyFilter();
    await screen.downloadShirtSizes();
    const approvedOnly = new Workbook();
    await approvedOnly.xlsx.load(await blob.arrayBuffer());
    assert.equal(approvedOnly.getWorksheet('Senarai Saiz Baju').rowCount, 8);
    screen.statusFilter = 'all';
    for (const [tab, type, label, size, formLabel = label] of [
      ['penilai', 'penilai_berdaftar', 'Penilai Pengadil Berdaftar', 'XXL'],
      ['pp', 'penilai_berdaftar', 'Permohonan PP', 'S', 'Pembaharuan Tahunan RA'],
      ['kelas3', 'kelas3_fam', 'Kelas III FAM', ''],
      ['kelas1', 'ujian_kelas1_fam', 'Ujian Kelas I FAM', 'M'],
    ]) {
      screen.activeTab = tab;
      screen.applications = [{ ...example, jenis_borang: type, jenis_permohonan: formLabel, saiz_baju: size }];
      screen.applyFilter();
      await screen.downloadShirtSizes();
      const otherTab = new Workbook();
      await otherTab.xlsx.load(await blob.arrayBuffer());
      assert.equal(downloads.at(-1), `Senarai_Saiz_Baju_${label.replaceAll(' ', '_')}_2027.xlsx`);
      assert.equal(otherTab.getWorksheet('Ringkasan Saiz').getCell('A1').value, `Saiz Baju · ${label} · 2027`);
      assert.equal(otherTab.getWorksheet('Ringkasan Saiz').getCell('C3').result, size ? 1 : 0);
      assert.equal(otherTab.getWorksheet('Senarai Saiz Baju').getCell('E2').value, size || 'Tiada Saiz');
      assert.equal(otherTab.getWorksheet('Senarai Saiz Baju').getCell('H2').value, formLabel);
    }
    assert.equal(downloads.length, 6);
  } finally {
    Object.assign(globalThis, { document, setTimeout });
    Object.assign(URL, { createObjectURL, revokeObjectURL });
  }
  console.log('Shirt size export: all filtered pages, status, normalization, missing sizes and approved order totals passed.');
} finally {
  rmSync(directory, { recursive: true, force: true });
}
