#!/usr/bin/env bash
set -euo pipefail
RUN=${1:-1}
PL=ios/App/App/Info.plist
pb() { /usr/libexec/PlistBuddy -c "$1" "$PL" 2>/dev/null || true; }
set_str() { pb "Delete :$1"; /usr/libexec/PlistBuddy -c "Add :$1 string $2" "$PL"; }
set_str CFBundleDisplayName "أجرو جولد"
set_str CFBundleShortVersionString "1.0.${RUN}"
set_str CFBundleVersion "${RUN}"
set_str NSLocationWhenInUseUsageDescription "يستخدم التطبيق موقعك لتسجيل بداية ونهاية اليوم والزيارات الميدانية."
set_str NSLocationAlwaysAndWhenInUseUsageDescription "يستخدم التطبيق موقعك لتسجيل بداية ونهاية اليوم والزيارات الميدانية."
set_str NSCameraUsageDescription "يستخدم التطبيق الكاميرا لتصوير المرفقات والإيصالات."
set_str NSPhotoLibraryUsageDescription "يستخدم التطبيق الصور لإرفاق المستندات والإيصالات."
set_str NSPhotoLibraryAddUsageDescription "لحفظ الصور والمستندات."
set_str UIUserInterfaceStyle "Light"
pb "Delete :UISupportedInterfaceOrientations"
/usr/libexec/PlistBuddy -c "Add :UISupportedInterfaceOrientations array" "$PL"
/usr/libexec/PlistBuddy -c "Add :UISupportedInterfaceOrientations:0 string UIInterfaceOrientationPortrait" "$PL"
pb "Delete :ITSAppUsesNonExemptEncryption"
/usr/libexec/PlistBuddy -c "Add :ITSAppUsesNonExemptEncryption bool false" "$PL"
/usr/libexec/PlistBuddy -c "Print" "$PL" | head -60
