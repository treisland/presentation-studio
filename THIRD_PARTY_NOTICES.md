# Third-party notices

The application embeds JSZip 3.10.1, used under its MIT option, and its bundled dependencies including pako. The original distribution banner remains in the vendored runtime. License texts supplied by the locally installed packages are in `vendor/licenses/` and are carried into release packages and standalone HTML. Development-only Playwright is pinned in package-lock.json and retains its own license.

The application also embeds the Inter typeface (latin subsets, weights 400/500/600/700) from @fontsource/inter 5.2.5 as base64 data URIs in `src/styles/inter-font.css`, so the single-file build stays portable and works offline. Inter is licensed under the SIL Open Font License 1.1; the full text is in `vendor/licenses/INTER-OFL.txt`.

- Inter: https://github.com/rsms/inter
- JSZip: https://github.com/Stuk/jszip
- pako: https://github.com/nodeca/pako
- Playwright: https://github.com/microsoft/playwright

The studio's original code and included original assets use the Apache License 2.0 in LICENSE. User-imported materials and third-party marks are not relicensed by this project.
