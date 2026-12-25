import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import ts from 'typescript';
let user={id:162,role:'Pengadil'};
globalThis.c13TestUser=()=>user;
const source=readFileSync(new URL('../src/jfa-c13.ts',import.meta.url),'utf8').replace("import {currentUser,json} from './auth';","const currentUser=async()=>globalThis.c13TestUser();const json=(body,status=200)=>Response.json(body,{status});");
const isolated=source.replace("import {c13BrowserAccess,c13BrowserRequest,c13BrowserRedirect,c13LaunchUrl} from './c13-browser';","const c13BrowserAccess=async()=>null; const c13BrowserRequest=r=>r;")
  .replace(/import \{externalReportAccess,[\s\S]+?from '\.\/external-match-reports';/, "const externalReportCookie='external-test';")
  .replace("import {sha256Hex} from './php/lantikan-helper';", "");
const compiled=ts.transpileModule(isolated,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}}).outputText;
const {jfaC13}=await import(`data:text/javascript,${encodeURIComponent(compiled)}`);
let forwarded=null,count=0;
const env={STAGING_WRITES_ENABLED:'1',JFA_C13_SERVICE:{async fetch(r){count++;forwarded=r;return Response.json({status:'ok',data:{received:true}});}}};
const get=(query='',headers={})=>new Request('https://refpahang.test/api/jfa-c13.php'+query,{headers});
assert.equal((await jfaC13(get('?view=page',{'X-RefPahang-User-Id':'999',Cookie:'PRIVATE_COOKIE',Authorization:'Bearer PRIVATE_TOKEN'}),env)).status,200);
assert.equal(forwarded.headers.get('X-RefPahang-User-Id'),'162','Only validated session identity crosses the private binding');
assert.equal(new URL(forwarded.url).pathname,'/c13/page');assert.equal(forwarded.headers.get('Cookie'),null);assert.equal(forwarded.headers.get('Authorization'),null);
user=null;const before=count;assert.equal((await jfaC13(get(),env)).status,401);assert.equal(count,before);
user={id:162,role:'Pengadil'};assert.equal((await jfaC13(get(),{})).status,503);
const post=(body,origin='https://refpahang.test')=>new Request('https://refpahang.test/api/jfa-c13.php?match=abc',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json','Idempotency-Key':'test-key-123'},body});
assert.equal((await jfaC13(post('{}','https://other.test'),env)).status,403);
assert.equal((await jfaC13(post('{}'),{...env,STAGING_WRITES_ENABLED:'0'})).status,403);
assert.equal((await jfaC13(post('x'.repeat(320001)),env)).status,413);
assert.equal((await jfaC13(post(JSON.stringify({action:'SAVE',userId:999})),env)).status,200);
assert.equal(forwarded.headers.get('X-RefPahang-User-Id'),'162');assert.equal(forwarded.headers.get('Idempotency-Key'),'test-key-123');assert.equal(new URL(forwarded.url).searchParams.get('match'),'abc');assert.equal(JSON.parse(await forwarded.text()).action,'SAVE');
assert.equal((await jfaC13(get(),{...env,JFA_C13_SERVICE:{fetch(){throw Error('Unavailable');}}})).status,502);
assert.equal((await jfaC13(get('?view=admin'),env)).status,403);
user={id:1,role:'Admin'};
assert.equal((await jfaC13(get('?view=admin'),env)).status,200);
assert.equal(new URL(forwarded.url).pathname,'/c13/admin');
assert.equal((await jfaC13(new Request('https://refpahang.test/api/jfa-c13.php?view=admin',{method:'POST',body:'{}'}),env)).status,405);
assert.equal((await jfaC13(get('?view=admin&match=abc&record=report'),env)).status,200);
assert.equal(new URL(forwarded.url).searchParams.get('record'),'report');
const reportEnv={...env,DB:{prepare(sql){assert.match(sql,/json_each/);return {bind(ids){assert.deepEqual(JSON.parse(ids),[40,41]);return {async all(){return {results:[{id:40,kejohanan_id:26,tempat:'Padang Ujian'},{id:41,kejohanan_id:26,tempat:'Padang Kedua'}]};}};}};}},
 JFA_C13_SERVICE:{async fetch(){return Response.json({data:{records:[{fixture_id:40,tournament_id:26},{fixture_id:40,tournament_id:27}],c12Records:[{fixture_id:40,tournament_id:26}],matches:[{fixture_id:41,tournament_id:26,finished:1,c13_ready_at:1793509200}]}});}}};
const listing=await(await jfaC13(get('?view=admin'),reportEnv)).json();
assert.equal(listing.data.records[0].venue_name,'Padang Ujian');
assert.equal(listing.data.c12Records[0].venue_name,'Padang Ujian');
assert.equal(listing.data.records[1].venue_name,null,'Venue must match both fixture and tournament');
assert.deepEqual(listing.data.matches,[{fixture_id:41,tournament_id:26,finished:1,c13_ready_at:1793509200,venue_name:'Padang Kedua'}]);
const scopedEnv={...env,DB:{prepare(sql){return {bind(id){return {
  first:async()=>id===26||id===27?{nama:id===26?'Liga JFA':'MSSM'}:null,
  all:async()=>{
    assert.match(sql,/FROM jadual_perlawanan WHERE kejohanan_id=\?/);
    return {results:[{id:40,no_perlawanan:'04',pasukan_home:'A',pasukan_away:'B',tempat:'Padang RefPahang',
      scheduled_start:1793509200,status:id===26?'Ditangguhkan':'Selesai'}]};
  },
};}};}},JFA_C13_SERVICE:{async fetch(request){
  assert.equal(new URL(request.url).pathname,'/c13/admin');
  return Response.json({data:{
    matches:[{fixture_id:40,tournament_id:26,match_id:'jfa-match',finished:1,c13_ready_at:1793509200}],
    records:[{fixture_id:40,tournament_id:26,match_id:'jfa-match',id:'record'},
      {fixture_id:41,tournament_id:26,match_id:'jfa-match',id:'wrong-fixture'}],
    c12Records:[],
  }});
}}};
assert.equal((await jfaC13(get('?view=admin&kejohanan_id=abc'),scopedEnv)).status,400);
assert.equal((await jfaC13(get('?view=admin&kejohanan_id=88'),scopedEnv)).status,404);
const scoped=async(id,scopeEnv=scopedEnv)=>(await (await jfaC13(get(`?view=admin&kejohanan_id=${id}`),scopeEnv)).json()).data;
const connected=await scoped(26);
assert.deepEqual(connected.records.map(row=>row.id),['record']);
assert.equal(connected.matches[0].document_source,'connected');
assert.equal(connected.matches[0].status,'DITUNDA','The RefPahang postponement supersedes stale source data');
assert.equal(connected.matches[0].venue_name,'Padang RefPahang');
const mssm=await scoped(27);
assert.deepEqual(mssm.records,[]);
assert.equal(mssm.matches[0].tournament_name,'MSSM');
assert.equal(mssm.matches[0].match_id,'refpahang:40');
assert.equal(mssm.matches[0].document_source,'unlinked');
const unavailable=await scoped(27,{...scopedEnv,JFA_C13_SERVICE:{async fetch(){throw Error('Offline');}}});
assert.equal(unavailable.document_source_available,false);
assert.equal(unavailable.matches[0].document_source,'unavailable');
for(const form of ['C12','C13'])for(const mode of ['preview','download']){
 const bytes=new TextEncoder().encode('%PDF-original-'+form);
 const pdfEnv={...env,JFA_C13_SERVICE:{async fetch(){return new Response(bytes,{headers:{'Content-Type':'application/pdf','Content-Disposition':`${form==='C12'?'attachment':'inline'}; filename="${form}-original.pdf"`,'Cache-Control':'private, no-store'}});}}};
 const query=form==='C12'?'form=C12&document=doc':'record=report';
 const response=await jfaC13(get(`?view=admin&match=abc&${query}&mode=${mode}`),pdfEnv);
 assert.equal(response.headers.get('Content-Disposition'),`${mode==='preview'?'inline':'attachment'}; filename="${form}-original.pdf"`);
 assert.equal(response.headers.get('Cache-Control'),'private, no-store');
 assert.deepEqual(new Uint8Array(await response.arrayBuffer()),bytes,'Preview and download preserve the original PDF');
}
delete globalThis.c13TestUser;
console.log('JFA C13 proxy: session identity, no cookie/token forwarding, same-origin writes, write gate, body bound, private service routing and unavailable service passed.');
