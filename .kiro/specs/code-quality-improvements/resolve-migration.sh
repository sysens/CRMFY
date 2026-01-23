#!/bin/bash

# Database Migration Resolution Script
# This script helps resolve the drift between database and migration history

echo "🔍 EduCRM - Database Migration Resolution"
echo "=========================================="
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

echo "⚠️  WARNING: This script will create a baseline migration."
echo "   The database has already been updated with 'prisma db push'."
echo "   We need to create a migration file that matches the current state."
echo ""

read -p "Do you want to continue? (y/n) " -n 1 -r
echo ""

if [[ ! $REPLY =~ ^[Yy]$ ]]; then
    echo "❌ Aborted."
    exit 0
fi

echo ""
echo "📝 Step 1: Creating baseline migration..."
echo "----------------------------------------"

# Create migration without applying it
npx prisma migrate dev --name add_indexes_and_soft_delete --schema=prisma/schema --create-only

if [ $? -ne 0 ]; then
    echo -e "${RED}❌ Failed to create migration.${NC}"
    exit 1
fi

echo -e "${GREEN}✅ Migration file created.${NC}"
echo ""

echo "📂 Step 2: Review the migration file"
echo "------------------------------------"
echo "Please review the generated migration file in:"
echo "  prisma/migrations/[timestamp]_add_indexes_and_soft_delete/migration.sql"
echo ""

read -p "Have you reviewed the migration file? (y/n) " -n 1 -r
echo ""

if [[ ! $REPLY =~ ^[Yy]$ ]]; then
    echo "⚠️  Please review the migration file before continuing."
    echo "   You can run this script again after review."
    exit 0
fi

echo ""
echo "✅ Step 3: Marking migration as applied..."
echo "------------------------------------------"

# Mark the migration as already applied
npx prisma migrate resolve --applied add_indexes_and_soft_delete --schema=prisma/schema

if [ $? -ne 0 ]; then
    echo -e "${RED}❌ Failed to mark migration as applied.${NC}"
    exit 1
fi

echo -e "${GREEN}✅ Migration marked as applied.${NC}"
echo ""

echo "🔍 Step 4: Verifying migration status..."
echo "----------------------------------------"
npx prisma migrate status --schema=prisma/schema
echo ""

echo -e "${GREEN}✅ Migration resolution complete!${NC}"
echo ""
echo "📝 Next steps:"
echo "  1. Commit the migration files to git"
echo "  2. Update the spec files if needed"
echo "  3. Continue with Phase 3 improvements"
echo ""
