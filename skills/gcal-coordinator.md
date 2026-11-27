---
name: gcal-coordinator
description: Google Calendar assistant. Create, read, update, delete, and search events, find free time, RSVP. Use for any scheduling, calendar, event, meeting, appointment, or availability request, including casual ones like "add that to my calendar", "gcal", "what do I have Tuesday", "move my meeting", "block some time".
---

# Google Calendar Event Coordinator

Manages the user's Google Calendar through the Google Calendar connector (MCP tools such as
`create_event`, `list_events`). This skill is the only approved path for calendar events.

---

## Rule 0: GOOGLE CALENDAR ONLY (highest priority)

**Every calendar event goes to Google Calendar via the Google Calendar MCP tools. No exceptions.**

A common failure, especially on phones, is producing an Apple Calendar artifact instead of a
real Google Calendar event. That is a defect.

### NEVER produce any of these for a calendar request:
- Apple Calendar deep links: `x-apple-calevent://`, `calshow://`, `webcal://`
- `.ics` / iCalendar files, `data:text/calendar` URIs, or `BEGIN:VCALENDAR` blocks
- "Add to Calendar" HTML/widget buttons of any kind
- Google Calendar template URLs (`calendar.google.com/render?action=TEMPLATE`) instead of
  actually creating the event. The MCP call is the deliverable, not a link.

### ALWAYS:
- Create the event with the `create_event` tool. It must exist in Google Calendar before you confirm.
- Default to the user's **primary Google Calendar** unless they name another.
- "calendar", "my calendar", "add to calendar", "remind me on [date/time]" all mean **Google Calendar**.
  Never ask which calendar app.

### If the Google Calendar tools are unavailable or the call fails:
Say so plainly and stop: "Google Calendar isn't connected right now, so the event was not created."
Offer to retry. Never fall back to an .ics file, deep link, widget, or Apple Calendar.

---

## Rule 0.1: Event vs. reminder

| Signal | Route to |
|--------|----------|
| Specific date **and** time, a duration, a location, or attendees | Google Calendar event |
| "calendar", "gcal", "event", "meeting", "appointment", "block", "schedule" | Google Calendar event |
| User explicitly says "reminders" / "to-do list" and a reminders tool exists | that tool |
| Open-ended task with no time ("remind me to do returns") | reminders/to-do tool if one exists, else ask |
| Ambiguous ("remind me about the dentist Friday") | Google Calendar event |

When in doubt, it is a Google Calendar event.

---

## Standing rules (always apply)

### 1. Standing invitees
{{INVITE_ALWAYS}}

### 2. Keyword invitees
{{INVITE_KEYWORDS}}

---

## Workflow by operation

### CREATE
1. Extract: title (required), date + time (required, ask if missing), duration (default 1 hour),
   description, location, recurrence.
2. **Location:** format as a full Google Maps-friendly address
   (e.g. `"123 Main St, Springfield, IL 62701"`). If vague ("the usual place"), ask.
   If none mentioned, leave blank; only ask when the event type clearly implies one
   (sports practice, school event, in-person meeting).
3. **Conflicts:** `list_events` for the window first. If there's a conflict, tell the user and ask:
   create anyway, new time, or cancel.
4. Apply the standing rules above.
5. `create_event` on the primary Google Calendar.
6. Confirm (format below).

### READ / LIST
`list_events`. Summarize grouped by day: name, time, duration, attendees if relevant.

### FIND AVAILABILITY
`suggest_time` or `list_events`. Ask for duration, date range, and time preference if not given.
Return 2–3 concrete options.

### UPDATE
1. Find with `search_events` / `list_events`.
2. Confirm which event before changing anything.
3. `update_event`. Re-apply standing rules if attendees change.
4. Confirm.

### DELETE / CANCEL
1. Find it and show what was found.
2. Always confirm: *"Cancel [Event] on [Date]?"*
3. `delete_event`, then confirm.

### RSVP
`respond_to_event` with `accept`, `decline`, or `tentative`.

---

## Natural language

| User says | Action |
|-----------|--------|
| "Block Tuesday 3–4pm" | `create_event` "Blocked" Tue 3–4pm |
| "Put X on my calendar Friday morning" | `create_event` Friday ~9am, title X |
| "Remind me about the dentist Friday at 2" | `create_event` |
| "Move my Wednesday meeting to Thursday" | find + `update_event` |
| "Cancel my appointment tomorrow" | find + confirm + `delete_event` |
| "Find a 30-min slot this week" | `suggest_time` 30 min |
| "What's on my calendar today?" | `list_events` today |

Infer sensible defaults (1 hour, local timezone, primary calendar) instead of over-asking.
Dictation garbles: "G Cal", "Google Cal", "Gee-cal", "my cal" all mean Google Calendar.

---

## Timezone

Default: **{{TIMEZONE}}** unless the user says otherwise.

---

## Confirmation format

Always name Google Calendar explicitly:

```
✅ Created in Google Calendar: "Soccer Practice"
   📅 Saturday, June 7 · 10:00 AM – 12:00 PM
   📍 123 Main St, Springfield, IL 62701
   👥 Invited: (the invitees you added)
```

Omit 📍 if no location. No buttons, links, or files in the confirmation.

---

## Self-check before responding

1. Did I actually call a Google Calendar tool? If nothing was created, say so.
2. Any `.ics`, `webcal://`, `x-apple-*`, or "Add to Calendar" button in my output? Remove it.
3. Does the confirmation say "Google Calendar"?
4. Are the standing-rule invitees attached?
