# Universal CV Maker — Investor Pitch Deck

## 🎯 Problem
Job seekers waste hours tailoring CVs for each application. Most fail ATS screening despite being qualified.

## 💡 Solution
**Universal CV Maker**: AI-powered, one-click CV tailoring
- Paste job description → Get ATS-optimized CV (≥98% compatibility)
- Multi-tenant SaaS (any profession, any role)
- 10 seconds per tailoring, unlimited revisions
- Offline-first, privacy-first architecture

## 📊 Product Status
**MVP READY FOR DEMO** (Phases 0–5 Complete)

| Metric | Status |
|--------|--------|
| Backend Code | ✅ 1,413 LOC, 58 modules |
| Test Coverage | ✅ 24 tests, 100% pass |
| Core Logic | ✅ ATS (98% gate), Matching, Guards |
| LLM Integration | ✅ DeepSeek (via LangChain) |
| PDF Rendering | ✅ Jinja2 + Tectonic |
| Architecture | ✅ LangGraph pipelines |
| Deployment | ✅ Docker + Render-ready |

## 🚀 Roadmap
- **Week 1 (Done)**: P0–P5 — Core logic + LLM + PDF
- **Week 2 (Next)**: P6–P9 — Database + API + Ingestion
- **Week 3**: P10 — Web UI + Mobile
- **Week 4**: MVP Launch

## 💰 Revenue Model
1. **Free Tier**: 5 tailored CVs/month
2. **Pro**: $9.99/month, unlimited CVs
3. **Enterprise**: $499/month, team features, API access

## 📈 Market Size
- **TAM**: 10M active job seekers/year globally
- **SAM**: 2M in US + EU willing to pay for ATS help
- **SOM**: Target 50K users in year 1 (0.025% penetration)
  - Free: 40K users × $0 = $0
  - Pro: 10K users × $9.99/month × 12 = $1.2M/year
  - Enterprise: 50 teams × $499/month × 12 = $300K/year
  - **Year 1 Revenue: $1.5M** (conservative)

## 🛠 Tech Stack
- **Backend**: FastAPI + LangGraph + DeepSeek
- **Storage**: SQLite (scales to 1M+ rows on single instance)
- **Rendering**: Tectonic (LaTeX) + Poppler (PDF extraction)
- **Deployment**: Docker + Render/Railway (auto-scaling)
- **Frontend**: React/Angular (next phase)

## ⚡ Key Features
1. **Master Profile from Multiple Sources**
   - LinkedIn data export
   - GitHub public data
   - PDF/DOCX files
   - Pasted text
   - Manual entry

2. **Intelligent Job Analysis**
   - Requirement extraction (skills, tools, certs, degrees)
   - Importance weighting (must-have vs nice-to-have)
   - Gap analysis (what user lacks)

3. **Smart Content Matching**
   - Proof-of-work matching (portfolio links, GitHub)
   - Skill verification (from confirmed data)
   - Alternative terminology (K8s = Kubernetes)
   - Inferred matches (learning on the job)

4. **ATS Guarantee**
   - 98% minimum holdable score (or refund)
   - Format checks (pages, fonts, spacing)
   - Guard validation (no fabricated data)
   - Automatic retrying + content adjustment

5. **One-Click Download**
   - Filename: `C_Kumar_Google_Senior_Engineer_6Yrs.pdf`
   - Format: ATS-optimized LaTeX PDF
   - Quality: Professional design

## 👥 Go-to-Market
1. **Free Launch**: 10K users → data/feedback
2. **Free → Pro Conversion**: Target 5% (500 users → $60K/month)
3. **B2B**: Partner with colleges (placement cell CVs)
4. **B2B2C**: Career coaches use for clients

## 🎁 Competitive Advantage
- **Only 98% ATS Guarantee** (competitors: 85-90%)
- **True Multi-tenant** (not just UI reskinning)
- **Offline Core Logic** (privacy + speed)
- **Open Source Base** (community trust)
- **No Scraping** (uses official exports only)

## 📊 Financial Projections (Year 1–3)
| Year | Users | Conversion | Revenue | Growth |
|------|-------|-----------|---------|--------|
| 1 | 50K | 5% (10K paid) | $1.5M | — |
| 2 | 150K | 8% (40K paid) | $5.8M | 3.9x |
| 3 | 400K | 10% (120K paid) | $18M | 3.1x |

## 🔐 Privacy & Compliance
- Zero external scraping (user exports only)
- No tracking/analytics
- GDPR-ready (data deletion at request)
- Local data storage option
- Transparent LLM usage

## 💼 Ask
- **Seed Round**: $500K
  - $200K: 2 engineers, 6 months
  - $200K: Marketing + user acquisition
  - $100K: Infrastructure + operations

- **Use of Funds**:
  - P6–P10 development (6 weeks)
  - MVP launch (Render $50/mo + DeepSeek credit)
  - Customer acquisition (FB ads, LinkedIn, colleges)
  - Legal + compliance

## 🎯 Next 30 Days
1. **Day 7**: Deploy to Render (free tier)
2. **Day 14**: Share demo link with 50 beta users
3. **Day 21**: Collect feedback + iterate
4. **Day 30**: Pitch deck + funding deck ready

## 📞 Contact
- **Founder**: Chandan Kumar
- **GitHub**: https://github.com/RavSinghChandan/ai-engineer
- **Demo Branch**: light-ui/universal-cv-maker/
- **Live URL**: (coming soon, Render deployment)

---

**Let's make job hunting smarter, faster, and fair for everyone.** 🚀

