@echo off
REM Database Migration Resolution Script for Windows
REM This script helps resolve the drift between database and migration history

echo.
echo ============================================
echo   EduCRM - Database Migration Resolution
echo ============================================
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

echo [WARNING] This script will create a baseline migration.
echo           The database has already been updated with 'prisma db push'.
echo           We need to create a migration file that matches the current state.
echo.

set /p CONTINUE="Do you want to continue? (y/n): "
if /i not "%CONTINUE%"=="y" (
    echo [INFO] Aborted.
    exit /b 0
)

echo.
echo [STEP 1] Creating baseline migration...
echo ----------------------------------------
call npx prisma migrate dev --name add_indexes_and_soft_delete --schema=prisma/schema --create-only

if errorlevel 1 (
    echo [ERROR] Failed to create migration.
    exit /b 1
)

echo [SUCCESS] Migration file created.
echo.

echo [STEP 2] Review the migration file
echo ------------------------------------
echo Please review the generated migration file in:
echo   prisma\migrations\[timestamp]_add_indexes_and_soft_delete\migration.sql
echo.

set /p REVIEWED="Have you reviewed the migration file? (y/n): "
if /i not "%REVIEWED%"=="y" (
    echo [WARNING] Please review the migration file before continuing.
    echo           You can run this script again after review.
    exit /b 0
)

echo.
echo [STEP 3] Marking migration as applied...
echo ------------------------------------------
call npx prisma migrate resolve --applied add_indexes_and_soft_delete --schema=prisma/schema

if errorlevel 1 (
    echo [ERROR] Failed to mark migration as applied.
    exit /b 1
)

echo [SUCCESS] Migration marked as applied.
echo.

echo [STEP 4] Verifying migration status...
echo ----------------------------------------
call npx prisma migrate status --schema=prisma/schema
echo.

echo [SUCCESS] Migration resolution complete!
echo.
echo [INFO] Next steps:
echo   1. Commit the migration files to git
echo   2. Update the spec files if needed
echo   3. Continue with Phase 3 improvements
echo.

pause
