import {currentUser,json} from './auth';
import type {Env} from './types';
import {c13BrowserAccess,c13BrowserRequest,c13BrowserRedirect,c13LaunchUrl} from './c13-browser';
import {externalReportAccess,externalReportCookie,externalReportHeaders,externalReportMatch,
  reportMatchId,reportToken} from './external-match-reports';
import {sha256Hex} from './php/lantikan-helper';

interface AdminReport {fixture_id?:unknown;tournament_id?:unknown;venue_name?:string|null}
interface LinkedReport extends AdminReport { match_id: string }
interface ReportFixture extends LinkedReport {
  status?: string;
  finished?: number;
  c12_ready_at?: number | null;
  c13_ready_at?: number | null;
}
interface AdminReportData {
  records?: LinkedReport[];
  c12Records?: LinkedReport[];
  matches?: ReportFixture[];
}
async function adminReportVenues(response:Response,env:Env):Promise<Response>{
  const payload=await response.json() as {data?:{records?:AdminReport[];c12Records?:AdminReport[];matches?:AdminReport[]}};
  const reports=[...(payload.data?.records??[]),...(payload.data?.c12Records??[]),...(payload.data?.matches??[])];
  const ids=[...new Set(reports.map(r=>Number(r.fixture_id)).filter(id=>Number.isSafeInteger(id)&&id>0))];
  if(ids.length){
    const rows=await env.DB.prepare('SELECT id,kejohanan_id,tempat FROM jadual_perlawanan WHERE id IN (SELECT value FROM json_each(?))')
      .bind(JSON.stringify(ids)).all<{id:number;kejohanan_id:number;tempat:string|null}>();
    const venues=new Map(rows.results.map(row=>[`${row.kejohanan_id}:${row.id}`,row.tempat]));
    for(const report of reports)report.venue_name=venues.get(`${Number(report.tournament_id)}:${Number(report.fixture_id)}`)??null;
  }
  const headers=new Headers(response.headers);headers.delete('Content-Length');
  return new Response(JSON.stringify(payload),{status:response.status,headers});
}

async function tournamentMatchReports(
  env: Env, tournamentId: number, headers: Headers,
): Promise<Response> {
  const tournament = await env.DB.prepare('SELECT nama FROM kejohanan WHERE id=?')
    .bind(tournamentId).first<{ nama: string }>();
  if (!tournament) return json({error:true,message:'Kejohanan tidak dijumpai.'},404);
  const [fixtures, upstream] = await Promise.all([
    env.DB.prepare(`
      SELECT id,no_perlawanan,pasukan_home,pasukan_away,tempat,status,
        unixepoch(date(tarikh) || ' ' || time(masa),'-8 hours') AS scheduled_start
      FROM jadual_perlawanan WHERE kejohanan_id=?
    `).bind(tournamentId).all<{
      id: number; no_perlawanan: string; pasukan_home: string | null; pasukan_away: string | null;
      tempat: string | null; status: string; scheduled_start: number | null;
    }>(),
    env.JFA_C13_SERVICE?.fetch(new Request('https://jfa-c13.internal/c13/admin',{headers}))
      .then(async response => response.ok ? (await response.json() as {data?:AdminReportData}).data ?? null : null)
      .catch(() => null) ?? null,
  ]);
  const inTournament = (row: AdminReport) => Number(row.tournament_id) === tournamentId;
  const linked = new Map((upstream?.matches ?? []).filter(inTournament).map(row => [Number(row.fixture_id),row]));
  const records = (upstream?.records ?? []).filter(inTournament);
  const c12Records = (upstream?.c12Records ?? []).filter(inTournament);
  const reported = new Map([...records,...c12Records].map(row => [Number(row.fixture_id),row.match_id]));
  const matchIds = new Map<number,string>();
  const matches = fixtures.results.map(row => {
    const source = linked.get(row.id);
    const matchId = source?.match_id ?? reported.get(row.id) ?? `refpahang:${row.id}`;
    matchIds.set(row.id,matchId);
    return {
      ...source, match_id:matchId, fixture_id:row.id, tournament_id:tournamentId,
      tournament_name:tournament.nama, match_number:row.no_perlawanan,
      home_name:row.pasukan_home,away_name:row.pasukan_away,venue_name:row.tempat,scheduled_start:row.scheduled_start,
      status:row.status==='Dibatalkan' ? 'DIBATALKAN' : row.status==='Ditangguhkan' ? 'DITUNDA' : source?.status,
      document_source:source || reported.has(row.id) ? 'connected' : upstream ? 'unlinked' : 'unavailable',
    };
  });
  const linkedToFixture = (report: LinkedReport) => matchIds.get(Number(report.fixture_id))===report.match_id;
  return json({error:false,data:{
    matches,records:records.filter(linkedToFixture),c12Records:c12Records.filter(linkedToFixture),
    document_source_available:!!upstream,
  }});
}

