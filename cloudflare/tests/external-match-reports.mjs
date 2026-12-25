import assert from 'node:assert/strict';
import {bundle,openDatabase} from './_harness.mjs';

const worker=await bundle(`
  export {applyAppointmentResponse} from '../src/php/lantikan-response';
  export {appointmentEmailLink} from '../src/appointment-email-link';
  export {jfaC13} from '../src/jfa-c13';
  export {processNotificationOutbox} from '../src/notify';
  export {setEmailSenderForTests} from '../src/php/email';
  export {setTelegramSenderForTests} from '../src/php/telegram';
`);
const {db,DB,close}=openDatabase([
  '0009_mysql_on_update_triggers','0010_worker_write_guards','0022_district_appointments','0041_external_match_report_links',
]);
const match='01234567-1234-1234-1234-0123456789ab';
const origin='https://refpahang.test';
let mirrored=false,telegramWorks=false;
const sends=[];
const env={
  DB, BASE_URL:origin, STAGING_AUTH_ENABLED:'1', STAGING_WRITES_ENABLED:'1', APPOINTMENT_DELIVERY_ENABLED:'1',
  JFA_C13_SERVICE:{async fetch(request) {
    assert.equal(request.headers.get('Cookie'),null);
    assert.equal(request.headers.get('Authorization'),null);
    assert.equal(request.headers.get('X-RefPahang-User-Id'),null);
    const url=new URL(request.url);
    const id=Number(request.headers.get('X-RefPahang-Appointment-Id'));
    const current=db.prepare('SELECT pengadil_luar_id,match_report_token_hash FROM lantikan_pengadil WHERE id=?').get(id);
    assert.equal(request.headers.get('X-RefPahang-External-Official-Id'),String(current.pengadil_luar_id));
    assert.equal(request.headers.get('X-RefPahang-Report-Grant'),current.match_report_token_hash);
    assert.equal(url.searchParams.has('ticket'),false);
    if(url.pathname==='/c13/links')return Response.json({data:mirrored?[{match_id:match,appointment_id:id}]:[]});
    if(url.searchParams.get('match')!==match)return new Response(null,{status:403});
    if(request.method==='POST')assert.equal((await request.json()).action,'SAVE');
    return Response.json({data:{received:true}});
  }},
};
worker.setTelegramSenderForTests(async(chat,message)=>{sends.push({channel:'telegram',chat,message});return telegramWorks;});
worker.setEmailSenderForTests(async(address,subject,html)=>{sends.push({channel:'email',address,subject,html});return true;});
try {
  const insert=(sql,...values)=>Number(db.prepare(sql).run(...values).lastInsertRowid);
  const id=insert("INSERT INTO pengadil_luar(nama,emel,telegram_chat_id,negeri) VALUES('R LUAR UJIAN','test@example.invalid',99123,'Pahang')");
  const fixture=db.prepare('SELECT kejohanan_id FROM jadual_perlawanan LIMIT 1').get();
  const makeAppointment=(position='Pengadil',publication="datetime('now','+8 hours')")=>{
    const jid=insert(`INSERT INTO jadual_perlawanan(kejohanan_id,no_perlawanan,tarikh,masa,pasukan_home,pasukan_away,status)
      VALUES(?,'C13-EXT','2090-12-01','17:00','UJIAN A','UJIAN B','Belum Lantik')`,fixture.kejohanan_id);
    return {jadualId:jid,jawatan:position,lantikanId:insert(`INSERT INTO lantikan_pengadil
      (jadual_id,pengadil_luar_id,jawatan,status,published_at) VALUES(?,?,?,'Belum Jawab',${publication})`,jid,id,position)};
  };
  const outcome=(a,newStatus='Diterima')=>worker.applyAppointmentResponse(env,{
    ...a,newStatus,channel:'email_link',linkUrl:null,actorUserId:null,details:{},
  },{ip:null,userAgent:null});
  const rows=()=>db.prepare('SELECT * FROM worker_notification_outbox ORDER BY id').all();
  assert.equal((await outcome(makeAppointment('Pengadil','NULL'))).updated,false);
  await outcome(makeAppointment('Penolong Pengadil 1'));
  await outcome(makeAppointment(),'Ditolak');
  assert.equal(rows().length,0,'Drafts, assistants and rejections do not send links');
  const main=makeAppointment();
  const responseToken='f'.repeat(32);
  db.prepare('UPDATE lantikan_pengadil SET email_token=? WHERE id=?').run(responseToken,main.lantikanId);
  const acceptLink=origin+'/api/lantikan-jawab-token.php';
  const preview=await worker.appointmentEmailLink(new Request(acceptLink+`?token=${responseToken}&action=accept`),env);
  assert.match(await preview.text(),/Sahkan Jawapan Lantikan/);
  assert.equal(rows().length,0,'Opening the email does not queue a report link');
  const accepted=await worker.appointmentEmailLink(new Request(acceptLink,{
    method:'POST',body:new URLSearchParams({token:responseToken,action:'accept'}),
  }),env);
  assert.match(await accepted.text(),/Tugasan Diterima/);
  sends.length=0; // Admin response notices are independent of the report outbox.
  assert.equal((await outcome(main)).updated,false);
  assert.equal(rows().length,2,'Exactly one notice pair per acceptance');
  await worker.processNotificationOutbox(env);
  assert.equal(sends.length,0,'Wait for JFA to mirror the assignment');
  mirrored=true;
  db.exec('UPDATE worker_notification_outbox SET next_attempt_at=NULL');
  await worker.processNotificationOutbox(env);
  assert.deepEqual(sends.map(call=>call.channel),['telegram','email'],'Email fallback follows failed Telegram');
  assert.equal(sends[1].address,'test@example.invalid');
  await worker.processNotificationOutbox(env);
  assert.equal(sends.length,2,'Completed notices do not resend');
  const link=JSON.parse(rows()[1].payload_json).actions[0].url;
  const open=await worker.jfaC13(new Request(link),env);
  assert.equal(open.status,303);
  assert.doesNotMatch(open.headers.get('Location'),/ticket/);
  assert.match(open.headers.get('Set-Cookie'),/HttpOnly.*SameSite=Lax.*Secure/);
  const headers={Cookie:open.headers.get('Set-Cookie').split(';')[0],'X-RefPahang-External-Official-Id':'999'};
  const page=new URL(open.headers.get('Location'),link);
  const view=()=>worker.jfaC13(new Request(page,{headers}),env);
  assert.equal((await view()).status,200);
  assert.equal((await worker.jfaC13(new Request(page),env)).status,401);
  const data=new URL(page);
  data.searchParams.delete('view');
  const save=(originHeader)=>worker.jfaC13(new Request(data,{method:'POST',headers:{...headers,Origin:originHeader},body:'{"action":"SAVE"}'}),env);
  assert.equal((await save(origin)).status,200);
  assert.equal((await save('https://other.test')).status,403);
  const wrong=new URL(page);
  wrong.searchParams.set('match','11234567-1234-1234-1234-0123456789ab');
  assert.equal((await worker.jfaC13(new Request(wrong,{headers}),env)).status,403);
  const admin=new URL(page);
  admin.searchParams.set('view','admin');
  assert.equal((await worker.jfaC13(new Request(admin,{headers}),env)).status,403);
  const replacement=insert("INSERT INTO pengadil_luar(nama,negeri) VALUES('GANTI UJIAN','Pahang')");
  db.prepare('UPDATE lantikan_pengadil SET pengadil_luar_id=? WHERE id=?').run(replacement,main.lantikanId);
  db.prepare('UPDATE lantikan_pengadil SET pengadil_luar_id=? WHERE id=?').run(id,main.lantikanId);
  assert.equal((await view()).status,401,'Replacement revokes the old link even if the earlier official returns');
  telegramWorks=true;
  const next=makeAppointment();
  await outcome(next);
  await worker.processNotificationOutbox(env);
  assert.deepEqual(sends.map(call=>call.channel),['telegram','email','telegram'],'Telegram success suppresses the fallback');
  console.log('External report link: acceptance, JFA sync delay, channel fallback, private browser access and replacement revocation passed');
} finally { close(); }
