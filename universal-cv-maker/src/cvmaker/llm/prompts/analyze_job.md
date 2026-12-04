# Analyze Job Description

Extract requirements from the job posting.

Return a JobAnalysis with:
- company (optional)
- role (optional)
- seniority (junior/mid/senior/lead)
- requirements: list of Requirements
  - Each requirement has: id, term, kind, importance (1-3), aliases, alternatives
