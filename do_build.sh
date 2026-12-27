#!/bin/bash
# Build the site and upload it as a new version that gets NO visitors yet.
# It can be tried at the "candidate" address that gcloud prints; the commands to
# send visitors to it, or to go back, are printed at the end.
#
#   ./do_build.sh
#   RUNNER_URL=https://.../untrusted/run.html ./do_build.sh    # and use another runner
#   WASM_URL=https://.../index.html ./do_build.sh              # the same, for wasm programs
set -e

PROJECT=glowscript
REGION=us-central1
SERVICE=flaskdstorehost

if [ -n "$(git status --porcelain)" ]; then
    echo "There are uncommitted changes. Commit them first, so the version name is true." >&2
    exit 1
fi

# git hash + timestamp: used by /config, as a cache-busting stamp for ide.js, and as
# the image's name, so that earlier images stay available.
STAMP="$(git rev-parse --short HEAD)-$(date +%Y%m%d%H%M)"
IMAGE="us.gcr.io/$PROJECT/$SERVICE:$STAMP"
trap 'rm -f VERSION' EXIT
echo "$STAMP" > VERSION

gcloud builds submit --project "$PROJECT" --tag "$IMAGE" .

set -- run deploy "$SERVICE" --project "$PROJECT" --region "$REGION" --image "$IMAGE" \
    --no-traffic --tag candidate
VARS=${RUNNER_URL:+PUBLIC_RUNNER_GUEST_URL=$RUNNER_URL}
VARS=$VARS${WASM_URL:+${VARS:+,}PUBLIC_WASM_GUEST_URL=$WASM_URL}
[ -n "$VARS" ] && set -- "$@" --update-env-vars "$VARS"
gcloud "$@"

cat <<MSG

Uploaded $STAMP. Visitors still get the previous version.
See which versions exist, newest first, and which one is live:
  gcloud run revisions list --service $SERVICE --project $PROJECT --region $REGION --limit 3
Send visitors to a version (the same command with an older one goes back):
  gcloud run services update-traffic $SERVICE --project $PROJECT --region $REGION --to-revisions REVISION=100
MSG
