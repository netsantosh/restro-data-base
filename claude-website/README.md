# claude-website

Static restaurant directory generated from two Google Sheets.

```
Scraper -> Sheet 1 "Restro Database" (Listings tab)
                 |  read by Apps Script (facts) and by build.py (pages)
                 v
          Sheet 2 "Content CMS" (Country / State / City tabs)
                 |  Gemini writes text, you review and set status = Approved
                 v
          build.py  ->  dist/ (home, country, state, city, area, restaurant pages, sitemap, robots)
                 |  GitHub Actions
                 v
          GitHub Pages (live site)
```

Your scraper and Sheet 1 are not changed.

| Page | Content comes from | LLM? |
|---|---|---|
| Home | templates + DB data (hero search, cities, top rated, states) | no |
| Country, State, City | Content CMS sheet, only rows with status **Approved** | yes |
| Area | DB rows for that area, template H1, meta, short generic intro, filters | no |
| Restaurant | one DB row, template H1, title, meta, Restaurant schema | no |

**Page layout (country, state, city):** H1, a short generic paragraph (`short_intro`, 4 to 5 lines), browse tiles, top rated restaurants, then the long location text (`intro`, 5 sections, FAQs) at the bottom. Restaurant counts and averages are never shown on the site.

Country/State/City pages with no Approved row are still built (so links work) but are `noindex` and left out of the sitemap. Areas with fewer than `min_area_restaurants` (config.json, default 3) are `noindex` too.

## 1. Try it locally (no accounts needed)

```bash
cd claude-website
pip install -r requirements.txt

# make placeholder content so you can see the full layout (test only, not for publishing)
python sample/make_sample_content.py ../database/google_maps_data.xlsx sample/content_sample.xlsx

# build from the local workbook and open dist/index.html through a local server
python build.py --db ../database/google_maps_data.xlsx --content sample/content_sample.xlsx
cd dist && python -m http.server 8000      # http://localhost:8000
```

Useful flags: `--content none` (no content, all place pages noindex), `--include-review` (also show rows with status Review, for previewing before approval), `--limit 300` (quick test build).

The build prints a report: rows skipped (no `place_id`, junk names such as "Google Maps"), duplicate `place_id` rows dropped, thin areas, content under 600 words, unmatched content paths. The same report is saved to `build_report.json`.

## 2. Set up the Content CMS sheet (Sheet 2)

1. Create a new Google Sheet (name it e.g. "Restro Content CMS").
2. Extensions > Apps Script. Paste `apps_script/Code.gs` into the editor. In Project Settings tick "Show appsscript.json" and paste `apps_script/appsscript.json`. Save.
3. Reload the sheet. A **Content** menu appears. Run **Content > Set up tabs (first time)** and accept the permissions.
4. In the **Config** tab, set `DB_SHEET_ID` to the ID of Sheet 1 (the long string between `/d/` and `/edit` in its URL). Check `GEMINI_MODEL` against the models listed in Google AI Studio for your free tier.
5. Project Settings > Script properties > add:
   * `GEMINI_API_KEY`: from https://aistudio.google.com (do not paste it in a cell or share it)
   * `GITHUB_TOKEN`: GitHub > Settings > Developer settings > Fine-grained token, only this repo, permission **Actions: Read and write**
6. **Content > Test Gemini connection** to confirm the key works.

Daily use:

1. **Content > 1. Refresh pages and facts** reads Sheet 1 and adds a row for every new country/state/city (status Pending). Rows whose restaurant count moved 10%+ since generation get `refresh_flag = YES`.
2. **Content > 2. Generate content for Pending rows** writes H1, meta title and description, intro, 5 sections and 5 FAQs (about 800 words). Status becomes **Review**. The `notes` column shows the word count and lists any number in the text that is not in the data. Check those before approving.
3. Read and edit the text in the sheet. Add verified local facts in `local_notes` if you want them used (then regenerate the row). Set status to **Approved**.
4. **Content > 3. Publish site** starts the build.

