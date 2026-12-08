import assert from 'node:assert/strict';
import {existsSync,readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import ts from 'typescript';
import {bundle,openDatabase} from './_harness.mjs';

globalThis.appointmentSql = await bundle(`
  export {activeOfficialSql,MATCH_YEAR_SQL} from '../src/appointment-eligibility';
  export {ACTIVE_TOURNAMENT_APPOINTMENT_SQL,officialKey} from '../src/appointment-statistics';
  export {appChannelSql} from '../src/channels';
  export {hasMatchStarted} from '../src/php/lantikan-helper';`);

const source=readFileSync(new URL('../src/admin-appointments.ts',import.meta.url),'utf8')
  .replace("import { activeOfficialSql, MATCH_YEAR_SQL } from './appointment-eligibility';", 'const {activeOfficialSql,MATCH_YEAR_SQL}=globalThis.appointmentSql;')
  .replace("import { appChannelSql } from './channels';", 'const {appChannelSql}=globalThis.appointmentSql;')
  .replace("import { ACTIVE_TOURNAMENT_APPOINTMENT_SQL, officialKey, type OfficialIds } from './appointment-statistics';",
    'const {ACTIVE_TOURNAMENT_APPOINTMENT_SQL,officialKey}=globalThis.appointmentSql;')
  .replace("import { authorizeAppointmentResource, districtOf, localOfficialSql } from './appointment-access';", `const authorizeAppointmentResource=async(_r,_e,u)=>u.role==='Admin'?null:Response.json({error:true},{status:403}); const districtOf=()=>0; const localOfficialSql=()=>'';`)
  .replace("import {currentUser,json} from './auth';",`
    const currentUser=async()=>globalThis.appointmentUser;
    const json=(body,status=200)=>Response.json(body,{status});`)
  .replace("import {appointmentWritesEnabled,lantikanWrite} from './lantikan-write';",
    `const appointmentWritesEnabled=()=>false;
     const lantikanWrite=async()=>Response.json({error:true},{status:503});`)
  .replace("import {autoTolakLantikanTertunggak,retryPendingKupCrewNotifications,hasMatchStarted} from './php/lantikan-helper';",
    'const autoTolakLantikanTertunggak=async()=>{throw new Error("Unexpected write");};'
    + 'const retryPendingKupCrewNotifications=autoTolakLantikanTertunggak; const {hasMatchStarted}=globalThis.appointmentSql;')
  .replace("import {auditMetaFrom} from './php/lantikan-audit';",'const auditMetaFrom=()=>({});');
const compiled=ts.transpileModule(source,{
  compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext},
}).outputText;
const {adminAppointments}=await import(`data:text/javascript,${encodeURIComponent(compiled)}`);
const statisticsModule=ts.transpileModule(
  readFileSync(new URL('../src/appointment-statistics.ts',import.meta.url),'utf8')
    .replace("import { currentUser, json } from './auth';",
      'const currentUser=async()=>globalThis.appointmentUser; const json=(body,status=200)=>Response.json(body,{status});'),
  {compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}},
).outputText;
const {appointmentStatistics}=await import(`data:text/javascript,${encodeURIComponent(statisticsModule)}`);
const db=new DatabaseSync(':memory:');
db.exec(`
  CREATE TABLE kejohanan(id INTEGER PRIMARY KEY,peringkat_kejohanan TEXT);
  CREATE TABLE jadual_perlawanan(id INTEGER PRIMARY KEY,kejohanan_id INTEGER,
    kategori TEXT,pasukan_home TEXT,pasukan_away TEXT,status TEXT);
  CREATE TABLE users(id INTEGER PRIMARY KEY,nama_penuh TEXT,no_telefon TEXT,email TEXT,
    jenis_pengadil TEXT,daerah TEXT,negeri TEXT,telegram_chat_id INTEGER);
  CREATE TABLE pengadil_luar(id INTEGER PRIMARY KEY,nama TEXT,no_tel TEXT,emel TEXT,
    jenis_pengadil TEXT,daerah TEXT,negeri TEXT,telegram_chat_id INTEGER);
  CREATE TABLE lantikan_pengadil(id INTEGER PRIMARY KEY,jadual_id INTEGER,jawatan TEXT,
    status TEXT,komen TEXT,tarikh_jawab TEXT,notif_hantar INTEGER,tg_notif_hantar INTEGER,
    tarikh_notif TEXT,created_at TEXT,pengadil_id INTEGER,pengadil_luar_id INTEGER);
  CREATE TABLE pool_pengadil(id INTEGER PRIMARY KEY,kejohanan_id INTEGER,
    pengadil_id INTEGER,pengadil_luar_id INTEGER);
  INSERT INTO kejohanan VALUES(7,'Negeri');
  INSERT INTO jadual_perlawanan(id,kejohanan_id) VALUES(10,7),(11,7);
  INSERT INTO users VALUES(3,'Ahmad','011','a@example.test','Pengadil','Bera','Pahang',NULL);
  INSERT INTO pengadil_luar VALUES(8,'Zain','012',NULL,'Penilai Pengadil','Kuantan','Pahang',12345);
  INSERT INTO lantikan_pengadil VALUES
    (5,10,'Penilai Pengadil','Belum Jawab',NULL,NULL,0,0,NULL,NULL,NULL,8),
    (4,10,'Pengadil','Diterima',NULL,NULL,1,1,NULL,NULL,3,NULL),
    (6,11,'Pengadil','Ditolak','Ditolak automatik - tiada jawapan dalam tempoh',NULL,1,0,NULL,NULL,3,NULL);
  INSERT INTO pool_pengadil VALUES(1,7,3,NULL),(2,7,NULL,8);
  ALTER TABLE users ADD COLUMN aktif INTEGER DEFAULT 1;
  ALTER TABLE jadual_perlawanan ADD COLUMN tarikh TEXT DEFAULT '2099-01-01';
  ALTER TABLE jadual_perlawanan ADD COLUMN masa TEXT DEFAULT '16:00:00';
  CREATE TABLE permohonan(user_id INTEGER,jenis_borang TEXT,status TEXT,tahun_permohonan INTEGER,jenis_pengadil TEXT);
  CREATE TABLE worker_sessions(token_hash TEXT PRIMARY KEY,user_id INTEGER,expires_at INTEGER);
  CREATE TABLE worker_push_devices(user_id INTEGER,session_token_hash TEXT,token TEXT);
  CREATE TABLE worker_webpush_subscriptions(user_id INTEGER);
`);
let reads=0;
const env={DB:{prepare:(sql)=>{
  assert.match(sql,/^\s*(?:SELECT|WITH)\s/i,'GET must not mutate appointments');
  return {bind:(...values)=>({
    first:async()=>{reads++;return db.prepare(sql).get(...values)??null;},
    all:async()=>{reads++;return {results:db.prepare(sql).all(...values)};},
  })};
}}};
const url='https://staging.example.test/api/lantikan.php?jadual_id=10';
globalThis.appointmentUser=null;
assert.equal((await adminAppointments(new Request(url),env)).status,401);
globalThis.appointmentUser={id:3,role:'Pengadil'};
assert.equal((await adminAppointments(new Request(url),env)).status,403);
assert.equal(reads,0);
globalThis.appointmentUser={id:1,role:'Admin'};
assert.equal((await adminAppointments(new Request(url,{method:'POST'}),env)).status,503);
assert.equal((await adminAppointments(new Request(url.replace('=10','=bad')),env)).status,400);
assert.equal((await adminAppointments(new Request(url.replace('=10','=99')),env)).status,404);
const response=await adminAppointments(new Request(url),env);
assert.equal(response.status,200);
const payload=await response.json();
assert.equal(payload.region_label,'Daerah');
assert.deepEqual(payload.data.map((item)=>item.id),[4,5]);
assert.equal(payload.data[0].email_available,1);
assert.equal(payload.data[1].telegram_linked,1);
assert.equal(payload.data[0].daerah,'Bera');
assert.equal(payload.data[0].negeri,'Pahang');
assert.equal(payload.data[1].daerah,'Kuantan');
assert.equal(payload.data[1].negeri,'Pahang');
assert.equal(payload.referees.length,2);
assert.ok(payload.referees.every((item)=>item.sejarah_lantikan_pasukan.length===0));
assert.ok(payload.referees.every((item)=>item.jadual_bertindih===0), 'Current fixture and declined appointments do not cause a clash');
assert.equal(payload.referees.find((item)=>item.pengadil_id===3).jumlah_lantikan_kejohanan,1);
assert.equal(payload.referees.find((item)=>item.pengadil_luar_id===8).wilayah,'Kuantan');
assert.equal(payload.referees.find((item)=>item.pengadil_id===3).contact_channel_required,1);
assert.equal(payload.referees.find((item)=>item.pengadil_id===3).inactive_official,0);
db.exec("INSERT INTO worker_webpush_subscriptions VALUES(3)");
let refreshed=await (await adminAppointments(new Request(url),env)).json();
assert.equal(refreshed.referees.find(r=>r.pengadil_id===3).contact_channel_required,0);
assert.equal(refreshed.referees.find(r=>r.pengadil_id===3).app_linked,1);
db.exec("UPDATE users SET aktif=0 WHERE id=3");
refreshed=await (await adminAppointments(new Request(url),env)).json();
assert.equal(refreshed.referees.find(r=>r.pengadil_id===3).inactive_official,1);
db.exec("UPDATE users SET aktif=1 WHERE id=3; INSERT INTO permohonan VALUES(3,'pengadil_berdaftar','Approved',2098,'Pengadil Negeri')");
refreshed=await (await adminAppointments(new Request(url),env)).json();
assert.equal(refreshed.referees.find(r=>r.pengadil_id===3).inactive_official,1);
assert.doesNotMatch(JSON.stringify(payload),/12345/);
assert.equal(db.prepare('SELECT COUNT(*) AS n FROM lantikan_pengadil').get().n,3);

