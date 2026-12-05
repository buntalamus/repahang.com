import assert from 'node:assert/strict';
import { bundle, openDatabase, sessionCookie } from './_harness.mjs';

const { adminApplicationPayments, adminApplications } = await bundle(`
  export { adminApplicationPayments } from '../src/application-payments';
  export { adminApplications } from '../src/applications';
`);
const { db, DB, close } = openDatabase(['0019_annual_seminar_attendance']);
const env = { DB, STAGING_AUTH_ENABLED: '1', STAGING_WRITES_ENABLED: '1' };
const userId = role => db.prepare('SELECT id FROM users WHERE role=? AND aktif=1 LIMIT 1').get(role).id;

try {
  const admin = userId('Admin');
  const referee = userId('Pengadil');
  const pp = userId('PP Daerah');
  const [adminCookie, ppCookie] = await Promise.all([sessionCookie(db, admin), sessionCookie(db, pp)]);
  const request = (route, body, cookie = adminCookie) => new Request(`https://refpahang.example/api/${route}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { Cookie: cookie, 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const payments = (query = '', body, cookie = adminCookie, bindings = env) =>
    adminApplicationPayments(request(`admin-application-payments.php${query}`, body, cookie), bindings);
  const add = (user, form, receipt, fee) => Number(db.prepare(`INSERT INTO permohonan
    (user_id,nama_penuh,tahun_permohonan,jenis_borang,jenis_pengadil,payment_receipt_url,payment_amount,
      no_kp,emel,no_telefon,jantina,alamat1,poskod,daerah,negeri,status_kerja,nama_waris,hubungan_waris,telefon_waris)
    VALUES(?,'Pemohon Ujian',2098,?,'Pengadil Negeri',?,?,'000101000001','','','Lelaki','Alamat ujian',
      '26000','Rompin','Pahang','Bekerja','Waris ujian','Saudara','')`).run(user, form, receipt, fee).lastInsertRowid);
  const ppId = add(pp, 'penilai_berdaftar', '/uploads/resit-ujian.pdf', '80.00');
  const refId = add(referee, 'pengadil_berdaftar', null, '95.00');
  const examId = add(pp, 'ujian_bertulis', null, '25.00');
  const byYear = async (year, basis) => {
    const response = await payments(`?year=${year}&basis=${basis}`);
    assert.equal(response.status, 200);
    return (await response.json()).data.byCategory;
  };
  const ppRow = async () => {
    const response = await adminApplications(request('admin-applications.php?year=2098&type=pp'), env);
    assert.equal(response.status, 200);
    return (await response.json()).applications.find(row => row.id === ppId);
  };
  const save = (id, reviewId, amount, date) => payments('', {
    id, review_id: reviewId, amount_sen: amount, paid_on: date,
  });
  const payload = { id: ppId, review_id: 0, amount_sen: 8050, paid_on: '2025-12-31' };
  assert.equal((await payments('', undefined, '')).status, 401);
  assert.equal((await payments('', undefined, ppCookie)).status, 403);
  assert.equal((await payments('', payload, ppCookie)).status, 403);
  assert.equal((await payments('', payload, adminCookie, { ...env, STAGING_WRITES_ENABLED: '0' })).status, 503);
  assert.equal((await payments('?year=2026&basis=wrong')).status, 400);
  for (const [amount, date] of [[0, payload.paid_on], [-1, payload.paid_on], [12.5, payload.paid_on],
    [100, '2025-02-29'], [100, '2098-01-01'], [null, null]]) {
    assert.equal((await save(ppId, 0, amount, date)).status, 400);
  }
  const pending = await byYear(2098, 'session');
  assert.deepEqual(pending.pegawai_pembangunan, { fees_sen: 8000, received_sen: 0, confirmed: 0, receipts_unreviewed: 1 });
  assert.deepEqual(pending.pengadil_berdaftar, { fees_sen: 9500, received_sen: 0, confirmed: 0, receipts_unreviewed: 0 });
  assert.equal(pending.kelas3_fam.fees_sen, 2500);
  assert.equal((await ppRow()).url_resit, '/uploads/resit-ujian.pdf');

  const results = await Promise.all([payments('', payload), payments('', payload)]);
  assert.deepEqual(results.map(result => result.status).sort(), [200, 409]);
  const first = (await results.find(result => result.ok).json()).data.payment_review_id;
  assert.equal((await ppRow()).payment_received_sen, 8050);
  assert.equal((await byYear(2025, 'payment')).pegawai_pembangunan.received_sen, 8050);
  assert.equal((await byYear(2098, 'session')).pegawai_pembangunan.received_sen, 8050);

  const edited = (await (await save(ppId, first, 7900, '2026-01-01')).json()).data.payment_review_id;
  assert.deepEqual(await byYear(2025, 'payment'), {});
  assert.equal((await byYear(2026, 'payment')).pegawai_pembangunan.received_sen, 7900);
  assert.equal((await save(ppId, first, null, null)).status, 409);
  const cancelled = (await (await save(ppId, edited, null, null)).json()).data.payment_review_id;
  assert.equal((await ppRow()).payment_review_id, cancelled);
  assert.equal((await ppRow()).payment_received_sen, null);
  assert.equal((await save(ppId, cancelled, null, null)).status, 409);
  assert.deepEqual(await byYear(2026, 'payment'), {});
  assert.deepEqual((await byYear(2098, 'session')).pegawai_pembangunan, pending.pegawai_pembangunan);
  assert.equal((await save(ppId, cancelled, 8010, '2025-12-31')).status, 200);
  assert.equal((await save(examId, 0, 1000, '2025-01-01')).status, 200, 'Admin may record a verified payment made outside the portal');
  assert.equal((await byYear(2025, 'payment')).kelas3_fam.received_sen, 1000);
  assert.equal((await byYear(2098, 'session')).kelas3_fam.received_sen, 1000);

  db.prepare('DELETE FROM permohonan WHERE id=?').run(ppId);
  assert.equal((await byYear(2025, 'payment')).pegawai_pembangunan.received_sen, 8010);
  assert.equal((await byYear(2098, 'session')).pegawai_pembangunan.received_sen, 8010);
  assert.equal(db.prepare('SELECT count(*) AS n FROM application_payment_reviews WHERE application_ref=? AND application_id IS NULL AND reviewed_by=?')
    .get(ppId, admin).n, 4);
  assert.equal(db.prepare('SELECT payment_verified_at FROM permohonan WHERE id=?').get(refId).payment_verified_at, null);
  console.log('Payment reviews: Admin access, amounts, year boundaries, PP and legacy categories, race, cancellation and audit retention passed.');
} finally {
  close();
}
