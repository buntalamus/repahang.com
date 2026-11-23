import { currentUser, json } from './auth';
import { notifyMatchDecision } from './match-notify';
import type { MatchDecision, MatchSummary } from './match-notify';
import { boundedJson } from './request';
import type { Env } from './types';
import { conflictSummary, findMatchConflicts, recordKey, type MatchRecord } from './match-conflicts';
import { identifiedMatchKeySql } from './recorded-match-key';
import { adminMatchReviewSql } from './match-review-scope';

type MatchRow = Record<string, unknown> & {
  id: number; match_group_id: string | null; jadual_id: number | null; pengadil_id: number;
  group_key: string; group_status: string | null; status_pp: string | null;
};

const FIXTURE_GROUP_PREFIX = 'jadual:';
const adminReview = adminMatchReviewSql('p');

function idOf(value: unknown): number | null {
  if (typeof value !== 'number' && typeof value !== 'string') return null;
  if (!/^[1-9]\d*$/.test(String(value))) return null;
  const number = Number(value);
  return Number.isSafeInteger(number) ? number : null;
}

async function listMatches(request: Request, env: Env): Promise<Response> {
  const query = new URL(request.url).searchParams;
  const status = query.get('status') ?? '';
  const districtId = query.get('daerah_id') === '0' ? null : idOf(query.get('daerah_id'));
  const page = Math.max(1, Math.min(100_000, Math.trunc(Number(query.get('page')) || 1)));
  const perPage = Math.max(1, Math.min(100, Math.trunc(Number(query.get('per_page')) || 25)));
  const where: string[] = ['p.origin_record_id IS NULL'];
  const params: (string | number)[] = [];
  const key = (match: string, appointment: string) =>
    `COALESCE(${identifiedMatchKeySql(match, appointment)},'s:' || ${match}.id)`;
  if (districtId) { where.push('p.daerah_perlawanan_id=?'); params.push(districtId); }
  const year = query.get('year') ?? '';
  if (year && !/^(19|20|21)\d{2}$/.test(year)) return json({error:true,message:'Tahun tidak sah.'},422);
  if (year) { where.push("p.tarikh>=? AND p.tarikh<?"); params.push(`${year}-01-01`,`${Number(year)+1}-01-01`); }
  const validDate = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value)
    && !Number.isNaN(Date.parse(value)) && new Date(value).toISOString().slice(0,10) === value;
  const from = query.get('date_from') ?? '';
  const until = query.get('date_to') ?? '';
  if ((from && !validDate(from)) || (until && !validDate(until)) || (from && until && from>until)) {
    return json({error:true,message:'Julat tarikh tidak sah.'},422);
  }
  if (from) { where.push('p.tarikh>=?'); params.push(from); }
  if (until) { where.push('p.tarikh<=?'); params.push(until); }
  for (const field of ['jenis','nama_kejohanan'] as const) {
    const value = (query.get(field) ?? '').trim();
    if (value.length>255) return json({error:true,message:'Penapis terlalu panjang.'},422);
    if (value) { where.push(`p.${field}=?`); params.push(value); }
  }
  const search = (query.get('search') ?? '').trim();
  if (search.length>200) return json({error:true,message:'Carian maksimum 200 aksara.'},422);
  if (search) {
    // Match the entire group, then return every crew member in that match.
    where.push(`${key('p','lp')} IN (SELECT ${key('sx','slp')} FROM perlawanan sx
      LEFT JOIN lantikan_pengadil slp ON slp.id=sx.lantikan_id
      LEFT JOIN users su ON su.id=sx.user_id LEFT JOIN users sb ON sb.id=sx.submitted_by
      LEFT JOIN districts sd ON sd.id=sx.daerah_perlawanan_id
      WHERE (
        instr(lower(COALESCE(sx.home_team,'')),lower(?))>0 OR instr(lower(COALESCE(sx.away_team,'')),lower(?))>0
        OR instr(lower(COALESCE(sx.tempat,'')),lower(?))>0 OR instr(lower(COALESCE(sx.nama_kejohanan,'')),lower(?))>0
        OR instr(lower(COALESCE(sx.jenis,'')),lower(?))>0 OR instr(lower(COALESCE(su.nama_penuh,'')),lower(?))>0
        OR instr(lower(COALESCE(su.no_ic,'')),lower(?))>0 OR instr(lower(COALESCE(sb.nama_penuh,'')),lower(?))>0
        OR instr(lower(COALESCE(sd.nama,'')),lower(?))>0))`);
    params.push(...Array<string>(9).fill(search));
  }
  const predicate = where.join(' AND ');
  const records = 'FROM perlawanan p LEFT JOIN lantikan_pengadil lp ON lp.id=p.lantikan_id';
  const waiting = "(p.status_pp IS NULL OR p.status_pp='' OR p.status_pp='Belum Disahkan')";
  // Doubtful (Meragukan): waiting records that duplicate or clash with another
  // record, within the current filters, as the PP Daerah sees them.
  const waitingRows = await env.DB.prepare(`SELECT p.id,p.user_id,p.tarikh,p.masa,p.tempat,p.home_team,
      p.away_team,p.match_group_id,lp.jadual_id ${records}
    WHERE ${predicate} AND ${waiting}`).bind(...params).all<MatchRecord>();
  const conflicts = await findMatchConflicts(env, waitingRows.results);
  // Earlier individual overrides can leave a fixture with several statuses.
  // Pending review takes priority, and a group is verified only if all its records are.
  const grouped = `WITH grouped_matches AS (
    SELECT ${key('p','lp')} AS group_key,MAX(p.tarikh) AS day,MIN(p.id) AS first_id,
      MAX(${adminReview}) AS admin_review_required,
      CASE WHEN MAX(${waiting})=1 THEN 'Belum Disahkan'
        WHEN MAX(p.status_pp='Tidak Disahkan')=1 THEN 'Tidak Disahkan'
        ELSE MIN(p.status_pp) END AS group_status
    ${records} WHERE ${predicate} GROUP BY group_key
  )`;
  const stats = await env.DB.prepare(`${grouped}
    SELECT COUNT(*) AS total,COUNT(CASE WHEN group_status='Belum Disahkan' THEN 1 END) AS pending,
      COUNT(CASE WHEN group_status='Disahkan' THEN 1 END) AS verified,
      COUNT(CASE WHEN group_status='Tidak Disahkan' THEN 1 END) AS rejected,
      COUNT(CASE WHEN group_status='Belum Disahkan' AND admin_review_required THEN 1 END) AS admin_pending FROM grouped_matches`)
    .bind(...params).first<{ total: number; pending: number; verified: number; rejected: number; admin_pending: number }>();
  const statistics = { ...stats, doubtful: conflicts.size };
  const statuses = { pending: 'Belum Disahkan', verified: 'Disahkan', rejected: 'Tidak Disahkan' };
  const filteredStatus = status === 'pending' || status === 'verified' || status === 'rejected' ? status : null;
  const groupFilter = status === 'doubtful' ? 'WHERE group_key IN (SELECT value FROM json_each(?))'
    : status === 'admin_review' ? "WHERE group_status='Belum Disahkan' AND admin_review_required"
    : filteredStatus ? 'WHERE group_status=?' : '';
  const groupParams = status === 'doubtful' ? [JSON.stringify([...conflicts.keys()])]
    : filteredStatus ? [statuses[filteredStatus]] : [];
  const totalItems = status === 'doubtful' ? conflicts.size
    : stats?.[status === 'admin_review' ? 'admin_pending' : filteredStatus ?? 'total'] ?? 0;
  const currentPage = Math.min(page, Math.max(1,Math.ceil(totalItems/perPage)));
  const rows = await env.DB.prepare(`${grouped}, selected_groups AS (
      SELECT * FROM grouped_matches ${groupFilter} ORDER BY day DESC,first_id DESC LIMIT ? OFFSET ?
    ) SELECT sg.group_key,sg.group_status,sg.admin_review_required,p.id,p.match_group_id,lp.jadual_id,p.tarikh,p.masa,p.jenis,p.nama_kejohanan,
    p.tempat,p.jawatan,p.home_team,p.away_team,p.status_pp,p.catatan_pp,p.verified_at,p.created_at,
    p.lantikan_id,p.submitted_by,p.daerah_perlawanan_id,
    p.skor_ht_home,p.skor_ht_away,p.skor_ft_home,p.skor_ft_away,
    p.skor_et_home,p.skor_et_away,p.skor_ps_home,p.skor_ps_away,p.cuaca,
    d.nama AS daerah_perlawanan_nama,
    u.id AS pengadil_id,u.nama_penuh AS pengadil_nama,u.no_ic AS pengadil_ic,u.jenis_pengadil,b.daerah AS daerah_pengadil,
    sub.nama_penuh AS submitter_name,ver.nama_penuh AS verified_by_name
    ${records} JOIN selected_groups sg ON sg.group_key=${key('p','lp')}
    LEFT JOIN users u ON u.id=p.user_id
    LEFT JOIN persatuan_bolasepak_daerah b ON b.id=u.persatuan_id
    LEFT JOIN users sub ON sub.id=p.submitted_by
    LEFT JOIN users ver ON ver.id=p.verified_by
    LEFT JOIN districts d ON d.id=p.daerah_perlawanan_id
    WHERE p.origin_record_id IS NULL
    ORDER BY sg.day DESC,sg.first_id DESC,((CASE WHEN ${waiting} THEN 'Belum Disahkan'
      ELSE p.status_pp END) IS sg.group_status) DESC,p.id`)
    .bind(...params,...groupParams,perPage,(currentPage-1)*perPage).all<MatchRow>();
  const groups = new Map<string, Record<string, unknown>>();
  for (const row of rows.results) {
    const key = row.group_key;
    let group = groups.get(key);
    if (!group) {
      // Both existing clients send match_group_id for groups. A fixture's
      // token resolves through the schedule link without changing history rows.
      const groupId = row.match_group_id || (row.jadual_id === null ? null : FIXTURE_GROUP_PREFIX + row.jadual_id);
      group = {
        match_group_id: groupId,id: row.id,tarikh: row.tarikh,masa: row.masa,
        jenis: row.jenis,nama_kejohanan: row.nama_kejohanan,tempat: row.tempat,
        home_team: row.home_team,away_team: row.away_team,status_pp: row.group_status,
        catatan_pp: row.catatan_pp,verified_at: row.verified_at,
        verified_by_name: row.verified_by_name,created_at: row.created_at,
        lantikan_id: row.lantikan_id,submitted_by: row.submitted_by,
        submitter_name: row.submitter_name,daerah_perlawanan_id: row.daerah_perlawanan_id,
        daerah_perlawanan_nama: row.daerah_perlawanan_nama,
        skor_ht_home: row.skor_ht_home,skor_ht_away: row.skor_ht_away,
        skor_ft_home: row.skor_ft_home,skor_ft_away: row.skor_ft_away,
        skor_et_home: row.skor_et_home,skor_et_away: row.skor_et_away,
        skor_ps_home: row.skor_ps_home,skor_ps_away: row.skor_ps_away,
        cuaca: row.cuaca,is_grouped: groupId !== null,officials: [],
        admin_review_required: Boolean(row.admin_review_required),
        pertindihan: conflicts.get(key) ?? [],
      };
      groups.set(key, group);
    }
    (group.officials as Record<string, unknown>[]).push({
      id: row.id,user_id: row.pengadil_id,nama: row.pengadil_nama,
      no_ic: row.pengadil_ic,jenis_pengadil: row.jenis_pengadil,jawatan: row.jawatan,
      daerah: row.daerah_pengadil,
      status_pp: row.status_pp,
    });
  }
  const [districts, options] = await Promise.all([
    env.DB.prepare('SELECT id,nama FROM districts ORDER BY nama').all(),
    env.DB.prepare(`SELECT DISTINCT substr(tarikh,1,4) AS year,jenis,nama_kejohanan
      FROM perlawanan WHERE origin_record_id IS NULL ORDER BY year DESC`).all<{year:string;jenis:string;nama_kejohanan:string}>(),
  ]);
  return json({ error: false,
    matches: [...groups.values()], statistics, districts: districts.results,
    filters: {
      years:[...new Set(options.results.map(r=>r.year).filter(v=>/^\d{4}$/.test(v)))],
      kinds:[...new Set(options.results.map(r=>r.jenis).filter(Boolean))].sort(),
      tournaments:[...new Set(options.results.map(r=>r.nama_kejohanan).filter(Boolean))].sort(),
    },
    pagination: { page:currentPage,per_page:perPage,total_pages:Math.ceil(totalItems/perPage),total_items:totalItems },
  });
}

