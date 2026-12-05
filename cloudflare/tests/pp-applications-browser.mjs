// Built Angular screens with private HTTP fixtures; no production decisions.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {spawn} from 'node:child_process';
import {readFile,mkdtemp,mkdir,writeFile,rm,readdir} from 'node:fs/promises';
import {createRequire} from 'node:module';
import path from 'node:path';
import os from 'node:os';

const root=new URL('../../frontend/dist/frontend/browser/',import.meta.url).pathname;
const out=new URL('../../output/pp-applications/',import.meta.url).pathname;
await mkdir(out,{recursive:true});
const row={id:604,nama_penuh:'PEMOHON PP UJIAN',jenis_borang:'penilai_berdaftar',
  jenis_pengadil:'Penilai Pengadil',jenis_permohonan:'Pembaharuan Tahunan RA',
  application_category:'penilai_berdaftar',application_queue:'pegawai_pembangunan',tahun_permohonan:2027,status:'Menunggu Admin',
  no_kp:'000101000001',payment_amount:'80.00',url_resit:'/uploads/resit-ujian.pdf',url_gambar_profil:'/assets/Pahang_FA_logo.png',
  district_nama:'Persatuan Bolasepak Daerah Rompin',tarikh_hantar:'2026-11-20 16:26:34'};
