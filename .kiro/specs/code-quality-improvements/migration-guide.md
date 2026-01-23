# Database Migration Guide

## Current Situation

The database schema has been updated using `prisma db push`, which applies changes directly without creating migration files. This causes "drift" when trying to run `prisma migrate dev`.

### Changes Applied
1. **Deal model** - Added index: `@@index([workspaceId, createdAt(sort: Desc)])`
2. **LeadSource model** - Added `deletedAt DateTime?` and `@@index([workspaceId, deletedAt])`
3. **CustomFieldDefinition model** - Added `deletedAt DateTime?` and `@@index([workspaceId, deletedAt])`

## Resolution Steps

### Option 1: Create Baseline Migration (Recommended - UPDATED)

⚠️ **IMPORTANT**: When database is already updated with `prisma db push`, we need to create an **empty baseline migration** instead of trying to generate one from drift.

**Why?** Prisma migrate dev fails when it detects drift because it wants to reset the database. Instead, we manually create an empty migration file and mark it as applied.

**Automated Script (Recommended):**
```bash
# Windows
.kiro\specs\code-quality-improvements\resolve-migration-baseline.bat

# Linux/Mac
.kiro/specs/code-quality-improvements/resolve-migration-baseline.sh
```

**Manual Steps:**
```bash
# Step 1: Create migrations directory
mkdir -p prisma/migrations

# Step 2: Create migration folder with timestamp
mkdir prisma/migrations/20250123000000_baseline_existing_database

# Step 3: Create empty migration.sql file
cat > prisma/migrations/20250123000000_baseline_existing_database/migration.sql << 'EOF'
-- This is a baseline migration for an existing database
-- The database schema was already created using 'prisma db push'
-- This migration file is intentionally empty to establish a baseline

-- All tables, indexes, and constraints already exist in the database
-- No changes needed
EOF

# Step 4: Mark the migration as applied
npx prisma migrate resolve --applied baseline_existing_database --schema=prisma/schema

# Step 5: Verify migration status
npx prisma migrate status --schema=prisma/schema
```

**Pros**:
- ✅ No data loss
- ✅ Safe for production
- ✅ Maintains migration history
- ✅ Database remains unchanged
- ✅ Works with existing data

**Cons**:
- Requires understanding of the approach

### Option 2: Reset and Migrate (Development Only)

⚠️ **WARNING**: This will delete all data in the database!

```bash
# Step 1: Reset database and apply all migrations
npx prisma migrate reset --schema=prisma/schema

# Step 2: Create new migration
npx prisma migrate dev --name add_indexes_and_soft_delete --schema=prisma/schema

# Step 3: Seed database if needed
npm run db:seed
```

**Pros**:
- Clean migration history
- No drift issues

**Cons**:
- **Deletes all data**
- Only suitable for development

### Option 3: Continue with db push (Current Approach)

Continue using `prisma db push` for development and create proper migrations before production.

```bash
# For development changes
npx prisma db push --schema=prisma/schema --skip-generate

# Before production deployment, create migration
npx prisma migrate dev --name production_ready --schema=prisma/schema --create-only
npx prisma migrate resolve --applied production_ready --schema=prisma/schema
```

**Pros**:
- Fast iteration in development
- No data loss

**Cons**:
- No migration history during development
- Must remember to create migrations before production

## Recommended Workflow

### For Development
1. Make schema changes in `prisma/schema/*.prisma`
2. Apply changes: `npx prisma db push --schema=prisma/schema`
3. Test changes
4. Document changes in this spec

### Before Production Deployment
1. Create baseline migration:
   ```bash
   npx prisma migrate dev --name baseline_$(date +%Y%m%d) --schema=prisma/schema --create-only
   ```
2. Review migration file
3. Mark as applied:
   ```bash
   npx prisma migrate resolve --applied baseline_$(date +%Y%m%d) --schema=prisma/schema
   ```
4. Commit migration files to git

### For Production Deployment
1. Run migrations:
   ```bash
   npx prisma migrate deploy --schema=prisma/schema
   ```
2. Verify deployment:
   ```bash
   npx prisma migrate status --schema=prisma/schema
   ```

## Common Issues

### Issue: "Drift detected"
**Solution**: Use Option 1 (Create Baseline Migration)

### Issue: "Migration failed"
**Solution**: 
1. Check database connection
2. Verify schema syntax
3. Check for conflicting constraints
4. Review migration SQL

### Issue: "Schema not found"
**Solution**: Always use `--schema=prisma/schema` flag since schema is split into multiple files

## Prisma Commands Reference

```bash
# Check migration status
npx prisma migrate status --schema=prisma/schema

# Create migration without applying
npx prisma migrate dev --create-only --schema=prisma/schema

# Apply pending migrations
npx prisma migrate deploy --schema=prisma/schema

# Mark migration as applied
npx prisma migrate resolve --applied <migration_name> --schema=prisma/schema

# Reset database (development only)
npx prisma migrate reset --schema=prisma/schema

# Push schema changes without migration
npx prisma db push --schema=prisma/schema

# Generate Prisma Client
npx prisma generate --schema=prisma/schema

# Open Prisma Studio
npx prisma studio --schema=prisma/schema
```

## Next Steps

1. Choose resolution option based on environment (dev vs prod)
2. Follow the steps for chosen option
3. Verify migration status
4. Update this guide if needed
5. Document any issues encountered

## Notes

- Always backup production database before migrations
- Test migrations in staging environment first
- Keep migration files in version control
- Document breaking changes in migration comments
- Use descriptive migration names
