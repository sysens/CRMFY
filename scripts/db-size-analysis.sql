-- ============================================================
-- EduCRM Database Size Analysis
-- Server'da ishlatish:
--   psql "$DATABASE_URL" -f db-size-analysis.sql
-- Yoki Docker ichidan:
--   docker exec -i <postgres_container> psql -U postgres -d postgres < db-size-analysis.sql
-- ============================================================

\echo '=========================================='
\echo '1. UMUMIY DATABASE HAJMI'
\echo '=========================================='
SELECT
  current_database()                    AS database,
  pg_size_pretty(pg_database_size(current_database())) AS total_size,
  pg_database_size(current_database())  AS size_bytes;

\echo ''
\echo '=========================================='
\echo '2. SXEMA BO''YICHA HAJMLAR'
\echo '=========================================='
SELECT
  schemaname,
  pg_size_pretty(SUM(pg_total_relation_size(schemaname || '.' || quote_ident(tablename)))) AS total_size,
  COUNT(*) AS table_count
FROM pg_tables
WHERE schemaname NOT IN ('pg_catalog', 'information_schema', 'pg_toast')
GROUP BY schemaname
ORDER BY SUM(pg_total_relation_size(schemaname || '.' || quote_ident(tablename))) DESC;

\echo ''
\echo '=========================================='
\echo '3. TOP 25 JADVAL HAJM BO''YICHA (data + index + toast)'
\echo '=========================================='
SELECT
  schemaname || '.' || tablename                                                            AS table_name,
  pg_size_pretty(pg_total_relation_size(schemaname || '.' || quote_ident(tablename)))       AS total_size,
  pg_size_pretty(pg_relation_size(schemaname || '.' || quote_ident(tablename)))             AS table_size,
  pg_size_pretty(pg_indexes_size(schemaname || '.' || quote_ident(tablename)))              AS indexes_size,
  pg_size_pretty(
    COALESCE(
      pg_total_relation_size(schemaname || '.' || quote_ident(tablename))
      - pg_relation_size(schemaname || '.' || quote_ident(tablename))
      - pg_indexes_size(schemaname || '.' || quote_ident(tablename)),
      0
    )
  ) AS toast_size
FROM pg_tables
WHERE schemaname NOT IN ('pg_catalog', 'information_schema', 'pg_toast')
ORDER BY pg_total_relation_size(schemaname || '.' || quote_ident(tablename)) DESC
LIMIT 25;

\echo ''
\echo '=========================================='
\echo '4. TOP 25 JADVAL QATOR SONI BO''YICHA'
\echo '=========================================='
SELECT
  schemaname || '.' || relname AS table_name,
  n_live_tup                   AS live_rows,
  n_dead_tup                   AS dead_rows,
  ROUND(100.0 * n_dead_tup / NULLIF(n_live_tup + n_dead_tup, 0), 1) AS dead_pct,
  pg_size_pretty(pg_total_relation_size(schemaname || '.' || quote_ident(relname))) AS total_size
FROM pg_stat_user_tables
ORDER BY n_live_tup DESC
LIMIT 25;

\echo ''
\echo '=========================================='
\echo '5. TOP 25 INDEX HAJM BO''YICHA'
\echo '=========================================='
SELECT
  schemaname || '.' || tablename   AS table_name,
  indexname,
  pg_size_pretty(pg_relation_size(schemaname || '.' || quote_ident(indexname))) AS index_size,
  idx_scan                          AS times_used
FROM pg_indexes
LEFT JOIN pg_stat_user_indexes USING (indexrelname, schemaname)
WHERE schemaname NOT IN ('pg_catalog', 'information_schema')
ORDER BY pg_relation_size(schemaname || '.' || quote_ident(indexname)) DESC
LIMIT 25;

\echo ''
\echo '=========================================='
\echo '6. ISHLATILMAYDIGAN INDEXLAR (0 scan, hajmi > 1MB)'
\echo '=========================================='
SELECT
  s.schemaname || '.' || s.relname AS table_name,
  s.indexrelname                   AS index_name,
  pg_size_pretty(pg_relation_size(s.indexrelid)) AS index_size,
  s.idx_scan                       AS times_used
