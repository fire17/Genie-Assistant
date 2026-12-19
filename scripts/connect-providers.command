#!/bin/zsh -f
# Finder launcher. Only the provider CLI reads billing consent and invitations.
set -u
umask 077
path=("$path[@]" "$HOME/.local/bin" "$HOME/.bun/bin" /opt/homebrew/bin /usr/local/bin)
script=${0:A:h}/genie_providers.py
[[ $# == 0 ]] || exit 2

provider() {
  command uv run --offline --no-python-downloads --script "$script" "$@"
}

field() {
  /usr/bin/plutil -extract "$1" raw -o - - <<< "$2" 2>/dev/null || return 1
}

check_apps() {
  local report codex google
  print 'Checking local apps and the phone transport. No chat will be sent.'
  report=$(provider doctor) || {
    print 'For first-time setup, follow scripts/genie-provider-host.md to prepare uv.'
    return 1
  }
  codex=$(field providers.0.status "$report")
  google=$(field providers.1.status "$report")
  case $codex in
    ready) print 'Codex is ready.' ;;
    missing|signin) print 'For Codex, install the official CLI if needed and run codex login in Terminal before pairing.' ;;
    *) print 'Codex is unavailable. Check your subscription and included usage.' ;;
  esac
  case $google in
    signin|ready) print 'Google Antigravity uses a separate sign-in after pairing (option 2).' ;;
    missing) print 'For Google, install the official Antigravity CLI (agy) first.' ;;
    *) print 'Google Antigravity is unavailable. Check your account settings.' ;;
  esac
  if [[ $(field transport.ready "$report") != true ]]; then
    print 'Phone transport unavailable. Check network access and try again.'
    return 1
  fi
  if [[ $google != signin && $google != ready && ( $1 == 2 || $codex != ready ) ]]; then
    return 1
  fi
}

connect_phone() {
  local result ref
  check_apps 1 || return
  print 'On your phone, open AI provider pairing in Genie Chat. Keep it open.'
  print 'Disable auto-reload, paid top-ups and overage on every connected account.'
  print 'Paste the invitation only at the hidden Provider invitation prompt.'
  result=$(provider pair) || return
  ref=$(field channel "$result")
  if [[ $ref =~ '^[0-9a-f]{12}$' ]]; then
    print "Local channel  $ref"
    if [[ $(field paired "$result") == true ]]; then
      print 'Paired. You can close the invitation on your phone.'
    else
      print 'Still connecting. Keep the invitation open and check option 3.'
    fi
  else
    print 'Pairing did not finish. Check phone connectivity and try again.'
  fi
}

manage_phone() {
  local choice=$1 ref state login answer
  local -a channel
  read -r 'ref?Local channel ID (press Return if you have one phone) > ' || return
  if [[ -n $ref ]]; then
    [[ $ref =~ '^[0-9a-f]{12}$' ]] || { print 'Use the 12-character channel ID from pairing.'; return 1; }
    channel=("$ref")
  fi
  state=$(provider status "${channel[@]}") || return
  if [[ $(field paired "$state") != true ]]; then
    print 'Pairing is incomplete. Keep the invitation open until the phone connects.'
    return 1
  fi
  if [[ $(field online "$state") == true ]]; then
    print 'Phone paired and online.'
  elif [[ $(field phase "$state") == stopped ]]; then
    print 'Phone paired. Host stopped.'
  else
    print 'Phone paired. Waiting for the phone to reconnect.'
  fi
  case $choice in
    2) check_apps 2 || return
       print 'This stops the current host, disables login recovery and starts Google sign-in.' ;;
    3) login=$(provider autostart "${channel[@]}" --status) || return
       if [[ $(field enabled "$login") == true ]]; then print 'Login recovery on.'; else print 'Login recovery off.'; fi
       return ;;
    4) print 'This stops the host and disables login recovery. Pairing and local chats stay on this Mac.' ;;
    5) print 'This restarts the host now and at each Mac login. Google sign-in stays off.' ;;
    6) print 'Keep this window open. Press Control-C to stop.'
       provider run "${channel[@]}"
       return ;;
  esac
  print 'Wait for all replies to finish on the phone before continuing.'
  read -r 'answer?Type yes when ready, or press Return to cancel > ' || return
  [[ $answer == yes ]] || return 0
  provider stop "${channel[@]}" >/dev/null || return
  case $choice in
    2) print 'Follow Google sign-in. Keep this window open. Press Control-C to stop.'
       provider run "${channel[@]}" --antigravity ;;
    4) print 'Disconnected. Use option 6 to resume.' ;;
    5) provider autostart "${channel[@]}" --enable >/dev/null && print 'Login recovery enabled.' ;;
  esac
}

while true; do
  print '
Genie Chat  ·  AI providers
  1   Pair a phone
  2   Connect Google Antigravity after pairing
  3   Check phone status and login recovery
  4   Disconnect and keep chats
  5   Start automatically at Mac login
  6   Resume in this window without Google
  Return to quit'
  read -r 'choice?Choose a number > ' || break
  case $choice in
    1) connect_phone ;;
    [2-6]) manage_phone "$choice" ;;
    ''|q|Q) break ;;
    *) print 'Choose 1 through 6.' ;;
  esac
done
