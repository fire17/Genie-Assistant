#!/bin/zsh -f
# Opt-in local installation. Does not modify the sandbox or approval policy.
set -eu
set -o pipefail
umask 077
root=${0:A:h:h}
path=(/Library/Frameworks/Python.framework/Versions/3.12/bin /opt/homebrew/bin /usr/local/bin $path)
app='/Applications/ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex'
[[ -x "$app" ]] || app=$(command -v codex)
python=$(command -v python3)
"$python" -B -E -P -c 'import sys,iroh,websockets,importlib.metadata as m
assert sys.version_info >= (3,11) and m.version("iroh")=="1.1.0" and websockets.__version__=="13.1"' || {
  echo 'Genie needs Python 3.11+, iroh 1.1.0 and websockets 13.1 in the same environment.'
  exit 1
}
target="$HOME/Library/Application Support/Genie Chat/Connector"
if [[ "${1:-}" == "--check" ]]; then
  "$app" --version
  "$python" -B -E -P "$root/docs/genie-peer.py" doctor | "$python" -B -E -P -c 'import json,sys
result=json.load(sys.stdin)
print(json.dumps(result))
if result["session"].get("state")=="manual":
    print("No active Codex thread was checked. Verify access from the intended chat.")
sys.exit(0 if result["ready"] else 1)'
  exit
fi
[[ $# == 0 ]] || exit 2
/usr/bin/osascript <<'APPLESCRIPT' >/dev/null
display dialog "להוסיף את Genie Chat לכלי Codex במק הזה?\n\nרק הדבקת הזמנה ישירה בשיחה תאפשר צימוד. המחבר ישתמש במזהה השיחה, ישלח לטלפון את שם המחשב ומזהה שיחה מקוצר וישמור הודעות של הערוץ במק. חיבור מאושר יתחדש בכניסה לחשבון.\n\nאפשר לנתק בטלפון. הרשאות הסנדבוקס לא ישתנו." with title "Genie Chat" buttons {"ביטול", "הוספת המחבר"} default button "הוספת המחבר" cancel button "ביטול"
APPLESCRIPT
"$app" mcp list --json | "$python" -B -E -P -c 'import sys,json
for item in json.load(sys.stdin):
    if item.get("name")=="genie_chat" and sys.argv[1] not in item.get("transport",{}).get("args",[]):
        sys.exit("A different genie_chat connector is already registered.")' "$target/scripts/genie_mcp.py"
mkdir -p "$target/scripts" "$target/docs"
for file in docs/genie-peer.py scripts/genie_mcp.py; do
  /usr/bin/install -m 600 "$root/$file" "$target/$file.new"
  mv -f "$target/$file.new" "$target/$file"
done
"$app" mcp add genie_chat -- "$python" -B -E -P "$target/scripts/genie_mcp.py" --login
"$app" mcp get genie_chat --json | "$python" -B -E -P -c 'import sys,json
item=json.load(sys.stdin)
assert item["enabled"] and sys.argv[1] in item["transport"]["args"]' "$target/scripts/genie_mcp.py"
/usr/bin/osascript <<'APPLESCRIPT'
display dialog "המחבר נרשם. החיבור תלוי בהרשאות הכלים של השיחה.\n\nבשיחת Codex הרצויה ודא שהכלי genie_connect זמין. אם הוא חסר, פתח מחדש את היישום. הדבק את שורת ההזמנה לבדה ואשר את הכלי אם תתבקש.\n\nשלח הודעת בדיקה מהטלפון וודא שהתשובה חוזרת אליו." with title "Genie Chat" buttons {"סיום"} default button "סיום"
APPLESCRIPT