// Each team has its own two-fixture window. Team sides and KUP roles can change.
db.exec(`
  UPDATE jadual_perlawanan SET tarikh='2099-01-20',kategori='B18',
    pasukan_home='Pasukan A',pasukan_away='Pasukan B' WHERE id=10;
  INSERT INTO jadual_perlawanan(id,kejohanan_id,kategori,pasukan_home,pasukan_away,tarikh,masa,status) VALUES
    (12,7,'B18','Pasukan A','C','2099-01-16','16:00','Selesai'),
    (13,7,'B18','C',' pasukan a ','2099-01-17','16:00','Selesai'),
    (14,7,'B18','Pasukan A','D','2099-01-20','15:00','Disahkan'),
    (15,7,'B18','Pasukan B','E','2099-01-18','16:00','Selesai'),
    (16,7,'B18','F','Pasukan B','2099-01-19','16:00','Selesai'),
    (17,7,'B18','Pasukan A','Pasukan B','2099-01-20','17:00','Disahkan'),
    (18,7,'B18','Pasukan A','Pasukan B','2099-01-20','15:30','Dibatalkan'),
    (19,7,'B18','Pasukan A','Pasukan B','2099-01-20','15:45','Ditangguhkan'),
    (20,7,'B16','Pasukan A','Pasukan B','2099-01-20','15:50','Disahkan'),
    (21,8,'B18','Pasukan A','Pasukan B','2099-01-20','15:55','Disahkan'),
    (22,7,'B18','Pasukan B','G','2099-01-17','18:00','Selesai'),
    (23,7,'B18','Pasukan A','Pasukan B','2099-01-20','16:00','Disahkan'),
    (24,7,'B18','C','D','2099-01-20','17:00','Disahkan');
  INSERT INTO lantikan_pengadil(jadual_id,jawatan,status,pengadil_id,pengadil_luar_id) VALUES
    (12,'Penilai Pengadil','Diterima',NULL,8),
    (13,'Pengadil','Diterima',3,NULL),
    (13,'Penolong Pengadil 1','Diterima',3,NULL),
    (13,'Penilai Pengadil','Belum Jawab',NULL,8),
    (14,'Penolong Pengadil 2','Diterima',3,NULL),
    (14,'Penilai Pengadil','Diterima',NULL,8),
    (15,'Pengadil','Diterima',3,NULL),
    (15,'Penilai Pengadil','Ditolak',NULL,8),
    (16,'Penilai Pengadil','Diterima',NULL,8),
    (17,'Penilai Pengadil','Diterima',NULL,8),
    (18,'Penilai Pengadil','Diterima',NULL,8),
    (19,'Penilai Pengadil','Diterima',NULL,8),
    (20,'Penilai Pengadil','Diterima',NULL,8),
    (21,'Penilai Pengadil','Diterima',NULL,8),
    (22,'Penilai Pengadil','Diterima',NULL,8),
    (23,'Penilai Pengadil','Diterima',NULL,8),
    (24,'Pegawai ke4','Diterima',4,NULL);
  INSERT INTO users(id,nama_penuh) VALUES(4,'Abdul'),(5,'Zulkifli');
  INSERT INTO pool_pengadil VALUES(3,7,4,NULL),(4,7,5,NULL);
`);
refreshed=await (await adminAppointments(new Request(url),env)).json();
assert.deepEqual(refreshed.referees.map(r=>[r.pengadil_id ?? r.pengadil_luar_id,r.jumlah_lantikan_kejohanan]),[
  [5,0],[4,1],[8,9],[3,4],
], 'Prior team exposure precedes workload, and workload precedes alphabetical order');
assert.deepEqual(refreshed.referees.find(r=>r.pengadil_id===3).sejarah_lantikan_pasukan,[
  {pasukan:'Pasukan A',jumlah:2},{pasukan:'Pasukan B',jumlah:1},
]);
assert.deepEqual(refreshed.referees.find(r=>r.pengadil_luar_id===8).sejarah_lantikan_pasukan,[
  {pasukan:'Pasukan A',jumlah:1},{pasukan:'Pasukan B',jumlah:1},
]);
const statisticsUrl='https://staging.example.test/api/statistik-lantikan.php?kejohanan_id=7';
const statisticsRequest=new Request(statisticsUrl);
const readsBeforeStats=reads;
globalThis.appointmentUser=null;
assert.equal((await appointmentStatistics(statisticsRequest,env)).status,401);
globalThis.appointmentUser={id:2,role:'PP Daerah'};
assert.equal((await appointmentStatistics(statisticsRequest,env)).status,403);
assert.equal(reads,readsBeforeStats);
globalThis.appointmentUser={id:1,role:'Admin'};
assert.equal((await appointmentStatistics(new Request(statisticsUrl.replace('=7','=99')),env)).status,404);
const statisticsResponse=await appointmentStatistics(statisticsRequest,env);
assert.equal(statisticsResponse.status,200);
const stats=(await statisticsResponse.json()).data;
assert.deepEqual(stats.ringkasan,{
  jumlah:14,diterima:12,belum_jawab:2,perlawanan:11,jumlah_perlawanan:12,pegawai_belum_dilantik:1,padanan_berulang:4,
  jawatan:{Pengadil:3,'Penolong Pengadil 1':1,'Penolong Pengadil 2':1,'Pegawai ke4':1,'Penilai Pengadil':9},
});
assert.deepEqual(stats.pegawai.map(r=>[r.id,r.jumlah]),[[':8',9],['3:',4],['4:',1],['5:',0]]);
assert.deepEqual(stats.pegawai.map(r=>r.jawatan),[
  {'Penilai Pengadil':9},
  {Pengadil:3,'Penolong Pengadil 1':1,'Penolong Pengadil 2':1},
  {'Pegawai ke4':1},
  {},
], 'Role totals count each position once per fixture and keep distinct positions separate');
assert.deepEqual(stats.pegawai[0].pasukan_berulang,[
  {pasukan:'Pasukan A',kategori:'B18',jumlah:4},{pasukan:'Pasukan B',kategori:'B18',jumlah:4},
]);
assert.deepEqual(stats.pegawai[1].pasukan_berulang.map(r=>[r.pasukan.toLowerCase(),r.kategori,r.jumlah]),[
  ['pasukan a','B18',3],['pasukan b','B18',2],
]);
assert.equal((await appointmentStatistics(new Request(statisticsUrl+'&kumpulan=other'),env)).status,400);
db.exec(`
  INSERT INTO users(id,nama_penuh,jenis_pengadil) VALUES(8,'RA Simpanan','Penilai Pengadil');
  INSERT INTO pool_pengadil VALUES(5,7,8,NULL);
  INSERT INTO lantikan_pengadil(jadual_id,jawatan,status,pengadil_id) VALUES
    (13,'Penilai Pengadil','Belum Jawab',3),
    (14,'Penilai Pengadil','Diterima',3);
`);
const scopedStats=async group=>(await (await appointmentStatistics(
  new Request(statisticsUrl+'&kumpulan='+group),env)).json()).data;