Status values: `Pending` (waiting for text), `Review` (generated, hidden), `Approved` (live), `Hold` (hidden).

## 3. Put it on GitHub Pages

1. Merge this branch into `main` (the workflow must exist on the default branch).
2. Repo Settings > Pages > Source: **GitHub Actions**.
3. Repo Settings > Secrets and variables > Actions:
   * Secrets: `GOOGLE_SERVICE_ACCOUNT_JSON` (paste the whole key file contents), `DB_SHEET_ID`, `CONTENT_SHEET_ID`
   * Variables: `SITE_URL` (for example `https://yourname.github.io` or `https://yourdomain.com`), `BASE_PATH` (`/restro-data-base` for a project site, empty for a custom domain), `SITE_NAME`, `CONTACT_EMAIL`
4. Share **both** sheets with the service account email (Viewer is enough for the build).
5. Actions > claude-website > Run workflow. It also runs daily at 06:00 IST and on every change to `claude-website/`.

The build refuses to publish if fewer than `MIN_RESTAURANTS` (default 100) rows load, so a sheet caught in the middle of a scraper sync cannot replace the live site with a near-empty one. Avoid scheduling the build while the scraper is syncing.

## Photo recovery (broken images fixed in real time)

Photo links scraped from Google can expire. When an image fails to load, the page asks a small web service for a fresh photo from the restaurant's Google profile (by `place_id`) and swaps it in. Restaurants with no photo at all are looked up the same way when they scroll into view. Results are cached in the visitor's browser for 6 hours and in the service for 6 hours, and the photographer credit Google returns is shown under the gallery.

Set it up once (separate Apps Script project, not the Content CMS sheet):

1. Google Cloud Console: use the project of your service account (or any project), enable **Places API (New)**, and enable billing. Google gives a monthly free usage allowance for Places requests; check the current pricing page, and set a budget alert.
2. APIs and Services > Credentials > Create API key. Restrict it to **Places API (New)** only.
3. script.google.com > New project. Paste `apps_script/photo_proxy/Code.gs` and the manifest `apps_script/photo_proxy/appsscript.json` (Project Settings > show appsscript.json).
4. Project Settings > Script properties: add `PLACES_API_KEY` (your key) and optionally `DAILY_LIMIT` (default 1500 Google calls per day, so cost cannot run away).
5. Deploy > New deployment > type **Web app**, Execute as **Me**, Who has access **Anyone**. Copy the Web app URL (ends in `/exec`).
6. GitHub > Settings > Secrets and variables > Actions > Variables > add `PHOTO_API` with that URL, then run the workflow again.

Without `PHOTO_API` the site still works: failed photos show a neutral placeholder with the restaurant's initials. Never put the API key in `config.json` or any file in this repo.

## Before you go live

* Replace `base_url`, `site_name` and `contact_email` in `config.json` (or use the repo variables above).
* Read `templates/about.html`, `contact.html` and `privacy.html`. They are generic starting texts; adjust the privacy policy to the ads and analytics you actually use.
* Photos are hotlinked from Google's image servers. Those URLs can expire and Google's terms limit reuse of Maps content, so check that you are comfortable with that. Broken photos are replaced automatically, see the next section.
* Ratings and review counts are shown as "Google Maps rating" text. They are intentionally **not** in the structured data (`aggregateRating`), because Google's rich result rules do not accept ratings copied from another site.

## Files

```
build.py            builder (pages, internal links, schema, sitemap, robots)
data_sources.py     reads .xlsx or Google Sheets
utils.py            slugs, image cleaning, text helpers
config.json         site name, base URL, thresholds, names to skip
templates/          Jinja templates for every page type
static/             style.css, site.js (search, listing filters, photo recovery), fonts/ (self-hosted, OFL)
apps_script/        Code.gs + appsscript.json for the Content CMS sheet
apps_script/photo_proxy/   web app that fetches fresh Google photos on demand
sample/             test-only content generator
../.github/workflows/claude-website.yml   build + deploy
```

`slugify()` in `utils.py` and `slugify_()` in `Code.gs` must stay identical: the sheet's `path` column is how a content row finds its page.

