# Old site page weights

Cold Chromium loads in a fresh context per route, bundled data, through network idle.
Bytes are Resource Timing encodedBodySize after HTTP compression, excluding headers.
Total adds the navigation document, scripts (script initiator or .js path, including preloads)
and remaining fetch/XHR responses. Inline data counts in the document. CSS, fonts and images are excluded.

| Route | Page | JavaScript | Data | Total |
| --- | ---: | ---: | ---: | ---: |
| / | 131834 | 330925 | 829780 | 1292539 |
| /leaderboards/critpt | 92525 | 348307 | 829780 | 1270612 |
| /leaderboards/intelligence-index | 38688 | 348307 | 829780 | 1216775 |
| /personality | 60418 | 330925 | 829780 | 1221123 |
| /suitability | 323388 | 330925 | 829782 | 1484095 |

Recorded with scripts/record-old-site.mjs on the old site.
