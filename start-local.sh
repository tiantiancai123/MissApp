#!/usr/bin/env bash
set -e

# start-local.sh
# Usage (one-off):
#   SUPABASE_URL="https://..." SUPABASE_ANON_KEY="..." ./start-local.sh
# Or export the vars first:
#   export SUPABASE_URL="https://..."
#   export SUPABASE_ANON_KEY="..."
#   ./start-local.sh

if [ -z "$SUPABASE_URL" ] || [ -z "$SUPABASE_ANON_KEY" ]; then
  echo "Error: SUPABASE_URL and SUPABASE_ANON_KEY must be set in the environment."
  echo "Example:
  SUPABASE_URL=\"https://your-project-ref.supabase.co\" SUPABASE_ANON_KEY=\"your-anon-key\" ./start-local.sh"
  exit 1
fi

echo "Installing dependencies (if not installed)..."
npm install

echo "Starting Expo (Expo CLI must be available via npm scripts)..."
# Keep env in the same command to ensure Expo inherits them
SUPABASE_URL="$SUPABASE_URL" SUPABASE_ANON_KEY="$SUPABASE_ANON_KEY" npm run start
