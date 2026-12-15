# Polyband concert recordings

## Publish on GitHub Pages

1. Use the contents of this directory as the **repository root**, including the hidden `.github` folder. Use `main` as the default branch.
2. Under **Settings → Pages**, select **GitHub Actions** as the source. Enable Actions and allow the workflow token to commit catalogue changes to `main`.
3. Push to `main` or open **Actions → Sync recordings and deploy Pages → Run workflow**. The deployment job shows the public URL.

The workflow checks Polybox at minutes 13 and 43 of every hour UTC. GitHub may delay scheduled runs. An unchanged scheduled run skips deployment. Pushes and manual runs always publish after successful discovery. The workflow stages only the site files and JSON. A failed listing stops publication and preserves the previous catalogue.

The site exposes the public share token and recording URLs to visitors. Use a share intended for public distribution. No audio or video belongs in this repository.

## Preview locally

From this folder run `python -m http.server 8000 --bind 127.0.0.1` and open <http://127.0.0.1:8000/>. The page fetches JSON over HTTP. No packages or build step are required. Run `python sync.py` with Python 3.11+ to refresh the catalogue manually.

## Organize recordings

To set concert details in Polybox, put a UTF-8 file named `info.txt` directly inside the concert folder (for example, `FLIK/info.txt`). The next sync picks up changes automatically.

```text
Title: FLIK
Date: 15 October 2026
Venue: ETH Zürich
```

Each field is optional and overrides the corresponding value in `config.json`. Missing or blank fields keep their defaults. Unknown keys and lines without a colon are ignored. Files larger than 16 KiB are ignored. A folder needs at least one recording to appear.

Each top-level folder is a concert. All its nested audio and video files belong to that concert. Files directly in the share root form a separate Recordings section. Use zero-padded part numbers for filename sorting. Audio titles matching chapter names follow the set list. Other tracks follow in path order.

Edit **config.json** for the share token, default artist, audio artwork, concert details and optional overrides. **catalogue.json** is generated and replaced on sync. It holds the discovered relative paths, direct URLs, titles, sizes, ETags and available durations and chapters. The browser merges overrides by exact relative path, including case. Renamed files appear automatically with generated defaults. Old overrides have no effect until a matching path exists.

For example, an entry inside `files` can look like this.

```json
"Spring_2027/video/01.mov": {
  "title": "First set",
  "artist": "Polyband Zürich",
  "artwork": "band.jpg",
  "chapters": [
    { "start": 0, "title": "Introduction" },
    { "start": 72.5, "title": "Opening number" }
  ]
}
```

All override fields are optional. An explicit `chapters` array replaces embedded chapters. Use increasing start times in seconds. Audio accepts a numeric `order` starting at 1. A file can override `url` with another direct public Polybox URL. Concert entries accept `title`, `date`, `venue`, `artist` and `artwork`. Add any new local artwork to the workflow's staging command.

## Streaming and metadata

Polybox returned HTTP 207 for authenticated public WebDAV PROPFIND requests but rejected browser preflight with 401. The synchronizer uses the share token as the public WebDAV username with an empty password. Direct public DAV file URLs returned 206 Partial Content for audio and video ranges. Audio loads on play. The selected video requests metadata and its opening frame when visible. The browser controls how much it buffers. Browser codec support varies, particularly for MOV. Each recording has a direct download link.

Only new or changed files need metadata probes. MP3 duration uses a Xing or Info header in the first 4 KiB. For MOV, MP4 and M4V the script skips media payloads using box sizes and checks the first and last 64 KiB of the movie metadata for Nero version 1 chapter tables. It reads duration from the movie header when available. Probes skip files smaller than 256 KiB and reject full responses before reading the body. QuickTime text tracks and other chapter formats need manual chapter entries. Missing duration is filled in by the player on load.

The red logo and stage photograph are from [Polyband Zürich](https://polyband.ch/). The photo is audio artwork. Video previews come directly from Polybox. The [concert listing](https://polyband.ch/konzerte/) supplied the December date and venue. The site requests Mulish and Playfair Display from Google Fonts and falls back to system fonts.
