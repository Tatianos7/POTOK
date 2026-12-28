#!/bin/sh
set -eu
node scripts/security/staging-preview-guard.mjs
export VITE_POTOK_STAGING_NUTRITION_PILOT=true
export VITE_POTOK_STAGING_COMPONENT_PILOT=true
export VITE_POTOK_STAGING_VARIETY_PILOT=true
export VITE_POTOK_STAGING_MULTI_GOAL_PILOT=true
export VITE_POTOK_STAGING_PERSONAL_GOAL_PILOT=true
export VITE_POTOK_STAGING_PERSONAL_SHOPPING_PILOT=true
export VITE_POTOK_STAGING_SOURCE_REVIEW=true
export VITE_POTOK_STAGING_PERSONAL_CALENDAR=true
exec npm run build -- --mode staging-preview
