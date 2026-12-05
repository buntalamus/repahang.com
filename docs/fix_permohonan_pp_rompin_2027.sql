-- RefPahang D1: pembetulan pentadbiran permohonan #604, sesi 2027.
-- Jalankan bersama pelancaran Permohonan PP. Kekalkan resit, tarikh hantar dan kelulusan asal.
UPDATE permohonan AS p
SET jenis_borang='penilai_berdaftar',
    jenis_pengadil='Penilai Pengadil',
    mohon_r2=0,
    mohon_ujian_kecergasan=0,
    admin_notes=CASE WHEN trim(coalesce(admin_notes,''))='' THEN '' ELSE admin_notes || char(10) END
      || 'Pembetulan PP Rompin 2027: jenis permohonan ditukar daripada Pengadil (R1/R2) kepada RA (R1). Rekod perlawanan #9950 disimpan dalam sejarah perlawanan.'
WHERE p.id=604 AND p.user_id=211 AND p.persatuan_id=10 AND p.tahun_permohonan=2027
  AND p.jenis_borang='pengadil_berdaftar' AND upper(trim(p.jenis_pengadil))='PEGAWAI PEMBANGUNAN'
  AND p.status='Approved' AND p.status_workflow='Lengkap'
  AND EXISTS (SELECT 1 FROM users u WHERE u.id=p.user_id AND u.persatuan_id=10 AND u.aktif=1
    AND u.role='PP Daerah' AND u.jenis_pengadil='Penilai Pengadil')
  AND NOT EXISTS (SELECT 1 FROM permohonan ra WHERE ra.user_id=p.user_id
    AND ra.jenis_borang='penilai_berdaftar' AND ra.tahun_permohonan=p.tahun_permohonan);

UPDATE perlawanan
SET permohonan_id=NULL
WHERE id=9950 AND user_id=211 AND permohonan_id=604
  AND EXISTS (SELECT 1 FROM permohonan p WHERE p.id=604 AND p.user_id=211
    AND p.tahun_permohonan=2027 AND p.jenis_borang='penilai_berdaftar'
    AND instr(p.admin_notes,'Pembetulan PP Rompin 2027:')>0);
