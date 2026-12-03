export type Campaign = { id: string; name: string; status: string; dailyTarget?: number; progress?: Record<string, number> }
export type DecisionMaker = { name?: string; role?: string }
export type PhoneOption = { value?: string; dial?: string; type?: string; label?: string; primary?: boolean }
export type Lead = {
  id: string; sheetName?: string; rowNumber?: number; businessName?: string; phone?: string; phoneDial?: string
  phoneNumbers?: PhoneOption[]; decisionMakers?: DecisionMaker[]; decisionMakerName?: string; decisionMakerRole?: string
  hasDecisionMakerName?: boolean; address?: string; city?: string; category?: string; note?: string; importedNote?: string
  hasImportedNote?: boolean; reviewCount?: number | string; ratingNumber?: number | string; googleRating?: number | string
  averageRating?: number | string; yelpRating?: number | string; website?: string; googleMapsUrl?: string
  priority?: { score?: number; label?: string }
  /** Set by the Worker when this phone or business was already called as another lead. */
  duplicate?: boolean
}
export type LeadState = {
  attempts?: number; lastOutcome?: string; lastOutcomeLabel?: string; terminal?: boolean; notes?: string
  callbackAt?: string; callbackTimezone?: string; meetingAt?: string; recordingId?: string; recordingFile?: string
}
export type Log = {
  id?: string; leadId?: string; outcome?: string; outcomeLabel?: string; phone?: string; businessName?: string
  notes?: string; createdAt?: string; durationSec?: number | string; callbackAt?: string; callbackTimezone?: string
  meetingAt?: string; recordingId?: string
}
export type Recording = { recordingId?: string; fileName?: string; path?: string }
export type KpiPayload = {
  summary?: { totalCalls?: number; responses?: number; dmReached?: number; pitched?: number; resonated?: number; booked?: number; callbacks?: number; gatekeepers?: number }
  breakdowns?: { outcomes?: Array<{ name?: string; label?: string; count?: number }> }
}
export type SheetsStatus = {
  ready?: boolean; enabled?: boolean; autoSyncMinutes?: number; lastSyncAt?: string; lastError?: string
  pendingRows?: number; credentialsPresent?: boolean; configured?: boolean; spreadsheetId?: string
}
