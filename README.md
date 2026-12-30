# Tighten

Style checks for clearer writing, right in the Obsidian editor. Tighten underlines long sentences, passive voice, filler words, needlessly complex words and repeated words, and gives every note a readability grade. The checks run on your device and work offline.

Pro fixes grammar and rewrites text with AI. **Free to try: 3 a day, no key and no card.** Select some text and pick "Fix grammar and spelling" in the writing panel.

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

## Plans

| | Free | Pro |
|---|---|---|
| Style checks, readability grade, one-click fixes | Yes | Yes |
| AI grammar fixes and rewrites | 3 a day | 150 a day |
| Pro in [Vault Tidy](https://github.com/didrod205/vault-tidy), [Tapescript](https://github.com/didrod205/tapescript), [Paste Kit](https://github.com/didrod205/paste-kit) and [Mindline](https://github.com/didrod205/mindline) | | Included |
| Price | $0 | $29/year ($2.42 a month) or $4/month |

**[See Tighten Pro](https://vault-tidy.elab-studio.com/pro?src=tighten&from=readme)**. 30-day money-back guarantee, cancel anytime, and your key appears right after checkout. The checkout lists it as "Vault Tidy Pro": that is the same key.

**Free daily trial:** without a key you can run **3 AI rewrites a day** (fix grammar, clearer, shorter, formal, friendly). The panel and the settings show how many are left ("Free trial: 2 AI rewrites left today"). The trial resets at midnight UTC. When it is used up, Tighten shows a dialog where you can get Pro or enter a key.

![Free trial counter in the writing panel](docs/trial.png)

If you already have a Vault Tidy Pro key, paste it into Tighten's settings.

Limits: up to 6,000 characters per request and 150 AI requests per key per day (shared across E:LAB plugins).

## Network use and privacy

Disclosures required by Obsidian's developer policies:

- **Payment:** the AI rewrites need a paid E:LAB Pro key after the free daily trial. The style checks are free and offline.
- **The free features make no network requests.**
- **AI rewrite (Pro or free trial):** only the selected text (or the current line) is sent to our server (`vault-tidy.elab-studio.com`, Cloudflare) and processed by Cloudflare Workers AI. We do not store the text or use it for training.
- **Free trial:** trial requests also carry a random install ID that Tighten creates on first start and keeps in its plugin data. It is not linked to you. To enforce the daily limit the server keeps a per-day counter for that ID and for a one-way hash of your IP address; these counters hold no text and are deleted after 2 days.
- **Licence:** when you activate a key, the key and a device name are sent to the same server.
- **Pro links** open `vault-tidy.elab-studio.com/pro?src=tighten&from=<place>` in your browser. The server counts clicks per day by plugin and link place only (no IP, no ID), then forwards you to the Tighten Pro page. That page counts visits and plan clicks the same way, as daily totals only.
- No telemetry, no ads, no background requests. Details: https://vault-tidy.elab-studio.com/privacy/

## Install

From Obsidian: Settings -> Community plugins -> Browse -> search "Tighten".

Manual: download `main.js`, `manifest.json` and `styles.css` from the latest release into `<vault>/.obsidian/plugins/tighten/`.

## License

MIT. Made by [E:LAB](https://elab-studio.com). Also by us: [Vault Tidy](https://github.com/didrod205/vault-tidy), tag and property cleanup for your vault.
