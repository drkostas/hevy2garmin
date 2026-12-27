#!/bin/bash
# Goes through the app on the simulated iPhone $1 for .github/workflows/app-files.yml. Runs in the folder for the pictures.
#
# Maestro first puts a program on the phone that touches the screen. A good start takes up to three and a half
# minutes on GitHub's machines. Sometimes the program never answers, and then a longer wait does not help (five
# minutes were not enough twice). So this starts the phone again, and only for that one message. Every other
# failure is one of the app and counts at once.
set -uo pipefail

app=$(jq -r .expo.ios.bundleIdentifier ../app.json)
log=$(mktemp)
export MAESTRO_DRIVER_STARTUP_TIMEOUT=240000
for try in 1 2 3; do
  maestro --device "$1" test -e APP="$app" --test-output-dir "$RUNNER_TEMP/maestro-out" ../e2e/iphone.yaml 2>&1 | tee "$log"
  code=${PIPESTATUS[0]}
  if [ "$code" -eq 0 ] || ! grep -q "iOS driver not ready in time" "$log"; then
    exit "$code"
  fi
  echo "The phone did not answer on try $try, so it starts again."
  xcrun simctl shutdown "$1"
  xcrun simctl bootstatus "$1" -b > /dev/null
done
exit "$code"
