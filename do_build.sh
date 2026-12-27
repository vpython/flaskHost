#!/bin/bash
# Build the site and upload it as a new version that gets NO visitors yet.
# It can be tried at the "candidate" address that gcloud prints; the commands to
# send visitors to it, or to go back, are printed at the end.
#
#   ./do_build.sh
#   RUNNER_URL=https://.../untrusted/run.html ./do_build.sh    # and use another runner
#   WASM_URL=https://.../index.html ./do_build.sh              # the same, for wasm programs
#
# It uses gcloud's current account; CLOUDSDK_CORE_ACCOUNT=you@example.org chooses another.
set -e
cd "$(dirname "$0")"

PROJECT=glowscript
REGION=us-central1
SERVICE=flaskdstorehost

# Always set, because Cloud Run otherwise keeps the values of the last upload, even one
# that was only a trial.
RUNNER_URL=${RUNNER_URL:-https://storage.googleapis.com/rswvprunner/untrusted/run.html}
WASM_URL=${WASM_URL:-https://storage.googleapis.com/wmvprunner/index.html}
for name in RUNNER_URL WASM_URL; do
    if ! [[ "${!name}" =~ ^https://[^,[:space:]]+$ ]]; then
        echo "$name must be one https:// address, without commas or spaces." >&2
        exit 1
    fi
done

CHANGES=$(git status --porcelain)
HASH=$(git rev-parse --short HEAD)
if [ -n "$CHANGES" ]; then
    echo "There are uncommitted changes. Commit them first, so the version name is true." >&2
    exit 1
fi

# git hash + timestamp: used by /config, as a cache-busting stamp for ide.js, and as
# the image's name, so that earlier images stay available.
STAMP="$HASH-$(date +%Y%m%d%H%M)"
IMAGE="us.gcr.io/$PROJECT/$SERVICE:$STAMP"
trap 'rm -f VERSION' EXIT
echo "$STAMP" > VERSION

gcloud builds submit --project "$PROJECT" --tag "$IMAGE" .

gcloud run deploy "$SERVICE" --project "$PROJECT" --region "$REGION" --image "$IMAGE" \
    --no-traffic --tag candidate \
    --update-env-vars "PUBLIC_RUNNER_GUEST_URL=$RUNNER_URL,PUBLIC_WASM_GUEST_URL=$WASM_URL"

cat <<MSG

Uploaded $STAMP. Visitors still get the previous version.
It uses these runners:
  $RUNNER_URL
  $WASM_URL
See which versions exist, newest first, and which one is live:
  gcloud run revisions list --service $SERVICE --project $PROJECT --region $REGION --limit 3
Send visitors to a version (the same command with an older one goes back):
  gcloud run services update-traffic $SERVICE --project $PROJECT --region $REGION --to-revisions REVISION=100
MSG