const kup=await scopedStats('kup');
assert.deepEqual(kup.pegawai.map(r=>[r.id,r.jumlah,r.diterima,r.belum_jawab]),[
  ['3:',4,4,0],['4:',1,1,0],['5:',0,0,0],
]);
assert.equal(kup.ringkasan.jumlah,5);
assert.equal(kup.ringkasan.perlawanan,5);
assert.equal(kup.ringkasan.pegawai_belum_dilantik,1);
assert.equal(kup.ringkasan.jawatan['Penilai Pengadil'],undefined);
const ra=await scopedStats('ra');
assert.deepEqual(ra.pegawai.map(r=>[r.id,r.jumlah,r.diterima,r.belum_jawab]),[
  [':8',9,7,2],['3:',2,1,1],['8:',0,0,0],
]);
assert.equal(ra.ringkasan.jumlah,11);
assert.equal(ra.ringkasan.perlawanan,9);
assert.equal(ra.ringkasan.pegawai_belum_dilantik,1);
assert.deepEqual(ra.ringkasan.jawatan,{'Penilai Pengadil':11});
assert.deepEqual(ra.pegawai[1].pasukan_berulang,[],'An RA task does not count KUP appearances for the same team');
db.exec(`
  INSERT INTO jadual_perlawanan(id,kejohanan_id,tarikh,masa) VALUES(26,8,'2099-01-20','16:00:00');
  INSERT INTO lantikan_pengadil(jadual_id,jawatan,status,pengadil_id,pengadil_luar_id) VALUES
    (26,'Pengadil','Diterima',4,NULL),
    (26,'Penilai Pengadil','Belum Jawab',NULL,8);
`);
refreshed=await (await adminAppointments(new Request(url),env)).json();
assert.deepEqual(Object.fromEntries(refreshed.referees.map(r=>[
  `${r.pengadil_id ?? ''}:${r.pengadil_luar_id ?? ''}`,r.jadual_bertindih,
])), {'3:':0,'4:':1,'5:':0,'8:':0,':8':1},
  'Clashes include accepted and pending appointments in another tournament and distinguish registered and external officials');
