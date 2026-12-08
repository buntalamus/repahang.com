import { authorizeAppointmentResource, districtOf, localOfficialSql } from './appointment-access';
import { activeOfficialSql, MATCH_YEAR_SQL } from './appointment-eligibility';
import { appChannelSql } from './channels';
import {currentUser,json} from './auth';
import {appointmentWritesEnabled,lantikanWrite} from './lantikan-write';
import {autoTolakLantikanTertunggak,retryPendingKupCrewNotifications,hasMatchStarted} from './php/lantikan-helper';
import {auditMetaFrom} from './php/lantikan-audit';
import { ACTIVE_TOURNAMENT_APPOINTMENT_SQL, officialKey, type OfficialIds } from './appointment-statistics';
import type {Env} from './types';

type Tournament = {kejohanan_id:number;peringkat_kejohanan:string;tarikh:string;masa:string|null};
type PoolOfficial = OfficialIds & Record<string,unknown> & {
  nama_penuh:string|null;daerah:string|null;negeri:string|null;jumlah_lantikan_kejohanan:number;
};
type TeamHistory = {pasukan:string;jumlah:number};

/** Admin match assignment view and the write actions of api/lantikan.php. */
export async function adminAppointments(request:Request,env:Env):Promise<Response> {
  const user=await currentUser(request,env);
  if (!user) return json({error:true,message: 'Sesi tidak sah. Sila log masuk semula.'},401);
  const access=await authorizeAppointmentResource(request,env,user,'appointment');
  if (access) return access;
  if (request.method!=='GET') return lantikanWrite(request,env,user);
  const raw=new URL(request.url).searchParams.get('jadual_id');
  const jadualId=Number(raw);
  if (!raw || !/^[1-9]\d*$/.test(raw) || !Number.isSafeInteger(jadualId)) {
    return json({error:true,message:'jadual_id diperlukan.'},400);
  }
  // PHP expires overdue answers and retries a queued crew notice on every view.
  if (appointmentWritesEnabled(env)) {
    await autoTolakLantikanTertunggak(env,{jadual_id:jadualId},auditMetaFrom(request));
    try {await retryPendingKupCrewNotifications(env,jadualId);}
    catch (error) {console.error('[lantikan.php GET] KUP crew retry error',
      error instanceof Error ? error.message : error);}
  }
  const tournament=await env.DB.prepare(`
    SELECT jp.kejohanan_id,jp.tarikh,jp.masa,COALESCE(k.peringkat_kejohanan,'Daerah') AS peringkat_kejohanan
    FROM jadual_perlawanan jp LEFT JOIN kejohanan k ON k.id=jp.kejohanan_id
    WHERE jp.id=? LIMIT 1
  `).bind(jadualId).first<Tournament>();
  if (!tournament) return json({error:true,message:'Perlawanan tidak dijumpai.'},404);
  const [assignments,pool,history]=await Promise.all([
    env.DB.prepare(`
      SELECT lp.id,lp.jawatan,lp.status,lp.komen,lp.tarikh_jawab,lp.notif_hantar,
        lp.tg_notif_hantar,lp.tarikh_notif,lp.created_at,
        CASE WHEN lp.status='Ditolak' AND lp.komen='Ditolak automatik - tiada jawapan dalam tempoh'
          THEN 1 ELSE 0 END AS is_auto_tolak,
        lp.pengadil_id,lp.pengadil_luar_id,
        CASE WHEN COALESCE(u.email,pl.emel,'')<>'' THEN 1 ELSE 0 END AS email_available,
        CASE WHEN COALESCE(u.telegram_chat_id,pl.telegram_chat_id) IS NOT NULL
          AND COALESCE(u.telegram_chat_id,pl.telegram_chat_id)<>'' THEN 1 ELSE 0 END AS telegram_linked,
        CASE WHEN lp.pengadil_id IS NOT NULL THEN u.nama_penuh ELSE pl.nama END AS nama_penuh,
        CASE WHEN lp.pengadil_id IS NOT NULL THEN u.no_telefon ELSE pl.no_tel END AS no_telefon,
        CASE WHEN lp.pengadil_id IS NOT NULL THEN u.email ELSE pl.emel END AS email,
        CASE WHEN lp.pengadil_id IS NOT NULL THEN u.jenis_pengadil ELSE pl.jenis_pengadil END AS jenis_pengadil,
        CASE WHEN lp.pengadil_id IS NOT NULL THEN u.daerah ELSE pl.daerah END AS daerah,
        CASE WHEN lp.pengadil_id IS NOT NULL THEN u.negeri ELSE pl.negeri END AS negeri,
        CASE WHEN lp.pengadil_id IS NOT NULL THEN 'Berdaftar' ELSE 'Luar' END AS jenis_sumber
      FROM lantikan_pengadil lp
      LEFT JOIN users u ON u.id=lp.pengadil_id
      LEFT JOIN pengadil_luar pl ON pl.id=lp.pengadil_luar_id
      WHERE lp.jadual_id=?
      ORDER BY CASE lp.jawatan WHEN 'Pengadil' THEN 1 WHEN 'Penolong Pengadil 1' THEN 2
        WHEN 'Penolong Pengadil 2' THEN 3 WHEN 'Pegawai ke4' THEN 4
        WHEN 'Penilai Pengadil' THEN 5 ELSE 6 END,lp.id
    `).bind(jadualId).all(),
    env.DB.prepare(`
      WITH workload AS (
        SELECT lp.pengadil_id,lp.pengadil_luar_id,COUNT(DISTINCT lp.jadual_id) AS jumlah
        FROM jadual_perlawanan jp JOIN lantikan_pengadil lp ON lp.jadual_id=jp.id
        WHERE jp.kejohanan_id=? AND ${ACTIVE_TOURNAMENT_APPOINTMENT_SQL}
        GROUP BY lp.pengadil_id,lp.pengadil_luar_id
      ), booked AS (
        SELECT DISTINCT lp.pengadil_id,lp.pengadil_luar_id,1 AS bertindih
        FROM jadual_perlawanan target
        JOIN jadual_perlawanan other ON other.tarikh=target.tarikh AND other.masa IS target.masa AND other.id<>target.id
        JOIN lantikan_pengadil lp ON lp.jadual_id=other.id
        WHERE target.id=? AND lp.status IN ('Belum Jawab','Diterima')
      )
      SELECT pp.id AS pool_id,pp.pengadil_id,pp.pengadil_luar_id,
        CASE WHEN pp.pengadil_id IS NOT NULL THEN u.nama_penuh ELSE pl.nama END AS nama_penuh,
        CASE WHEN pp.pengadil_id IS NOT NULL THEN u.no_telefon ELSE pl.no_tel END AS no_telefon,
        CASE WHEN pp.pengadil_id IS NOT NULL THEN u.email ELSE pl.emel END AS email,
        CASE WHEN pp.pengadil_id IS NOT NULL THEN u.jenis_pengadil ELSE pl.jenis_pengadil END AS jenis_pengadil,
        CASE WHEN pp.pengadil_id IS NOT NULL AND trim(COALESCE(u.telegram_chat_id,''))=''
          AND NOT ${appChannelSql('u.id')} THEN 1 ELSE 0 END AS contact_channel_required,
        ${appChannelSql('u.id')} AS app_linked,
        CASE WHEN pp.pengadil_id IS NOT NULL AND NOT ${activeOfficialSql('u', MATCH_YEAR_SQL)}
          THEN 1 ELSE 0 END AS inactive_official,
        CASE WHEN COALESCE(u.telegram_chat_id,pl.telegram_chat_id) IS NOT NULL
          AND trim(COALESCE(u.telegram_chat_id,pl.telegram_chat_id))<>'' THEN 1 ELSE 0 END AS telegram_linked,
        CASE WHEN pp.pengadil_id IS NOT NULL THEN 'Berdaftar' ELSE 'Luar' END AS jenis_sumber,
        CASE WHEN pp.pengadil_id IS NOT NULL THEN u.daerah ELSE pl.daerah END AS daerah,
        CASE WHEN pp.pengadil_id IS NOT NULL THEN u.negeri ELSE pl.negeri END AS negeri,
        COALESCE(booked.bertindih,0) AS jadual_bertindih,
        COALESCE(workload.jumlah,0) AS jumlah_lantikan_kejohanan
      FROM pool_pengadil pp
      JOIN jadual_perlawanan jp ON jp.kejohanan_id=pp.kejohanan_id AND jp.id=?
      LEFT JOIN users u ON u.id=pp.pengadil_id
      LEFT JOIN pengadil_luar pl ON pl.id=pp.pengadil_luar_id
      LEFT JOIN workload ON workload.pengadil_id IS pp.pengadil_id AND workload.pengadil_luar_id IS pp.pengadil_luar_id
      LEFT JOIN booked ON booked.pengadil_id IS pp.pengadil_id AND booked.pengadil_luar_id IS pp.pengadil_luar_id
      WHERE pp.kejohanan_id=? ${user.role==='PP Daerah' ? `AND pp.pengadil_luar_id IS NULL AND ${localOfficialSql('u')}` : ''}
    `).bind(tournament.kejohanan_id,jadualId,jadualId,tournament.kejohanan_id,...(user.role==='PP Daerah' ? [districtOf(user)] : [])).all<PoolOfficial>(),
    env.DB.prepare(`
      WITH target AS (
        SELECT kejohanan_id,tarikh,time(masa) AS masa,kategori,pasukan_home,pasukan_away
        FROM jadual_perlawanan WHERE id=?
      ), teams AS (
        SELECT trim(pasukan_home) COLLATE NOCASE AS pasukan FROM target
        UNION SELECT trim(pasukan_away) FROM target
      ), previous_matches AS (
        SELECT jp.id,teams.pasukan,ROW_NUMBER() OVER (
          PARTITION BY teams.pasukan ORDER BY jp.tarikh DESC,time(jp.masa) DESC,jp.id DESC
        ) AS urutan
        FROM target JOIN jadual_perlawanan jp ON jp.kejohanan_id=target.kejohanan_id
        JOIN teams ON teams.pasukan=trim(jp.pasukan_home) COLLATE NOCASE
          OR teams.pasukan=trim(jp.pasukan_away) COLLATE NOCASE
        WHERE lower(teams.pasukan) NOT IN ('','-','—','n/a','tiada')
          AND (jp.tarikh,time(jp.masa)) < (target.tarikh,target.masa)
          AND COALESCE(jp.status,'') NOT IN ('Dibatalkan','Ditangguhkan')
          AND (trim(COALESCE(target.kategori,''))='' OR trim(COALESCE(jp.kategori,''))=''
            OR trim(jp.kategori)=trim(target.kategori) COLLATE NOCASE)
      )
      SELECT lp.pengadil_id,lp.pengadil_luar_id,pm.pasukan,COUNT(DISTINCT pm.id) AS jumlah
      FROM previous_matches pm JOIN lantikan_pengadil lp ON lp.jadual_id=pm.id
      WHERE pm.urutan<=2 AND lp.status='Diterima'
      GROUP BY lp.pengadil_id,lp.pengadil_luar_id,pm.pasukan
      ORDER BY pm.pasukan COLLATE NOCASE
    `).bind(jadualId).all<OfficialIds & TeamHistory>(),
  ]);
  const historyByOfficial=new Map<string,TeamHistory[]>();
  for (const row of history.results) {
    const key=officialKey(row);
    const entries=historyByOfficial.get(key) ?? [];
    entries.push({pasukan:row.pasukan,jumlah:row.jumlah});
    historyByOfficial.set(key,entries);
  }
  const state=tournament.peringkat_kejohanan==='Negeri';
  const started=hasMatchStarted(tournament.tarikh,tournament.masa ?? '');
  const referees=pool.results.map((official)=>{
    const history=historyByOfficial.get(officialKey(official)) ?? [];
    return {
      recentMatches:history.reduce((total,item)=>total+item.jumlah,0),
      data:{...official,sejarah_lantikan_pasukan:history,
        contact_channel_required:started ? 0 : official.contact_channel_required,
        wilayah:(state ? official.daerah : official.negeri) || '-'},
    };
  }).sort((a,b)=>a.recentMatches-b.recentMatches
    || a.data.jumlah_lantikan_kejohanan-b.data.jumlah_lantikan_kejohanan
    || (a.data.nama_penuh ?? '').localeCompare(b.data.nama_penuh ?? '', 'ms'));
  return json({error:false,data:assignments.results,referees:referees.map(official=>official.data),
    region_label:state ? 'Daerah' : 'Negeri'});
}
