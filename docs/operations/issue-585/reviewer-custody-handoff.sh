#!/usr/bin/env bash
# Run ONLY by the existing authorized administrator on nomad-agent-01.
# Copies the already uploaded archive; never executes as the reviewer.
set -euo pipefail
[[ ${EUID} -eq 0 ]] || { echo 'Run this custody copy with sudo on nomad-agent-01.' >&2; exit 1; }
reviewer=nomadreview024
source_zip=/tmp/ws025-amendment2.wJtfuITi/WS001-BUSINESS-CONTEXT-PUBLICATION-AMENDMENT-2.zip
expected_sha=b92daee449cae2de301ba90d042f14c7d40df3e7d69768149fff0c046e8ae23b
[[ $(id -u "$reviewer") == 981 && $(id -g "$reviewer") == 975 ]] || { echo 'Reviewer identity differs; STOP.' >&2; exit 1; }
reviewer_home=$(getent passwd "$reviewer" | cut -d: -f6)
[[ "$reviewer_home" == /* && "$reviewer_home" != / && -d "$reviewer_home" && ! -L "$reviewer_home" ]] || { echo 'Reviewer home unavailable; STOP.' >&2; exit 1; }
[[ -f "$source_zip" && ! -L "$source_zip" ]] || { echo 'Uploaded archive unavailable; STOP.' >&2; exit 1; }
printf '%s  %s\n' "$expected_sha" "$source_zip" | sha256sum --check --status
umask 077
custody_dir=$(mktemp -d "$reviewer_home/issue-585-amendment2.XXXXXXXX")
custody_zip="$custody_dir/WS001-BUSINESS-CONTEXT-PUBLICATION-AMENDMENT-2.zip"
install -o 981 -g 975 -m 0400 -- "$source_zip" "$custody_zip"
printf '%s  %s\n' "$expected_sha" "$custody_zip" | sha256sum --check --status
chown 981:975 "$custody_dir"
# Existing reviewer-home modes and the uploader's file are untouched.
printf 'CUSTODY_ARCHIVE=%s\n' "$custody_zip"
stat -c 'CUSTODY_OWNER=%U uid=%u gid=%g mode=%a path=%n' "$custody_dir" "$custody_zip"
printf 'ARCHIVE_SHA256=%s\n' "$expected_sha"
printf '%s\n' 'COPY VERIFIED. WS-022 must execute through the EXISTING restricted reviewer runner; this command did not execute tests.'
