import fs from 'node:fs';
import path from 'node:path';

const resRoot = process.argv[2] || 'android/app/src/main/res';

const writeRes = (relPath, content) => {
  const fullPath = path.join(resRoot, relPath);
  fs.mkdirSync(path.dirname(fullPath), { recursive: true });
  fs.writeFileSync(fullPath, `${content.trim()}\n`, 'utf8');
};

// Keep background color resource aligned with Маяк SOS crimson
writeRes(
  'values/ic_launcher_background.xml',
  `<?xml version="1.0" encoding="utf-8"?>
<resources>
    <color name="ic_launcher_background">#D92D20</color>
</resources>`
);

// Adaptive icon solid crimson background (108x108dp)
writeRes(
  'drawable/mayak_icon_bg.xml',
  `<?xml version="1.0" encoding="utf-8"?>
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="108dp"
    android:height="108dp"
    android:viewportWidth="108"
    android:viewportHeight="108">
    <path
        android:fillColor="#D92D20"
        android:pathData="M0,0h108v108h-108z" />
</vector>`
);

// Adaptive icon foreground: white beacon rings & center dot matching public/icon.svg
// Sized inside Android's 66x66dp safe zone (radius <= 33dp around 54,54)
writeRes(
  'drawable/mayak_icon_fg.xml',
  `<?xml version="1.0" encoding="utf-8"?>
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="108dp"
    android:height="108dp"
    android:viewportWidth="108"
    android:viewportHeight="108">
    <path
        android:fillColor="#00000000"
        android:strokeColor="#FFFFFF"
        android:strokeAlpha="0.32"
        android:strokeWidth="3.2"
        android:pathData="M54,30 A24,24 0 1,1 54,78 A24,24 0 1,1 54,30 Z" />
    <path
        android:fillColor="#00000000"
        android:strokeColor="#FFFFFF"
        android:strokeAlpha="0.62"
        android:strokeWidth="3.2"
        android:pathData="M54,38 A16,16 0 1,1 54,70 A16,16 0 1,1 54,38 Z" />
    <path
        android:fillColor="#FFFFFF"
        android:pathData="M54,45.5 A8.5,8.5 0 1,1 54,62.5 A8.5,8.5 0 1,1 54,45.5 Z" />
</vector>`
);

// Status-bar monochrome notification icon (24x24dp)
writeRes(
  'drawable/ic_stat_mayak.xml',
  `<?xml version="1.0" encoding="utf-8"?>
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="24dp"
    android:height="24dp"
    android:viewportWidth="24"
    android:viewportHeight="24">
    <path
        android:fillColor="#00000000"
        android:strokeColor="#FFFFFF"
        android:strokeWidth="1.8"
        android:pathData="M12,2.5 A9.5,9.5 0 1,1 12,21.5 A9.5,9.5 0 1,1 12,2.5 Z" />
    <path
        android:fillColor="#00000000"
        android:strokeColor="#FFFFFF"
        android:strokeWidth="1.6"
        android:pathData="M12,6.5 A5.5,5.5 0 1,1 12,17.5 A5.5,5.5 0 1,1 12,6.5 Z" />
    <path
        android:fillColor="#FFFFFF"
        android:pathData="M12,9.4 A2.6,2.6 0 1,1 12,14.6 A2.6,2.6 0 1,1 12,9.4 Z" />
</vector>`
);

// Adaptive launcher icons (API 26+ covers 100% of supported devices since minSdk=26)
const adaptiveIconXml = `<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@drawable/mayak_icon_bg" />
    <foreground android:drawable="@drawable/mayak_icon_fg" />
    <monochrome android:drawable="@drawable/mayak_icon_fg" />
</adaptive-icon>`;

writeRes('mipmap-anydpi-v26/ic_launcher.xml', adaptiveIconXml);
writeRes('mipmap-anydpi-v26/ic_launcher_round.xml', adaptiveIconXml);

console.log('Applied red Маяк SOS adaptive & notification icons to', resRoot);
