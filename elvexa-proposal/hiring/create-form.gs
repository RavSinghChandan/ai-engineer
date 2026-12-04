/**
 * Creates the Elvexa AI internship application form.
 *
 * HOW TO RUN (2 minutes, no install):
 *   1. Open https://script.google.com  ->  New project
 *   2. Delete everything in the editor, paste this whole file
 *   3. Click Run. Approve the permission prompt the first time.
 *   4. The View log shows two links: the live form and its responses sheet.
 *
 * Everything below is created on YOUR account, so you own the form and the data.
 */
function createElvexaInternshipForm() {
  const form = FormApp.create('Elvexa AI — Internship Application (5 months, paid)');

  form.setDescription(
    'Elvexa AI helps professionals and organisations actually work with AI — ' +
    'measured in time saved and outcomes delivered, not certificates.\n\n' +
    'Role: 5-month paid internship · ₹5,000/month stipend\n' +
    'We read every application. Please answer in your own words — copied or ' +
    'AI-generated answers are easy to spot and are not shortlisted.\n\n' +
    'Takes about 8 minutes.'
  );

  form.setCollectEmail(true);
  form.setProgressBar(true);
  form.setAllowResponseEdits(true);
  form.setConfirmationMessage(
    'Thank you. We review applications every week and reply to everyone, ' +
    'including those we cannot take forward. If shortlisted you will get a ' +
    '15–20 minute call, then a short practical task.'
  );

  // ── Section 1: who you are ───────────────────────────────────────────────
  form.addSectionHeaderItem()
      .setTitle('1 · About you')
      .setHelpText('Basic details so we can reach you.');

  form.addTextItem().setTitle('Full name').setRequired(true);

  const phone = form.addTextItem().setTitle('Phone (WhatsApp preferred)').setRequired(true);
  phone.setValidation(
    FormApp.createTextValidation()
      .requireTextMatchesPattern('[0-9+\\s-]{10,15}')
      .setHelpText('Enter a valid phone number, 10–15 digits.')
      .build()
  );

  form.addTextItem().setTitle('Current city').setRequired(true);

  form.addMultipleChoiceItem()
      .setTitle('Are you able to work from Bengaluru, or remote only?')
      .setChoiceValues(['Bengaluru — can work on-site', 'Bengaluru — hybrid', 'Remote only'])
      .setRequired(true);

  // ── Section 2: background ────────────────────────────────────────────────
  form.addPageBreakItem().setTitle('2 · Background');

  form.addTextItem().setTitle('College / University').setRequired(true);
  form.addTextItem().setTitle('Degree and branch (e.g. B.Tech CSE)').setRequired(true);

  form.addListItem()
      .setTitle('Graduation year')
      .setChoiceValues(['2024', '2025', '2026', '2027', '2028', 'Already graduated'])
      .setRequired(true);

  // ── Section 3: links (the part we actually read) ─────────────────────────
  form.addPageBreakItem()
      .setTitle('3 · Your work')
      .setHelpText('This section matters most. One real project beats a long skills list.');

  form.addTextItem()
      .setTitle('Resume link (Google Drive / Dropbox — set sharing to "anyone with the link")')
      .setHelpText('A link, not a file, so this form works without Drive permissions.')
      .setRequired(true);

  form.addTextItem().setTitle('LinkedIn profile URL').setRequired(false);

  form.addTextItem()
      .setTitle('GitHub / portfolio / published work')
      .setHelpText('Anything you have actually built or written. Optional, but it is the strongest signal.')
      .setRequired(false);

  form.addCheckboxItem()
      .setTitle('Which of these have you actually used? (not just read about)')
      .setChoiceValues([
        'Python',
        'JavaScript / TypeScript',
        'ChatGPT / Claude / Gemini for real work',
        'Prompt engineering',
        'Content writing',
        'Canva / design tools',
        'Video editing',
        'Social media / marketing',
        'Excel / Sheets / data',
        'Sales or outreach',
      ])
      .showOtherOption(true)
      .setRequired(true);

  // ── Section 4: the questions that separate candidates ────────────────────
  form.addPageBreakItem()
      .setTitle('4 · A few real questions')
      .setHelpText('Short answers are fine. Honest answers are better than impressive ones.');

  form.addParagraphTextItem()
      .setTitle('Describe one thing you have made AI do for you that saved real time. What was the task, what did you ask, and roughly how much time did it save?')
      .setHelpText('If the honest answer is "nothing yet", say that and tell us what you would try first.')
      .setRequired(true);

  form.addParagraphTextItem()
      .setTitle('Why Elvexa AI, and why this internship?')
      .setHelpText('2–4 sentences. Please do not paste a generic paragraph.')
      .setRequired(true);

  form.addParagraphTextItem()
      .setTitle('Tell us about something you built, organised or fixed — at college, at home, anywhere. What was hard about it?')
      .setRequired(true);

  // ── Section 5: commitment ────────────────────────────────────────────────
  form.addPageBreakItem().setTitle('5 · Availability');

  form.addMultipleChoiceItem()
      .setTitle('Can you commit to the full 5 months?')
      .setChoiceValues(['Yes', 'No', 'Yes, but I have exams during part of it'])
      .setRequired(true);

  form.addTextItem()
      .setTitle('Earliest date you can start')
      .setHelpText('e.g. 1 October 2026')
      .setRequired(true);

  form.addMultipleChoiceItem()
      .setTitle('Hours per week you can genuinely give')
      .setChoiceValues(['10–20', '20–30', '30–40', 'Full time'])
      .setRequired(true);

  form.addMultipleChoiceItem()
      .setTitle('The stipend is ₹5,000 per month for 5 months. Is that clear and acceptable?')
      .setChoiceValues(['Yes, understood', 'No'])
      .setRequired(true);

  form.addParagraphTextItem()
      .setTitle('Anything else we should know?')
      .setRequired(false);

  // Responses land in their own sheet.
  const ss = SpreadsheetApp.create('Elvexa AI — Internship Applications');
  form.setDestination(FormApp.DestinationType.SPREADSHEET, ss.getId());

  Logger.log('FORM (share this link):  ' + form.getPublishedUrl());
  Logger.log('EDIT the form:           ' + form.getEditUrl());
  Logger.log('RESPONSES sheet:         ' + ss.getUrl());
}