FROM pg_stat_user_indexes s
JOIN pg_index i ON s.indexrelid = i.indexrelid
WHERE s.idx_scan = 0
  AND NOT i.indisunique
  AND NOT i.indisprimary
  AND pg_relation_size(s.indexrelid) > 1024 * 1024
ORDER BY pg_relation_size(s.indexrelid) DESC
LIMIT 20;

\echo ''
\echo '=========================================='
\echo '7. BLOAT - O''LIK QATORLAR (vacuum kerakligini ko''rsatadi)'
\echo '=========================================='
SELECT
  schemaname || '.' || relname AS table_name,
  n_live_tup                   AS live_rows,
  n_dead_tup                   AS dead_rows,
  ROUND(100.0 * n_dead_tup / NULLIF(n_live_tup + n_dead_tup, 0), 1) AS dead_pct,
  last_autovacuum,
  last_autoanalyze
FROM pg_stat_user_tables
WHERE n_dead_tup > 1000
ORDER BY n_dead_tup DESC
LIMIT 20;

\echo ''
\echo '=========================================='
\echo '8. TOAST JADVALLAR (katta matn/jsonb/binary)'
\echo '=========================================='
SELECT
  c.relname || ' (parent: ' || pc.relname || ')' AS toast_table,
  pg_size_pretty(pg_relation_size(c.oid))         AS toast_size,
  pg_size_pretty(pg_total_relation_size(pc.oid))  AS parent_total_size
FROM pg_class c
JOIN pg_class pc ON pc.reltoastrelid = c.oid
WHERE c.relkind = 't'
  AND pg_relation_size(c.oid) > 1024 * 1024
ORDER BY pg_relation_size(c.oid) DESC
LIMIT 15;

\echo ''
\echo '=========================================='
\echo '9. ULANISH STATISTIKASI'
\echo '=========================================='
SELECT
  state,
  COUNT(*) AS connections,
  MAX(now() - state_change) AS longest_in_state
FROM pg_stat_activity
WHERE datname = current_database()
GROUP BY state
ORDER BY COUNT(*) DESC;

\echo ''
\echo '=========================================='
\echo '10. CACHE HIT RATIO (yuqori = yaxshi, <99% = RAM kam)'
\echo '=========================================='
SELECT
  'index hit rate' AS metric,
  ROUND(100.0 * SUM(idx_blks_hit) / NULLIF(SUM(idx_blks_hit + idx_blks_read), 0), 2) AS pct
FROM pg_statio_user_indexes
UNION ALL
SELECT
  'table hit rate' AS metric,
  ROUND(100.0 * SUM(heap_blks_hit) / NULLIF(SUM(heap_blks_hit + heap_blks_read), 0), 2) AS pct
FROM pg_statio_user_tables;

\echo ''
\echo '=========================================='
\echo '11. UZUN ISHLAYDIGAN SO''ROVLAR (>5 sek)'
\echo '=========================================='
SELECT
  pid,
  now() - pg_stat_activity.query_start AS duration,
  state,
  LEFT(query, 100) AS query_preview
FROM pg_stat_activity
WHERE (now() - pg_stat_activity.query_start) > interval '5 seconds'
  AND state != 'idle'
ORDER BY duration DESC
LIMIT 10;

\echo ''
\echo '=========================================='
\echo '12. TOP 10 SEQUENTIAL SCAN (index yo''qmi?)'
\echo '=========================================='
SELECT
  schemaname || '.' || relname AS table_name,
  seq_scan,
  seq_tup_read,
  idx_scan,
  ROUND(100.0 * seq_scan / NULLIF(seq_scan + idx_scan, 0), 1) AS seq_pct,
  n_live_tup
FROM pg_stat_user_tables
WHERE seq_scan > 0 AND n_live_tup > 1000
ORDER BY seq_tup_read DESC
LIMIT 10;

\echo ''
\echo '=========================================='
\echo 'TAHLIL TUGADI'
\echo '=========================================='
