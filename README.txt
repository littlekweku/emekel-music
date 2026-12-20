EMEKEL MUSIC — OFFLINE-FIRST PWA

PROJECT FILES
- index.html
- styles.css
- app.js
- manifest.json
- sw.js
- icons/favicon.svg
- fonts/ (local Montserrat font files)

OPENING THE PROJECT
1. Import these files into your Copycat project, keeping the icons folder.
2. Preview or serve the project from localhost or HTTPS.
3. Open the page once while connected so the service worker can cache the app shell.
4. Import audio files using the Import music button.

FEATURES
- Local audio import and IndexedDB storage
- Folder import where supported by the browser
- Library, search, favourites and playlists
- Listening history and Soundprint summary
- Shuffle, repeat, previous, next, seek and volume
- Full-screen player opened by tapping the mini-player
- Media Session integration where supported
- Screen Wake Lock while audio is playing, where supported
- Notification permission requested only after the user taps Enable / check
- Persistent storage request initiated only after the user taps Request
- Keyboard controls: Space play/pause; Left/Right seek 5 seconds
- Installable PWA shell and offline cache

IMPORTANT LIMITATIONS
- This is a browser PWA, not a native Android application.
- Service workers require HTTPS or localhost; they do not work from file://.
- Browser support for FLAC, AAC, Opus and other codecs varies.
- Folder import, file handlers, Media Session, Wake Lock and notifications depend on browser/OS support.
- Imported audio is stored as a Blob in this app's IndexedDB. It is a local app copy, not a live link to the original folder.
- Browser storage can still be cleared by the user or operating system. Persistent storage is a request, not a guarantee.
- Push notifications and background sync are intentionally not included: they need online/server workflows and do not fit this offline-only release.
- Montserrat is bundled locally in /fonts and is cached for offline use. No Google Fonts request is needed.

UI REVISION
The layout has been restyled using the dark palette and layout language visible in the supplied CSS/HTML recordings: 245px sidebar, warm bronze accent, large welcome panel, vinyl-style hero artwork, compact track rows and a three-dot menu for Settings. Soundprint remains a first-class navigation page.
