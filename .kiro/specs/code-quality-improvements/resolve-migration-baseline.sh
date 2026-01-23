#!/bin/bash

# Baseline Migration Script for Existing Database
# Use this when database is already updated with 'prisma db push'

echo "🔍 EduCRM - Baseline Migration Creation"
echo "========================================"
echo ""

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
YELLOW='\033[1;33m'
NC='\033[0m' # No Color

# Check if we're in the right directory
if [ ! -f "package.json" ]; then
    echo -e "${RED}❌ Error: package.json not found. Please run this script from the project root.${NC}"
    exit 1
fi

# Check if prisma schema exists
if [ ! -d "prisma/schema" ]; then
    echo -e "${RED}❌ Error: prisma/schema directory not found.${NC}"
    exit 1
fi

echo "📋 Current Migration Status:"
echo "----------------------------"
npx prisma migrate status --schema=prisma/schema
echo ""

echo -e "${YELLOW}⚠️  IMPORTANT: Baseline Migration Strategy${NC}"
echo ""
echo "Your database is already up-to-date (via 'prisma db push')."
echo "We will create an EMPTY migration file and mark it as applied."
echo "This establishes a baseline without modifying the database."
echo ""

read -p "Do you want to continue? (y/n) " -n 1 -r
echo ""

if [[ ! $REPLY =~ ^[Yy]$ ]]; then
    echo "❌ Aborted."
    exit 0
fi

echo ""
echo "📝 Step 1: Creating migrations directory..."
echo "--------------------------------------------"

# Create migrations directory if it doesn't exist
mkdir -p prisma/migrations

# Generate timestamp
TIMESTAMP=$(date +%Y%m%d%H%M%S)
MIGRATION_NAME="${TIMESTAMP}_baseline_existing_database"
MIGRATION_DIR="prisma/migrations/${MIGRATION_NAME}"

echo "Creating migration: ${MIGRATION_NAME}"
mkdir -p "${MIGRATION_DIR}"

# Create an empty migration.sql file with a comment
cat > "${MIGRATION_DIR}/migration.sql" << 'EOF'
-- This is a baseline migration for an existing database
-- The database schema was already created using 'prisma db push'
-- This migration file is intentionally empty to establish a baseline

-- All tables, indexes, and constraints already exist in the database
-- No changes needed
EOF

echo -e "${GREEN}✅ Empty migration file created.${NC}"
echo ""

echo "📂 Step 2: Review the migration file"
echo "------------------------------------"
echo "Migration file location:"
echo "  ${MIGRATION_DIR}/migration.sql"
echo ""
echo "The file is intentionally empty because your database is already up-to-date."
cat "${MIGRATION_DIR}/migration.sql"
echo ""

read -p "Continue to mark this migration as applied? (y/n) " -n 1 -r
echo ""

if [[ ! $REPLY =~ ^[Yy]$ ]]; then
    echo "⚠️  Migration file created but not marked as applied."
    echo "   You can manually mark it later with:"
    echo "   npx prisma migrate resolve --applied ${MIGRATION_NAME} --schema=prisma/schema"
    exit 0
fi

echo ""
echo "✅ Step 3: Marking migration as applied..."
echo "------------------------------------------"

# Mark the migration as already applied
npx prisma migrate resolve --applied "baseline_existing_database" --schema=prisma/schema

if [ $? -ne 0 ]; then
    echo -e "${RED}❌ Failed to mark migration as applied.${NC}"
    echo "Try running manually:"
    echo "npx prisma migrate resolve --applied baseline_existing_database --schema=prisma/schema"
    exit 1
fi

echo -e "${GREEN}✅ Migration marked as applied.${NC}"
echo ""

echo "🔍 Step 4: Verifying migration status..."
echo "----------------------------------------"
npx prisma migrate status --schema=prisma/schema
echo ""

echo -e "${GREEN}✅ Baseline migration complete!${NC}"
echo ""
echo "📝 What happened:"
echo "  1. Created empty migration file (baseline)"
echo "  2. Marked it as applied in migration history"
echo "  3. Database remains unchanged (already up-to-date)"
echo ""
echo "📝 Next steps:"
echo "  1. Commit the migration files to git:"
echo "     git add prisma/migrations"
echo "     git commit -m 'chore: add baseline migration'"
echo ""
echo "  2. Future schema changes:"
echo "     npx prisma migrate dev --schema=prisma/schema"
echo ""
echo "  3. Continue with Phase 3 improvements"
echo ""
