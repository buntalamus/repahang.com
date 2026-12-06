import assert from 'node:assert/strict';
import {bundle,openDatabase,sessionCookie,testPng} from './_harness.mjs';

const {submitRefereeApplication,deleteApplication}=await bundle(
  "export {submitRefereeApplication} from '../src/application-submit'; export {deleteApplication} from '../src/applications';"
);
const {db,DB,hooks,close}=openDatabase(['0001_worker_sessions','0011_application_uniqueness']);
const objects=new Map();
const emails=[];
// The applicant's copy carries the PDF; reviewers get a "Menunggu Semakan" notice.
const reviewSubject=/^(?:Permohonan Baharu Menunggu Semakan:|Permohonan Baru Memerlukan Pengesahan -)/;
const applicantEmails=()=>emails.filter(message=>!reviewSubject.test(message.subject));
const reviewerEmails=()=>emails.filter(message=>reviewSubject.test(message.subject));
const pdf=new TextEncoder().encode('%PDF-1.7\n% test');
const env={DB,STAGING_AUTH_ENABLED:'1',STAGING_WRITES_ENABLED:'1',
  BASE_URL:'https://staging.refpahang.example',
  MAIL_DAFTAR_USER:'daftar@refpahang.example',MAIL_DAFTAR_NAME:'PBNP',
  EMAIL:{send:async message=>{emails.push(message);return {messageId:'test'};}},
  MEDIA:{put:async(key,bytes,options)=>objects.set(key,{bytes,options}),
    get:async key=>objects.has(key)?{
      httpMetadata:{contentType:objects.get(key).options.httpMetadata.contentType},
      arrayBuffer:async()=>objects.get(key).bytes.buffer,
    }:null,delete:async key=>objects.delete(key)},
  ASSETS:{fetch:async()=>new Response('missing',{status:404})},
  BROWSER:{quickAction:async()=>new Response(pdf,{headers:{'Content-Type':'application/pdf'}})},
};
const png=testPng();
const cookie=await sessionCookie(db,80);
// These checks are about the submission itself; the snapshot's past open/close dates would close the form.
db.prepare(`UPDATE application_settings SET setting_value='' WHERE setting_key LIKE '%\\_open\\_date' ESCAPE '\\'
  OR setting_key LIKE '%\\_close\\_date' ESCAPE '\\'`).run();
