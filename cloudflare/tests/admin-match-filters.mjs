import assert from 'node:assert/strict';
import {bundle,openDatabase,sessionCookie} from './_harness.mjs';
const {adminMatches,refereeMatches,syncPerlawananHistoryForJadual}=await bundle(`
  export {adminMatches} from '../src/admin-matches';
  export {refereeMatches} from '../src/referee';
  export {syncPerlawananHistoryForJadual} from '../src/php/lantikan-helper';
`);
const {db,DB,close}=openDatabase([]);
try {
  const admin=db.prepare("SELECT id FROM users WHERE role='Admin' AND aktif=1 LIMIT 1").get();
  const officials=db.prepare("SELECT id FROM users WHERE role='Pengadil' AND aktif=1 LIMIT 4").all();
  const cookie=await sessionCookie(db,admin.id);
  const env={DB,STAGING_AUTH_ENABLED:'1',STAGING_WRITES_ENABLED:'1'};
  const call=async(query='')=>{
    const r=await adminMatches(new Request(`https://refpahang.com/api/admin-matches.php?${query}`,{headers:{Cookie:cookie}}),env);
    return {status:r.status,body:await r.json()};
  };
  db.prepare("UPDATE users SET nama_penuh='QA UNIK FILTER 8031' WHERE id=?").run(officials[1].id);
  const add=(id,group,date,home,kind,tournament,status,user)=>db.prepare(`INSERT INTO perlawanan
    (id,user_id,match_group_id,tarikh,home_team,away_team,jenis,nama_kejohanan,tempat,jawatan,status_pp,daerah_perlawanan_id)
    VALUES(?,?,?,?,?,'QA AWAY',?,?,?,'Pengadil',?,1)`)
    .run(id,user,group,date,home,kind,tournament,'QA STADIUM',status);
  add(990001,'QA-FILTER-GROUP','2031-05-10','QA HOME','QA Liga','QA Piala','Disahkan',officials[0].id);
  add(990002,'QA-FILTER-GROUP','2031-05-10','QA HOME','QA Liga','QA Piala','Disahkan',officials[1].id);
  add(990003,null,'2031-06-10','QA LAIN','QA Friendly','QA Persahabatan','Belum Disahkan',officials[2].id);
  let r=await call('year=2031&per_page=1');
  assert.equal(r.status,200);assert.equal(r.body.pagination.total_items,2);assert.equal(r.body.matches.length,1);
  const page1=r.body.matches[0].id;
  r=await call('year=2031&per_page=1&page=2');assert.notEqual(r.body.matches[0].id,page1);
  r=await call('year=2031&search=QA+UNIK+FILTER+8031&per_page=1');
  assert.equal(r.body.pagination.total_items,1);assert.equal(r.body.matches[0].officials.length,2,'search keeps full crew');
  assert.equal(r.body.matches[0].id,990001);
  r=await call('year=2031&jenis=QA+Liga&nama_kejohanan=QA+Piala&daerah_id=1&status=verified&date_from=2031-05-01&date_to=2031-05-31');
  assert.equal(r.body.matches.length,1);assert.equal(r.body.statistics.total,1);assert.equal(r.body.statistics.verified,1);
  assert.ok(r.body.filters.years.includes('2031'));assert.ok(r.body.filters.tournaments.includes('QA Piala'));
  r=await call('year=2031&status=pending');assert.equal(r.body.matches.length,1);assert.equal(r.body.statistics.total,2,'status counters respect other filters');
  r=await call('year=2031&search=%25');assert.equal(r.body.pagination.total_items,0,'literal SQL wildcard');
  r=await call('year=2031&page=999999');assert.equal(r.body.pagination.page,1);
  // Doubtful: waiting records that duplicate (same date and teams, any venue,
  // time or crew) or clash (shared official at the same time) with another record.
  const legacy=(id,group,date,masa,home,away,venue,status,user)=>db.prepare(`INSERT INTO perlawanan
    (id,user_id,match_group_id,tarikh,masa,home_team,away_team,jenis,tempat,jawatan,status_pp,daerah_perlawanan_id)
    VALUES(?,?,?,?,?,?,?,'QA Liga',?,'Pengadil',?,1)`).run(id,user,group,date,masa,home,away,venue,status);
  legacy(990101,'QA-DUP-A','2032-03-01','17:00','Alwosto','PIBG C.P.','Padang Caruk Puting','Disahkan',officials[0].id);
  legacy(990102,'QA-DUP-B','2032-03-01','17:30','pibg cp','ALWOSTO','Padang Kg Charuk Puting','Belum Disahkan',officials[1].id);
  legacy(990103,'QA-CLASH','2032-03-01','17:30','Bera FC','Rompin FC','Padang MPK',null,officials[1].id);
  legacy(990104,'QA-CLEAN','2032-03-01','17:30','Raub FC','Lipis FC','Padang Milo','Belum Disahkan',officials[2].id);
  legacy(990105,'QA-OLD-REJECT','2032-03-02','09:00','Maran FC','Jerantut FC','Padang A','Tidak Disahkan',officials[0].id);
  legacy(990106,'QA-AFTER-REJECT','2032-03-02','10:00','Jerantut FC','Maran FC','Padang B','Belum Disahkan',officials[2].id);
  // Legacy records without team names are never compared as the same match.
  legacy(990107,'QA-NAMELESS-A','2032-03-03',null,'','','KV Tengku Ampuan Afzan','Belum Disahkan',officials[0].id);
  legacy(990108,'QA-NAMELESS-B','2032-03-03',null,null,null,'KV Tengku Ampuan Afzan','Belum Disahkan',officials[1].id);
  r=await call('year=2032');
  assert.equal(r.body.statistics.doubtful,2,'duplicate and clash are counted; rejected records do not count');
  r=await call('year=2032&status=doubtful');
  assert.equal(r.status,200);
  const doubtful=Object.fromEntries(r.body.matches.map(m=>[m.match_group_id,m.pertindihan]));
  assert.deepEqual(Object.keys(doubtful).sort(),['QA-CLASH','QA-DUP-B']);
  assert.equal(doubtful['QA-DUP-B'].find(c=>c.jenis==='berganda').status_pp,'Disahkan');
  assert.deepEqual(doubtful['QA-DUP-B'].map(c=>c.jenis).sort(),['berganda','bertembung']);
  assert.deepEqual(doubtful['QA-CLASH'].map(c=>c.jenis),['bertembung']);
  assert.equal(r.body.pagination.total_items,2);
  r=await call('year=2032&status=pending');
  assert.deepEqual(r.body.matches.find(m=>m.match_group_id==='QA-CLEAN').pertindihan,[]);
  assert.equal(r.body.matches.find(m=>m.match_group_id==='QA-DUP-B').pertindihan.length,2,'pending list shows the flags too');
  r=await call('year=2032&status=doubtful&search=Rompin');
  assert.deepEqual(r.body.matches.map(m=>m.match_group_id),['QA-CLASH'],'doubtful combines with other filters');

  const tournament=db.prepare('SELECT id FROM kejohanan ORDER BY id LIMIT 1').get().id;
  const addFixture=db.prepare(`INSERT INTO jadual_perlawanan
    (kejohanan_id,no_perlawanan,tarikh,masa,pasukan_home,pasukan_away,tempat)
    VALUES(?,?,'2033-05-10','17:00','QA Lantikan Home','QA Lantikan Away','QA Stadium')`);
  const addAppointment=db.prepare(`INSERT INTO lantikan_pengadil(jadual_id,pengadil_id,jawatan,status)
    VALUES(?,?,?,'Diterima')`);
  const roles=['Pengadil','Penolong Pengadil 1','Penolong Pengadil 2','Pegawai ke4'];
  const fixtureId=Number(addFixture.run(tournament,'QA-1').lastInsertRowid);
  officials.forEach((official,index)=>addAppointment.run(fixtureId,official.id,roles[index]));
  await syncPerlawananHistoryForJadual(env,fixtureId);
  const groupId=`jadual:${fixtureId}`;
  r=await call('year=2033&status=verified&search=QA+UNIK+FILTER+8031&per_page=1');
  assert.equal(r.body.pagination.total_items,1);
  assert.equal(r.body.statistics.verified,1);
  assert.equal(r.body.matches[0].match_group_id,groupId);
  assert.equal(r.body.matches[0].is_grouped,true);
  assert.deepEqual(new Map(r.body.matches[0].officials.map(o=>[o.jawatan,o.user_id])),
    new Map(roles.map((role,index)=>[role,officials[index].id])));
  for (const official of officials) {
    const refereeCookie=await sessionCookie(db,official.id);
    const response=await refereeMatches(new Request('https://refpahang.com/api/pengadil-matches.php?year=2033',
      {headers:{Cookie:refereeCookie}}),env);
    assert.equal(response.status,200);
    assert.equal((await response.json()).statistics.verified_year,1,'each KUP keeps their own verified match');
  }

  const decide=(method,body)=>adminMatches(new Request('https://refpahang.com/api/admin-matches.php',{
    method,headers:{Cookie:cookie,'Content-Type':'application/json'},
    body:JSON.stringify({...body,justification:'QA Admin'}),
  }),env);
  const fixtureRows=()=>db.prepare(`SELECT id,match_group_id,status_pp FROM perlawanan
    WHERE lantikan_id IN (SELECT id FROM lantikan_pengadil WHERE jadual_id=?) ORDER BY id`).all(fixtureId);
  assert.ok(fixtureRows().every(row=>row.match_group_id===null),'the fixture token is only for the Admin API');
  db.prepare("UPDATE perlawanan SET status_pp='Belum Disahkan' WHERE id=?").run(fixtureRows()[1].id);
  r=await call('year=2033&status=pending');
  assert.deepEqual(r.body.statistics,{total:1,pending:1,verified:0,rejected:0,admin_pending:0,doubtful:0});
  assert.equal(r.body.matches[0].status_pp,'Belum Disahkan');
  assert.equal(r.body.matches[0].officials.filter(o=>o.status_pp==='Disahkan').length,3);
  assert.equal((await call('year=2033&status=doubtful')).body.matches.length,0,'other KUP in the same fixture are not duplicates');
  assert.equal((await decide('POST',{match_group_id:groupId,action:'verify'})).status,200);
  assert.ok(fixtureRows().every(row=>row.status_pp==='Disahkan'));

  const secondFixtureId=Number(addFixture.run(tournament,'QA-2').lastInsertRowid);
  addAppointment.run(secondFixtureId,officials[0].id,roles[0]);
  await syncPerlawananHistoryForJadual(env,secondFixtureId);
  legacy(991000,'QA-MANUAL','2033-05-10','17:00','QA Lantikan Home','QA Lantikan Away','QA Stadium','Belum Disahkan',officials[0].id);
  r=await call('year=2033');
  assert.deepEqual(new Set(r.body.matches.map(m=>m.match_group_id)),
    new Set([groupId,`jadual:${secondFixtureId}`,'QA-MANUAL']),'the same teams and date can occur in separate records');
  assert.equal((await decide('POST',{match_group_id:groupId,action:'reject'})).status,200);
  assert.ok(fixtureRows().every(row=>row.status_pp==='Tidak Disahkan'));
  assert.equal((await decide('DELETE',{match_group_id:groupId})).status,200);
  assert.equal(fixtureRows().length,0);
  r=await call('year=2033');
  assert.deepEqual(new Set(r.body.matches.map(m=>m.match_group_id)),new Set([`jadual:${secondFixtureId}`,'QA-MANUAL']));

  for(const query of ['year=abc','date_from=2031-02-30','date_from=2031-06-01&date_to=2031-05-01']) assert.equal((await call(query)).status,422);
  assert.equal((await adminMatches(new Request('https://refpahang.com/api/admin-matches.php'),env)).status,401);
  console.log('admin matches: filters, pagination, fixture crews and actions, and individual KUP statistics passed');
} finally {close();}