const writes=[],queries=[],checks=[];
const paymentWrites=[],paymentQueries=[];
let reportsFixture = false;
const server=createServer(async(req,res)=>{try{
  const url=new URL(req.url,'http://localhost');let body,type='application/json';
  if(url.pathname==='/api/session.php')body={authenticated:true,user_id:1,user_email:'fixture@example.invalid',
    user_role:'Admin',nama_penuh:'ADMIN UJIAN',password_changed:1};
  else if(url.pathname==='/api/application-settings.php')body={error:false,years:{berdaftar:2027,penilai:2027,bertulis:2026,kelas1:2026}};
  else if(url.pathname==='/api/admin-users.php')body={error:false,users:[],persatuan:[]};
  else if(url.pathname==='/api/admin-profile.php')body={error:false,profile:{nama_penuh:'ADMIN UJIAN'}};
  else if(url.pathname==='/api/admin-dashboard-tasks.php')body={error:false,tasks:{pending_applications:1}};
  else if(url.pathname==='/api/admin-dashboard-stats.php')body={error:false,stats:{year:2027,
    application_years:{pegawai_pembangunan:2027},applications_by_type:{pegawai_pembangunan:{total:1,pending:1,approved:0}}}};
  else if(url.pathname==='/api/admin-applications.php'){
    queries.push(Object.fromEntries(url.searchParams));
    const type=url.searchParams.get('type');
    const applications=!type||type==='pp'?[{...row}]:[];
    if (reportsFixture && type==='pp') {
      for (let i=1;i<=11;i++) applications.push({...row,id:604+i,nama_penuh:`PEMOHON PP ${i}`,status:'Lengkap'});
      applications.push({...row,id:700,nama_penuh:'PEMOHON DITOLAK',status:'Ditolak'});
    }
    body={error:false,applications};
  }else if(url.pathname==='/api/statistics.php'){
    body={error:false,data:{applications:{byType:{pegawai_pembangunan:{total:13,pending:0,approved:12,rejected:1}}}}};
  }else if(url.pathname==='/api/admin-application-payments.php'){
    if(req.method==='POST'){
      const chunks=[];for await(const chunk of req)chunks.push(chunk);
      const input=JSON.parse(Buffer.concat(chunks));paymentWrites.push(input);
      const snapshot={payment_review_id:paymentWrites.length,payment_received_sen:input.amount_sen,
        payment_paid_on:input.paid_on,payment_reviewed_at:input.paid_on};
      Object.assign(row,snapshot);
      body={error:false,data:snapshot};
    }else{
      paymentQueries.push(Object.fromEntries(url.searchParams));
      body={error:false,data:{byCategory:{pegawai_pembangunan:{fees_sen:8000,received_sen:row.payment_received_sen??0,
        confirmed:row.payment_received_sen==null?0:1,receipts_unreviewed:row.payment_received_sen==null?1:0}}}};
    }
  }else if(url.pathname==='/api/admin-approve.php'){
    const chunks=[];for await(const chunk of req)chunks.push(chunk);
    const input=JSON.parse(Buffer.concat(chunks));writes.push(input);
    row.status=input.action==='approve'?'Lengkap':'Ditolak';body={error:false,message:'Keputusan disimpan.'};
  }else if(url.pathname.startsWith('/api/'))body={error:false,data:[],notifications:[],unread_count:0};
  else{
    let file=path.resolve(root,'.'+url.pathname);if(!file.startsWith(root))throw Error('Path');
    try{body=await readFile(file);}catch{file=path.join(root,'index.html');body=await readFile(file);}
    type=({'.js':'application/javascript','.css':'text/css','.html':'text/html','.png':'image/png','.svg':'image/svg+xml','.woff2':'font/woff2'}[path.extname(file)]??'application/octet-stream');
  }
  res.writeHead(200,{'Content-Type':type});res.end(type==='application/json'?JSON.stringify(body):body);
}catch(e){res.writeHead(500);res.end(e.message);}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const base=`http://127.0.0.1:${server.address().port}`;
const profile=await mkdtemp(path.join(os.tmpdir(),'ref-pp-'));
const chrome=spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',[
  '--headless','--disable-gpu','--hide-scrollbars','--remote-debugging-port=0',`--user-data-dir=${profile}`,'--no-first-run','about:blank',
],{stdio:['ignore','ignore','pipe']});
let ws;
try{
  const endpoint=await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('Chrome timeout')),15000);
    chrome.stderr.on('data',b=>{const match=b.toString().match(/DevTools listening on (ws:\/\/\S+)/);if(match){clearTimeout(timer);resolve(match[1]);}});});
  const targets=await(await fetch(`http://127.0.0.1:${new URL(endpoint).port}/json`)).json();
  ws=new WebSocket(targets.find(t=>t.type==='page').webSocketDebuggerUrl);await new Promise(r=>ws.addEventListener('open',r,{once:true}));
  let sequence=0;const pending=new Map();
  ws.addEventListener('message',event=>{const m=JSON.parse(event.data);if(m.id){const p=pending.get(m.id);pending.delete(m.id);m.error?p.reject(Error(m.error.message)):p.resolve(m.result);}});
  const send=(method,params={})=>new Promise((resolve,reject)=>{const id=++sequence;pending.set(id,{resolve,reject});ws.send(JSON.stringify({id,method,params}));});
  const ev=async expression=>{const r=await send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});if(r.exceptionDetails)throw Error(r.exceptionDetails.exception?.description??r.exceptionDetails.text);return r.result.value;};
  const wait=async expression=>{for(let i=0;i<150;i++){if(await ev(`Boolean(${expression})`))return;await new Promise(r=>setTimeout(r,80));}throw Error('Wait: '+expression+' '+await ev('document.body.innerText.slice(-2000)'));};
  let host="document.querySelector('app-admin-applications')";
  const click=async label=>{const expression=`[...${host}.querySelectorAll('button')].find(b=>b.textContent.trim()===${JSON.stringify(label)}&&!b.disabled&&b.getClientRects().length)`;
    await wait(expression);await ev(`${expression}.click()`);};
  const navigate=async route=>{await send('Page.navigate',{url:base+route});};
  assert.ok(process.env.AXE_PATH,'Set AXE_PATH to axe-core/axe.min.js.');
  await send('Page.enable');await send('Runtime.enable');
  await send('Page.addScriptToEvaluateOnNewDocument',{source:await readFile(process.env.AXE_PATH,'utf8')});
  async function inspect(name,width){
    assert.equal(await ev('document.documentElement.scrollWidth>innerWidth+1'),false,`${name}: horizontal overflow at ${width}`);
    const violations=await ev(`axe.run(${host},{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa']}}).then(r=>r.violations.map(v=>({id:v.id,nodes:v.nodes.map(n=>n.target)})))`);
    checks.push({name,width,violations});
    await writeFile(path.join(out,'browser-checks.json'),JSON.stringify({checks,writes,queries},null,2));
    assert.deepEqual(violations,[],name+' accessibility');
    const shot=await send('Page.captureScreenshot',{format:'png'});await writeFile(path.join(out,`${name}-${width}.png`),Buffer.from(shot.data,'base64'));
  }
  for(const width of [1280,390]){
    row.status='Menunggu Admin';
    await send('Emulation.setDeviceMetricsOverride',{width,height:900,deviceScaleFactor:1,mobile:width<500});
    await navigate('/admin');await wait(`document.querySelector('app-admin-dashboard')?.textContent.includes('PEMOHON PP UJIAN')`);
    const link="[...document.querySelectorAll('a')].find(a=>a.textContent.includes('Permohonan PP')&&a.href.includes('type=pp'))";
    await wait(link);assert.ok((await ev(`${link}.href`)).includes('year=2027'));
    await ev(`${link}.click()`);await wait(`${host}?.textContent.includes('PEMOHON PP UJIAN')`);
    assert.ok(queries.some(q=>q.type==='pp'&&q.year==='2027'));
    assert.ok(await ev(`[...${host}.querySelectorAll('p')].some(p=>p.textContent.includes('Pembaharuan Tahunan RA')&&p.getClientRects().length)`));
    await inspect('pp-list',width);
    assert.equal(await ev(`[...${host}.querySelectorAll('button')].some(b=>['Seminar','Ujian'].includes(b.textContent.trim())&&b.getClientRects().length)`),false);
    const decision=width<500?"[...document.querySelectorAll('app-admin-applications button')].find(b=>b.textContent.trim()==='Lulus/Tolak'&&b.getClientRects().length)"
      :`${host}.querySelector('button[aria-label="Lulus/Tolak: Lulus atau tolak permohonan"]')`;
    await ev(`${decision}.click()`);await click('Lulus');await inspect('pp-approve',width);await click('Luluskan');
    await wait(`${host}?.textContent.includes('Diluluskan')&&!${host}.textContent.includes('Luluskan Permohonan')`);
    assert.deepEqual(writes.at(-1),{permohonan_id:604,action:'approve',notes:''});
    row.status='Menunggu Admin';await navigate('/admin/permohonan?type=pp');await wait(`${host}?.textContent.includes('PEMOHON PP UJIAN')`);
    assert.equal(await ev('location.pathname'),'/admin/permohonan-pp');
    assert.equal(queries.at(-1).year,'2027','PP uses the annual session by default');
    await ev(`${decision}.click()`);await click('Tolak');
    await ev(`(()=>{const f=${host}.querySelector('textarea');f.value='Dokumen tidak lengkap';f.dispatchEvent(new Event('input',{bubbles:true}));})()`);
    await inspect('pp-reject',width);await click('Tolak');
    await wait(`${host}?.textContent.includes('Ditolak')&&!${host}.textContent.includes('Tolak Permohonan')`);
    assert.deepEqual(writes.at(-1),{permohonan_id:604,action:'reject',notes:'Dokumen tidak lengkap'});
    for (const route of ['/admin/permohonan','/admin/permohonan-ra']) {
      await navigate(route);await wait(`${host}?.textContent.includes('Tiada Rekod')`);
      assert.equal(await ev(`${host}.textContent.includes('PEMOHON PP UJIAN')`),false);
    }
  }
  reportsFixture=true;
  row.status='Lengkap';
  host="document.querySelector('app-admin-reports')";
  const field = (selector, value, event) => ev(`(()=>{
    const input=${host}.querySelector(${JSON.stringify(selector)});
    input.value=${JSON.stringify(value)};input.dispatchEvent(new Event(${JSON.stringify(event)},{bubbles:true}));
  })()`);
  await send('Emulation.setDeviceMetricsOverride',{width:1280,height:900,deviceScaleFactor:1,mobile:false});
  await navigate('/admin/laporan');await wait(`${host}?.textContent.includes('Ringkasan Bayaran')`);
  await field('#reports-year','2027','change');
  await wait(`${host}?.querySelector('[aria-pressed]')`);
  const category=`[...${host}.querySelectorAll('button[aria-pressed]')].find(b=>b.textContent.includes('Permohonan PP'))`;
  await ev(`${category}.click()`);await wait(`${host}?.textContent.includes('PEMOHON PP UJIAN')`);
  await field('select[aria-label="Status permohonan"]','Lengkap','change');
  await ev(`${host}.querySelector('summary').click()`);
  await click('Semak Bayaran');await wait(`${host}.querySelector('dialog[open]')`);
  await inspect('payment-dialog',1280);
  await field('dialog[open] input[formcontrolname="amount"]','82.55','input');
  await field('dialog[open] input[formcontrolname="date"]','2025-12-31','input');
  await click('Simpan Pengesahan');
  await wait(`${host}.querySelector('app-payment-summary').textContent.includes('82.55')`);
  assert.deepEqual(paymentWrites.at(-1),{id:604,review_id:0,amount_sen:8255,paid_on:'2025-12-31'});
  await field('app-payment-summary select','payment','change');
  await wait(`${host}.querySelector('app-payment-summary').textContent.includes('Bil. Disahkan')
    && !${host}.querySelector('app-payment-summary').textContent.includes('Yuran Direkodkan')`);
  assert.ok(paymentQueries.some(q=>q.year==='2027'&&q.basis==='payment'));

  const downloadDir=path.join(profile,'downloads');
  await mkdir(downloadDir);
  await send('Browser.setDownloadBehavior',{behavior:'allow',downloadPath:downloadDir});
  await click('Muat Turun Senarai Pemohon');
  let file;
  for(let i=0;i<100&&!file;i++){
    file=(await readdir(downloadDir)).find(name=>name.endsWith('.xlsx'));
    if(!file)await new Promise(resolve=>setTimeout(resolve,80));
  }
  assert.equal(file,'Senarai_Pemohon_Permohonan_PP_2027.xlsx');
  const {Workbook}=createRequire(new URL('../../frontend/package.json',import.meta.url))('exceljs');
  const workbook=new Workbook();
  await workbook.xlsx.readFile(path.join(downloadDir,file));
  const sheet=workbook.getWorksheet('Senarai Pemohon');
  assert.equal(sheet.rowCount,14,'export includes 12 filtered results across both pages');
  assert.equal(sheet.getCell('C3').value,'000101000001');
  assert.equal(sheet.getCell('G3').value,'Pembaharuan Tahunan RA');
  assert.equal(sheet.getCell('M3').value,82.55);
  assert.equal(sheet.getCell('N3').value,'2025-12-31');
  assert.ok(!sheet.getColumn(2).values.includes('PEMOHON DITOLAK'));

  await click('Semak Bayaran');await click('Batal Pengesahan');await click('Sahkan Batal');
  await wait(`${host}.querySelector('app-application-payment').textContent.includes('Bayaran belum disahkan')`);
  assert.deepEqual(paymentWrites.at(-1),{id:604,review_id:1,amount_sen:null,paid_on:null});
  await send('Emulation.setDeviceMetricsOverride',{width:390,height:900,deviceScaleFactor:1,mobile:true});
  await inspect('payment-report-mobile',390);
  await writeFile(path.join(out,'browser-checks.json'),JSON.stringify({checks,writes,queries},null,2));
  console.log('Desktop and phone: PP decisions, payment confirmation/cancellation, annual summary and filtered Excel passed WCAG AA checks.');
}finally{
  ws?.close();chrome.kill();await new Promise(r=>chrome.once('exit',r));
  await rm(profile,{recursive:true,force:true,maxRetries:5,retryDelay:200});await new Promise(r=>server.close(r));
}
