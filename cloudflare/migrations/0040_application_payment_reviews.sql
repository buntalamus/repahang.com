CREATE TABLE application_payment_reviews (
  id INTEGER PRIMARY KEY,
  application_id INTEGER REFERENCES permohonan(id) ON DELETE SET NULL,
  application_ref INTEGER NOT NULL,
  session_year INTEGER NOT NULL,
  category TEXT NOT NULL,
  previous_id INTEGER UNIQUE REFERENCES application_payment_reviews(id),
  amount_sen INTEGER CHECK (amount_sen IS NULL OR amount_sen > 0),
  paid_on TEXT,
  reviewed_by INTEGER NOT NULL,
  reviewed_at TEXT NOT NULL DEFAULT (datetime('now','+8 hours')),
  CHECK ((amount_sen IS NULL) = (paid_on IS NULL))
);

CREATE INDEX application_payment_reviews_latest ON application_payment_reviews(application_id, id DESC);
CREATE UNIQUE INDEX application_payment_reviews_first ON application_payment_reviews(application_id)
  WHERE previous_id IS NULL;
