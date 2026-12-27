#!/bin/bash
# Starts a simulated iPhone for .github/workflows/app-files.yml and prints its id.
set -euo pipefail

phone=$(xcrun simctl list devices available -j | jq -r '[.devices[][] | select(.name == "iPhone 17")][-1].udid')
xcrun simctl bootstatus "$phone" -b >&2

# iOS puts its password helper over the app, and then nothing that is typed or touched reaches it. The setting
# counts from the next start, and the folder is there only after the first one.
xcrun simctl shutdown "$phone" >&2
settings="$HOME/Library/Developer/CoreSimulator/Devices/$phone/data/Containers/Shared/SystemGroup/systemgroup.com.apple.configurationprofiles/Library/ConfigurationProfiles/UserSettings.plist"
if [ ! -f "$settings" ]; then
  mkdir -p "$(dirname "$settings")"
  plutil -create binary1 "$settings" >&2
fi
plutil -extract restrictedBool xml1 -o /dev/null "$settings" 2> /dev/null || plutil -insert restrictedBool -dictionary "$settings" >&2
plutil -replace restrictedBool.allowPasswordAutoFill -json '{"value":false}' "$settings" >&2
xcrun simctl bootstatus "$phone" -b >&2

# A fresh iPhone explains its keyboard once, over the keys.
xcrun simctl spawn "$phone" defaults write com.apple.keyboard.preferences DidShowContinuousPathIntroduction -bool true >&2
xcrun simctl status_bar "$phone" override --time 2026-01-06T10:00:00.000Z --batteryState charged --batteryLevel 100 >&2
echo "$phone"
