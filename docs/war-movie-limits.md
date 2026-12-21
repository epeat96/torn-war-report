# War Movie: Full War vs. Highlights Limits & Guide

This guide explains how many war hits and fighters fit into each War Movie sharing option, when **Highlights Only** becomes required, and when **Highlights** is recommended even if the full war still fits.

---

## Quick Summary Table

| War Size (Combined Hits) | Active Fighters (Both Sides) | Watching in Theater | QR Code on Ticket | Clickable Ticket PDF & Share Link | Save Video (`.mp4`) |
| --- | --- | --- | --- | --- | --- |
| **Up to 600 hits** | ~20–100 fighters | **Full War** recommended | **Full War** (100% of hits) | **Full War** (100% of hits) | **Full War** (100% of hits) |
| **600 – 1,200 hits** | ~80–140 fighters | **Highlights** recommended *(Full War still works)* | **Full War** fits up to ~1,000–1,200 hits | **Full War** (100% of hits) | **Full War** (100% of hits) |
| **1,200 – 7,500 hits** *(Standard Competitive / Termed Diamond Wars)* | ~100–200 fighters | **Highlights** recommended *(Full War still works)* | **Highlights Only** *(auto-curated)* | **Full War** (100% of hits) | **Full War** (100% of hits) |
| **7,500 – 12,000+ hits** *(All-Out Diamond Slugfests)* | ~150–200+ fighters | **Highlights** strongly recommended *(Full War still works locally)* | **Highlights Only** *(auto-curated)* | **Highlights Only** *(auto-curated so links open everywhere)* | **Full War** (100% of hits — best way to share full movie) |

*Note: Exact cutoffs vary slightly with how many unique fighter names appear and how long faction names/URLs are. More unique players (e.g., 200 active fighters vs. 80) uses slightly more space for the name list (~10–15% fewer hits per QR/link).*

---

## When Is It Recommended to Watch **Highlights** Instead of Full War?

Even though your browser can play **every single hit** of a 5,000+ hit war locally:

- **Recommended threshold: ~600–800+ hits** (or **~50+ active fighters per side**).
- **Why:** The War Movie runs for about 60–90 seconds so it feels like a brisk silent-era newsreel. Past ~600–800 hits, attacks fly past in rapid bursts—fun for seeing the Tug-of-War rope swing, but too fast to read every fighter's name.
- Switching the theater toggle to **Highlights** curates ~250–350 of the biggest moments while keeping the exact final score:
  - Opening strike and final winning blow
  - Big chain milestones (`25`, `50`, `100`, `250`, `500`, `1,000`+)
  - Broken chains (when a 10+ chain drops and restarts)
  - Lead changes (every time the Tug-of-War crosses the middle)
  - Big retaliations and highest-respect hits
  - Quiet breaks (30+ minute lulls between war waves)

---

## Hard Technical Limits (When Only Highlights Can Be Shared)

1. **QR Code on Cinema Ticket (PNG / PDF / Screen)**
   - **Limit:** Physical QR Version 40-L ceiling (~2,810 compressed bytes via `M3.` Base41 QR Alphanumeric mode).
   - **Real-world capacity:**
     - **~100–120 fighters:** up to **~1,200 full hits**
     - **~150–200 fighters:** up to **~950–1,100 full hits**
   - **Above this limit:** The QR code automatically switches to curated **Highlights** (packing up to ~1,000–1,300 key moments) so phone cameras can still scan it reliably. You can also toggle **Highlights Only** at any time for a smaller, faster-scanning QR code.

2. **Clickable Ticket PDF & Share Link**
   - **Limit:** `32,000` characters (`MAX_FULL_LINK_URL_CHARS`), chosen so links open reliably across Chrome, Safari, Firefox, iOS/Android, Discord, and PDF viewers without getting cut off.
   - **Real-world capacity:**
     - **~100–140 fighters:** up to **~7,500–8,500 full hits**
     - **~150–200 fighters:** up to **~6,500–7,500 full hits**
   - **Above this limit (e.g., 8,000–12,000+ hit all-out Diamond slugfests):** Even the clickable PDF and share link automatically switch to curated **Highlights** (~5,000–7,000 best moments in the link; ~1,000+ in the QR). To share the **100% complete hit-by-hit movie**, click **Record & Download `.mp4`** and share the video file directly in Discord or chat.
