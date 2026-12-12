---
"@drdustinedwards/site-helpers": minor
---

Add `./privacy`, the privacy page every site shows, beside the accessibility statement. `privacyPolicy` returns the same numbered sections with the same wording for every site (who runs it, what every visit leaves, the site's own features, cookies, who else handles the information, how long it is kept, your choices, changes), writes the Cloudflare logs, Web Analytics, Sentry reports, 404 count, browser reports and the nightly Amazon S3 backup (`backups: false` to turn it off) from the code that does them, and takes each site's own features, storage and recipients as data.
