import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {bundle,openDatabase,sessionCookie} from './_harness.mjs';

const {refereeMatchManage,districtMatchVerification,adminMatches}=await bundle(`
  export {refereeMatchManage} from '../src/referee-match-manage';
  export {districtMatchVerification} from '../src/district-match-verification';
  export {adminMatches} from '../src/admin-matches';
`);
const {db,DB,close}=openDatabase(['0015_self_reported_match_dedup']);
const env={DB,STAGING_AUTH_ENABLED:'1',STAGING_WRITES_ENABLED:'1',BASE_URL:'https://qa.refpahang.example',
  MAIL_PENGESAHAN_USER:'pengesahan@refpahang.example',MAIL_PENGESAHAN_NAME:'PBNP',
  EMAIL:{send:async()=>({messageId:'test'})}};
const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kuala_Lumpur',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const call=(handler,path,cookie,method='GET',body)=>handler(new Request(`https://qa.refpahang.example/api/${path}`,{
  method,headers:{Cookie:cookie,'Content-Type':'application/json'},
  ...(body ? {body:JSON.stringify(body)} : {}),
}),env);

try {
  const districts=db.prepare(`SELECT d.id AS district_id,b.id AS persatuan_id,MIN(u.id) AS pp_id
    FROM districts d JOIN persatuan_bolasepak_daerah b ON b.daerah=d.nama
    JOIN users u ON u.persatuan_id=b.id AND u.aktif=1 AND u.role='PP Daerah'
    WHERE (SELECT COUNT(*) FROM users ref WHERE ref.persatuan_id=b.id AND ref.aktif=1 AND ref.role='Pengadil')>=3
    GROUP BY d.id,b.id ORDER BY d.id LIMIT 4`).all();
  assert.equal(districts.length,4);
  const [home,away,venue,unrelated]=districts;
  const referees=db.prepare("SELECT id FROM users WHERE persatuan_id=? AND aktif=1 AND role='Pengadil' ORDER BY id LIMIT 3");
  const officials=referees.all(home.persatuan_id).map(ref=>ref.id);
  const visiting=referees.get(away.persatuan_id).id;
  const roles=['Pengadil','Penolong Pengadil 1','Penolong Pengadil 2','Pengadil Ke-4'];
  const admin=db.prepare("SELECT id FROM users WHERE aktif=1 AND role='Admin' ORDER BY id LIMIT 1").get().id;
  const [adminCookie,refereeCookie,...ppCookies]=await Promise.all(
    [admin,officials[0],...districts.map(d=>d.pp_id)].map(id=>sessionCookie(db,id)));
  const submit=(homeTeam,ids)=>call(refereeMatchManage,'pengadil-match-manage.php',refereeCookie,'POST',{
    action:'add',tarikh:today,masa:'17:30',jenis:'Liga',tempat:'QA Padang',home_team:homeTeam,
    away_team:'QA Lawan',daerah_perlawanan_id:venue.district_id,
    officials:ids.map((user_id,index)=>({user_id,jawatan:roles[index]})),
  });

  const same=await submit('QA KUP Satu Daerah',officials);
  assert.equal(same.status,200);
  const sameGroup=await same.json();
  assert.equal(sameGroup.admin_review_required,false,'a same-district crew may work at a different venue');
  const mixed=await submit('QA KUP Rentas Daerah',[...officials,visiting]);
  assert.equal(mixed.status,200);
  const group=await mixed.json();
  const groupId=group.match_group_id;
  assert.equal(group.admin_review_required,true,'the optional fourth official counts toward district routing');
  assert.match(group.message,/menunggu pengesahan Admin/);
  assert.equal(group.pertindihan[0].jenis,'bertembung');
  const audience=id=>db.prepare('SELECT district_id FROM match_admin_review_districts WHERE match_group_id=? ORDER BY district_id')
    .all(id).map(row=>row.district_id);
  assert.deepEqual(audience(groupId),[home.district_id,away.district_id,venue.district_id].sort((a,b)=>a-b));

  const staffNotices=db.prepare(`SELECT n.user_id,n.subject FROM notifications n JOIN users u ON u.id=n.user_id
    WHERE n.message LIKE '%QA KUP Rentas Daerah%' AND u.role IN ('Admin','PP Daerah')`).all();
  const staffIds=new Set(staffNotices.map(row=>row.user_id));
  for(const {pp_id} of [home,away,venue]){
    assert.ok(staffIds.has(pp_id));
    assert.match(staffNotices.find(row=>row.user_id===pp_id).subject,/^Makluman/);
  }
  assert.ok(!staffIds.has(unrelated.pp_id));
  assert.equal(staffIds.size,staffNotices.length,'every notified staff member receives one notice');
  assert.match(staffNotices.find(row=>row.user_id===admin).subject,/untuk Pengesahan/);

  // A member changing district later cannot move a pending record to PP.
  db.prepare('UPDATE users SET persatuan_id=? WHERE id=?').run(home.persatuan_id,visiting);
  const ppList=async(index,status)=>await (await call(districtMatchVerification,
    `pp-verify-match.php?status=${status}&per_page=100`,ppCookies[index])).json();
  for(let index=0;index<districts.length;index++){
    const list=await ppList(index,'admin_review');
    const match=list.matches.find(record=>record.match_group_id===groupId);
    assert.equal(Boolean(match),index<3);
    if(match){
      assert.equal(match.admin_review_required,true);
      assert.equal(match.officials.length,4);
    }
    assert.ok(!(await ppList(index,'pending')).matches.some(record=>record.match_group_id===groupId));
    for(const action of ['verify','reject','revert','delete']){
      const response=await call(districtMatchVerification,'pp-verify-match.php',ppCookies[index],
        action==='delete'?'DELETE':'POST',{match_group_id:groupId,action});
      assert.equal(response.status,index<3?403:404,action);
    }
  }
  assert.ok((await ppList(2,'pending')).matches.some(record=>record.match_group_id===sameGroup.match_group_id));
  const listed=await (await call(adminMatches,'admin-matches.php?status=admin_review&per_page=100',adminCookie)).json();
  assert.ok(listed.matches.some(record=>record.match_group_id===groupId&&record.officials.length===4));
  const verify=payload=>call(adminMatches,'admin-matches.php',adminCookie,'POST',{action:'verify',justification:'Semakan jadual sebenar',...payload});
  assert.equal((await verify({match_id:group.match_ids[0]})).status,409);
  const unreviewed=await verify({match_group_id:groupId});
  assert.equal(unreviewed.status,409,'Admin must acknowledge a flagged conflict');
  assert.equal((await unreviewed.json()).pertindihan[0].jenis,'bertembung');
  assert.equal((await verify({match_group_id:groupId,sahkan_pertindihan:true})).status,200);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM perlawanan WHERE match_group_id=? AND status_pp='Disahkan' AND verified_by=?")
    .get(groupId,admin).n,4);
  for(let index=0;index<3;index++){
    assert.ok((await ppList(index,'verified')).matches.some(record=>record.match_group_id===groupId));
  }

  // Upgrade existing waiting records without reopening prior decisions.
  db.prepare('UPDATE users SET persatuan_id=? WHERE id=?').run(away.persatuan_id,visiting);
  const legacy=db.prepare(`INSERT INTO perlawanan(match_group_id,user_id,daerah_perlawanan_id,tarikh,jenis,tempat,jawatan,status_pp)
    VALUES(?,?,?,?,'Liga','QA Padang',?,?)`);
  for(const [key,status] of [['QA-MIGRATE-PENDING','Belum Disahkan'],['QA-MIGRATE-FINAL','Disahkan']]){
    [...officials,visiting].forEach((id,index)=>legacy.run(key,id,venue.district_id,today,roles[index],status));
  }
  db.exec(readFileSync(new URL('../migrations/0038_cross_district_match_review.sql',import.meta.url),'utf8'));
  assert.deepEqual(audience('QA-MIGRATE-PENDING'),audience(groupId));
  assert.deepEqual(audience('QA-MIGRATE-FINAL'),[]);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM perlawanan WHERE match_group_id='QA-MIGRATE-FINAL' AND status_pp='Disahkan'").get().n,4);
  console.log('Cross-district match review: routing, district notices, PP read-only access, conflict review and legacy migration passed');
} finally {
  close();
}
