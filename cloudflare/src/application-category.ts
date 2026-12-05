/** Keep legacy application rows in the same category as their current form. */
export const APPLICATION_CATEGORY_SQL = `CASE
  WHEN p.jenis_borang='pengadil_berdaftar'
    AND UPPER(TRIM(COALESCE(p.jenis_pengadil,'')))='PENILAI PENGADIL'
    THEN 'penilai_berdaftar'
  WHEN p.jenis_borang='pengadil_berdaftar'
    AND UPPER(TRIM(COALESCE(p.jenis_pengadil,'')))='PEGAWAI PEMBANGUNAN'
    THEN 'pegawai_pembangunan'
  WHEN p.jenis_borang IN ('kelas3_fam','ujian_bertulis') THEN 'kelas3_fam'
  WHEN p.jenis_borang='pengadil_berdaftar' THEN 'pengadil_berdaftar'
  WHEN p.jenis_borang='penilai_berdaftar' THEN 'penilai_berdaftar'
  WHEN p.jenis_borang='ujian_kelas1_fam' THEN 'ujian_kelas1_fam'
  WHEN p.jenis_borang='ujian_kecergasan' THEN 'ujian_kecergasan'
  WHEN p.jenis_borang='pengadil_futsal' THEN 'pengadil_futsal'
  WHEN p.jenis_borang='pp_berdaftar' THEN 'pp_berdaftar'
  ELSE 'lain_lain' END`;

/** Admin queues group PP annual applications by the applicant's role. */
export const ADMIN_APPLICATION_QUEUE_SQL = `CASE
  WHEN (${APPLICATION_CATEGORY_SQL}) IN ('pegawai_pembangunan','pp_berdaftar')
    OR (p.jenis_borang IN ('pengadil_berdaftar','penilai_berdaftar')
      AND EXISTS (SELECT 1 FROM users applicant WHERE applicant.id=p.user_id AND applicant.role='PP Daerah'))
    THEN 'pegawai_pembangunan'
  ELSE (${APPLICATION_CATEGORY_SQL}) END`;

export const ADMIN_APPLICATION_LABEL_SQL = `CASE
  WHEN (${ADMIN_APPLICATION_QUEUE_SQL})='pegawai_pembangunan' THEN
    CASE (${APPLICATION_CATEGORY_SQL})
      WHEN 'pengadil_berdaftar' THEN 'Pembaharuan Tahunan Pengadil'
      WHEN 'penilai_berdaftar' THEN 'Pembaharuan Tahunan RA'
      WHEN 'pegawai_pembangunan' THEN 'Borang Pengadil (R1/R2) — Rekod Lama'
      ELSE 'Pendaftaran PP — Rekod Lama' END
  ELSE CASE (${APPLICATION_CATEGORY_SQL})
    WHEN 'pengadil_berdaftar' THEN 'Pengadil Berdaftar'
    WHEN 'penilai_berdaftar' THEN 'Penilai Pengadil Berdaftar'
    WHEN 'kelas3_fam' THEN 'Kelas III FAM'
    WHEN 'ujian_kelas1_fam' THEN 'Ujian Kelas I FAM'
    WHEN 'ujian_kecergasan' THEN 'Ujian Kecergasan (Rekod Lama)'
    ELSE p.jenis_borang END END`;

/**
 * The workflow an application is shown with. Every form, Kelas I FAM included,
 * moves through status_workflow (Menunggu PP Daerah -> Menunggu Admin -> Lengkap/
 * Ditolak). Kelas I also keeps its exam decision in workflow_status, which wins
 * once decided; a pending or missing workflow_status never hides status_workflow.
 */
export const APPLICATION_WORKFLOW_SQL = `CASE
  WHEN p.jenis_borang='ujian_kelas1_fam' AND p.workflow_status IN ('Approved','Rejected','Absent')
    THEN CASE p.workflow_status WHEN 'Approved' THEN 'Lengkap' WHEN 'Rejected' THEN 'Ditolak'
      ELSE p.workflow_status END
  WHEN p.jenis_borang='ujian_kelas1_fam' AND p.status_workflow IS NULL AND p.workflow_status='Pending'
    THEN 'Menunggu Admin'
  ELSE p.status_workflow END`;

export const MAIN_APPLICATION_CATEGORIES = [
  'pengadil_berdaftar', 'penilai_berdaftar', 'kelas3_fam', 'ujian_kelas1_fam',
] as const;

export type ApplicationCount = { total: number; pending: number; approved: number; rejected: number };

export function emptyApplicationCounts(): Record<string, ApplicationCount> {
  return Object.fromEntries(MAIN_APPLICATION_CATEGORIES.map((key) =>
    [key, { total: 0, pending: 0, approved: 0, rejected: 0 }]));
}

export function applicationStatus(row: Record<string, unknown>): 'pending' | 'approved' | 'rejected' {
  const workflow = String(row.status_workflow ?? '');
  const examWorkflow = String(row.workflow_status ?? '');
  const status = String(row.status ?? '');
  if (workflow === 'Ditolak' || examWorkflow === 'Rejected' || status === 'Rejected') return 'rejected';
  if (workflow === 'Lengkap' || examWorkflow === 'Approved' || status === 'Approved') return 'approved';
  return 'pending';
}

export function countApplicationRows(rows: Record<string, unknown>[]): Record<string, ApplicationCount> {
  const counts = emptyApplicationCounts();
  for (const row of rows) {
    const key = String(row.application_category ?? 'lain_lain');
    const item = counts[key] ??= { total: 0, pending: 0, approved: 0, rejected: 0 };
    item.total++;
    item[applicationStatus(row)]++;
  }
  return counts;
}
