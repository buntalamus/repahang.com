-- A group with an audience here is reviewed only by Admin. Store the districts
-- at submission so a later change in affiliation cannot change the reviewer.
CREATE TABLE IF NOT EXISTS match_admin_review_districts (
  match_group_id TEXT NOT NULL,
  district_id INTEGER NOT NULL REFERENCES districts(id),
  PRIMARY KEY (match_group_id, district_id)
);

-- Route outstanding self-reported groups using their current affiliations.
-- Decisions already made stay in the match history.
WITH members AS (
  SELECT p.match_group_id,p.status_pp,p.daerah_perlawanan_id,d.id AS official_district_id
  FROM perlawanan p
  LEFT JOIN users u ON u.id=p.user_id
  LEFT JOIN persatuan_bolasepak_daerah b ON b.id=u.persatuan_id
  LEFT JOIN districts d ON d.nama=b.daerah
  WHERE NULLIF(p.match_group_id,'') IS NOT NULL AND p.lantikan_id IS NULL AND p.origin_record_id IS NULL
), waiting_cross_district AS (
  SELECT match_group_id FROM members GROUP BY match_group_id
  HAVING COUNT(DISTINCT official_district_id)>1
    AND MAX(CASE WHEN COALESCE(NULLIF(status_pp,''),'Belum Disahkan')='Belum Disahkan' THEN 1 ELSE 0 END)=1
), audience AS (
  SELECT m.match_group_id,m.official_district_id AS district_id FROM members m
  JOIN waiting_cross_district w ON w.match_group_id=m.match_group_id
  UNION
  SELECT m.match_group_id,d.id FROM members m JOIN waiting_cross_district w ON w.match_group_id=m.match_group_id
  JOIN districts d ON d.id=m.daerah_perlawanan_id
)
INSERT OR IGNORE INTO match_admin_review_districts(match_group_id,district_id)
SELECT match_group_id,district_id FROM audience WHERE district_id IS NOT NULL;
