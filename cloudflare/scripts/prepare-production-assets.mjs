import { cp, mkdir, rm } from "node:fs/promises"
import path from "node:path"
import { fileURLToPath } from "node:url"

const cloudflareDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const staticDir = path.resolve(cloudflareDir, "../VoiceCake Call Console/voicecake-call-console/static")
const outputDir = path.join(cloudflareDir, ".production-assets")

await rm(outputDir, { force: true, recursive: true })
await mkdir(outputDir, { recursive: true })
await cp(staticDir, outputDir, { recursive: true })
