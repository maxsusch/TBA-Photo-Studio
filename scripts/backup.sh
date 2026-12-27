#!/usr/bin/env bash
set -euo pipefail

REPO_DIR="/root/ai-photo-studio"
BACKUP_DIR="/root/backups/ai-photo-studio"
LOG_FILE="$BACKUP_DIR/backup.log"
TODAY="$(date -u +%Y-%m-%d)"
NOW="$(date -u '+%Y-%m-%d %H:%M:%S UTC')"

mkdir -p "$BACKUP_DIR"

log() {
  echo "[$NOW] $1" >> "$LOG_FILE"
}

cd "$REPO_DIR"

# 1. Локальный архив папки library/ (фото храним отдельно от Git, ротация 14 дней)
if [ -d "$REPO_DIR/library" ]; then
  ARCHIVE_PATH="$BACKUP_DIR/library_${TODAY}.tar.gz"
  tar -czf "$ARCHIVE_PATH" -C "$REPO_DIR" library
  find "$BACKUP_DIR" -name 'library_*.tar.gz' -type f -mtime +14 -delete
  log "Archive OK: $ARCHIVE_PATH ($(du -h "$ARCHIVE_PATH" | cut -f1))"
fi

# 2. Git-коммит и отправка в приватный GitHub-репозиторий (только если есть изменения)
if [ -n "$(git status --porcelain)" ]; then
  git add -A
  # Двойная страховка: убеждаемся, что .env (но не .env.example) никогда не попадает в индекс
  if git diff --cached --name-only | grep -qE '(^|/)\.env($|\..*local$|\.local$)'; then
    git reset HEAD -- .env .env.local .env.*.local 2>/dev/null || true
    log "WARNING: blocked .env from commit"
  fi
  if [ -n "$(git diff --cached --name-only)" ]; then
    git commit -m "chore(backup): auto-backup ${TODAY}" >> "$LOG_FILE" 2>&1
    log "Committed changes for ${TODAY}"
  fi
fi

# Пушим только если есть неотправленные коммиты или ещё нет upstream
if git rev-parse --verify '@{u}' >/dev/null 2>&1; then
  AHEAD="$(git rev-list --count '@{u}..HEAD')"
  if [ "$AHEAD" -gt 0 ]; then
    git push origin main >> "$LOG_FILE" 2>&1
    log "Pushed ${AHEAD} commit(s) to origin/main"
  else
    log "Git up to date, nothing to push"
  fi
else
  git push -u origin main >> "$LOG_FILE" 2>&1
  log "Initial push to origin/main completed"
fi
