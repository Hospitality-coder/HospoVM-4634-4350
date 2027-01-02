# Oriental Teahouse Group — Design System

## Mood
Premium teahouse back-of-house. Ink, rice paper, cinnabar seal, fine gold linework. Calm and confident — dense data presented with editorial restraint.

## Colour
| Token | Hex | Use |
|---|---|---|
| ink | #15110E | Sidebar, primary text, dark cards |
| ink-2 | #231C17 | Hover/raised on ink |
| paper | #F4EEE3 | App background |
| paper-2 | #EBE3D4 | Muted panels, table stripes |
| card | #FFFCF6 | Cards |
| line | #E0D5C2 | Borders / hairlines |
| cinnabar | #D7261E | Primary accent (Oriental Teahouse red), CTAs, active nav |
| cinnabar-soft | #F7DDD6 | Red tint backgrounds |
| gold | #B8924A | Hairline accents, highlights, progress |
| jade | #2F6B57 | Success / on target |
| amber | #C98A1B | Warning |
| navy | #160F3F | David's brand accent |
| muted | #7A6E62 | Secondary text |

Venue accent: Oriental Teahouse venues → cinnabar; David's → navy (with red seal). Applied via `--venue` CSS var.

## Typography
- Display: **Cormorant Garamond** 600/700 — page titles, big numbers, card headings.
- UI/body: **Poppins** 400/500/600 — everything else. 13–14px base in data views.
- Eyebrow labels: Poppins 600, 10.5px, letter-spacing .16em, uppercase, muted.

## Layout
- Fixed ink sidebar 248px (collapses to drawer on mobile) with logo, venue switcher, grouped nav, user chip.
- Content: max 1440px, 28px gutters; top bar with page title in Cormorant + date + actions.
- Cards: `card` bg, 1px `line` border, radius 14px, no heavy shadow. One hero card per page may be ink with gold hairline.
- Thin gold rule (1px, 40px wide) under section eyebrows.

## Components
- Buttons: primary cinnabar fill; secondary outline ink; ghost. Radius 10px, 36px tall.
- Pills/status: soft tinted bg + saturated text (jade/amber/cinnabar).
- Tables: hairline rows, sticky header in paper-2, numeric right-aligned tabular-nums.
- Product import review: amber flags for possible mistakes, cinnabar for blocking fields, and a flagged-only view that keeps original line numbers. Partial imports show the skipped count and offer a CSV for follow-up before saving.
- Sales & Revenue uses the same upload and flagged review patterns for dated takings, with a Melbourne calendar toolbar and a monthly chart for the yearly view.
- Venue tags and filters use existing selects and muted pills. Onboarding Tracker uses venue section headings above its existing cards; checklist proof sits beneath the task and is explicitly labelled device-only. Admin Search uses the same card, input and link styles as the current admin pages.
- Roster grid: staff rows × 7 day columns, shift blocks tinted by station.
- Journey path: winding SVG path with circular step nodes (done = jade check, current = cinnabar ring pulse, locked = paper-2).
- Locked areas: lock icon + "Unlocks when onboarding is complete".

## Motion
Staggered fade-up on page load (motion, 40ms stagger). Path nodes pop in sequence. No gratuitous hover animation.
- Progressive journeys use the existing cards, tracker tabs and venue filters. Show a stage number and distinguish the first Onboarding stage from later Career stages. Put My Journey immediately under Group Dashboard in the Overview navigation; keep the staff view focused on their one assigned journey.
- Training Academy uses the same course cards and tabs for Ongoing, Completed and manager-only Hidden courses; the Team matrix keeps history. Roster lane controls sit in the existing name column when arranging staff, with a restore list above the grid. Lane order stays planning-only; Publish applies hidden lanes to the staff roster for that venue and week.

- Users & Access uses the existing Edit modal and form controls for a dedicated Journey stage picker. Show the current placement and the Stage 1 access warning beside the picker. Managers see a venue-scoped staff list and journey-only Edit modal; all other account controls stay admin-only.

- Course player keeps a sticky return bar below the mobile header, even while loading or after an error. Course files preview automatically in a bounded, non-scrolling panel inside the module. Fit the first PDF page to the panel on a canvas without handing off to the device viewer, and show supported Drive files in a sandboxed preview when Google allows it. Keep the title and Expand control above each preview. Expand opens the full-height in-app viewer with a pinned Back to module button and an independently scrolling document area. Use the existing paper, ink and gold palette for the document header, page controls and fallback guidance. Returning closes the viewer without moving the course or changing progress. Keep the existing private upload/import flow, videos and course permissions.

