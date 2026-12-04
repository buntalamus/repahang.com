-- NULL preserves the distinction between an older submission and explicit answers.
ALTER TABLE permohonan ADD COLUMN perakuan_json TEXT;
