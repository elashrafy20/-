#!/usr/bin/env bash
set -euo pipefail
RUN=${1:-1}
APP=android/app
PKG_DIR=$APP/src/main/java/com/agrogold/sales
mkdir -p "$PKG_DIR"
cp native/MainActivity.java native/AgroGoldPlugin.java "$PKG_DIR/"

MAN=$APP/src/main/AndroidManifest.xml
python3 - "$MAN" <<'PY'
import sys,re
p=sys.argv[1]; s=open(p,encoding='utf-8').read()
add = '''
    <uses-permission android:name="android.permission.ACCESS_COARSE_LOCATION" />
    <uses-permission android:name="android.permission.ACCESS_FINE_LOCATION" />
    <uses-permission android:name="android.permission.CAMERA" />
    <uses-feature android:name="android.hardware.location.gps" android:required="false" />
    <uses-feature android:name="android.hardware.camera" android:required="false" />
'''
if 'ACCESS_FINE_LOCATION' not in s:
    s=s.replace('</manifest>', add+'</manifest>')
# الوضع الطولي + عدم إعادة التحميل عند تغيير الحجم/لوحة المفاتيح
s=re.sub(r'android:windowSoftInputMode="[^"]*"','',s)
s=s.replace('android:name=".MainActivity"','android:name=".MainActivity"\n            android:windowSoftInputMode="adjustResize"',1)
open(p,'w',encoding='utf-8').write(s)
PY

GR=$APP/build.gradle
sed -i -E "s/versionCode [0-9]+/versionCode ${RUN}/" "$GR"
sed -i -E "s/versionName \"[^\"]+\"/versionName \"1.0.${RUN}\"/" "$GR"
grep -nE "versionCode|versionName" "$GR"
echo "patched"
