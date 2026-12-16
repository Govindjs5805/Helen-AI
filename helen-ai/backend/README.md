# Helen AI API

This FastAPI service verifies Supabase access tokens, reads student accessibility and reading profiles on the server, generates adapted quizzes and tutor replies, extracts text from uploads, and stores private student documents in Supabase. The service-role key stays on the server; requests from the browser use the student's Supabase bearer token.

## Local setup

1. Create a virtual environment and install the Python dependencies:

   ```powershell
   py -3.12 -m venv .venv
   .\.venv\Scripts\Activate.ps1
   pip install -r requirements.txt
   ```

2. Copy `.env.example` to `.env` and set the Supabase URL, anon key, service-role key, and Gemini API key. The default `GEMINI_MODEL` is `gemini-3.5-flash-lite`. Never put the service-role key or Gemini key in the Vite environment.

3. Install the Tesseract OCR executable separately. Set `TESSERACT_CMD` to its full path on Windows if it is not available on `PATH`.

4. Apply the Supabase migrations in order through `0017_offline_sync_columns.sql`. The migration range for this project is `0001`–`0017`; two `0017` files exist, so apply them in filename order. The migrations add private reading and attention preferences, document OCR/readability metadata, student-owned notes, owner-scoped focus sessions/tasks/planner items, explicit, revocable sharing grants, and offline sync timestamps/tombstones.

5. Start the API from this directory:

   ```powershell
   .\.venv\Scripts\python.exe -m uvicorn main:app --reload --host 0.0.0.0 --port 8000
   ```

Set `VITE_DOCUMENT_API_URL` in the frontend `.env` only when the API is hosted at a different address. When it is blank, the frontend uses the same hostname on port `8000`, which supports testing from another device on the local network. For phone testing, set `FRONTEND_ORIGIN` in the backend `.env` to include the frontend's exact origin, such as `http://192.168.1.25:5173`, alongside any localhost origins. `FRONTEND_ORIGIN` accepts a comma-separated list of origins.

## Routes

- `POST /documents/upload` accepts multipart file or pasted-text fields and creates a processing document.
- `PATCH /documents/{id}/text` saves corrected OCR text for the signed-in student's own document.
- `POST /ai/simplify` accepts a `document_id`, optional reading level, preserved terms, sentence-length target, and output type. It returns Flesch–Kincaid grade estimates and a low-confidence flag.
- `POST /ai/simplify-text` accepts JSON with `text`, `reading_level`, `preserve_terms`, `max_sentence_length`, and `output_type`; it stores the source and result as a private document.
- `POST /ai/quiz` accepts JSON with `topic`, optional `source_text`, and optional `question_count` (3–10); it returns validated multiple-choice questions adapted to the student's primary accessibility need.
- `POST /ai/tutor` accepts a question, optional conversation history, reading level, and a follow-up action.
- `POST /ai/describe-image` accepts multipart `file`, `mode` (`overview`, `detailed`, or `text`), and `detail` (`brief`, `standard`, or `detailed`). It is limited to students with a `visual_impairment` accessibility need, accepts PNG/JPEG/WebP up to 4 MB, returns structured `summary`, `details`, `visible_text`, and `uncertainty`, and never stores the image. Set `GEMINI_VISION_MODEL` only when the vision model should differ from `GEMINI_MODEL`.
- `POST /ai/transcribe` accepts multipart `file`, optional `language` (`auto`, `en`, `hi`, `ml`, `ta`, `te`, or `kn`), and optional `start_offset_seconds`. It is limited to students with a `hearing_impairment` accessibility need, accepts audio MIME types (WAV, MP3, MP4/M4A, AAC, OGG, WebM, FLAC) up to 10 MB, and returns timestamped segments, sound cues, a summary, key points, and uncertainties. Audio is processed in memory only: it is never logged, stored, written to disk, or sent to Supabase. The endpoint allows 10 requests per user per 10 minutes; that counter is per-process only and resets when the API restarts.
- `POST /ai/caption-summary` accepts JSON `{"transcript": "...", "language": "en-IN"}` (transcript up to 20,000 characters and at least 20 words). It is limited to students with a `hearing_impairment` accessibility need and is the only server-side part of Live captions and Conversation mode: those pages use the browser's own speech recognition, so audio never reaches the API. It returns `summary`, `key_points`, `tasks_or_dates`, and `unclear` as validated JSON, and allows 10 requests per user per 10 minutes (per-process only, reset on restart).
- `GET /documents` and `GET /documents/{id}` return only the signed-in student's own documents.
- `/attention/focus-sessions` creates, lists, and updates the signed-in student's focus sessions; `POST /attention/focus-sessions/{id}/events` records breaks, interruptions, and stuck moments.
- `/attention/tasks` lists private checklists; `POST /attention/tasks/breakdown` generates and validates ordered task steps before saving.
- `/attention/parked-thoughts` privately saves and reviews quick-captured thoughts.
- `/attention/planner` creates and updates the student's daily planner items.
- `/attention/shares/invites` creates a 24-hour, email-bound, one-use parent/teacher invite with student-selected scopes. `/attention/shares/redeem` verifies the account and, for teachers, the active classroom roster. Parents and teachers receive only aggregate summaries covered by the active grant; students can revoke grants or pending invites.
- `/attention/admin/metrics` returns aggregate row counts only.

Sharing tokens are stored as SHA-256 hashes. Sharing tables have RLS enabled without direct client write policies; changes are performed only through the authenticated API after ownership, role, expiry, email, and roster checks. Invite redemption and grant creation are atomic in the `0013` RPC migration.

Image OCR requires the Tesseract executable. Scanned PDFs use PyMuPDF rendering followed by Tesseract. Native PDF text is extracted directly where available. OCR confidence is an average of Tesseract word confidence values; it is not available for native text extraction.

Run backend tests with `.\.venv\Scripts\python.exe -m unittest discover -v -p 'test*.py'`.

## Offline QA checklist

- Run `npm run preview:build` and open the local preview URL.
- In DevTools, open **Application > Service Workers**, enable **Offline**, and reload. Confirm the app shell and saved theme load.
- While offline, save and edit a pasted document. Confirm it remains readable in the document list and the connection badge reports queued changes.
- Re-enable the network and choose **Sync now**. Confirm the document row appears in Supabase `documents` with its client UUID and updated timestamp.
- Edit the same document in two tabs, reconnect, and confirm the last arriving write is shown. For student activity, verify sync retains the larger XP and streak values independently.
- Open logout and confirm pending/failed counts are shown. Cancel first, then test keep-local-work and explicit-discard separately.
- Sign in as a teacher, load classrooms, rosters, and a student progress summary, then go offline. Confirm the cached views display their last-sync time and classroom/student mutations are disabled.

## Shared-device logout safety

- Logout always opens a confirmation. Users can synchronize and log out, keep pending work and log out locally, cancel, or explicitly discard the current account's local work.
- `Keep local work` preserves that account's Dexie records and outbox entries, but clears the active UI and theme state so another account cannot see them.
- `Explicitly discard` removes only the selected account's documents, activity, snapshots, metadata, and outbox entries after a second confirmation.
- A failed network sign-out does not trigger data deletion. Local logout can proceed safely, and an account that still has pending writes can recover them after re-login.
- IndexedDB is browser/profile scoped. It is not a secure encrypted vault, and browser cleanup, private browsing, profile deletion, or storage eviction can remove preserved data.
- Supabase RLS remains the server authorization boundary. Owner fields and logout cleanup prevent cross-account UI access but do not replace RLS or other server authorization.