/** Identity is taken from this portal's session, never a browser-supplied id.
 * The private JFA service independently verifies the current R appointment. */
export async function jfaC13(request:Request,env:Env):Promise<Response>{
  const incoming=new URL(request.url),view=incoming.searchParams.get('view');
  const external=view==='external'||incoming.searchParams.get('access')==='external';
  if(!['GET','POST'].includes(request.method))return json({error:true,message:'Kaedah tidak disokong.'},405);
  if(request.method==='POST'&&((request.headers.get('Origin')&&request.headers.get('Origin')!==incoming.origin)||request.headers.get('Sec-Fetch-Site')==='cross-site'))return json({error:true,message:'Permintaan mesti daripada portal RefPahang.'},403);
  if(request.method==='POST'&&env.STAGING_WRITES_ENABLED!=='1')return json({error:true,message:'Penghantaran laporan belum dibuka.'},403);
  if((['open','external'].includes(view??'')&&request.method!=='GET')||(view==='launch'&&request.method!=='POST'))return json({error:true,message:'Kaedah tidak disokong.'},405);
  if(external&&view!==null&&view!=='page'&&view!=='external')return json({error:true,message:'Akses dihadkan kepada laporan perlawanan.'},403);
  const rawTicket=view==='external'?incoming.searchParams.get('ticket'):
    request.headers.get('Cookie')?.split(';').map(cookie=>cookie.trim())
      .find(cookie=>cookie.startsWith(externalReportCookie+'='))?.slice(externalReportCookie.length+1);
  const guest=external&&env.STAGING_AUTH_ENABLED==='1'&&rawTicket&&reportToken.test(rawTicket)
    ?await externalReportAccess(env,await sha256Hex(rawTicket)):null;
  if(external&&!guest)return json({error:true,message:'Pautan laporan tidak sah atau telah tamat. Hubungi Admin RefPahang.'},401);
  if(guest&&view==='external'){
    const match=await externalReportMatch(env,guest).catch(()=>null);
    if(!match)return json({error:true,message:'Pautan perlawanan JFA belum tersedia. Sila cuba lagi sebentar.'},409);
    const target=new URL('/api/jfa-c13.php',incoming);
    target.searchParams.set('view','page');
    target.searchParams.set('access','external');
    target.searchParams.set('match',match);
    return new Response(null,{status:303,headers:{
      Location:target.pathname+target.search,
      'Set-Cookie':`${externalReportCookie}=${rawTicket}; Path=/api/jfa-c13.php; Max-Age=7200; HttpOnly; SameSite=Lax; Secure`,
      'Cache-Control':'private, no-store','Referrer-Policy':'no-referrer',
    }});
  }
  if(guest&&!reportMatchId.test(incoming.searchParams.get('match')??''))return json({error:true,message:'Perlawanan diperlukan.'},400);
  const session=guest||view==='open'?null:await currentUser(request,env);
  const browser=guest||session?null:await c13BrowserAccess(request,env);
  if(view==='open'&&!browser)return json({error:true,message:'Pautan C13 tamat tempoh atau tidak sah. Buka semula melalui aplikasi RefPahang.'},401);
  const authRequest=browser?c13BrowserRequest(request,browser):request;
  const user=guest?null:session??await currentUser(authRequest,env);
  if(!user&&!guest)return json({error:true,message:'Sesi tidak sah. Sila log masuk RefPahang semula.'},401);
  if(view==='admin'&&(user?.role!=='Admin'||browser))return json({error:true,message:'Salinan C13 ini hanya untuk Admin RefPahang.'},403);
  if(view==='admin'&&request.method!=='GET')return json({error:true,message:'Salinan C13 Admin ialah bacaan sahaja.'},405);
  const tournamentParam=incoming.searchParams.get('kejohanan_id');
  if(view==='admin'&&tournamentParam!==null&&!['match','record','document','form'].some(key=>incoming.searchParams.has(key))){
    const tournamentId=Number(tournamentParam);
    if(!/^[1-9]\d*$/.test(tournamentParam)||!Number.isSafeInteger(tournamentId)){
      return json({error:true,message:'ID kejohanan tidak sah.'},400);
    }
    return tournamentMatchReports(env,tournamentId,new Headers({'X-RefPahang-User-Id':String(user!.id)}));
  }
  if(browser&&view!=='open'&&incoming.searchParams.get('match')!==browser.matchId)return json({error:true,message:'Akses ini hanya untuk C13 perlawanan yang dibuka melalui aplikasi.'},403);
  if(!env.JFA_C13_SERVICE)return json({error:true,message:'Sambungan C13 JFA belum tersedia.'},503);
  const target=new URL('https://jfa-c13.internal/c13');target.search=incoming.search;
  target.searchParams.delete('access');
  target.searchParams.delete('ticket');
  if(view==='page')target.pathname='/c13/page';
  if(view==='links')target.pathname='/c13/links';
  if(view==='admin')target.pathname='/c13/admin';
  if(view==='open'){target.search='';target.searchParams.set('match',browser!.matchId);}
  const headers=guest?externalReportHeaders(guest):new Headers({'X-RefPahang-User-Id':String(user!.id)});
  if(guest)headers.set('X-C13-Match-Id',incoming.searchParams.get('match')!);
  if(browser)headers.set('X-C13-Match-Id',browser.matchId);
  for(const name of ['Content-Type','Idempotency-Key']){const value=request.headers.get(name);if(value)headers.set(name,value);}
  let body:ArrayBuffer|undefined;
  if(request.method==='POST'&&view!=='launch'){
    const reader=request.body?.getReader(),chunks:Uint8Array[]=[];let length=0;
    if(reader)while(true){const chunk=await reader.read();if(chunk.done)break;length+=chunk.value.byteLength;if(length>320000){await reader.cancel();return json({error:true,message:'Kandungan C13 terlalu besar.'},413);}chunks.push(chunk.value);}
    const combined=new Uint8Array(length);let offset=0;for(const chunk of chunks){combined.set(chunk,offset);offset+=chunk.byteLength;}body=combined.buffer;
  }
  try{
    const response=await env.JFA_C13_SERVICE.fetch(new Request(target,{method:view==='launch'?'GET':request.method,headers,...(body?{body}: {})}));
    if(!response.ok)return response;
    if(view==='open'){await response.body?.cancel();return c13BrowserRedirect(request,browser!);}
    if(view==='launch'){
      await response.body?.cancel();
      return json({error:false,url:await c13LaunchUrl(env,authRequest,incoming.searchParams.get('match')??'')});
    }
    const isAdminList=view==='admin'&&response.headers.get('Content-Type')?.includes('application/json')
      &&!incoming.searchParams.has('record')&&!incoming.searchParams.has('document');
    const result=isAdminList?await adminReportVenues(response,env):new Response(response.body,response);
    if(view==='admin'&&result.headers.get('Content-Type')?.includes('application/pdf')){
      const mode=incoming.searchParams.get('mode');
      if(mode==='preview'||mode==='download'){
        const disposition=(result.headers.get('Content-Disposition')??'').replace(/^(?:inline|attachment)\s*;?\s*/i,'');
        result.headers.set('Content-Disposition',`${mode==='preview'?'inline':'attachment'}; ${disposition||'filename="laporan-perlawanan.pdf"'}`);
      }
    }
    if(guest)result.headers.set('Cache-Control','private, no-store');
    result.headers.set('Referrer-Policy','no-referrer');return result;
  }
  catch{return json({error:true,message:'Sambungan C13 JFA tidak dapat dicapai. Cuba semula.'},502);}
}
