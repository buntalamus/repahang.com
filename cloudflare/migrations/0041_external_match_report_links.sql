ALTER TABLE lantikan_pengadil ADD COLUMN match_report_token_hash TEXT;

CREATE UNIQUE INDEX idx_lantikan_match_report_token
  ON lantikan_pengadil(match_report_token_hash) WHERE match_report_token_hash IS NOT NULL;

-- The appointment row may be reused when Admin changes the official.
CREATE TRIGGER revoke_lantikan_match_report_token
AFTER UPDATE OF status,pengadil_id,pengadil_luar_id,jadual_id,jawatan,tarikh_jawab ON lantikan_pengadil
WHEN OLD.match_report_token_hash IS NOT NULL
 AND NEW.match_report_token_hash IS OLD.match_report_token_hash
 AND (NEW.status IS NOT OLD.status OR NEW.pengadil_id IS NOT OLD.pengadil_id
  OR NEW.pengadil_luar_id IS NOT OLD.pengadil_luar_id OR NEW.jadual_id IS NOT OLD.jadual_id
  OR NEW.jawatan IS NOT OLD.jawatan OR NEW.tarikh_jawab IS NOT OLD.tarikh_jawab)
BEGIN
  UPDATE lantikan_pengadil SET match_report_token_hash=NULL WHERE id=NEW.id;
END;
