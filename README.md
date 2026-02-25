# ScopeGuard AI (Hackathon MVP)

ScopeGuard AI is a fast B2B contract risk analyzer for proposals, SOWs, and service agreements.
Upload a PDF or paste text to get a risk score, top actions, clause rewrites, and highlighted risky excerpts.

## Pitch
Teams lose money when scope and payment terms are vague.
ScopeGuard AI surfaces the exact risky language in seconds and proposes safer clauses you can drop in immediately.

## What It Does
- Accepts pasted text or PDF uploads.
- Detects payment/scope/timeline/legal ambiguity.
- Returns a risk score plus `Low`/`Medium`/`High` risk level.
- Generates top 3 recommended actions.
- Produces issue-by-issue safer clause rewrites.
- Produces a "Fix All" combined clause block.
- Highlights risky excerpts directly in the source text.

## Monorepo Layout
- `package.json` - npm workspaces root config
- `scopeguard-sever/` - Node + Express API
- `scopeguard-ui/` - Next.js frontend
- `scopeguard-sever/samples/` - sample input files for demo
- `screenshots/` - demo screenshots

## Prereqs
- Node.js 18+ (20+ recommended)
- npm
- OpenAI API key

## Environment
### Backend (`scopeguard-sever/.env`)
```env
OPENAI_API_KEY=YOUR_KEY_HERE
OPENAI_MODEL=gpt-4.1-mini
PORT=3001
NODE_ENV=development
```

### Frontend (`scopeguard-ui/.env.local`)
```env
NEXT_PUBLIC_API_BASE=http://localhost:3001
```

## Run Locally
### 1) Install dependencies from root
```bash
cd scopeguard
npm install
```

### 2) Run apps
Run each app in separate terminals:

Terminal 1 (API):
```bash
npm run dev:api
```

Terminal 2 (Web):
```bash
npm run dev:web
```

Health check (API):
```bash
curl http://localhost:3001/health
```

Open web app:
`http://localhost:3000`

## Workspace Scripts
```bash
npm run dev        # run dev in all workspaces that have dev script
npm run build      # run build in all workspaces that have build script
npm run lint       # run lint in all workspaces that have lint script
npm run start      # run start in all workspaces that have start script
```

## Demo Script (30-60s)
1. Open ScopeGuard and upload `scopeguard-sever/samples/sample-sow.pdf`.
2. Click Analyze and call out the risk score and risk level badge.
3. Show "Top 3 actions" and explain each is prioritized by impact.
4. Open one issue card and read the suggested safer clause.
5. Show the "Fix all clauses" block as a ready-to-copy revision draft.
6. Scroll highlighted document text to show exact risky excerpts in context.

## Screenshots
Add these files after capturing UI shots:
- `screenshots/01-upload-and-analyze.png`
- `screenshots/02-results-top-actions.png`
- `screenshots/03-highlighted-document.png`

Example markdown once captured:
```md
![Upload and Analyze](screenshots/01-upload-and-analyze.png)
![Results and Top Actions](screenshots/02-results-top-actions.png)
![Highlighted Document](screenshots/03-highlighted-document.png)
```

## Quick Test (Text Only)
```bash
curl -X POST http://localhost:3001/analyze \\
  -F 'text=This proposal includes website design and development. Revisions as needed. Payment due later. The provider may continue work without milestone approvals.'
```

## API Notes
`POST /analyze` returns:
- `risk_score`, `risk_level`, `summary`
- `missing_sections`, `top_actions`
- `issues[]` with optional `offsets`
- `fix_all_clauses`
- `highlighted_html`
- `request_id` for traceability

## License
MIT