function form(type='pengadil_berdaftar') {
  const data=new FormData();
  data.set('jenis_borang',type);
  data.set('nama_waris','Waris Ujian');
  data.set('hubungan_waris','Keluarga');
  data.set('telefon_waris','0123456789');
  data.set('saiz_baju','M');
  data.set('resit',new File([png],'resit.png',{type:'image/png'}));
  data.set('gambar',new File([png],'gambar.png',{type:'image/png'}));
  return data;
}
async function post(data=form(),withCookie=true,session=cookie) {
  return submitRefereeApplication(new Request('https://staging.refpahang.example/api/pengadil-application.php',{
    method:'POST',headers:withCookie?{Cookie:session}:{},body:data,
  }),env);
}
try {
  assert.equal((await post(form(),false)).status,401);
  env.STAGING_WRITES_ENABLED='0';
  assert.equal((await post()).status,503);
  env.STAGING_WRITES_ENABLED='1';
  db.prepare('UPDATE users SET alamat1=NULL WHERE id=80').run();
  const incompleteProfile=await post();
  assert.equal(incompleteProfile.status,400);
  assert.ok((await incompleteProfile.json()).missing_fields.includes('alamat1'));
  assert.equal(objects.size,0);
  db.prepare("UPDATE users SET alamat1='Alamat Ujian' WHERE id=80").run();
  const missing=form();missing.delete('resit');
  assert.equal((await post(missing)).status,400);
  const forged=form();forged.set('resit',new File([new TextEncoder().encode('invalid')],'resit.pdf',{type:'application/pdf'}));
  assert.equal((await post(forged)).status,400);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM permohonan WHERE user_id=80 AND tahun_permohonan=2027").get().n,0);
  hooks.beforeBatch=()=>{throw new Error('simulated database failure');};
  await assert.rejects(()=>post());
  assert.equal(objects.size,0);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM permohonan WHERE user_id=80 AND tahun_permohonan=2027").get().n,0);
  const declarations={
    declare1:1, declare2:1, declare3:1,
    declareHealth1:1, declareHealth2:1, declareHealth3:1, declareHealth4:0, declareHealth5:1,
  };
  const completed=form();
  for (const [key,value] of Object.entries(declarations)) completed.set(key,String(value));
  const response=await post(completed);
  assert.equal(response.status,200);
  const result=await response.json();
  assert.equal(result.error,false);
  assert.equal(result.linked_matches,51);
  assert.equal(result.email_sent,true);
  const stored=db.prepare('SELECT declare1,declare2,declare3,perakuan_json FROM permohonan WHERE id=?')
    .get(result.application_id);
  assert.deepEqual([stored.declare1,stored.declare2,stored.declare3],[1,1,1]);
  assert.deepEqual(JSON.parse(stored.perakuan_json),declarations);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM perlawanan WHERE user_id=80 AND permohonan_id=?").get(result.application_id).n,51);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM perlawanan WHERE user_id=80 AND status_pp='Disahkan' AND substr(tarikh,1,4)='2026'").get().n,51);
  assert.equal(applicantEmails().length,1);
  const copy=applicantEmails()[0];
  assert.equal(copy.attachments.length,1);
  assert.match(copy.attachments[0].filename,/R1_R2_R4/);
  assert.equal(copy.attachments[0].type,'application/pdf');
  assert.match(copy.text,/Menunggu Semakan PP Daerah/);
  // The applicant's PP Daerah review it first, so they (not Admin) are told.
  const districtPp=db.prepare(`SELECT id,email FROM users WHERE role='PP Daerah' AND aktif=1
    AND COALESCE(NULLIF(persatuan_id,0),district_id)=(SELECT persatuan_id FROM users WHERE id=80)`).all();
  assert.ok(districtPp.length>0);
  assert.deepEqual(reviewerEmails().map(message=>message.to.email).sort(),districtPp.map(pp=>pp.email).sort());
  assert.match(reviewerEmails()[0].html,/pp-daerah\/permohonan\/pengadil/);
  assert.equal(db.prepare(`SELECT COUNT(*) n FROM notifications WHERE subject='Permohonan Baharu Menunggu Semakan'
    AND user_id IN (SELECT id FROM users WHERE role='Admin')`).get().n,0);
  assert.equal(db.prepare(`SELECT COUNT(*) n FROM notifications WHERE subject='Permohonan Baharu Menunggu Semakan'
    AND user_id IN (${districtPp.map(pp=>pp.id).join(',')})`).get().n,districtPp.length);
  assert.equal((await post()).status,400);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM permohonan WHERE user_id=80 AND tahun_permohonan=2027").get().n,1);
  assert.equal(applicantEmails().length,1);
  assert.equal(objects.size,2);
  const ra=db.prepare("SELECT id FROM users WHERE role='Penilai' AND aktif=1 AND id NOT IN (SELECT user_id FROM permohonan WHERE jenis_borang='penilai_berdaftar' AND tahun_permohonan=2027) LIMIT 1").get();
  assert.ok(ra);
  const raCookie=await sessionCookie(db,ra.id);
  const raResponse=await post(form('penilai_berdaftar'),true,raCookie);
  assert.equal(raResponse.status,200);
  const raResult=await raResponse.json();
  assert.equal(raResult.error,false);
  assert.equal(db.prepare('SELECT perakuan_json FROM permohonan WHERE id=?').get(raResult.application_id).perakuan_json,null);
  assert.equal(raResult.email_sent,true);
  assert.match(applicantEmails().at(-1).attachments[0].filename,/RA_R1/);
  assert.equal(applicantEmails().at(-1).attachments.length,1);
  // The mobile app sends its session as a Bearer token, not a cookie; the copy still gets its PDF.
  const appRa=db.prepare("SELECT id FROM users WHERE role='Penilai' AND aktif=1 AND id NOT IN (SELECT user_id FROM permohonan WHERE jenis_borang='penilai_berdaftar' AND tahun_permohonan=2027) LIMIT 1").get();
  assert.ok(appRa);
  const appToken=(await sessionCookie(db,appRa.id)).split('=')[1];
  const appResponse=await submitRefereeApplication(new Request('https://staging.refpahang.example/api/pengadil-application.php',{
    method:'POST',headers:{Authorization:`Bearer ${appToken}`},body:form('penilai_berdaftar'),
  }),env);
  assert.equal(appResponse.status,200);
  assert.equal((await appResponse.json()).email_sent,true);
  assert.match(applicantEmails().at(-1).attachments[0].filename,/RA_R1/);
  const admin=db.prepare("SELECT id FROM users WHERE role='Admin' AND aktif=1 LIMIT 1").get();
  const adminCookie=await sessionCookie(db,admin.id);
  const allMatchesBefore=db.prepare('SELECT COUNT(*) n FROM perlawanan WHERE user_id=80').get().n;
  const deletion=await deleteApplication(new Request('https://staging.refpahang.example/api/admin-applications.php',{
    method:'POST',headers:{Cookie:adminCookie,'Content-Type':'application/json'},
    body:JSON.stringify({action:'delete_application',id:result.application_id}),
  }),env);
  assert.equal(deletion.status,200);
  assert.equal((await deletion.json()).unlinked_matches,51);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM perlawanan WHERE user_id=80 AND substr(tarikh,1,4)='2026' AND permohonan_id IS NULL").get().n,51);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM perlawanan WHERE user_id=80').get().n,allMatchesBefore);
  console.log('application submit/delete: auth/write gates, uploads, PDF mail (cookie and Bearer), duplicate guard and 51 preserved matches passed');
} finally {close();}
