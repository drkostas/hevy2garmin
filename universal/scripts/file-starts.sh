#!/bin/bash
# Installs the APK that people download on a running emulator and waits for its first page.
# app-files.yml runs it, because an app can build and install and still stop at its first start.
set -euo pipefail

# A message of the simulated phone about another app, such as "Pixel Launcher isn't responding", covers our page
# and fails this check. A crash of our own app still fails it, because then the page never comes.
adb shell settings put global hide_error_dialogs 1
adb install "$1"
app=$(jq -r .expo.android.package app.json)
adb logcat -c
adb shell monkey -p "$app" -c android.intent.category.LAUNCHER 1 > /dev/null

mkdir -p pictures
for _ in $(seq 24); do
  sleep 5
  adb shell uiautomator dump /sdcard/page.xml > /dev/null 2>&1 || continue
  if adb shell cat /sdcard/page.xml | grep -q "The address of your hevy2garmin"; then
    adb exec-out screencap -p > pictures/first-start.png
    echo "The file starts."
    exit 0
  fi
done

adb exec-out screencap -p > pictures/first-start.png
echo "::error::The first page did not come within two minutes."
adb logcat -d | grep -E "AndroidRuntime|Fatal signal|DEBUG   :" | head -60
exit 1
