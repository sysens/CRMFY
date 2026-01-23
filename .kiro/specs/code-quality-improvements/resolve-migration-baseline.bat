@echo off
REM Baseline Migration Script for Existing Database
REM Use this when database is already updated with 'prisma db push'

echo.
echo ================================================
echo   EduCRM - Baseline Migration Creation
echo ================================================
echo.

REM Check if we're in the right directory
if not exist "package.json" (
    echo [ERROR] package.json not found. Please run this script from the project root.
    exit /b 1
)

REM Check if prisma schema exists
if not exist "prisma\schema" (
    echo [ERROR] prisma\schema directory not found.
    exit /b 1
)

echo [INFO] Current Migration Status:
echo ----------------------------
call npx prisma migrate status --schema=prisma/schema
echo.

echo [WARNING] IMPORTANT: Baseline Migration Strategy
echo.
echo Your database is already up-to-date (via 'prisma db push').
echo We will create an EMPTY migration file and mark it as applied.
echo This establishes a baseline without modifying the database.
echo.

set /p CONTINUE="Do you want to continue? (y/n): "
if /i not "%CONTINUE%"=="y" (
    echo [INFO] Aborted.
    exit /b 0
)

echo.
echo [STEP 1] Creating migrations directory...
echo --------------------------------------------

REM Create migrations directory if it doesn't exist
if not exist "prisma\migrations" mkdir "prisma\migrations"

REM Generate timestamp
for /f "tokens=2 delims==" %%I in ('wmic os get localdatetime /value') do set datetime=%%I
set TIMESTAMP=%datetime:~0,14%
set MIGRATION_NAME=%TIMESTAMP%_baseline_existing_database
set MIGRATION_DIR=prisma\migrations\%MIGRATION_NAME%

echo Creating migration: %MIGRATION_NAME%
mkdir "%MIGRATION_DIR%"

REM Create an empty migration.sql file with a comment
(
echo -- This is a baseline migration for an existing database
echo -- The database schema was already created using 'prisma db push'
echo -- This migration file is intentionally empty to establish a baseline
echo.
echo -- All tables, indexes, and constraints already exist in the database
echo -- No changes needed
) > "%MIGRATION_DIR%\migration.sql"

echo [SUCCESS] Empty migration file created.
echo.

echo [STEP 2] Review the migration file
echo ------------------------------------
echo Migration file location:
echo   %MIGRATION_DIR%\migration.sql
echo.
echo The file is intentionally empty because your database is already up-to-date.
type "%MIGRATION_DIR%\migration.sql"
echo.

set /p REVIEWED="Continue to mark this migration as applied? (y/n): "
if /i not "%REVIEWED%"=="y" (
    echo [WARNING] Migration file created but not marked as applied.
    echo           You can manually mark it later with:
    echo           npx prisma migrate resolve --applied baseline_existing_database --schema=prisma/schema
    exit /b 0
)

echo.
echo [STEP 3] Marking migration as applied...
echo ------------------------------------------
call npx prisma migrate resolve --applied baseline_existing_database --schema=prisma/schema

if errorlevel 1 (
    echo [ERROR] Failed to mark migration as applied.
    echo Try running manually:
    echo npx prisma migrate resolve --applied baseline_existing_database --schema=prisma/schema
    exit /b 1
)

echo [SUCCESS] Migration marked as applied.
echo.

echo [STEP 4] Verifying migration status...
echo ----------------------------------------
call npx prisma migrate status --schema=prisma/schema
echo.

echo [SUCCESS] Baseline migration complete!
echo.
echo [INFO] What happened:
echo   1. Created empty migration file (baseline)
echo   2. Marked it as applied in migration history
echo   3. Database remains unchanged (already up-to-date)
echo.
echo [INFO] Next steps:
echo   1. Commit the migration files to git:
echo      git add prisma/migrations
echo      git commit -m "chore: add baseline migration"
echo.
echo   2. Future schema changes:
echo      npx prisma migrate dev --schema=prisma/schema
echo.
echo   3. Continue with Phase 3 improvements
echo.

pause
