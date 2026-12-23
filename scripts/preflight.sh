#!/usr/bin/env bash
# ตรวจ repo ก่อน git add / commit / push   ใช้: bash scripts/preflight.sh
# อ่านอย่างเดียว ไม่ stage และไม่แก้ไฟล์   ออกด้วยรหัส 1 เมื่อพบสิ่งที่ต้องหยุด
cd "$(git rev-parse --show-toplevel)" || exit 1
WARN=$((50 * 1024 * 1024))
BLOCK=$((100 * 1024 * 1024))
fail=0
size() { wc -c < "$1" | tr -d ' '; }
human() { awk -v b="$1" 'BEGIN { if (b >= 1048576) printf "%.1f MB", b / 1048576; else printf "%.1f KB", b / 1024 }'; }

echo "== git status"
git status --short --branch

echo; echo "== ไฟล์ใหญ่ในโฟลเดอร์งาน (ยกเว้น .git และ node_modules)"
found=0
while IFS= read -r -d '' f; do
  found=1; s=$(size "$f"); p=${f#./}
  if git check-ignore -q -- "$p" && [ -z "$(git ls-files -- "$p")" ]; then
    echo "ข้าม  $(human "$s")  $p (อยู่ใน .gitignore)"
  elif [ "$s" -ge "$BLOCK" ]; then
    echo "หยุด  $(human "$s")  $p (เกินลิมิต 100 MB ของ GitHub)"; fail=1
  else
    echo "เตือน $(human "$s")  $p (เกิน 50 MB)"
  fi
done < <(find . \( -name .git -o -name node_modules \) -prune -o -type f -size +"${WARN}"c -print0)
[ "$found" = 0 ] && echo "ไม่พบไฟล์เกิน 50 MB"

echo; echo "== ไฟล์ที่ไม่ควรขึ้น repo"
bad=$(git -c core.quotepath=off ls-files -co --exclude-standard | grep -iE '(^|/)(node_modules|dist|build|out|\.cache|tmp|temp|logs)/|(^|/)\.env($|\.)|\.(log|zip|7z|rar|pem|key|arw|dng|cr2|cr3|nef|psd|mp4|mov|mts|blend|fbx|obj|stl|glb)$|(^|/)\._' | grep -vE '(^|/)\.env\.example$')
if [ -n "$bad" ]; then echo "$bad"; fail=1; else echo "ไม่พบ"; fi

echo; echo "== ค่าที่ดูเหมือนรหัสลับ"
secret=$(git -c core.quotepath=off ls-files -co --exclude-standard -z | xargs -0 grep -IlE 'AIza[0-9A-Za-z_-]{35}|gh[pousr]_[0-9A-Za-z]{36}|github_pat_[0-9A-Za-z_]{40}|GOCSPX-[0-9A-Za-z_-]{20}|-----BEGIN [A-Z ]*PRIVATE KEY-----' 2>/dev/null)
# รหัสจาก createAdminKey() เป็น UUID   Folder ID จริงใส่ได้เฉพาะในหน้า Apps Script
admin=$(git -c core.quotepath=off ls-files -co --exclude-standard -z | xargs -0 grep -IlE "[0-9a-fA-F]{8}(-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}|ROOT_FOLDER_ID = '[A-Za-z0-9-][A-Za-z0-9_-]{24,}'" 2>/dev/null)
secret=$(printf '%s\n%s\n' "$secret" "$admin" | sed '/^$/d' | sort -u)
if [ -n "$secret" ]; then echo "$secret"; fail=1; else echo "ไม่พบ"; fi

echo; echo "== ไฟล์ที่จะ git add"
total=0; n=0
while IFS= read -r -d '' f; do
  [ -f "$f" ] || { echo "(ลบ)  $f"; continue; }
  s=$(size "$f"); total=$((total + s)); n=$((n + 1)); printf '%10s  %s\n' "$(human "$s")" "$f"
done < <(git ls-files -mo --exclude-standard -z | sort -zu)
echo "รวม $n ไฟล์ $(human "$total")"

echo
if [ "$fail" = 1 ]; then echo "ผล: หยุด แก้รายการข้างบนก่อน commit"; exit 1; fi
echo "ผล: ผ่าน ตรวจรายการไฟล์แล้วจึง commit"
