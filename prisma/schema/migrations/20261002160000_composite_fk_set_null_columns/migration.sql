-- Kompozit FK'lar (workspaceId, X) ON DELETE SET NULL bo'lganda Postgres BARCHA ustunlarni,
-- jumladan NOT NULL "workspaceId" ni ham NULL qilishga urinadi → 23502 xatosi.
-- Natija: bitimi bor OrgUnit/Branch/Department'ni, qo'ng'irog'i bor kontakt/suhbatni va h.k.
-- o'chirib bo'lmaydi. PostgreSQL 15+ da faqat kerakli ustunni NULL qilish mumkin:
--   ON DELETE SET NULL ("orgUnitId")
-- Migratsiya katalogdan barcha shunday constraint'larni topib qayta yaratadi.
-- PG < 15 bo'lsa hech narsa o'zgartirmaydi (NOTICE bilan o'tib ketadi).
DO $$
DECLARE
  r RECORD;
  set_cols TEXT;
  new_def TEXT;
BEGIN
  IF current_setting('server_version_num')::int < 150000 THEN
    RAISE NOTICE 'PostgreSQL < 15: SET NULL column list is not supported, skipping composite FK fix';
    RETURN;
  END IF;

  FOR r IN
    SELECT
      c.conname,
      c.conrelid::regclass AS tbl,
      c.convalidated,
      pg_get_constraintdef(c.oid) AS def,
      ARRAY(
        SELECT a.attname::text
        FROM unnest(c.conkey) AS k(attnum)
        JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = k.attnum
      ) AS cols
    FROM pg_constraint c
    JOIN pg_namespace n ON n.oid = c.connamespace
    WHERE c.contype = 'f'
      AND c.confdeltype = 'n'
      AND n.nspname = current_schema()
      AND array_length(c.conkey, 1) > 1
  LOOP
    CONTINUE WHEN NOT ('workspaceId' = ANY (r.cols));
    CONTINUE WHEN r.def ~ 'ON DELETE SET NULL \(';

    SELECT string_agg(quote_ident(col), ', ')
      INTO set_cols
      FROM unnest(r.cols) AS col
      WHERE col <> 'workspaceId';

    CONTINUE WHEN set_cols IS NULL;

    new_def := replace(r.def, 'ON DELETE SET NULL', 'ON DELETE SET NULL (' || set_cols || ')');
    new_def := regexp_replace(new_def, '\s+NOT VALID\s*$', '');

    EXECUTE format('ALTER TABLE %s DROP CONSTRAINT %I', r.tbl, r.conname);
    EXECUTE format('ALTER TABLE %s ADD CONSTRAINT %I %s NOT VALID', r.tbl, r.conname, new_def);
    IF r.convalidated THEN
      EXECUTE format('ALTER TABLE %s VALIDATE CONSTRAINT %I', r.tbl, r.conname);
    END IF;
  END LOOP;
END $$;
