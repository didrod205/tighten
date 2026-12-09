# Tighten

Style checks for clearer writing, right in the Obsidian editor. Tighten underlines long sentences, passive voice, filler words, needlessly complex words and repeated words, and gives every note a readability grade. The checks run on your device and work offline.

Optional Pro features fix grammar and rewrite text with AI. Those run on our server and need an E:LAB Pro key (see below).

![Tighten marks in the editor with the writing panel](docs/overview.png)

## Features

Free:

- **Marks while you write.** Very long and long sentences are highlighted. Passive voice, adverbs, filler and hedges ("very", "just", "I think"), simpler-word suggestions ("utilize" -> "use") and repeated words ("the the") are underlined in their own colour.
- **Writing panel.** Grade level (Flesch-Kincaid), reading ease, word count and reading time, a count for each check, and a list of every flagged spot. Click a count or a row to jump to it.
- **One-click fixes.** Simpler-word suggestions and repeated words can be fixed from the panel or from the editor's right-click menu.
- **Status bar grade.** Click it to open the panel.
- **Your rules.** Turn each check on or off, set what counts as a long sentence, and add words that should never be flagged.
- Code blocks, inline code, frontmatter, links, URLs, tags, tables and math are ignored.

Pro (E:LAB Pro):

- **Fix grammar and spelling** in English and most other languages. It keeps your wording and your Markdown.
- **Make it clearer, make it shorter, more formal, friendlier.**
- Every result opens as a diff (removed in red, added in green). Nothing changes until you click Replace.

![AI rewrite shown as a diff before it is applied](docs/rewrite.png)

## How to use

1. Open any note. Marks appear as you type, and the grade shows in the status bar.
2. Run **Tighten: Open writing panel** (or click the pencil icon in the ribbon) for the full breakdown.
3. Pro: select some text (or put the cursor on a line) and pick a rewrite from the panel, the right-click menu, or the command palette.

The style checks are tuned for English. The grade is a rough guide, not a rule: grade 6 to 9 reads easily for most people.

## E:LAB Pro

The free checks are free forever. Pro adds the AI features above and costs **$4/month or $29/year** with a 30-day money-back guarantee.

E:LAB Pro is one key for all E:LAB plugins: the same key unlocks Pro in [Vault Tidy](https://github.com/didrod205/vault-tidy) (AI tag cleanup), [Tapescript](https://github.com/didrod205/tapescript) (transcription) and Tighten. If you already have a Vault Tidy Pro key, paste it into Tighten's settings.

Get a key: https://vault-tidy.elab-studio.com/#pricing

Limits: up to 6,000 characters per request and 150 AI requests per key per day (shared across E:LAB plugins).

## Network use and privacy

- The free features make no network requests.
- When you activate a key, the key and a device name are sent to our licence server (`vault-tidy.elab-studio.com`, Cloudflare).
- When you run a Pro rewrite, only the selected text (or the current line) is sent to that server and processed by Cloudflare Workers AI. We do not store the text. Details: https://vault-tidy.elab-studio.com/privacy/
- No telemetry, no ads.

## Install

From Obsidian: Settings -> Community plugins -> Browse -> search "Tighten".

Manual: download `main.js`, `manifest.json` and `styles.css` from the latest release into `<vault>/.obsidian/plugins/tighten/`.

## License

MIT. Made by [E:LAB](https://elab-studio.com). Also by us: [Vault Tidy](https://github.com/didrod205/vault-tidy), tag and property cleanup for your vault.
