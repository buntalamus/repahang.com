import { currentUser, json } from './auth';
import type { Env } from './types';

export type OfficialIds = { pengadil_id: number | null; pengadil_luar_id: number | null };
export const officialKey = (official: OfficialIds) => `${official.pengadil_id ?? ''}:${official.pengadil_luar_id ?? ''}`;
export const ACTIVE_TOURNAMENT_APPOINTMENT_SQL = `lp.status IN ('Diterima','Belum Jawab')
  AND COALESCE(jp.status,'') NOT IN ('Dibatalkan','Ditangguhkan')`;

type Official = OfficialIds & { nama_penuh: string | null; daerah: string | null };
type Assignment = Official & {
  jadual_id: number;
  diterima: number;
  jawatan_json: string;
  kategori: string | null;
  pasukan_home: string | null;
  pasukan_away: string | null;
};
type TeamCount = { pasukan: string; kategori: string; jumlah: number };

export async function appointmentStatistics(request: Request, env: Env): Promise<Response> {
  if (request.method !== 'GET') return json({ error: true, message: 'Kaedah tidak dibenarkan.' }, 405);
  const user = await currentUser(request, env);
  if (!user) return json({ error: true, message: 'Sesi tidak sah. Sila log masuk semula.' }, 401);
  if (user.role !== 'Admin') return json({ error: true, message: 'Hanya Admin boleh melihat statistik lantikan.' }, 403);

  const params = new URL(request.url).searchParams;
  const raw = params.get('kejohanan_id') ?? '';
  const tournamentId = Number(raw);
  if (!/^[1-9]\d*$/.test(raw) || !Number.isSafeInteger(tournamentId)) {
    return json({ error: true, message: 'Kejohanan diperlukan.' }, 400);
  }
  const group = params.get('kumpulan');
  if (group !== null && group !== 'kup' && group !== 'ra') {
    return json({ error: true, message: 'Kumpulan lantikan tidak sah.' }, 400);
  }
  const roleFilter = (column: string) => group === null ? ''
    : `AND ${column} ${group === 'ra' ? '=' : '<>'} 'Penilai Pengadil'`;
  const tournament = await env.DB.prepare(`
    SELECT k.id, (SELECT COUNT(*) FROM jadual_perlawanan jp
      WHERE jp.kejohanan_id=k.id AND COALESCE(jp.status,'') NOT IN ('Dibatalkan','Ditangguhkan')) AS jumlah_perlawanan
    FROM kejohanan k WHERE k.id=?
  `).bind(tournamentId).first<{ id: number; jumlah_perlawanan: number }>();
  if (!tournament) return json({ error: true, message: 'Kejohanan tidak dijumpai.' }, 404);

  const [pool, assignments] = await Promise.all([
    env.DB.prepare(`
      SELECT pp.pengadil_id,pp.pengadil_luar_id,COALESCE(u.nama_penuh,pl.nama) AS nama_penuh,
        COALESCE(u.daerah,pl.daerah) AS daerah
      FROM pool_pengadil pp
      LEFT JOIN users u ON u.id=pp.pengadil_id
      LEFT JOIN pengadil_luar pl ON pl.id=pp.pengadil_luar_id
      WHERE pp.kejohanan_id=? AND (pp.pengadil_id IS NOT NULL OR pp.pengadil_luar_id IS NOT NULL)
        ${roleFilter("trim(COALESCE(u.jenis_pengadil,pl.jenis_pengadil,''))")}
    `).bind(tournamentId).all<Official>(),
    env.DB.prepare(`
      SELECT lp.pengadil_id,lp.pengadil_luar_id,COALESCE(u.nama_penuh,pl.nama) AS nama_penuh,
        COALESCE(u.daerah,pl.daerah) AS daerah,jp.id AS jadual_id,
        jp.kategori,jp.pasukan_home,jp.pasukan_away,MAX(lp.status='Diterima') AS diterima,
        json_group_array(DISTINCT lp.jawatan) AS jawatan_json
      FROM jadual_perlawanan jp JOIN lantikan_pengadil lp ON lp.jadual_id=jp.id
      LEFT JOIN users u ON u.id=lp.pengadil_id
      LEFT JOIN pengadil_luar pl ON pl.id=lp.pengadil_luar_id
      WHERE jp.kejohanan_id=? AND ${ACTIVE_TOURNAMENT_APPOINTMENT_SQL}
        AND (lp.pengadil_id IS NOT NULL OR lp.pengadil_luar_id IS NOT NULL)
        ${roleFilter('lp.jawatan')}
      GROUP BY jp.id,lp.pengadil_id,lp.pengadil_luar_id
    `).bind(tournamentId).all<Assignment>(),
  ]);

  const officials = new Map<string, {
    id: string; nama_penuh: string; daerah: string | null;
    diterima: number; belum_jawab: number; pasukan: Map<string, TeamCount>; jawatan: Map<string, number>;
  }>();
  function officialStats(official: Official) {
    const id = officialKey(official);
    const existing = officials.get(id);
    if (existing) return existing;
    const row = {
      id, nama_penuh: official.nama_penuh || `Pegawai #${official.pengadil_id ?? official.pengadil_luar_id}`,
      daerah: official.daerah, diterima: 0, belum_jawab: 0,
      pasukan: new Map<string, TeamCount>(), jawatan: new Map<string, number>(),
    };
    officials.set(id, row);
    return row;
  }

  for (const official of pool.results) officialStats(official);
  const coveredMatches = new Set<number>();
  const roleTotals = new Map<string, number>();
  let accepted = 0;
  for (const assignment of assignments.results) {
    coveredMatches.add(assignment.jadual_id);
    const official = officialStats(assignment);
    const positions = JSON.parse(assignment.jawatan_json) as (string | null)[];
    for (const position of positions) {
      if (!position) continue;
      official.jawatan.set(position, (official.jawatan.get(position) ?? 0) + 1);
      roleTotals.set(position, (roleTotals.get(position) ?? 0) + 1);
    }
    if (!assignment.diterima) {
      official.belum_jawab++;
      continue;
    }
    official.diterima++;
    accepted++;

    const kategori = assignment.kategori?.trim() ?? '';
    const teams = new Map<string, string>();
    for (const name of [assignment.pasukan_home, assignment.pasukan_away]) {
      const pasukan = name?.trim() ?? '';
      const key = pasukan.toLowerCase();
      if (!['', '-', '—', 'n/a', 'tiada'].includes(key)) teams.set(key, pasukan);
    }
    for (const [team, pasukan] of teams) {
      const key = JSON.stringify([team, kategori.toLowerCase()]);
      const item = official.pasukan.get(key) ?? { pasukan, kategori, jumlah: 0 };
      item.jumlah++;
      official.pasukan.set(key, item);
    }
  }

  const pegawai = Array.from(officials.values(), ({ pasukan, jawatan, ...official }) => ({
    ...official,
    jumlah: official.diterima + official.belum_jawab,
    jawatan: Object.fromEntries(jawatan),
    pasukan_berulang: Array.from(pasukan.values()).filter(team => team.jumlah > 1)
      .sort((a, b) => b.jumlah - a.jumlah || a.pasukan.localeCompare(b.pasukan, 'ms')),
  })).sort((a, b) => b.jumlah - a.jumlah || a.nama_penuh.localeCompare(b.nama_penuh, 'ms'));

  return json({ error: false, data: {
    ringkasan: {
      jumlah: assignments.results.length,
      diterima: accepted,
      belum_jawab: assignments.results.length - accepted,
      perlawanan: coveredMatches.size,
      jumlah_perlawanan: tournament.jumlah_perlawanan,
      pegawai_belum_dilantik: pegawai.filter(official => !official.jumlah).length,
      padanan_berulang: pegawai.reduce((total, official) => total + official.pasukan_berulang.length, 0),
      jawatan: Object.fromEntries(roleTotals),
    },
    pegawai,
  } });
}
