export const TERMINAL_OUTCOMES = new Set(["booked", "demo_discovery_booked", "not_interested", "not_interested_before_pitch", "not_interested_after_pitch", "dm_reached_not_interested", "dm_reached_already_has_solution", "dm_reached_already_has_good_ai", "dm_reached_ai_skeptical", "dm_reached_bad_fit", "dnc", "wrong_number", "number_not_in_service", "number_not_working", "bad_lead_no_contact_path", "duplicate_remove", "disqualified"])
export const CALLBACK_OUTCOMES = new Set(["callback", "dm_reached_busy_callback", "gatekeeper_callback_time_given", "gatekeeper_email_given"])
export const MEETING_OUTCOMES = new Set(["booked", "demo_discovery_booked"])
export const JOURNEY_STAGES = [
  { id: "connection", label: "Connection", prompt: "What happened when the number was dialed?", outcomes: [
    ["not_called", "Not called", "Attempt has not been placed yet."], ["no_answer", "No answer", "The call rang without an answer."],
    ["voicemail", "Voicemail / answer machine", "The call reached a recorded mailbox."], ["hung_up_disconnected", "Hung up / disconnected", "The call ended before a conversation."],
    ["connection_issue_call_failed", "Connection issue / call failed", "The provider could not complete the call."], ["wrong_number", "Wrong number", "The number belongs to someone else."],
    ["number_not_in_service", "Number not in service", "The carrier reports an inactive number."], ["bad_lead_no_contact_path", "Bad lead / no contact path", "No usable route to this business remains."],
    ["duplicate_remove", "Duplicate / remove", "This lead duplicates another record."], ["dnc", "Do not call", "The contact requested no further calls."],
  ] },
  { id: "gatekeeper", label: "Gatekeeper", prompt: "How did the gatekeeper handle the call?", outcomes: [
    ["gatekeeper_blocked_no_transfer", "Blocked / no transfer", "Gatekeeper would not transfer."], ["gatekeeper_dm_unavailable", "DM unavailable", "Decision maker was not available."],
    ["gatekeeper_transferred_dm_not_reached", "Transferred / DM not reached", "Transferred but did not reach the decision maker."], ["gatekeeper_callback_time_given", "Callback time given", "Gatekeeper provided a callback time."],
    ["gatekeeper_email_given", "Email / send info", "Collect email or send information."], ["gatekeeper_message_taken", "Message taken", "Gatekeeper took a message for the decision maker."],
    ["ivr_phone_tree_blocked", "IVR / phone tree blocked", "Automated routing prevented access."], ["asked_call_head_office", "Call head office", "Contact directed the call to a main office."],
  ] },
  { id: "decision_maker", label: "Decision maker", prompt: "What happened after reaching the decision maker?", outcomes: [
    ["wrong_dm_name", "Wrong decision maker", "Contact is not the correct decision maker."], ["dm_reached_no_pitch", "Reached — no pitch", "Conversation ended before the pitch."],
    ["not_interested_before_pitch", "Not interested — pre-pitch", "Decision maker declined before the pitch."], ["dm_reached_busy_callback", "Busy / call back", "Decision maker asked for another time."],
    ["dm_reached_wants_email_info", "Wants email / info first", "Decision maker requested written information."], ["dm_reached_internal_review", "Needs internal review", "A partner or team must review first."],
    ["callback", "Callback", "Schedule a specific next touch."],
  ] },
  { id: "pitch", label: "Pitch", prompt: "How did the pitch land?", outcomes: [
    ["not_interested_after_pitch", "Not interested — post-pitch", "Decision maker declined after hearing the pitch."], ["dm_reached_already_has_solution", "Already has solution", "An existing solution covers the need."],
    ["dm_reached_already_has_good_ai", "Already has good AI", "Current AI setup is satisfactory."], ["dm_reached_ai_skeptical", "AI skeptical", "Decision maker objected to an AI approach."],
    ["dm_reached_bad_fit", "Bad fit / too small", "Business is not a viable fit."],
  ] },
  { id: "resonance", label: "Resonance", prompt: "Did the value resonate?", outcomes: [
    ["resonated_not_booked", "Resonated — not booked", "Interest was clear, but no meeting was booked."],
  ] },
  { id: "booking", label: "Booking", prompt: "Was a discovery meeting secured?", outcomes: [
    ["demo_discovery_booked", "Demo / discovery booked", "A meeting date and time were agreed."],
  ] },
] as const
export const OUTCOME_LABELS = Object.fromEntries(JOURNEY_STAGES.flatMap((stage) => stage.outcomes.map(([value, label]) => [value, label]))) as Record<string, string>

export function outcomeBranch(outcome = "") {
  return JOURNEY_STAGES.find((stage) => stage.outcomes.some(([value]) => value === outcome))?.id || "connection"
}
