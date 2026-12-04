# n8n-nodes-claude-refine

[![npm version](https://img.shields.io/npm/v/n8n-nodes-claude-refine.svg)](https://www.npmjs.com/package/n8n-nodes-claude-refine)
[![npm downloads](https://img.shields.io/npm/dm/n8n-nodes-claude-refine.svg)](https://www.npmjs.com/package/n8n-nodes-claude-refine)
[![license](https://img.shields.io/npm/l/n8n-nodes-claude-refine.svg)](LICENSE.md)

This is an n8n community node package for the **[Anthropic Claude API](https://platform.claude.com/docs/en/home)**, the REST API behind the Claude models. It covers the parts of the API that the built-in n8n Anthropic nodes do not: **prompt caching** with explicit breakpoints, **message batches** at 50% cost, **token counting**, **thinking and effort control**, **fast mode**, **refusal fallback**, **structured outputs**, **citations**, **server tools** (web search, web fetch, code execution) and the **Files** and **Models** APIs. A Custom API Call resource reaches every other endpoint.

It ships two nodes:

- **Claude Refine**: Message, Batch, File, Model and Custom API Call resources on your Anthropic account.
- **Claude Refine Chat Model**: a Chat Model sub-node for **AI Agents and chains**, with block-level prompt caching on every step of the agent loop, thinking and effort control, fast mode and refusal fallback.

> 💾 **Why "refine"?** The nodes are built around the features that make Claude cheap and precise in production automations: cached prefixes cost about 10% to read (less on the newest models) and do not count toward input-token rate limits, and batches halve the price of bulk work.

## How this differs from the built-in Anthropic nodes

This package **complements** the built-in Anthropic nodes of n8n. It exists for the API surface they do not cover. For a simple message or image analysis, the built-in node is enough. Use Claude Refine when you need:

| Capability | Built-in Anthropic / Anthropic Chat Model | Claude Refine |
| --- | --- | --- |
| Prompt caching | One global on/off TTL (Chat Model only) | Explicit breakpoints (system / tools / conversation / per message), 5m or 1h, cache usage in output, 4-breakpoint validation |
| Message Batches API (50% cost) | No | Create from items or JSON, poll, parsed JSONL results, cancel, delete |
| Token counting (free pre-flight) | No | Same request builder as Send |
| Structured outputs (JSON Schema) | No | With automatic parsing of the result |
| Document citations | No | Per-attachment toggle, citations in output |
| Effort control | Chat Model only | Both nodes, low → max |
| Fast mode, refusal fallback | No | Both nodes |
| Files API (upload, expiry, download) | No | Upload with optional expiry, download to binary |
| Models API capability tree | No | `max_input_tokens`, thinking modes, effort support per model |
| Rate-limit headers, request IDs | No | Optional in output, for flow control |
| Beta features (MCP connector, skills, task budgets…) | No | Beta headers and a request overrides escape hatch |
| Agent-loop caching | Single auto breakpoint | System, tools and conversation breakpoints on every step |

[Installation](#installation) · [Credentials](#credentials) · [Resources & operations](#resources--operations) · [Chat Model for AI Agents](#chat-model-for-ai-agents) · [Prompt caching](#prompt-caching) · [Usage examples](#usage-examples) · [Supported models](#supported-models) · [Model parameter rules](#model-parameter-rules) · [Known limitations](#known-limitations)

## Installation

Follow the [installation guide](https://docs.n8n.io/integrations/community-nodes/installation/) in the n8n community nodes documentation.

Self-hosted n8n: **Settings → Community Nodes → Install**, then enter `n8n-nodes-claude-refine`.

Requirements:

- n8n ≥ 1.86.0 for the Claude Refine node. **n8n ≥ 2.16** for the Claude Refine Chat Model sub-node (it uses `@n8n/ai-node-sdk`, bundled with n8n since 2.16).
- An Anthropic API key from the [Claude Console](https://platform.claude.com/).

## Credentials

Create a **Claude Refine API** credential:

| Field    | Description                                                                                 |
| -------- | ------------------------------------------------------------------------------------------- |
| API Key  | Anthropic API key (`sk-ant-…`), created in the [Claude Console](https://platform.claude.com/) |
| Base URL | `https://api.anthropic.com` by default. Change it only for compatible gateways or proxies.  |

> 🔐 **Recommendation:** use an API key of a dedicated workspace. The node then only sees the files and batches of that workspace.

The credential test lists models, so a key with basic access is enough to validate it.

## Resources & operations

### Message

| Operation    | Description                                                                                            |
| ------------ | ------------------------------------------------------------------------------------------------------ |
| Send         | POST `/v1/messages`: caching, thinking, tools, attachments, citations, structured outputs, fast mode     |
| Count Tokens | POST `/v1/messages/count_tokens`: free, exact, model-specific token count of a request                 |

**Send** supports three input types:

- **Simple Prompt**: one user message.
- **Messages Builder**: multi-turn conversations built in the UI, with a per-message *Cache Up to Here* breakpoint.
- **Raw Messages (JSON)**: the raw `messages` array, for full control (tool_result loops, thinking blocks passed back, custom `cache_control` placement, mid-conversation `system` messages on supported models).

The dedicated sections are:

- **Attachments**: images and documents (URL, binary property, base64 or an uploaded Anthropic file ID), with document **citations**.
- **Prompt Caching**: breakpoints on the system prompt, the tool definitions and the conversation, each with a 5-minute or 1-hour TTL.
- **Thinking**: model default, adaptive, between tools (Sonnet 5.5), disabled, or legacy token budgets for older models. Display control: summarized, omitted, or progress updates (beta).
- **Tools**: custom tools (JSON definitions returned as `tool_use` blocks), plus the Anthropic server tools **Web Search** and **Web Fetch** (domain filters, dynamic filtering; Web Fetch also has citations, a content token limit and a fresh-content switch) and **Code Execution**.
- **Output**: `effort` (low → max) and **structured outputs** (JSON Schema-constrained responses, parsed into a `parsed` field).
- **Options**: fast mode (**Speed**), **Refusal Fallback** (beta), temperature, top P, top K, stop sequences, `metadata.user_id`, service tier, inference region, custom `anthropic-beta` headers, response rate-limit headers, request timeout, and **Request Body Overrides** JSON merged last (MCP connector, container reuse, context management, task budgets…).

The default **Simplify Output** returns `{ id, model, text, stopReason, stopDetails?, thinking?, toolUses?, citations?, serverToolResults?, fallbacks?, parsed?, usage }`. The `usage` block always includes `cache_creation_input_tokens` and `cache_read_input_tokens`, so you can verify that caching works. Turn it off to get the raw API response.

### Batch

| Operation   | Description                                                                                     |
| ----------- | ------------------------------------------------------------------------------------------------ |
| Create      | POST `/v1/messages/batches`: up to 100,000 requests, 50% of the standard price                    |
| Get         | Batch status. Poll until `processing_status` is `ended`.                                         |
| Get Many    | List the batches of the workspace                                                                |
| Get Results | Download and parse the results file: one n8n item per request, matched by `custom_id`            |
| Cancel      | Cancel a batch in progress                                                                       |
| Delete      | Delete an ended batch. Returns `{ deleted: true, id }`.                                          |

**Create** has two modes: **Build From Input Items** (every incoming item becomes one request of a single batch; use expressions for the per-item prompt and custom ID) and **Raw JSON** (provide the `requests` array yourself, with any Messages API feature in `params`). Fast mode and refusal fallback are not available on the Batches API.

### File

The [Files API](https://platform.claude.com/docs/en/build-with-claude/files) is generally available. The node sends no beta header for it.

| Operation | Description                                                                                          |
| --------- | ----------------------------------------------------------------------------------------------------- |
| Upload    | Upload a binary once, then reference it in messages by file ID. *Expire After (Seconds)* deletes it automatically after 1 hour to 90 days. |
| Get       | File metadata, including `expires_at`                                                                 |
| Get Many  | List the files of the workspace                                                                       |
| Download  | Download file content to binary, for files that code execution produces                              |
| Delete    | Delete a file. Returns `{ deleted: true, id }`.                                                       |

### Model

| Operation | Description                                                                                       |
| --------- | -------------------------------------------------------------------------------------------------- |
| Get       | One model with `max_input_tokens`, `max_tokens` and its full `capabilities` tree                   |
| Get Many  | All models available to the key. The same live list feeds the model dropdowns of the other resources. |

### Custom API Call

Call any other Anthropic endpoint (skills, usage and admin endpoints…) with the node credential: method, path, query, JSON body, custom `anthropic-beta` headers, optional full response.

## Chat Model for AI Agents

The **Claude Refine Chat Model** sub-node connects to the *Chat Model* input of the AI Agent, LLM Chain and related nodes. It works like the built-in Anthropic Chat Model, with the features this package exists for:

- **Block-level prompt caching** on **every call of the agent loop**: breakpoints on the system prompt of the agent, on the tool definitions it binds, and on the last message of each step. Step N reads steps 1 to N-1 from cache at about 10% cost. On tool-heavy agents this often cuts input cost by 60 to 90%.
- **Thinking** (model default, adaptive, between tools, disabled, legacy budgets; display summarized, omitted or progress updates) and **effort** (low → max).
- **Fast mode** (Speed: Fast) and **Refusal Fallback** (beta). Fallback marker blocks stay in the conversation history so that replayed turns stay valid.
- Custom **anthropic-beta headers** and a **request body overrides** JSON for every call.
- Cache activity shows in the n8n log panel (`cache_read_input_tokens` in the usage metadata of each call).

The sub-node is built on the official **`@n8n/ai-node-sdk`** of n8n (no LangChain dependency, no runtime dependencies) and requires **n8n ≥ 2.16**. Tool calls, vision content, Files API references and citations flow through. Thinking blocks are replayed with their signatures inside a tool-use turn.

## Prompt caching

This is the main feature. Place up to 4 breakpoints per request (the node has 3 fixed ones, plus per-message breakpoints in the builder):

1. **Cache Tool Definitions**: after the last tool.
2. **Cache System Prompt**: after the system prompt.
3. **Cache Conversation**: on the last message (ideal for chat loops: each turn reads the previous turns from cache).

Rules of the API (the node descriptions repeat them):

- Prefix caching is **byte-exact and ordered** `tools → system → messages`. Put stable content first and volatile content (timestamps, per-run IDs) after the last breakpoint.
- Prefixes below the model minimum (512 to 4096 tokens, depending on the model) are **silently not cached**.
- Writes cost 1.25× (5m) or 2× (1h). Reads cost 0.1× on most models, 0.05× on Opus 5.5 and Sonnet 5.5, and 0.025× on Fable 5.1 and 5.2. Reads do not count toward input-token rate limits.
- Check `usage.cache_read_input_tokens` in the output. If it stays 0 across identical runs, something in your prefix changes every time.

## Usage examples

Ready-to-import workflows are in [`examples/`](examples/):

- [`cached-message.json`](examples/cached-message.json): knowledge-base Q&A with a free token pre-count and a 1-hour cached system prompt, on Claude Sonnet 5.5. Run it twice and watch `usage.cache_read_input_tokens`.
- [`batch-processing.json`](examples/batch-processing.json): bulk classification at 50% cost. Create a batch from the input items, poll until `ended`, and get one result item per request.
- [`ai-agent-cached-chat-model.json`](examples/ai-agent-cached-chat-model.json): an AI Agent driven by the Claude Refine Chat Model with all three cache breakpoints active.

More patterns:

- **Cached RAG or chat memory**: Send (*Messages Builder*), paste the knowledge base into the System Prompt, then set `Prompt Caching → Cache System Prompt: 1 Hour`. Later runs read the base from cache.
- **Bulk classification at half price**: feed 1,000 items to Batch (*Create*, Build From Input Items, prompt `={{ $json.text }}`), then Wait, then Batch (*Get*) in a loop until `ended`, then Batch (*Get Results*), then merge by `customId`.
- **Vision or PDF analysis**: Send with an Attachment (*Binary Property*) of type Document and *Enable Citations*. The simplified output includes the cited passages.
- **Pre-flight cost check**: Count Tokens with the same fields as your Send node, then route on `input_tokens` before you pay for a large request.
- **Agent tool**: the node is `usableAsTool`, so an n8n AI Agent can call it as a tool (for example to start a batch or count tokens).
- **Web research with citations**: Send with `Tools → Web Search` (limit domains with the allow list) or `Tools → Web Fetch` with citations on. The simplified output has `serverToolResults` and `citations`.

## Supported models

The model dropdowns load the live list from the [Models API](https://platform.claude.com/docs/en/api/models/list), so new models appear without a node update. The current family, from the [models overview](https://platform.claude.com/docs/en/about-claude/models/overview):

| Model | Model ID | Price (input / output per MTok) | Default effort |
| --- | --- | --- | --- |
| Claude Fable 5.2 | `claude-fable-5-2` | $8 / $40 | high |
| Claude Opus 5.5 | `claude-opus-5-5` | $4 / $20 | medium |
| Claude Sonnet 5.5 | `claude-sonnet-5-5` | $2 / $10 | high |
| Claude Haiku 5.5 | `claude-haiku-5-5` | $0.10 / $0.50 up to 100K input tokens, $0.50 / $2.50 above | medium |

All four have a 1M-token context window, 128K output tokens and adaptive thinking. Claude Sonnet 4.6 and Haiku 4.5 stay available. Opus 4.5 is deprecated (retirement on 2027-01-22). Sonnet 4.5, Opus 4.1, Opus 4 and Sonnet 4 are retired: change workflows that still use them.

## Model parameter rules

The API rejects some parameter and model combinations with a 400. The field descriptions repeat these rules:

| Parameter                    | Rule                                                                                                          |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------- |
| `thinking: adaptive`         | Claude 4.6 and newer. Always on for Fable 5.2 and Opus 5.5.                                                    |
| `thinking: between_tools`    | Claude Sonnet 5.5 only, at effort High or lower. No display setting.                                           |
| `thinking: disabled`         | Rejected by Fable 5.x, Opus 5.5 and Sonnet 5.5. Opus 5 and Haiku 5.5 accept it only at effort High or lower.     |
| `thinking: budget` (legacy)  | Opus 4.6, Sonnet 4.6, Haiku 4.5 and older (deprecated on 4.6). Minimum 1024, lower than Max Tokens.            |
| Display: progress updates    | Beta. The node sends the `thinking-display-updates-2026-08-18` header.                                          |
| Temperature / Top P / Top K  | Rejected by Fable, Opus 5.5, Opus 5, Opus 4.8 and 4.7. Sonnet 5, Sonnet 5.5 and Haiku 5.5 accept only the default value. |
| Effort Xhigh                 | Claude 5 models and Opus 4.7 or newer. Max also works on Opus 4.6 and Sonnet 4.6. Haiku 4.5 has no effort.      |
| Tool Choice Any / Specific   | Rejected by Fable 5.1 and newer, Opus 5.5 and Sonnet 5.5.                                                       |
| Speed: Fast                  | Opus 5.5, Fable 5.2 and Mythos 5.2. Opus 5 also needs the `fast-mode-2026-02-01` beta header. Not on batches.   |
| Refusal Fallback             | Beta (`server-side-fallback-2026-07-01`). Not on Haiku 5.5 and not on batches.                                  |
| Web Search / Web Fetch       | Turn off *Dynamic Filtering* on models without programmatic tool calling, such as Haiku 4.5.                    |
| Citations                    | Not compatible with structured outputs.                                                                         |

Use **Model → Get** to inspect the `capabilities` tree of a model at runtime.

## Known limitations

- **No streaming in the Claude Refine node**: n8n nodes return complete items. Very large *Max Tokens* values can hit HTTP timeouts. Raise the *Timeout* option if needed. Requests can be up to 128 MB (256 MB for batches).
- **Tool-use loops are manual**: when Claude returns `toolUses`, run them in your workflow and send `tool_result` blocks back through *Raw Messages (JSON)*. The Chat Model sub-node runs the loop for you inside an AI Agent.
- Features without dedicated fields (MCP connector, skills and containers, task budgets, context management) are available through *Request Body Overrides* and *Anthropic Beta Headers*.
- The node pins the API version `2023-06-01`. Newer API versions change the defaults of some parameters.

## Resources

- [Anthropic API documentation](https://platform.claude.com/docs/en/api/overview)
- [Prompt caching guide](https://platform.claude.com/docs/en/build-with-claude/prompt-caching)
- [Batch processing guide](https://platform.claude.com/docs/en/build-with-claude/batch-processing)
- [Files API guide](https://platform.claude.com/docs/en/build-with-claude/files)
- [n8n community nodes documentation](https://docs.n8n.io/integrations/community-nodes/)

## Version history

See [CHANGELOG.md](CHANGELOG.md).

## License

[MIT](LICENSE.md), © Picture Element / Ben Gosciniak

## Disclaimer

This is a community-maintained package. It is not affiliated with, endorsed by, or sponsored by Anthropic. "Claude" and "Anthropic" are trademarks of Anthropic, PBC.
