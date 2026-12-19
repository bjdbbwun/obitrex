# Screenshots the reading is measured on

Real screenshots, rendered the way a phone shows a message: a header with the
sender and the time, a bubble with the text, Arabic shaped properly.

- `arabic-message.png` — an ordinary Darija message. Measured: model `ara`,
  confidence 82, text right except the comma.
- `arabic-job-bait.png` — the Darija job offer with a foreign number. Measured:
  model `ara`, confidence 91, words right, digits reversed ("+91" read as "91+").
  That reversal is what `src/lib/ocr-digits.ts` handles.
- `french-bank-message.png` — the CIH lookalike message in French. Measured:
  model `fra+eng`, confidence 94, text right character for character. The Arabic
  model on the same picture scores 45 and produces garbage.

To measure again, post one of these to `/api/read-image` with a signed-in token
and read `text`, `model` and `confidence` from the answer.