function target(input: Record<string, unknown>): { where: string; value: string | number } | Response {
  if (input.match_group_id != null && input.match_group_id !== '') {
    if (typeof input.match_group_id !== 'string' || input.match_group_id.length > 100) {
      return json({ error: true, message: 'ID perlawanan tidak sah.' }, 422);
    }
    if (input.match_group_id.startsWith(FIXTURE_GROUP_PREFIX)) {
      const jadualId = idOf(input.match_group_id.slice(FIXTURE_GROUP_PREFIX.length));
      if (!jadualId) return json({ error: true, message: 'ID jadual perlawanan tidak sah.' }, 422);
      return { where: `lantikan_id IN (SELECT id FROM lantikan_pengadil WHERE jadual_id=?)
        AND NULLIF(match_group_id,'') IS NULL AND origin_record_id IS NULL`, value: jadualId };
    }
    return { where: 'match_group_id=?', value: input.match_group_id };
  }
  const id = idOf(input.match_id);
  if (!id) return json({ error: true, message: 'ID perlawanan diperlukan.' }, 422);
  return { where: 'id=?', value: id };
}

async function changeMatch(request: Request, env: Env, adminId: number, adminName: string): Promise<Response> {
  const body = await boundedJson(request, 8192);
  if (body instanceof Response) return body;
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return json({ error: true, message: 'Data tidak sah.' }, 400);
  }
  const input = body as Record<string, unknown>;
  const matchTarget = target(input);
  if (matchTarget instanceof Response) return matchTarget;
  const justification = typeof input.justification === 'string' ? input.justification.trim() : '';
  if (justification.length > 1000) return json({ error: true, message: 'Justifikasi terlalu panjang.' }, 422);
  if (request.method === 'DELETE' && !justification) {
    return json({ error: true, message: 'Justifikasi wajib diisi untuk memadam rekod.' }, 422);
  }
  const action = input.action;
  if (request.method === 'POST' && !['verify','reject','revert'].includes(String(action))) {
    return json({ error: true, message: 'Action tidak sah.' }, 422);
  }
  if (request.method === 'POST' && action !== 'revert' && !justification) {
    return json({ error: true, message: 'Justifikasi wajib diisi untuk override admin.' }, 422);
  }
  const rows = await env.DB.prepare(`SELECT p.id,p.home_team,p.away_team,p.tarikh,p.masa,p.tempat,p.jenis,p.user_id,
    p.match_group_id,p.origin_record_id,${adminReview} AS admin_review_required
    FROM perlawanan p WHERE ${matchTarget.where} ORDER BY p.id`).bind(matchTarget.value)
    .all<MatchRecord & { jenis: string | null; origin_record_id: number | null; admin_review_required: number }>();
  if (!rows.results.length) return json({ error: true, message: 'Perlawanan tidak dijumpai.' }, 404);
  if (rows.results.some(row => row.origin_record_id !== null)) return json({ error: true,
    message: 'Rekod negeri asal yang diterima telah dikunci. Semak menu Rekod Negeri Asal.' },409);
  const first = rows.results[0];
  if (first.admin_review_required && matchTarget.where === 'id=?') {
    return json({ error: true, message: 'Buka perlawanan berkumpulan untuk memproses semua rekod KUP sekali gus.' }, 409);
  }
  if (first.admin_review_required && action === 'verify' && request.method === 'POST') {
    const conflicts = (await findMatchConflicts(env, rows.results)).get(recordKey(first)) ?? [];
    if (conflicts.length && input.sahkan_pertindihan !== true) {
      return json({ error: true, pertindihan: conflicts,
        message: `${conflictSummary(conflicts)} Semak rekod tersebut dan tandakan semakan sebelum mengesahkan.` }, 409);
    }
  }
  const description = `${first.home_team ?? ''} vs ${first.away_team ?? ''} (${rows.results.length} rekod) - Justifikasi: ${justification}`;
  if (request.method === 'DELETE') {
    // This is the explicit perlawanan deletion control. Preserve the audit
    // description in the same D1 transaction as the deletion.
    const results = await env.DB.batch([
      env.DB.prepare(`DELETE FROM perlawanan WHERE ${matchTarget.where}`).bind(matchTarget.value),
      env.DB.prepare(`INSERT INTO activity_log(user_id,action,table_name,record_id,description,created_at)
        VALUES(?,?,'perlawanan',?,?,datetime('now','+8 hours'))`)
        .bind(adminId, matchTarget.where === 'id=?' ? 'admin_delete_match' : 'admin_delete_match_group', first.id, description),
    ]);
    if (results[0].meta.changes < 1) return json({ error: true, message: 'Perlawanan tidak dijumpai.' }, 404);
    const notified = await notifyOfficials(env, rows.results.map((row) => row.user_id), 'delete', first, justification);
    return json({ error: false, officials_notified: notified, message: matchTarget.where === 'id=?'
      ? 'Perlawanan berjaya dipadam.' : `Perlawanan dipadam (${rows.results.length} rekod).` });
  }
  const status = action === 'verify' ? 'Disahkan' : action === 'reject' ? 'Tidak Disahkan' : 'Belum Disahkan';
  const note = `[${first.admin_review_required ? 'Admin Rentas Daerah' : 'Admin Override'} - ${adminName}] ${action === 'revert'
    ? justification || 'Status dikembalikan untuk semakan semula.' : justification}`;
  const subject = action === 'verify' ? 'Perlawanan Disahkan (Admin)'
    : action === 'reject' ? 'Perlawanan Tidak Disahkan (Admin)' : 'Perlawanan Dikembalikan (Admin)';
  const day = first.tarikh.split('-').reverse().join('/');
  const message = action === 'verify'
    ? `Rekod perlawanan ${first.home_team} vs ${first.away_team} pada ${day} telah disahkan oleh Admin.`
    : action === 'reject'
      ? `Rekod perlawanan ${first.home_team} vs ${first.away_team} pada ${day} tidak disahkan oleh Admin. Justifikasi: ${justification}`
      : `Rekod perlawanan ${first.home_team} vs ${first.away_team} pada ${day} telah dikembalikan untuk semakan semula oleh Admin.`;
  const recipients = [...new Set(rows.results.map((row) => row.user_id).filter((id): id is number => id !== null))];
  const statements: D1PreparedStatement[] = [
    env.DB.prepare(`UPDATE perlawanan SET status_pp=?,catatan_pp=?,verified_at=datetime('now','+8 hours'),verified_by=?
      WHERE ${matchTarget.where}`).bind(status, note, adminId, matchTarget.value),
    ...recipients.map((recipient) => env.DB.prepare(`INSERT INTO notifications(user_id,type,subject,message,is_read,created_at)
      VALUES(?,'Pengesahan Perlawanan',?,?,0,datetime('now','+8 hours'))`)
      .bind(recipient, subject, message)),
    env.DB.prepare(`INSERT INTO activity_log(user_id,action,table_name,record_id,description,created_at)
      VALUES(?,?,'perlawanan',?,?,datetime('now','+8 hours'))`)
      .bind(adminId, matchTarget.where === 'id=?' ? 'admin_override_match' : 'admin_override_match_group',
        first.id, `Override ${description} - Status: ${status}`),
  ];
  const results = await env.DB.batch(statements);
  if (results[0].meta.changes < 1) return json({ error: true, message: 'Perlawanan tidak dijumpai.' }, 404);
  const decisionLabel = first.admin_review_required ? 'Admin' : 'Admin Override';
  const response = action === 'verify' ? `Perlawanan berjaya disahkan (${decisionLabel}).`
    : action === 'reject' ? `Perlawanan ditolak (${decisionLabel}).` : 'Status perlawanan dikembalikan.';
  const notified = await notifyOfficials(env, recipients, action as MatchDecision, first, justification);
  return json({ error: false, officials_notified: notified, message: response });
}

export async function adminMatches(request: Request, env: Env): Promise<Response> {
  if (!['GET','POST','DELETE'].includes(request.method)) {
    return json({ error: true, message: 'Kaedah tidak dibenarkan.' }, 405);
  }
  const user = await currentUser(request, env);
  if (!user) return json({ error: true, message: 'Sesi tidak sah. Sila log masuk semula.' }, 401);
  if (user.role !== 'Admin') return json({ error: true, message: 'Akses ditolak.' }, 403);
  if (request.method === 'GET') return listMatches(request, env);
  if (env.STAGING_WRITES_ENABLED !== '1') {
    return json({ error: true, message: 'Tindakan tulis belum tersedia di staging.' }, 503);
  }
  return changeMatch(request, env, user.id, user.nama_penuh);
}

async function notifyOfficials(env: Env, userIds: Array<number | null>, decision: MatchDecision,
  match: MatchSummary, note: string): Promise<number> {
  try { return await notifyMatchDecision(env, userIds, decision, match, 'Admin', note); } catch (error) {
    console.error('[admin-matches] notification failed', error instanceof Error ? error.message : error);
    return 0;
  }
}
