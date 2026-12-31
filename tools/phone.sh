#!/bin/bash
# A real Android phone on a Linux machine, for trying the app the way it is used.
#   tools/phone.sh install   downloads it (about 2.9 GB, 6 GB unpacked). Safe to repeat.
#   tools/phone.sh start     starts it and waits until it is ready. Up to 40 minutes without KVM, so run it in the background.
#   tools/phone.sh stop      turns it off. What is on the phone stays.
# Then `uv run python tests/phone.py shots` walks through the app on it.
set -euo pipefail
P=${SEED_PHONE:-$HOME/.cache/seedaudio-phone}
IMAGE=system-images/android-36.1/google_apis/x86_64
export HOME=$P/home ANDROID_SDK_ROOT=$P ANDROID_HOME=$P ANDROID_AVD_HOME=$P/avd ANDROID_EMULATOR_HOME=$P/home ADB_VENDOR_KEYS=$P/home/.android/adbkey
adb() { timeout "${T:-60}" "$P/platform-tools/adb" "$@"; }

fetch() { # url, a file that proves it is unpacked, where to unpack
  [ -e "$P/$2" ] && return
  local dir=$P/get-$(basename "$1" .zip)
  rm -rf "$dir"; mkdir -p "$dir/out" "$P/$3"
  curl -fsS --retry 4 -o "$dir/x.zip" "$1"
  unzip -q "$dir/x.zip" -d "$dir/out" ${4:+"$4"}
  rm "$dir/x.zip"
  mv "$dir"/out/* "$P/$3/"
  rm -rf "$dir"
}
install() {
  mkdir -p "$P/home/.android" "$P/platforms" "$P/avd/phone.avd"
  local g=https://dl.google.com/android/repository jobs=() ok=0 j
  fetch $g/emulator-linux_x64-17302827.zip emulator/emulator . & jobs+=($!)
  fetch $g/platform-tools_r37.0.4-linux.zip platform-tools/adb . & jobs+=($!)
  fetch $g/sys-img/google_apis/x86_64-36.1_r04.zip $IMAGE/system.img $(dirname $IMAGE) & jobs+=($!)
  # The Chrome inside the image crashes under software graphics. This newer Chromium does not.
  fetch https://storage.googleapis.com/chromium-browser-snapshots/AndroidDesktop_x64/1785096/chrome-android-desktop.zip chrome-android-desktop/apks/ChromePublic.apk . '*/ChromePublic.apk' & jobs+=($!)
  for j in "${jobs[@]}"; do wait "$j" || ok=1; done
  [ $ok = 0 ] || { echo "A download failed. Run it again."; return 1; }
  printf 'avd.ini.encoding=UTF-8\npath=%s\ntarget=android-36.1\n' "$P/avd/phone.avd" > "$P/avd/phone.ini"
  cat > "$P/avd/phone.avd/config.ini" <<EOF
AvdId=phone
PlayStore.enabled=no
abi.type=x86_64
hw.cpu.arch=x86_64
hw.cpu.ncore=3
hw.ramSize=4096
hw.lcd.width=720
hw.lcd.height=1560
hw.lcd.density=320
hw.keyboard=no
hw.mainKeys=no
hw.gpu.enabled=yes
hw.gpu.mode=swiftshader_indirect
hw.audioInput=no
hw.camera.back=none
hw.camera.front=none
disk.dataPartition.size=6G
image.sysdir.1=$IMAGE/
tag.id=google_apis
vm.heapSize=256
EOF
  echo "The phone is installed in $P"
}
prop() { T=15 adb shell getprop "$1" 2>/dev/null || true; }
booted() { [ "$(prop sys.boot_completed)" = 1 ]; }
alive() { [ -f "$P/pid" ] && kill -0 "$(cat "$P/pid")" 2>/dev/null; }
upto() { # seconds, then what to wait for
  local end=$((SECONDS + $1)); shift
  until "$@"; do alive || { echo "The phone stopped. See $P/phone.log"; exit 1; }; [ $SECONDS -lt $end ] || { echo "Gave up waiting for: $*"; exit 1; }; sleep 3; done
}
quiet() { local l; l=$(T=15 adb shell cat /proc/loadavg 2>/dev/null) && [ -n "$l" ] && [ "${l%%.*}" -lt 5 ]; }
online() { [ "$(T=15 adb get-state 2>/dev/null)" = device ]; }
start() {
  [ -x "$P/emulator/emulator" ] || install
  if ! alive; then
    local speed=(-accel on)
    if [ ! -w /dev/kvm ]; then export ANDROID_I_WANT_MY_TCG=yes; speed=(-accel off); fi
    local args=(-avd phone -no-window -no-audio -no-boot-anim -no-snapshot -no-metrics -gpu swiftshader_indirect -memory 4096 -cores 3 "${speed[@]}")
    [ -w /dev/kvm ] || args+=(-qemu -accel "tcg,thread=multi")
    cd "$P"; rm -f ready
    setsid nohup nice -n 10 ./emulator/emulator "${args[@]}" > phone.log 2>&1 < /dev/null &
    echo $! > pid
  fi
  [ -f "$P/ready" ] && booted && { echo "The phone is ready."; return; }
  upto 1500 online
  adb root > /dev/null; sleep 3; adb wait-for-device
  if [ ! -w /dev/kvm ] && [ "$(prop ro.hw_timeout_multiplier)" != 50 ]; then
    # Without this Android takes its own slowness for a crash and restarts for ever.
    adb shell 'setprop ro.hw_timeout_multiplier 50; stop; start'
    sleep 5
  fi
  upto 1800 booted
  echo "Android has started after $SECONDS s."
  # Google's own apps keep a phone this slow busy for good.
  T=300 adb shell 'for p in youtube apps.youtube.music apps.maps apps.docs apps.photos apps.messaging googlequicksearchbox apps.wellbeing apps.safetyhub apps.restore gms.supervision gms gsf gm calendar contacts dialer adservices.api settings.intelligence as as.oss tts partnersetup projection.gearhead; do pm disable-user --user 0 com.google.android.$p; done; pm disable-user --user 0 com.android.vending; pm disable-user --user 0 com.android.chrome
    for s in window_animation_scale transition_animation_scale animator_duration_scale; do settings put global $s 0; done
    settings put system screen_off_timeout 1800000; svc power stayon true
    echo "_ --disable-fre --no-first-run --disable-gpu-watchdog --disable-hang-monitor --disable-timeouts-for-profiling" > /data/local/tmp/chrome-command-line; chmod 644 /data/local/tmp/chrome-command-line' > /dev/null 2>&1
  if ! adb shell pm path org.chromium.chrome > /dev/null; then T=900 adb install -r -g --no-streaming "$P/chrome-android-desktop/apks/ChromePublic.apk"; fi
  adb shell am set-debug-app --persistent org.chromium.chrome
  # Right after starting it still has a lot to do, and Chromium gives up when it has to wait too long.
  upto 1200 quiet
  touch "$P/ready"
  echo "The phone is ready."
}
stop() { alive || { echo "It is not running."; return; }; adb emu kill > /dev/null || true; for _ in $(seq 20); do alive || break; sleep 1; done; if alive; then kill "$(cat "$P/pid")"; fi; rm -f "$P/pid" "$P/ready"; echo "The phone is off."; }
case ${1:-} in install|start|stop) "$1" ;; *) sed -n '2,6s/^# *//p' "$0"; exit 2 ;; esac