## Photos (self-hosted and verified)

Google photo links in the sheet expire, so the build does not hot-link them. On every GitHub Actions run (`PHOTO_SYNC=1`):

1. every photo link is downloaded and kept only if the server answers HTTP 200 with a real image; it is resized to WebP and served from the site itself (`/photos/...`);
2. restaurants left with no working photo are opened on Google Maps with headless Chrome (Selenium) and fresh photo links are read and downloaded (time limit `selenium_minutes`, each restaurant retried at most weekly);
3. verified photos and known dead links are cached between runs (`photo_cache/`), so later runs only fetch what is new.

`photos_per_restaurant` (config.json, default 3) controls the site size; the build prints the photo size and warns above 900 MB (GitHub Pages limit is 1 GB). A browser-side fallback (`PHOTO_API`, see apps_script/photo_proxy) can still refresh a photo live if one breaks between builds.
Local test without internet: `python build.py ... ` (no `--sync-photos`) keeps the scraped links as they are.

## Pagination

Country, state, city and area listings show 24 restaurants per page (`page_size`), with Previous, Next, numbered pages and "Page X of Y". Pages 2 and up have their own title and canonical link and stay out of the sitemap.

## Photo quality filter

Scraped Google images include reviewers' profile pictures and selfies. The build never shows them:
- profile pictures are dropped by their link pattern;
- business photos (`gps-cs-s` links) pass a quick OpenCV check (no letter avatars, no large faces);
- photos attached to reviews are used only after a CLIP zero-shot check ("food, drink, menu or venue, not a person") that runs in the **photos** workflow (`requirements-photos.txt`). Until that has run, only business photos are shown.
Restaurants with no approved photo show a black placeholder and a link to their photos on Google Maps. Each restaurant page has a gallery with a click-to-enlarge viewer, an embedded map and image sitemap entries.

## Photos are shown only after they are approved

Link patterns turned out not to separate restaurant photos from people photos, so nothing is shown on trust. The site build (`PHOTO_MODE=cache`) uses only photos that the **photos** workflow downloaded, verified (HTTP 200) and approved with the content check (level 3, CLIP). If the classifier cannot load, the photos workflow stops with a clear message and the live site keeps its current photos. The photos workflow runs in three passes and republishes the site after each, so photos appear progressively. Open `/photo-audit/` on the live site (hidden, not indexed) to see random approved photos and random rejected ones.
Area pages list 24 restaurants per page with Previous/Next and page numbers; the cuisine/rating filters appear only on areas that fit on one page.

## Brand, contact form and custom domain (Restroze)

The brand name lives in `config.json` (`site_name`). Contact email is NOT stored in this repo or on the site.

**Contact form (free):**
1. Go to script.google.com, New project. Paste `apps_script/contact_form/Code.gs`.
2. Project Settings, Script properties, add `TO_EMAIL` = the inbox that should receive messages.
3. Deploy, New deployment, type Web app, Execute as Me, Who has access Anyone. Copy the web app URL.
4. GitHub repo, Settings, Secrets and variables, Actions, Variables: add `CONTACT_API` = that URL. Re-run the site workflow.

**Live domain (restroze.com):** the site is served by the WordPress plugin on Hostinger (see `wordpress-plugin/README.md`). Set the repo variable `SITE_URL=https://restroze.com`, then run the **photos** and **hosting-site** workflows and upload the new zip in the plugin. The old GitHub Pages copy should be unpublished to avoid duplicate content.

## Diner tips (moderated user content)

Restaurant pages have a "Share a tip" form that posts to the same Apps Script web app as the contact form.
After pasting the new `apps_script/contact_form/Code.gs`, choose Deploy > Manage deployments > Edit > New version and approve
the new permission (Google Sheets). The first tip creates a Google Sheet called "Restroze diner tips" in your Drive.
Set a row's `status` to `Approved` to publish it on the next site build; `Pending` and `Rejected` rows are never published.
The build reads approved tips (no email addresses) from `<contact_api>?action=tips`.
