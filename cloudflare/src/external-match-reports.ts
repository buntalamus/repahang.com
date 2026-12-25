import type { Env } from './types';
import type { LantikanSnapshot } from './php/lantikan-audit';
import { baseUrl } from './php/email';
import { randomHex, sha256Hex } from './php/lantikan-helper';

export const externalReportNotice = 'external_match_report_notification';
export const externalReportCookie = 'refpahang_c13_external';
export const reportMatchId = /^[a-f0-9-]{36}$/i;
export const reportToken = /^[a-f0-9]{64}$/;

export interface ExternalReportAccess {
  appointmentId: number;
  officialId: number;
  hash: string;
}

export async function externalReportInvitation(env: Env, snapshot: LantikanSnapshot) {
  if (!env.JFA_C13_SERVICE || snapshot.pengadil_id !== null || !snapshot.pengadil_luar_id
    || snapshot.jawatan !== 'Pengadil' || !snapshot.kejohanan_id) return null;
  const token = randomHex(32);
  const hash = await sha256Hex(token);
  const url = new URL('/api/jfa-c13.php', baseUrl(env));
  url.searchParams.set('view', 'external');
  url.searchParams.set('ticket', token);
  return {
    hash,
    url: url.toString(),
    statement: env.DB.prepare(`UPDATE lantikan_pengadil SET match_report_token_hash=?
      WHERE id=? AND status='Diterima' AND pengadil_id IS NULL AND pengadil_luar_id=? AND jawatan='Pengadil'`)
      .bind(hash, snapshot.lantikan_id, snapshot.pengadil_luar_id),
  };
}

export async function externalReportAccess(env: Env, hash: string): Promise<ExternalReportAccess | null> {
  if (!reportToken.test(hash)) return null;
  const appointment = await env.DB.prepare(`
    SELECT lp.id AS appointmentId,lp.pengadil_luar_id AS officialId
    FROM lantikan_pengadil lp
    JOIN jadual_perlawanan jp ON jp.id=lp.jadual_id
    WHERE lp.match_report_token_hash=? AND lp.pengadil_id IS NULL AND lp.pengadil_luar_id IS NOT NULL
      AND lp.jawatan='Pengadil' AND lp.status='Diterima'
      AND jp.status NOT IN ('Dibatalkan','Ditangguhkan')
      AND date('now','+8 hours')<=date(jp.tarikh,'+30 days')
  `).bind(hash).first<Omit<ExternalReportAccess, 'hash'>>();
  return appointment ? { ...appointment, hash } : null;
}

export function externalReportHeaders(access: ExternalReportAccess): Headers {
  return new Headers({
    'X-RefPahang-External-Official-Id': String(access.officialId),
    'X-RefPahang-Appointment-Id': String(access.appointmentId),
    'X-RefPahang-Report-Grant': access.hash,
  });
}

/** JFA rechecks the fixture and the accepted appointment even if the sync is behind. */
export async function externalReportMatch(env: Env, access: ExternalReportAccess): Promise<string | null> {
  const response = await env.JFA_C13_SERVICE?.fetch(new Request('https://jfa-c13.internal/c13/links', {
    headers: externalReportHeaders(access),
  }));
  if (!response?.ok) return null;
  const { data: links } = await response.json() as { data?: Array<{ match_id: string; appointment_id: number }> };
  if (!Array.isArray(links) || links.length !== 1 || links[0].appointment_id !== access.appointmentId
    || !reportMatchId.test(links[0].match_id)) return null;
  return links[0].match_id;
}
