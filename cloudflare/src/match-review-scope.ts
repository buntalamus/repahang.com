import type { ContactRow } from './notify';
import type { Env } from './types';

/** A saved district audience marks a whole match group for Admin review. */
export function adminMatchReviewSql(match: string): string {
  return `EXISTS (SELECT 1 FROM match_admin_review_districts r WHERE r.match_group_id=${match}.match_group_id)`;
}

export function adminMatchAudienceSql(match: string, district: string): string {
  return `EXISTS (SELECT 1 FROM match_admin_review_districts r
    WHERE r.match_group_id=${match}.match_group_id AND r.district_id=${district})`;
}

export async function matchReviewStaff(env: Env, districts: number[], adminReview: boolean) {
  return (await env.DB.prepare(`SELECT DISTINCT u.id,u.nama_penuh,u.email,u.telegram_chat_id,u.role FROM users u
    LEFT JOIN persatuan_bolasepak_daerah b ON b.id=u.persatuan_id
    LEFT JOIN districts d ON d.nama=b.daerah
    WHERE u.aktif=1 AND ((u.role='PP Daerah' AND d.id IN (SELECT value FROM json_each(?)))
      OR (u.role='Admin' AND ?=1))`).bind(JSON.stringify(districts), Number(adminReview))
    .all<ContactRow & { role: string }>()).results;
}
