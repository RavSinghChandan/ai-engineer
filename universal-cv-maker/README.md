# Universal CV Maker

Paste a job, get your master CV reworded for it: same layout, one page, ATS friendly, named for the job.

```
./run.sh          # then open http://localhost:8765
```

You give it **company, role, the job description** (and optional notes). It returns
`C_Kumar_<Company>_<Position>_<Years>.pdf` and `.tex`, an ATS keyword score, the list of what changed, and a preview.

## How it stays truthful and identical in layout

* The **master CV** is `../cv-tailor/backend/app/base/base_cv.tex` (override with `MASTER_CV=...`). It is only read, never written.
  It is the structure reference: preamble, fonts, spacing, header, contact line, employers, titles, dates,
  education, links and the Open Source bullets are copied byte for byte into every CV.
* Only these slots can change (words only): the **headline**, **summary**, the **bullets** of each job and project,
  and the **skills rows**. The Open Source bullets can only be **reordered**.
* The model (DeepSeek) proposes the wording; **code checks every slot** and puts the master's own wording back if it
  * adds a number the master does not have, or changes the "4+ years",
  * adds seniority (Senior, Lead, ...) to the headline,
  * names a technology the job asks for but your CV and `my_extra_skills.txt` do not show,
  * is longer than the slot allows, or loses a link placeholder.
* Skills rows can only contain items already in your skills rows or in `my_extra_skills.txt`.
* The page count is read from the compiled PDF. More than one page is refused (it asks the model to shorten, twice).
* The ATS score is computed by code on the final PDF text, not self-reported: green = in the CV, orange = you have it but
  it is not placed yet, red = the job asks and your CV does not show it (it is **not** added).

## Files

| Path | What |
|---|---|
| `app/master.py` | finds the editable slots in the master .tex and renders changes back in place |
| `app/tailor.py` | prompt, DeepSeek call, and the checks above |
| `app/pipeline.py` | the loop: tailor, check, compile, score, refine, save |
| `app/ats.py` | keyword coverage |
| `app/build.py` | Tectonic compile + page count |
| `static/index.html` | the whole UI (no build step) |
| `my_extra_skills.txt` | skills you really have that are not on the master CV |
| `outputs/` | every generated CV, one folder per job, with `meta.json` |

## Setup once

* `brew install tectonic` (LaTeX compiler; the master needs no other TeX install), poppler for `pdfinfo`/`pdftotext`.
* `.env` with `DEEPSEEK_API_KEY=...` (cost is about one rupee per CV).
* Tests: `.venv/bin/python -m pytest tests` (17 tests, no network needed).

When the master changes (new merged-PR counts, new job), nothing here needs touching: the next CV reads the new master.