db.close();
const snapshotPath=new URL('../../output/cloudflare/refpahang_2026-10-13_hanafi51_v2.sqlite',import.meta.url);
if (existsSync(snapshotPath)) {
  const fixture=openDatabase([]);
  const snapshot=fixture.db;
  const match=snapshot.prepare(`SELECT lp.jadual_id FROM lantikan_pengadil lp
    JOIN jadual_perlawanan jp ON jp.id=lp.jadual_id
    WHERE EXISTS (SELECT 1 FROM pool_pengadil WHERE kejohanan_id=jp.kejohanan_id)
    GROUP BY lp.jadual_id HAVING COUNT(*)>=3 LIMIT 1`).get();
  assert.ok(match,'Imported D1 snapshot must have an appointed match with a pool');
  const snapshotEnv={DB:{prepare:(sql)=>{
    assert.match(sql,/^\s*(?:SELECT|WITH)\s/i);
    return {bind:(...values)=>({
      first:async()=>snapshot.prepare(sql).get(...values)??null,
      all:async()=>({results:snapshot.prepare(sql).all(...values)}),
    })};
  }}};
  const result=await adminAppointments(new Request(url.replace('=10',`=${match.jadual_id}`)),snapshotEnv);
  assert.equal(result.status,200,'Imported D1 schema must support the Worker GET query');
  const data=await result.json();
  assert.ok(data.data.length>=3);
  assert.ok(data.referees.length>0);
  fixture.close();
}
console.log('admin appointments: role guard, match scope, team history, pool counts, region and read-only contract passed');
