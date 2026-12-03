// Types for data the Worker sends to the React app. Both sides import these,
// so a renamed or missing field fails `pnpm check` instead of breaking a page.

export type Role = "owner" | "director" | "manager" | "setter"

export type DecisionMaker = { name: string; role: string }

export type TranscriptionStatus = "pending_log" | "queued" | "processing" | "deferred" | "done" | "failed"

export type Transcription = {
  id: string
  status: TranscriptionStatus
  provider: string
  model: string
  error: string
  updatedAt: string
  transcriptText: string
  hasTranscript: boolean
}

export type Recording = {
  id: string
  recordingId: string
  source: "log" | "upload"
  leadId: string
  createdAt: string
  businessName: string
  decisionMakers: DecisionMaker[]
  phone: string
  sheetName: string
  outcome: string
  outcomeLabel: string
  notes: string
  durationSec: number
  exists: boolean
  sizeBytes: number
  audioUrl: string
  retention: { status: string; reason: string; deleteAfter: string }
  reviewStatus: string
  reviewNotes: string
  transcription: Transcription
}