- Staff privacy keeps the existing paper, ink and serif headings in a readable single-column notice. Place a quiet text link below Sign in and a compact card in My account, without a consent gate. Put the short RSA collection note next to the photo/PDF upload controls in both certificate forms. Keep linked policy reading separate from any upload in progress. Remove staff phone inputs and displays without changing device notification controls.

- Customer Complaint sits under Operations and follows Compliance: venue tabs, paper stat cards, compact filters and a list with status pills. Use cinnabar for new, gold for awaiting follow-up and jade for resolved. Keep the incident form and internal response in the existing modal pattern with the same private photo controls. Current Complaints sits beside the certificate widget and shows only status, venue and date in the dashboard summary.

- Request Holiday adds an outline email action within eligible approved request details. Its inline attachment controls explain the device share and manual-attach options without looking like an approval command. Users & Access uses the existing modal and buttons for an optional email draft after deactivation. Both use the existing Poppins UI, paper/ink palette and mobile layout.

- Events & Functions keeps its existing calendar, agenda and event form. Add an editor-only import review using the existing paper modal, date controls and flagged field patterns. Private runsheet controls are separate from staff-visible notes; venue-scoped staff grants live in Users & Access and use existing field and button styles.

- Below the month grid, show just two swatches: green for Definite and blue for Tentative. These are the only booking accent colours in both single-venue and All venues views. Unset status stays neutral rather than inferring a status from an event type or venue.

- The Functions Enquiry Excel import reads its booking columns directly, skips CRM totals and ignores private contact, pricing and notes columns. Only PDF and screenshot uploads use the visual reader.

- Group Dashboard replaces its labour tile with a seven-day covers total and venue breakdown using existing sales access and venue selection. Remove the venue scorecard and give the existing revenue chart the full row.

- Admin Activity Log uses the same paper history table as Work Checklists, with a stacked, readable list on narrow screens. Put it under Admin only, with filters for manager, area and Melbourne date, newest first. Use the existing typography, outline buttons and quiet status pills; keep the dashboard and other pages unchanged.

- Journey Tracker uses status tabs, immediate staff search and count tiles for venue, team, position and stage, then compact staff rows. Journey Builder uses venue and position tiles above the existing editor. Keep Request Holiday’s calendar and separate viewing from approval controls. Checklist history opens submitted answers, timestamps and private photos in the existing paper modal; label legacy device-only photos separately.
- Journey Tracker and Journey Builder show venue choices as individual, equal-height paper boxes in a responsive grid, including two columns on phones. Keep full venue names visible and leave the other drill-down levels compact.
- Request Holiday adds Lunch off and Dinner off as half-day choices with a single date field. Keep Other as free text. The roster names the unavailable service and flags only overlapping shifts using the 3 pm split; pending leave stays visually distinct from approved leave.
- Journey Builder keeps optional uploads and links in the shared Extra links section on every step type. Show file type, editable label and upload feedback with the existing compact paper controls. Quiz Builder uses checkboxes for correct options, while staff see single- or multiple-selection instructions without the answer key. Work Checklists place Take photo and Choose photo side by side under each editable task and label device-only photos separately from shared proof.

### Plan B team views
Keep the venue switcher and three venue records. Add compact All teams / FOH / BOH tabs to People and Academy views. On Roster, use two quiet cards for the venue/week's posted PDFs, separate from the existing shift import and publish controls. Profiles show Team independently of Access level and legacy Department. The team views switch can disable the team interface without removing assignments or PDFs.

### Staff completion record and Journey video
Replace the fixed staff profile path with Courses and Journeys completion lists, using existing paper cards, quiet date labels and jade status pills. Give Journey Tracker the same quick team tabs as Plan B pages, while retaining its drill-down controls. Place Upload MP4 beside the existing Video URL in the Video step editor and leave optional links/files below. Play the private upload as main step content using the existing signed resource access; no video assets ship with the app.

### Journey additional resources
Use “Additional Resources” in the learner view and Builder. Keep saved order and the existing step layout. Show supported linked videos in the same rounded 16:9 player below the main content, with a small video number, the saved label and an external fallback. Other links and private file controls stay unchanged. Keep the Required toggle and completion flow as they are.

### Venue checklist editor
Keep the daily and history screens. Create templates for the selected venue. Group tasks into paper category cards: admins can add, rename and move categories and move tasks; managers can edit and append tasks within categories. Preserve legacy shared templates and protected submission history. New staff forms show a blank hourly-rate input.
