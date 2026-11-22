import assert from 'node:assert/strict';
import {bundle,openDatabase,sessionCookie} from './_harness.mjs';

// Statistik: per-type approved/rejected/pending, per-district tables, and the
// fitness, seminar and patch breakdown of approved annual registrations.
const {statistics,adminDashboardStats,syncPerlawananHistoryForJadual}=await bundle(`
  export {statistics} from '../src/statistics';
  export {adminDashboardStats} from '../src/admin-dashboard';
  export {syncPerlawananHistoryForJadual} from '../src/php/lantikan-helper';
`);
const {db,DB,close}=openDatabase(['0001_worker_sessions','0019_annual_seminar_attendance']);
const env={DB,STAGING_AUTH_ENABLED:'1',STAGING_WRITES_ENABLED:'1'};
const admin=db.prepare("SELECT id FROM users WHERE role='Admin' AND aktif=1 LIMIT 1").get();
const cookie=await sessionCookie(db,admin.id);
const stats=async(year)=>(await (await statistics(new Request(
  `https://staging.refpahang.example/api/statistics.php?year=${year}`,{headers:{Cookie:cookie}}),env)).json()).data;

try {
  // The 2026 fitness tests held in January 2026 were filed under 2025/2027;
  // the production data fix moves them to the registration year.
  db.prepare(`UPDATE permohonan SET tahun_permohonan=2026 WHERE jenis_borang='ujian_kecergasan'
    AND tahun_permohonan IN (2025,2027)`).run();
  const annualIds=db.prepare(`SELECT id FROM permohonan WHERE jenis_borang='pengadil_berdaftar'
    AND tahun_permohonan=2026 AND status='Approved'
    AND UPPER(TRIM(COALESCE(jenis_pengadil,''))) NOT IN ('PENILAI PENGADIL','PEGAWAI PEMBANGUNAN')
    ORDER BY id LIMIT 3`).all().map(row=>row.id);
  db.prepare("UPDATE permohonan SET status_seminar='Hadir' WHERE id IN (?,?)").run(annualIds[0],annualIds[1]);
  db.prepare("UPDATE permohonan SET status_seminar='Tidak Hadir' WHERE id=?").run(annualIds[2]);

  const data=await stats(2026);
  const annual=data.applications.byType.pengadil_berdaftar;
  // Penilai Pengadil and Pegawai Pembangunan registrations are counted in their own categories.
  assert.equal(annual.total,db.prepare(`SELECT COUNT(*) n FROM permohonan WHERE jenis_borang='pengadil_berdaftar'
    AND tahun_permohonan=2026 AND UPPER(TRIM(COALESCE(jenis_pengadil,''))) NOT IN ('PENILAI PENGADIL','PEGAWAI PEMBANGUNAN')`).get().n);
  assert.equal(annual.approved+annual.rejected+annual.pending,annual.total);

  const legacy=(result)=>db.prepare(`SELECT COUNT(*) n FROM permohonan b JOIN permohonan f
    ON f.user_id=b.user_id AND f.tahun_permohonan=2026 AND f.jenis_borang='ujian_kecergasan'
    WHERE b.jenis_borang='pengadil_berdaftar' AND b.tahun_permohonan=2026 AND b.status='Approved'
      AND UPPER(TRIM(COALESCE(b.jenis_pengadil,''))) NOT IN ('PENILAI PENGADIL','PEGAWAI PEMBANGUNAN')
      AND f.status_ujian=?`).get(result).n;
  const fitness=data.annualRegistration.fitness;
  assert.equal(fitness.lulus,legacy('Lulus'));
  assert.equal(fitness.tidak_lulus,legacy('Tidak Lulus'));
  assert.equal(fitness.tidak_hadir,legacy('Tidak Hadir'));
  assert.equal(fitness.lulus+fitness.tidak_lulus+fitness.tidak_hadir+fitness.belum,annual.approved);
  // 87 passed in the 2026 rows plus the 54 moved from 2027.
  assert.equal(fitness.lulus,141);
  assert.equal(data.annualRegistration.patch_eligible,fitness.lulus);
  assert.deepEqual(data.annualRegistration.seminar,{hadir:2,tidak_hadir:1,belum:annual.approved-3});

  for (const [type,counts] of Object.entries(data.applications.byType)) {
    const rows=counts.byDistrict;
    const sum=(key)=>rows.reduce((total,row)=>total+row[key],0);
    assert.equal(sum('total'),counts.total,type);
    assert.equal(sum('approved'),counts.approved,type);
    assert.equal(sum('rejected'),counts.rejected,type);
    assert.equal(sum('pending'),counts.pending,type);
  }
  const districts=annual.byDistrict;
  assert.ok(districts.length>=10);
  assert.equal(districts.reduce((total,row)=>total+row.lulus_ujian,0),fitness.lulus);

  // From 2027 the result is recorded on the annual registration itself.
  db.prepare(`UPDATE permohonan SET tahun_permohonan=2027,status_ujian='Tidak Lulus' WHERE id=?`).run(annualIds[0]);
  const next=(await stats(2027)).annualRegistration;
  assert.equal(next.fitness.tidak_lulus,1);
  assert.equal(next.patch_eligible,0);

  const fixtureDate='2034-05-10';
  const tournament=db.prepare('SELECT id FROM kejohanan ORDER BY id LIMIT 1').get().id;
  const fixtureId=Number(db.prepare(`INSERT INTO jadual_perlawanan
    (kejohanan_id,no_perlawanan,tarikh,masa,pasukan_home,pasukan_away,tempat)
    VALUES(?,'QA-STAT',?,'17:00','QA Home','QA Away','QA Stadium')`).run(tournament,fixtureDate).lastInsertRowid);
  const officials=db.prepare("SELECT id FROM users WHERE role='Pengadil' AND aktif=1 LIMIT 6").all();
  const roles=['Pengadil','Penolong Pengadil 1','Penolong Pengadil 2','Pegawai ke4'];
  const appointment=db.prepare("INSERT INTO lantikan_pengadil(jadual_id,pengadil_id,jawatan,status) VALUES(?,?,?,'Diterima')");
  officials.slice(0,4).forEach((official,index)=>appointment.run(fixtureId,official.id,roles[index]));
  await syncPerlawananHistoryForJadual(env,fixtureId);
  const manual=db.prepare(`INSERT INTO perlawanan(user_id,match_group_id,tarikh,masa,jenis,tempat,jawatan,home_team,away_team,status_pp)
    VALUES(?,?,?,'17:00','Liga','QA Stadium',?,'QA Home','QA Away','Disahkan')`);
  officials.slice(0,3).forEach((official,index)=>manual.run(official.id,'QA-STAT-GROUP',fixtureDate,roles[index]));
  manual.run(officials[4].id,null,fixtureDate,'Penolong Pengadil 1');
  manual.run(officials[5].id,null,fixtureDate,'Penilai Pengadil');

  const {matches,perlawananDaerah}=await stats(2034);
  assert.equal(matches.uniqueMatches,2,'one fixture and one submission, even with identical match details');
  assert.equal(matches.total,9,'each officer contributes their own record');
  assert.equal(matches.legacyRecords,2,'unlinked records do not inflate the identified match count');
  assert.equal(matches.kupUniqueCount,5);
  const ranking=new Map(matches.topKup.map(official=>[official.id,official.count]));
  assert.deepEqual(officials.map(official=>ranking.get(official.id)),[2,2,2,1,1,undefined]);
  assert.equal(perlawananDaerah.reduce((total,district)=>total+district.total,0),9);

  const monthly=async()=>(await (await adminDashboardStats(new Request(
    'https://staging.refpahang.example/api/admin-dashboard-stats.php',{headers:{Cookie:cookie}}),env)).json()).stats;
  const baseline=await monthly();
  const currentMonth=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kuala_Lumpur',year:'numeric',month:'2-digit'}).format(new Date());
  db.prepare('UPDATE perlawanan SET tarikh=? WHERE tarikh=?').run(`${currentMonth}-01`,fixtureDate);
  const updated=await monthly();
  assert.equal(updated.matches_this_month-baseline.matches_this_month,2,'the monthly dashboard also counts matches');
  assert.equal(updated.unlinked_match_records_this_month-baseline.unlinked_match_records_this_month,2);
  console.log('statistics breakdown: application totals, identified matches, monthly matches and per-official counts agree');
} finally {
  close();
}
