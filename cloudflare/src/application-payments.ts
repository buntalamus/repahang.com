import { ADMIN_APPLICATION_QUEUE_SQL } from './application-category';
import { currentUser, json } from './auth';
import { klToday } from './application-window';
import { boundedJson } from './request';
import type { Env } from './types';

export const APPLICATION_PAYMENT_JOIN = `LEFT JOIN application_payment_reviews pay ON pay.id=(
  SELECT MAX(id) FROM application_payment_reviews WHERE application_id=p.id
)`;

type PaymentRow = {
  category: string;
  payment_amount: string | null;
  amount_sen: number | null;
  has_receipt: number;
};

function totalPayments(rows: PaymentRow[]) {
  const byCategory: Record<string, { fees_sen: number; received_sen: number; confirmed: number; receipts_unreviewed: number }> = {};
  for (const row of rows) {
    const item = byCategory[row.category] ??= { fees_sen: 0, received_sen: 0, confirmed: 0, receipts_unreviewed: 0 };
    const fee = Number(row.payment_amount);
    if (Number.isFinite(fee) && fee > 0) item.fees_sen += Math.round(fee * 100);
    if (row.amount_sen !== null) {
      item.received_sen += row.amount_sen;
      item.confirmed++;
    } else if (row.has_receipt) {
      item.receipts_unreviewed++;
    }
  }
  return byCategory;
}

/** Annual figures by application session or by the receipt's payment date. */
async function summary(request: Request, env: Env): Promise<Response> {
  const params = new URL(request.url).searchParams;
  const year = params.get('year') ?? klToday().slice(0, 4);
  const basis = params.get('basis') ?? 'session';
  if (!/^\d{4}$/.test(year) || Number(year) < 2000 || Number(year) > 2100 ||
      (basis !== 'session' && basis !== 'payment')) {
    return json({ error: true, message: 'Tahun atau asas tahun tidak sah.' }, 400);
  }
  const latest = `WITH latest AS (
    SELECT r.* FROM application_payment_reviews r
    WHERE NOT EXISTS (SELECT 1 FROM application_payment_reviews newer WHERE newer.previous_id=r.id)
  )`;
  const query = basis === 'payment'
    ? env.DB.prepare(`${latest}
        SELECT CASE WHEN p.id IS NULL THEN pay.category ELSE (${ADMIN_APPLICATION_QUEUE_SQL}) END AS category,
          NULL AS payment_amount, pay.amount_sen, 0 AS has_receipt
        FROM latest pay LEFT JOIN permohonan p ON p.id=pay.application_id
        WHERE pay.amount_sen IS NOT NULL AND pay.paid_on>=? AND pay.paid_on<?`)
      .bind(`${year}-01-01`, `${Number(year) + 1}-01-01`)
    : env.DB.prepare(`${latest}
        SELECT ${ADMIN_APPLICATION_QUEUE_SQL} AS category, p.payment_amount, pay.amount_sen,
          (trim(coalesce(p.url_resit,''))<>'' OR trim(coalesce(p.payment_receipt_url,''))<>'') AS has_receipt
        FROM permohonan p LEFT JOIN latest pay ON pay.application_id=p.id
        WHERE p.tahun_permohonan=?
        UNION ALL
        SELECT category, NULL, amount_sen, 0 FROM latest
        WHERE application_id IS NULL AND amount_sen IS NOT NULL AND session_year=?`)
      .bind(Number(year), Number(year));
  const { results } = await query.all<PaymentRow>();
  return json({ error: false, data: { year, basis, byCategory: totalPayments(results) } });
}

function validPaymentDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
      value < '2000-01-01' || value > klToday()) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

async function review(request: Request, env: Env, adminId: number): Promise<Response> {
  if (env.STAGING_WRITES_ENABLED !== '1') return json({ error: true, message: 'Tindakan tulis belum tersedia.' }, 503);
  const input = await boundedJson(request);
  if (input instanceof Response) return input;
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return json({ error: true, message: 'Data bayaran tidak sah.' }, 400);
  }
  const { id, review_id, amount_sen, paid_on } = input as Record<string, unknown>;
  if (typeof id !== 'number' || !Number.isSafeInteger(id) || id < 1 ||
      typeof review_id !== 'number' || !Number.isSafeInteger(review_id) || review_id < 0) {
    return json({ error: true, message: 'ID permohonan atau semakan tidak sah.' }, 400);
  }
  const revoked = amount_sen === null;
  if (revoked ? review_id === 0 || paid_on !== null
      : typeof amount_sen !== 'number' || !Number.isSafeInteger(amount_sen) || amount_sen < 1 ||
        amount_sen > 99_999_999 || !validPaymentDate(paid_on)) {
    return json({ error: true, message: 'Masukkan amaun dan tarikh bayaran yang sah.' }, 400);
  }
  // Append the review only if the Admin is still looking at the current review.
  const saved = await env.DB.prepare(`
    INSERT INTO application_payment_reviews
      (application_id, application_ref, session_year, category, previous_id, amount_sen, paid_on, reviewed_by)
    SELECT p.id,p.id,p.tahun_permohonan,${ADMIN_APPLICATION_QUEUE_SQL},pay.id,?,?,?
    FROM permohonan p ${APPLICATION_PAYMENT_JOIN}
    WHERE p.id=? AND p.tahun_permohonan BETWEEN 2000 AND 2100
      AND coalesce(pay.id,0)=? AND (?=0 OR pay.amount_sen IS NOT NULL)
    RETURNING id AS payment_review_id, amount_sen AS payment_received_sen, paid_on AS payment_paid_on,
      CASE WHEN amount_sen IS NOT NULL THEN reviewed_at END AS payment_reviewed_at
  `).bind(revoked ? null : Number(amount_sen), revoked ? null : String(paid_on), adminId, id, review_id, Number(revoked)).first();
  if (!saved) {
    return json({ error: true, message: 'Rekod telah berubah. Muat semula permohonan dan semak semula.' }, 409);
  }
  return json({ error: false, data: saved });
}

export async function adminApplicationPayments(request: Request, env: Env): Promise<Response> {
  const user = await currentUser(request, env);
  if (!user) return json({ error: true, message: 'Sesi tidak sah. Sila log masuk semula.' }, 401);
  if (user.role !== 'Admin') return json({ error: true, message: 'Akses ditolak.' }, 403);
  if (request.method === 'GET') return summary(request, env);
  if (request.method === 'POST') return review(request, env, user.id);
  return json({ error: true, message: 'Kaedah tidak dibenarkan.' }, 405);
}
