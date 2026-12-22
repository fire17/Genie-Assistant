# shellcheck shell=bash
# Sourced from android/build.sh. Start the optional, stdlib-only helper while
# dependencies and assets are prepared. Missing tools and small hosts use zip.
apk_join_pid=
prepare_apk_join() {
  local free
  [[ "${GENIE_PARALLEL_APK:-}" == 1 ]] || return 0
  command -v go >/dev/null || return 0
  free=$(df -Pk "$1" 2>/dev/null | awk 'END {print $4}') || return 0
  if [[ "$free" =~ ^[0-9]+$ && "$free" -ge 1048576 ]] &&
      [[ "$(getconf _NPROCESSORS_ONLN 2>/dev/null || echo 1)" -ge 4 ]]; then
    GOMAXPROCS=2 GOTOOLCHAIN=local GOPROXY=off GO111MODULE=off GOWORK=off \
      go build -o "$1/join" "$(dirname "${BASH_SOURCE[0]}")/join.go" &
    apk_join_pid=$!
  fi
}

parallel_apk_zip() {
  local abi pid failed=0
  local -a pids=()
  mkdir shards || return 1
  # Keep base.apk intact until the full merge succeeds. The plain lib argument
  # records the directory itself. Its children are each compressed exactly once.
  zip -q -9 base.apk classes*.dex lib --out shards/root.apk &
  pids+=("$!")
  for abi in arm64-v8a armeabi-v7a x86 x86_64; do
    zip -q -9 -r "shards/$abi.apk" "lib/$abi" &
    pids+=("$!")
  done
  for pid in "${pids[@]}"; do wait "$pid" || failed=1; done
  [[ $failed == 0 ]] && ./join && mv shards/combined.apk base.apk
}

finish_apk_join() {
  if [[ -n "$apk_join_pid" ]] && wait "$apk_join_pid"; then touch "$1/join-ready"; fi
  apk_join_pid=
}

package_apk() {
  finish_apk_join "$1"
  (
    cd "$1" || exit 1
    mv jni lib
    if [[ -f join-ready ]] && parallel_apk_zip; then
      echo 'Android package compression: parallel'
    else
      echo 'Android package compression: serial'
      zip -q -9 -r base.apk classes*.dex lib
    fi
  )
}
